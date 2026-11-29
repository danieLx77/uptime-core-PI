import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.GATEWAY_URL || 'http://127.0.0.1:3000';
const flags = process.argv.slice(2);
const exerciseChaos = flags.includes('--chaos');
const exerciseRecovery = flags.includes('--incidents-recovery');
const exerciseIncidentsRecovery = exerciseChaos || exerciseRecovery;
const exerciseOutbox = exerciseRecovery || flags.includes('--d4');
const exerciseProvisioning = exerciseRecovery || exerciseChaos || flags.includes('--d5');
const exerciseAvailability = exerciseRecovery || flags.includes('--d6');
if (flags.length) {
  assert.ok(
    flags.every((flag) =>
      ['--incidents-recovery', '--chaos', '--d4', '--d5', '--d6'].includes(flag)
    ),
    'Use --d4, --d5, --d6, --incidents-recovery ou --chaos.'
  );
  assert.ok(
    process.env.COMPOSE_PROJECT_NAME,
    'Indique o projeto Compose descartável da demonstração.'
  );
}

function compose(...args) {
  execFileSync('docker', ['compose', ...args], { stdio: 'inherit' });
}

function fixtureSql(service, vars, sql, capture = false) {
  const args = Object.entries(vars).flatMap(([key, value]) => ['-v', `${key}=${value}`]);
  return execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      service,
      'sh',
      '-c',
      'exec psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"',
      'psql',
      ...args,
    ],
    { input: sql, encoding: 'utf8', stdio: ['pipe', capture ? 'pipe' : 'inherit', 'inherit'] }
  )?.trim();
}

async function eventually(check) {
  const deadline = Date.now() + 45_000;
  do {
    if (await check()) return;
    await delay(500);
  } while (Date.now() < deadline);
  assert.fail('O efeito esperado não apareceu dentro do prazo.');
}

function recordCheck(monitorId, success) {
  const result = {
    success,
    statusCode: success ? 200 : 503,
    responseTimeMs: 10,
    errorLog: success ? null : 'HTTP Error 503',
  };
  compose(
    'exec',
    '-T',
    'core',
    'node',
    '--input-type=module',
    '-e',
    `import { recordCheck } from './services/core/src/modules/monitoring/index.js';
     import prisma from './services/core/src/config/database.js';
     try { await recordCheck(${JSON.stringify(monitorId)}, ${JSON.stringify(result)}); }
     finally { await prisma.$disconnect(); }`
  );
}

async function checkOutbox(token, monitorId) {
  const incidents = `/api/admin/incidents?monitorId=${monitorId}`;
  const alerts = `/api/admin/alerts?monitorId=${monitorId}`;
  compose('stop', '-t', '5', 'rabbitmq');
  try {
    recordCheck(monitorId, false);
    const executions = await call(`/api/admin/check-executions?monitorId=${monitorId}`, 200, {
      token,
    });
    assert.equal(executions.length, 1);
    assert.equal(pendingChecks(monitorId), 1);
    assert.deepEqual(await call(incidents, 200, { token }), []);
    console.log('D4 · RabbitMQ parado. Uma checagem gravada, um evento pendente, zero incidentes.');
  } finally {
    compose('up', '-d', '--wait', '--wait-timeout', '75', 'rabbitmq');
  }
  await eventually(async () => (await call(incidents, 200, { token }))[0]?.status === 'OPEN');
  recordCheck(monitorId, true);
  await eventually(async () => (await call(incidents, 200, { token }))[0]?.status === 'RESOLVED');
  await replayFailure(monitorId, 'uptime.incidents.checks');
  const [incident, ...others] = await call(incidents, 200, { token });
  assert.equal(incident.status, 'RESOLVED');
  assert.equal(others.length, 0);
  assert.equal((await call(alerts, 200, { token })).length, 2);
  console.log('D4 · Broker recuperado e evento reenviado. Um incidente resolvido e dois alertas.');
}

function pendingChecks(monitorId) {
  return Number(
    fixtureSql(
      'core-db',
      { monitor_id: monitorId },
      `
    SELECT count(*) FROM outbox_events
    WHERE "publishedAt" IS NULL AND payload->>'monitorId'=:'monitor_id';
  `,
      true
    )
  );
}

