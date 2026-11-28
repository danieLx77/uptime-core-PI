import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../support/gateway.js';
import { core } from '../support/database.js';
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

const read = (status = 200, auth = token) =>
  request(app)
    .get(`/api/monitors/${monitor.id}/availability`)
    .set('Authorization', auth)
    .expect(status);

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
