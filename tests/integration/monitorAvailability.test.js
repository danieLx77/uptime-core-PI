import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import coreSpec from '../../services/core/openapi/openapi.json' with { type: 'json' };
import app from '../support/gateway.js';
import { core } from '../support/database.js';
import { assertJsonResponse } from '../support/openapi.js';
import {
  projectAvailability,
  recordCheck,
  replayAvailability,
} from '../../services/core/src/modules/monitoring/index.js';

let user;
let monitor;
let token;

beforeEach(async () => {
  user = await core.user.create({
    data: { name: 'Operador', email: `d6-${randomUUID()}@example.test`, password_hash: 'fixture' },
  });
  monitor = await core.monitor.create({
    data: { userId: user.id, name: 'Alvo D6', url: 'https://example.test' },
  });
  token = `Bearer ${jwt.sign({ id: user.id, role: 'USER' }, process.env.JWT_SECRET)}`;
});

afterEach(() => core.user.delete({ where: { id: user.id } }));
afterAll(() => core.$disconnect());

const contractPath = '/api/monitors/{id}/availability';

async function read(status = 200, auth = token) {
  const query = request(app).get(`/api/monitors/${monitor.id}/availability`);
  if (auth) query.set('Authorization', auth);
  const response = await query.expect(status);
  assertJsonResponse(coreSpec, contractPath, 'get', response);
  return response;
}

test('exige JWT e permite leitura por um administrador de outro cadastro', async () => {
  await read(401, null);
  const admin = await core.user.create({
    data: {
      name: 'Administrador',
      email: `d6-admin-${randomUUID()}@example.test`,
      password_hash: 'fixture',
      role: 'ADMIN',
    },
  });
  try {
    const adminToken = `Bearer ${jwt.sign({ id: admin.id, role: admin.role }, process.env.JWT_SECRET)}`;
    const { body } = await read(200, adminToken);
    expect(body).toMatchObject({
      monitorId: monitor.id,
      totalChecks: 0,
      averageResponseTimeMs: null,
      lastCheck: null,
    });
  } finally {
    await core.user.delete({ where: { id: admin.id } });
  }
});

test('materializa contadores e preserva a última checagem com eventos duplicados e fora de ordem', async () => {
  const newer = {
    executionId: randomUUID(),
    monitorId: monitor.id,
    checkedAt: '2026-11-28T00:00:02.000Z',
    success: true,
    responseTimeMs: 20,
    statusCode: 200,
  };
  const older = {
    ...newer,
    executionId: randomUUID(),
    checkedAt: '2026-11-28T00:00:01.000Z',
    success: false,
    responseTimeMs: 60,
    statusCode: null,
  };
  expect((await read()).body).toMatchObject({
    totalChecks: 0,
    uptimePercent: null,
    lastCheck: null,
  });
  await projectAvailability(newer.executionId, newer);
  await Promise.all([
    projectAvailability(older.executionId, older),
    projectAvailability(older.executionId, older),
  ]);
  expect((await read()).body).toEqual({
    monitorId: monitor.id,
    totalChecks: 2,
    successfulChecks: 1,
    failedChecks: 1,
    uptimePercent: 50,
    averageResponseTimeMs: 40,
    lastCheck: {
      executionId: newer.executionId,
      checkedAt: newer.checkedAt,
      success: true,
      responseTimeMs: 20,
      statusCode: 200,
    },
  });
  const stranger = `Bearer ${jwt.sign({ id: randomUUID(), role: 'USER' }, process.env.JWT_SECRET)}`;
  await read(404, stranger);
  await core.monitor.delete({ where: { id: monitor.id } });
  await projectAvailability(newer.executionId, newer);
  await read(404);
  expect(await core.projectedCheck.count({ where: { monitorId: monitor.id } })).toBe(0);
});

test('reprocessa o histórico do D4 e converge ao repetir o replay', async () => {
  await recordCheck(monitor.id, {
    success: false,
    statusCode: 503,
    errorLog: 'HTTP Error 503',
    responseTimeMs: 25,
  });
  await core.outboxEvent.updateMany({
    where: { payload: { path: ['monitorId'], equals: monitor.id } },
    data: { publishedAt: new Date() },
  });
  await replayAvailability(new AbortController().signal);
  await replayAvailability(new AbortController().signal);
  expect((await read()).body).toMatchObject({
    totalChecks: 1,
    failedChecks: 1,
    uptimePercent: 0,
    averageResponseTimeMs: 25,
    lastCheck: { statusCode: 503 },
  });
});
