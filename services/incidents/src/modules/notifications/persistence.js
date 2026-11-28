import prisma from '../../config/database.js';
import { dispatchNext } from '@uptime/messaging';

export const publishNextAlertEvent = (send) => dispatchNext(prisma, send);

export function applyAlertCommand(monitorId, channel) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(309, hashtext(${monitorId}))`;
    const existing = await tx.alertEnrollment.findUnique({ where: { monitorId } });
    const cancelling = channel === null;
    if (existing && (!cancelling || existing.state === 'CANCELLED')) return;

    const supported = channel === 'EMAIL' || channel === 'NONE';
    const state = cancelling ? 'CANCELLED' : supported ? 'ACTIVE' : 'REJECTED';
    const type = cancelling
      ? 'alert.cancelled.v1'
      : supported
        ? 'alert.configured.v1'
        : 'alert.rejected.v1';
    await tx.alertEnrollment.upsert({
      where: { monitorId },
      create: { monitorId, state, channel },
      update: { state, channel },
    });
    await tx.outboxEvent.create({ data: { type, payload: { provisioningId: monitorId } } });
  });
}

export default Object.freeze({
  alert: prisma.alert,
});