async function replayFailure(monitorId, queue) {
  await eventually(() => pendingChecks(monitorId) === 0);
  // Reproduz o reenvio da mesma execução após a recuperação do incidente.
  fixtureSql(
    'core-db',
    { monitor_id: monitorId },
    `
    UPDATE outbox_events SET "publishedAt"=NULL
    WHERE payload->>'monitorId'=:'monitor_id' AND payload->>'success'='false';
  `
  );
  await eventually(() => pendingChecks(monitorId) === 0);
  await eventually(() => {
    const queues = execFileSync(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        'rabbitmq',
        'su-exec',
        'rabbitmq',
        'rabbitmqctl',
        '-q',
        'list_queues',
        'name',
        'messages',
      ],
      { encoding: 'utf8', timeout: 10_000 }
    );
    return queues.split(/\r?\n/).some((line) => line.trim() === `${queue}\t0`);
  });
}

async function checkAvailability(token, monitorId) {
  const path = `/api/monitors/${monitorId}/availability`;
  const read = () => call(path, 200, { token });
  if (!exerciseOutbox) {
    const empty = await read();
    assert.equal(empty.totalChecks, 0);
    assert.equal(empty.lastCheck, null);
    console.log('D6 · Consulta inicial com zero checagens e última checagem nula.');
    recordCheck(monitorId, false);
    recordCheck(monitorId, true);
  }
  await eventually(async () => (await read()).totalChecks >= 2);
  await replayFailure(monitorId, 'uptime.core.availability');
  const overview = await read();
  assert.equal(overview.totalChecks, 2);
  assert.equal(overview.successfulChecks, 1);
  assert.equal(overview.failedChecks, 1);
  assert.equal(overview.uptimePercent, 50);
  assert.equal(overview.averageResponseTimeMs, 10);
  assert.equal(overview.lastCheck.statusCode, 200);
  console.log('D6 · Projeção após falha, recuperação e reenvio:', JSON.stringify(overview));
}

async function checkProvisioning(token) {
  const path = '/api/monitors/provisioning';
  const begin = (alertChannel) =>
    call(path, 202, {
      method: 'POST',
      token,
      body: { name: 'Monitor SAGA', url: 'https://monitor.example.invalid', alertChannel },
    });
  const accepted = await begin('EMAIL');
  await eventually(
    async () => (await call(`${path}/${accepted.id}`, 200, { token })).state === 'COMPLETED'
  );
  await call(`/api/monitors/${accepted.id}`, 200, { token });
  await call(`/api/monitors/${accepted.id}`, 204, { method: 'DELETE', token });
  console.log('D5 · EMAIL em COMPLETED. O monitor confirmado respondeu 200.');

  const rejected = await begin('WEBHOOK');
  await eventually(async () => {
    const state = await call(`${path}/${rejected.id}`, 200, { token });
    return state.state === 'COMPENSATED' && state.reason === 'CHANNEL_UNAVAILABLE';
  });
  await call(`/api/monitors/${rejected.id}`, 404, { token });
  console.log('D5 · WEBHOOK em COMPENSATED com CHANNEL_UNAVAILABLE.');

  compose('stop', '-t', '3', 'incidents');
  let interrupted;
  try {
    interrupted = await begin('EMAIL');
    fixtureSql(
      'core-db',
      { saga_id: interrupted.id },
      `
      UPDATE monitor_provisionings SET "expiresAt"=CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
      WHERE id=:'saga_id';
    `
    );
    await eventually(async () => {
      const state = await call(`${path}/${interrupted.id}`, 200, { token });
      return state.state === 'COMPENSATING' && state.reason === 'TIMEOUT';
    });
    await call(`/api/monitors/${interrupted.id}`, 404, { token });
    console.log('D5 · Incidentes parado. Reserva em COMPENSATING com TIMEOUT.');
  } finally {
    compose('up', '-d', '--wait', '--wait-timeout', '45', 'incidents');
  }
  await eventually(
    async () => (await call(`${path}/${interrupted.id}`, 200, { token })).state === 'COMPENSATED'
  );
  await call(`/api/monitors/${interrupted.id}`, 404, { token });
  console.log('D5 · Incidentes recuperado. A tentativa terminou em COMPENSATED.');
}

async function adminToken(auth, userId) {
  fixtureSql('core-db', { user_id: userId }, "UPDATE users SET role='ADMIN' WHERE id=:'user_id';");
  return (await call('/api/auth/login', 200, { method: 'POST', body: auth })).token;
}

