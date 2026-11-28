import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../support/gateway.js';
import { core, operational } from '../support/database.js';
import { advanceProvisioning, expireProvisionings } from '../../services/core/src/modules/monitoring/index.js';
import { applyAlertCommand } from '../../services/incidents/src/modules/notifications/index.js';
import { applyCheckResult } from '../../services/incidents/src/checkResults.js';

const path = '/api/monitors/provisioning';
let token;
let other;

beforeAll(async () => {
  const users = await Promise.all(['owner', 'other'].map((name) => core.user.create({
    data: { name, email: `${name}-${randomUUID()}@example.test`, password_hash: 'fixture' },
  })));
  [token, other] = users.map((user) =>
    `Bearer ${jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET)}`
  );
});

afterAll(() => Promise.all([core.$disconnect(), operational.$disconnect()]));

async function begin(alertChannel) {
  const { body, headers } = await request(app).post(path).set('Authorization', token)
    .send({ name: 'Monitor com política', url: 'https://example.com/health', alertChannel })
    .expect(202);
  expect(headers.location).toBe(`${path}/${body.id}`);
  expect(body).toMatchObject({ state: 'PENDING', monitorId: null });
  expect(await core.monitorReservation.count({ where: { provisioningId: body.id } })).toBe(1);
  expect(await core.monitor.count({ where: { id: body.id } })).toBe(0);
  return body;
}

async function status(id) {
  const { body } = await request(app).get(`${path}/${id}`).set('Authorization', token).expect(200);
  return body;
}

test('promove a reserva ao receber a confirmação e aplica a política sem alertas', async () => {
  const { id } = await begin('NONE');
  await request(app).get(`${path}/${id}`).set('Authorization', other).expect(404);
  await applyAlertCommand(id, 'NONE');
  await applyAlertCommand(id, 'NONE');
  await advanceProvisioning(id, 'CONFIGURED');
  await advanceProvisioning(id, 'CONFIGURED');
  expect(await status(id)).toMatchObject({ state: 'COMPLETED', monitorId: id, reason: null });
  expect(await core.monitor.findUnique({ where: { id } })).toMatchObject({ status: 'ACTIVE' });
  expect(await core.monitorReservation.count({ where: { provisioningId: id } })).toBe(0);
  const { incidentId } = await applyCheckResult({
    executionId: randomUUID(), checkedAt: new Date().toISOString(), monitorId: id,
    success: false, statusCode: 503, errorLog: 'HTTP Error 503',
    monitor: { name: 'Teste', url: 'https://example.com', ownerName: 'Operador' },
  });
  expect(incidentId).toBeTruthy();
  expect(await operational.alert.count({ where: { monitorId: id } })).toBe(0);
});

test('força a rejeição no participante e desfaz a reserva', async () => {
  const { id } = await begin('WEBHOOK');
  await applyAlertCommand(id, 'WEBHOOK');
  expect(await operational.alertEnrollment.findUnique({ where: { monitorId: id } }))
    .toMatchObject({ state: 'REJECTED' });
  await advanceProvisioning(id, 'REJECTED');
  expect(await status(id)).toMatchObject({ state: 'COMPENSATING', reason: 'CHANNEL_UNAVAILABLE' });
  expect(await core.monitorReservation.count({ where: { provisioningId: id } })).toBe(0);
  await applyAlertCommand(id, null);
  await advanceProvisioning(id, 'CANCELLED');
  expect(await status(id)).toMatchObject({ state: 'COMPENSATED', monitorId: null });
  expect(await core.monitor.count({ where: { id } })).toBe(0);
});

test('compensa após o prazo mesmo quando a confirmação se atrasou e o remoto já havia gravado', async () => {
  const { id, expiresAt } = await begin('EMAIL');
  await applyAlertCommand(id, 'EMAIL');
  await expireProvisionings(new Date(expiresAt));
  await advanceProvisioning(id, 'CONFIGURED');
  expect(await status(id)).toMatchObject({ state: 'COMPENSATING', reason: 'TIMEOUT' });
  expect(await core.monitorReservation.count({ where: { provisioningId: id } })).toBe(0);
  await applyAlertCommand(id, null);
  await applyAlertCommand(id, 'EMAIL');
  await advanceProvisioning(id, 'CANCELLED');
  expect(await status(id)).toMatchObject({ state: 'COMPENSATED', reason: 'TIMEOUT' });
  expect(await operational.alertEnrollment.findUnique({ where: { monitorId: id } }))
    .toMatchObject({ state: 'CANCELLED', channel: null });
  expect(await core.monitor.count({ where: { id } })).toBe(0);
});
