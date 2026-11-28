import prisma from '../../config/database.js';
import { dispatchNext } from '@uptime/messaging';

export function recordCheck(monitorId, result) {
  return prisma.$transaction(async (tx) => {
    // Serializa as gravações por monitor antes de atribuir a sequência da Outbox.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(108, hashtext(${monitorId}))`;
    const monitor = await tx.monitor.findUnique({
      where: { id: monitorId },
      select: { name: true, url: true, userId: true, user: { select: { name: true } } },
    });
    if (!monitor) return;
    const execution = await tx.checkExecution.create({
      data: {
        monitorId,
        status_code: result.statusCode,
        response_time_ms: result.responseTimeMs,
        timestamp: new Date(),
      },
    });
    await tx.outboxEvent.create({
      data: {
        id: execution.id,
        type: 'check.recorded.v1',
        payload: {
          executionId: execution.id,
          checkedAt: execution.timestamp.toISOString(),
          monitorId,
          userId: monitor.userId,
          success: result.success,
          statusCode: result.statusCode,
          responseTimeMs: result.responseTimeMs,
          errorLog: result.errorLog,
          monitor: { name: monitor.name, url: monitor.url, ownerName: monitor.user.name },
        },
      },
    });
  });
}

export const publishNextCheck = (send) => dispatchNext(prisma, send);

async function lockOwner(tx, ownerId) {
  const [owner] = await tx.$queryRaw`SELECT id FROM users WHERE id = ${ownerId} FOR KEY SHARE`;
  return owner;
}

export function beginProvisioning({ ownerId, reservation, alertChannel, expiresAt }) {
  return prisma.$transaction(async (tx) => {
    if (!(await lockOwner(tx, ownerId))) return null;
    const saga = await tx.monitorProvisioning.create({
      data: { ownerId, expiresAt, reservation: { create: reservation } },
    });
    await tx.outboxEvent.create({
      data: {
        type: 'alert.configure.v1',
        payload: { provisioningId: saga.id, channel: alertChannel },
      },
    });
    return saga;
  });
}

export function findProvisioning(id, ownerId) {
  return prisma.monitorProvisioning.findFirst({ where: { id, ownerId } });
}

async function compensateProvisioning(tx, id, reason) {
  await tx.monitorReservation.delete({ where: { provisioningId: id } });
  await tx.monitorProvisioning.update({
    where: { id },
    data: { state: 'COMPENSATING', reason },
  });
  await tx.outboxEvent.create({
    data: { type: 'alert.cancel.v1', payload: { provisioningId: id } },
  });
}

export function advanceProvisioning(id, outcome, now) {
  return prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw`
      SELECT id FROM monitor_provisionings WHERE id = ${id} FOR UPDATE
    `;
    if (!locked) return;
    const saga = await tx.monitorProvisioning.findUniqueOrThrow({
      where: { id },
      include: { reservation: true },
    });
    if (outcome === 'CANCELLED' && saga.state === 'COMPENSATING') {
      await tx.monitorProvisioning.update({ where: { id }, data: { state: 'COMPENSATED' } });
      return;
    }
    if (saga.state !== 'PENDING' || outcome === 'CANCELLED') return;
    if (saga.expiresAt <= (now ?? new Date())) return compensateProvisioning(tx, id, 'TIMEOUT');
    if (outcome === 'EXPIRED') return;
    if (outcome === 'REJECTED') return compensateProvisioning(tx, id, 'CHANNEL_UNAVAILABLE');
    if (!(await lockOwner(tx, saga.ownerId))) {
      return compensateProvisioning(tx, id, 'OWNER_REMOVED');
    }
    const { name, url, intervalMinutes } = saga.reservation;
    await tx.monitor.create({
      data: { id, name, url, interval_minutes: intervalMinutes, userId: saga.ownerId },
    });
    await tx.monitorReservation.delete({ where: { provisioningId: id } });
    await tx.monitorProvisioning.update({ where: { id }, data: { state: 'COMPLETED' } });
  });
}

export async function expireProvisionings(now = new Date()) {
  const due = await prisma.monitorProvisioning.findMany({
    where: { state: 'PENDING', expiresAt: { lte: now } },
    orderBy: { expiresAt: 'asc' },
    select: { id: true },
    take: 50,
  });
  for (const { id } of due) await advanceProvisioning(id, 'EXPIRED', now);
}

export default Object.freeze({
  monitor: prisma.monitor,
  checkExecution: prisma.checkExecution,
});
