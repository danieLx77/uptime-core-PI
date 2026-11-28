import { randomUUID } from 'node:crypto';
import prisma from '../../config/database.js';

export async function openIfAbsent(tx, monitorId, errorLog, checkedAt) {
  const [incident] = await tx.$queryRaw`
    INSERT INTO "incidents" ("id", "monitorId", "errorLog", "startedAt")
    VALUES (${randomUUID()}, ${monitorId}, ${errorLog ?? null}, ${checkedAt})
    ON CONFLICT ("monitorId") WHERE "status" = 'OPEN' DO NOTHING
    RETURNING "id", "monitorId", "status"::text AS "status", "errorLog", "startedAt", "resolvedAt"
  `;
  return incident;
}

export function applyOnce(executionId, apply) {
  return prisma.$transaction(async (tx) => {
    const receipt = await tx.processedCheck.createMany({
      data: { executionId, stateChanged: false },
      skipDuplicates: true,
    });
    if (!receipt.count) {
      const { incidentId, stateChanged } = await tx.processedCheck.findUniqueOrThrow({
        where: { executionId },
      });
      return { incidentId, stateChanged };
    }
    const result = await apply(tx);
    await tx.processedCheck.update({ where: { executionId }, data: result });
    return result;
  });
}

export default Object.freeze({
  incident: prisma.incident,
});