async function checkIncidentsRecovery(token, monitorId) {
  const incidentId = randomUUID();
  const vars = { incident_id: incidentId, monitor_id: monitorId };
  const history = `/api/admin/incidents?monitorId=${monitorId}`;
  fixtureSql(
    'incidents-db',
    vars,
    `INSERT INTO incidents (id,"monitorId")
    VALUES (:'incident_id', :'monitor_id');
`
  );
  let stopped = false;
  try {
    const before = await call(history, 200, { token });
    const incident = before.find(({ id }) => id === incidentId);
    assert.equal(incident?.monitor?.id, monitorId);
    console.log('D8 · Incidentes disponível e consulta administrativa enriquecida.');

    stopped = true;
    compose('stop', '-t', '3', 'incidents');
    const outage = await gatewayRequest(history, { token });
    const error = await outage.json();
    assert.ok([502, 504].includes(outage.status), `GET ${history}: ${outage.status}`);
    assert.equal(typeof error.error, 'string');
    await call('/api/health', 200);
    await call(`/api/monitors/${monitorId}`, 200, { token });
    console.log(
      `D8 · ${outage.status} · Incidentes indisponível. 200 · Núcleo continua operacional.`
    );

    compose('up', '-d', '--wait', '--wait-timeout', '45', 'incidents');
    stopped = false;
    const after = await call(history, 200, { token });
    assert.deepEqual(
      after.find(({ id }) => id === incidentId),
      incident
    );
    console.log('D8 · Incidentes recuperado. Mesmo registro e mesma projeção após reinício.');
  } finally {
    if (stopped) compose('up', '-d', '--wait', '--wait-timeout', '45', 'incidents');
    fixtureSql('incidents-db', vars, "DELETE FROM incidents WHERE id=:'incident_id';\n");
  }
}

async function gatewayRequest(path, { method = 'GET', body, token } = {}) {
  return fetch(new URL(path, base), {
    method,
    headers: {
      connection: 'close',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    // O cliente precisa aguardar o prazo de 8 s do Gateway para observar um 504.
    signal: AbortSignal.timeout(12_000),
  });
}

async function call(path, status, options) {
  const response = await gatewayRequest(path, options);
  assert.equal(response.status, status, `${options?.method ?? 'GET'} ${path}`);
  return status === 204 ? null : response.json();
}

await call('/gateway/health', 200);
await call('/', 200);
await call('/api', 200);
await call('/api/health', 200);
const swagger = await gatewayRequest('/api/docs/');
assert.equal(swagger.status, 200);
assert.match(swagger.headers.get('content-type'), /^text\/html\b/);
await swagger.body.cancel();
await call('/api/docs/core.json', 200);
await call('/api/docs/incidents.json', 200);
await call('/internal/check-results', 404, { method: 'POST', body: {} });
const email = `smoke-${randomUUID()}@example.test`;
const password = randomUUID();
const auth = { email, password };
await call('/api/auth/register', 201, { method: 'POST', body: { ...auth, name: 'Smoke Compose' } });
const { token, user } = await call('/api/auth/login', 200, { method: 'POST', body: auth });
const created = await call('/api/monitors', 201, {
  method: 'POST',
  token,
  body: { name: 'Cadastro de smoke', url: 'https://monitor.example.invalid', interval_minutes: 59 },
});
assert.equal(created.userId, user.id);
assert.ok((await call('/api/monitors', 200, { token })).some((record) => record.id === created.id));
try {
  await call('/api/admin/incidents', 403, { token });
  if (exerciseOutbox || exerciseAvailability) {
    await call(`/api/monitors/${created.id}`, 200, {
      method: 'PUT',
      token,
      body: { status: 'PAUSED' },
    });
  }
  if (exerciseOutbox || exerciseIncidentsRecovery) {
    const admin = await adminToken(auth, user.id);
    if (exerciseIncidentsRecovery) await checkIncidentsRecovery(admin, created.id);
    if (exerciseOutbox) await checkOutbox(admin, created.id);
  }
  if (exerciseAvailability) await checkAvailability(token, created.id);
  if (exerciseProvisioning) await checkProvisioning(token);
} finally {
  await call(`/api/monitors/${created.id}`, 204, { method: 'DELETE', token });
  await call(`/api/users/${user.id}`, 204, { method: 'DELETE', token });
}
if (exerciseChaos) console.log('D8 · Ensaio de caos concluído com recuperação e compensação.');
console.log('Gateway, contratos, autenticação, persistência e autorização aprovados.');
