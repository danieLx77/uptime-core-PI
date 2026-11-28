import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.GATEWAY_URL || 'http://127.0.0.1:3000';
const exerciseRecovery = process.argv.includes('--incidents-recovery');
if (exerciseRecovery) {
  assert.ok(
    process.env.COMPOSE_PROJECT_NAME,
    'Indique o projeto Compose descartável da demonstração.'
  );
}

function compose(...args) {
  execFileSync('docker', ['compose', ...args], { stdio: 'inherit' });
}

function fixtureSql(service, vars, sql) {
  const args = Object.entries(vars).flatMap(([key, value]) => ['-v', `${key}=${value}`]);
  execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      service,
      'sh',
      '-c',
      'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"',
      'psql',
      ...args,
    ],
    { input: sql, stdio: ['pipe', 'inherit', 'inherit'] }
  );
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
    'exec', '-T', 'core', 'node', '--input-type=module', '-e',
    `import { recordCheck } from './services/core/src/modules/monitoring/index.js';
     await recordCheck(${JSON.stringify(monitorId)}, ${JSON.stringify(result)});`
  );
}

async function checkOutbox(token, monitorId) {
  const incidents = `/api/admin/incidents?monitorId=${monitorId}`;
  const alerts = `/api/admin/alerts?monitorId=${monitorId}`;
  compose('stop', '-t', '5', 'rabbitmq');
  try {
    recordCheck(monitorId, false);
    const executions = await call(`/api/admin/check-executions?monitorId=${monitorId}`, 200, { token });
    assert.equal(executions.length, 1);
    assert.deepEqual(await call(incidents, 200, { token }), []);
  } finally {
    compose('up', '-d', '--wait', '--wait-timeout', '75', 'rabbitmq');
  }
  await eventually(async () => (await call(incidents, 200, { token }))[0]?.status === 'OPEN');
  recordCheck(monitorId, true);
  await eventually(async () => (await call(incidents, 200, { token }))[0]?.status === 'RESOLVED');
  // Reproduz o reenvio da mesma execução após a recuperação do incidente.
  fixtureSql('core-db', { monitor_id: monitorId }, `
    UPDATE outbox_events SET "publishedAt"=NULL
    WHERE payload->>'monitorId'=:'monitor_id' AND payload->>'success'='false';
  `);
  await eventually(async () => {
    const count = execFileSync('docker', [
      'compose', 'exec', '-T', 'core-db', 'sh', '-c',
      'psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c \'SELECT count(*) FROM outbox_events WHERE "publishedAt" IS NULL\'',
    ], { encoding: 'utf8' });
    return Number(count.trim()) === 0;
  });
  assert.equal((await call(incidents, 200, { token })).length, 1);
  assert.equal((await call(alerts, 200, { token })).length, 2);
  console.log('RabbitMQ recuperado. A Outbox entregou a checagem e o recibo barrou a duplicata.');
}

async function checkProvisioning(token) {
  const path = '/api/monitors/provisioning';
  const begin = (alertChannel) => call(path, 202, {
    method: 'POST', token,
    body: { name: 'Monitor SAGA', url: 'https://monitor.example.invalid', alertChannel },
  });
  const accepted = await begin('EMAIL');
  await eventually(async () => (await call(`${path}/${accepted.id}`, 200, { token })).state === 'COMPLETED');
  await call(`/api/monitors/${accepted.id}`, 200, { token });
  await call(`/api/monitors/${accepted.id}`, 204, { method: 'DELETE', token });

  compose('stop', '-t', '3', 'incidents');
  let interrupted;
  try {
    interrupted = await begin('EMAIL');
    fixtureSql('core-db', { saga_id: interrupted.id }, `
      UPDATE monitor_provisionings SET "expiresAt"=CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
      WHERE id=:'saga_id';
    `);
    await eventually(async () => {
      const state = await call(`${path}/${interrupted.id}`, 200, { token });
      return state.state === 'COMPENSATING' && state.reason === 'TIMEOUT';
    });
    await call(`/api/monitors/${interrupted.id}`, 404, { token });
  } finally {
    compose('up', '-d', '--wait', '--wait-timeout', '45', 'incidents');
  }
  await eventually(async () => (await call(`${path}/${interrupted.id}`, 200, { token })).state === 'COMPENSATED');
  await call(`/api/monitors/${interrupted.id}`, 404, { token });
  console.log('SAGA completou o provisionamento normal e compensou com Incidentes indisponível.');
}

async function checkIncidentsRecovery(auth, monitorId, userId) {
  const incidentId = randomUUID();
  fixtureSql(
    'core-db',
    { user_id: userId },
    "UPDATE users SET role='ADMIN' WHERE id=:'user_id';\n"
  );
  const { token } = await call('/api/auth/login', 200, { method: 'POST', body: auth });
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
    console.log('200 · Incidentes disponível e consulta administrativa enriquecida.');

    stopped = true;
    compose('stop', '-t', '3', 'incidents');
    const outage = await gatewayRequest(history, { token });
    const error = await outage.json();
    assert.ok([502, 504].includes(outage.status), `GET ${history}: ${outage.status}`);
    assert.equal(typeof error.error, 'string');
    await call('/api/health', 200);
    await call(`/api/monitors/${monitorId}`, 200, { token });
    console.log(`${outage.status} · Incidentes indisponível. 200 · Núcleo continua operacional.`);

    compose('up', '-d', '--wait', '--wait-timeout', '45', 'incidents');
    stopped = false;
    const after = await call(history, 200, { token });
    assert.deepEqual(
      after.find(({ id }) => id === incidentId),
      incident
    );
    console.log('200 · Incidentes recuperado. Mesmo registro e mesma projeção após reinício.');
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

await call('/api/health', 200);
await call('/api/docs/core.json', 200);
await call('/api/docs/incidents.json', 200);
await call('/internal/check-results', 404, { method: 'POST', body: {} });
const email = `smoke-${randomUUID()}@example.test`;
const password = randomUUID();
const auth = { email, password };
await call('/api/auth/register', 201, { method: 'POST', body: { ...auth, name: 'Smoke D3' } });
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
  if (exerciseRecovery) {
    await call(`/api/monitors/${created.id}`, 200, {
      method: 'PUT',
      token,
      body: { status: 'PAUSED' },
    });
    await checkIncidentsRecovery(auth, created.id, user.id);
    const admin = await call('/api/auth/login', 200, { method: 'POST', body: auth });
    await checkOutbox(admin.token, created.id);
    await eventually(async () => {
      const overview = await call(`/api/monitors/${created.id}/availability`, 200, { token });
      if (overview.totalChecks < 2) return false;
      assert.equal(overview.totalChecks, 2);
      assert.equal(overview.uptimePercent, 50);
      assert.equal(overview.averageResponseTimeMs, 10);
      assert.equal(overview.lastCheck.statusCode, 200);
      return true;
    });
    console.log('CQRS projetou as duas checagens sem duplicar o contador.');
    await checkProvisioning(admin.token);
  }
} finally {
  await call(`/api/monitors/${created.id}`, 204, { method: 'DELETE', token });
  await call(`/api/users/${user.id}`, 204, { method: 'DELETE', token });
}
console.log('Gateway, contratos, autenticação, persistência e autorização aprovados.');
