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

export function applyAvailability({
  executionId,
  monitorId,
  checkedAt,
  success,
  statusCode,
  responseTimeMs,
}) {
  return prisma.$transaction(async (tx) => {
    const [monitor] =
      await tx.$queryRaw`SELECT id FROM monitors WHERE id = ${monitorId} FOR KEY SHARE`;
    if (!monitor) return;
    const receipt = await tx.projectedCheck.createMany({
      data: { executionId, monitorId },
      skipDuplicates: true,
    });
    if (!receipt.count) return;
    const successful = Number(success);
    const latency = BigInt(responseTimeMs);
    const last = {
      lastExecutionId: executionId,
      lastCheckedAt: new Date(checkedAt),
      lastSuccess: success,
      lastStatusCode: statusCode,
      lastResponseTimeMs: responseTimeMs,
    };
    await tx.monitorAvailability.upsert({
      where: { monitorId },
      create: {
        monitorId,
        totalChecks: 1,
        successfulChecks: successful,
        responseTimeSumMs: latency,
        ...last,
      },
      update: {
        totalChecks: { increment: 1 },
        successfulChecks: { increment: successful },
        responseTimeSumMs: { increment: latency },
      },
    });
    await tx.monitorAvailability.updateMany({
      where: {
        monitorId,
        OR: [
          { lastCheckedAt: { lt: last.lastCheckedAt } },
          { lastCheckedAt: last.lastCheckedAt, lastExecutionId: { lt: executionId } },
        ],
      },
      data: last,
    });
  });
}

export async function availabilityReplayEnd() {
  const { _max } = await prisma.outboxEvent.aggregate({
    where: { type: 'check.recorded.v1' },
    _max: { sequence: true },
  });
  return _max.sequence ?? 0n;
}

export function availabilityReplayBatch(after, end) {
  return prisma.$queryRaw`
    SELECT event.id, event.sequence, event.payload
    FROM outbox_events AS event
    JOIN monitors AS monitor ON monitor.id = event.payload->>'monitorId'
    WHERE event.type = 'check.recorded.v1'
      AND event.sequence > ${after} AND event.sequence <= ${end}
      AND NOT EXISTS (SELECT 1 FROM projected_checks AS receipt WHERE receipt."executionId" = event.id)
    ORDER BY event.sequence
    LIMIT 100
  `;
}

export function findAvailability(monitorId, userId, isAdmin) {
  return prisma.monitor.findFirst({
    where: { id: monitorId, ...(isAdmin ? {} : { userId }) },
    select: { id: true, availability: true },
  });
}

export default Object.freeze({
  monitor: prisma.monitor,
  checkExecution: prisma.checkExecution,
});
