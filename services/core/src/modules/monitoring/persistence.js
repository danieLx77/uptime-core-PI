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

export default Object.freeze({
  monitor: prisma.monitor,
  checkExecution: prisma.checkExecution,
});
