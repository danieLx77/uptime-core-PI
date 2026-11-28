import { Router } from 'express';
import { InvalidEvent } from '@uptime/messaging';
import {
  applyAvailability,
  availabilityReplayBatch,
  availabilityReplayEnd,
  findAvailability,
} from './persistence.js';

export function projectAvailability(id, event) {
  if (
    !event ||
    event.executionId !== id ||
    typeof event.monitorId !== 'string' ||
    event.monitorId.length < 1 ||
    event.monitorId.length > 80 ||
    typeof event.checkedAt !== 'string' ||
    !Number.isFinite(Date.parse(event.checkedAt)) ||
    typeof event.success !== 'boolean' ||
    !Number.isInteger(event.responseTimeMs) ||
    event.responseTimeMs < 0 ||
    event.responseTimeMs > 2_147_483_647 ||
    (event.statusCode !== null &&
      (!Number.isInteger(event.statusCode) || event.statusCode < 100 || event.statusCode > 599))
  ) {
    throw new InvalidEvent('Evento de disponibilidade inválido.');
  }
  return applyAvailability(event);
}

export async function replayAvailability(signal) {
  const end = await availabilityReplayEnd();
  let after = 0n;
  while (!signal.aborted && after < end) {
    const batch = await availabilityReplayBatch(after, end);
    if (!batch.length) return;
    for (const { id, payload, sequence } of batch) {
      if (signal.aborted) return;
      try {
        await projectAvailability(id, payload);
      } catch (error) {
        if (!(error instanceof InvalidEvent)) throw error;
        console.error('Evento histórico inválido na projeção:', id);
      }
      after = sequence;
    }
  }
}

const routes = Router();

function round(value) {
  return Number(value.toFixed(2));
}

routes.get('/:id/availability', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Token inválido.' });
  const monitor = await findAvailability(req.params.id, req.userId, req.userRole === 'ADMIN');
  if (!monitor) return res.status(404).json({ error: 'Monitor não encontrado.' });
  const row = monitor.availability;
  const { totalChecks, successfulChecks } = row ?? { totalChecks: 0, successfulChecks: 0 };
  return res.json({
    monitorId: monitor.id,
    totalChecks,
    successfulChecks,
    failedChecks: totalChecks - successfulChecks,
    uptimePercent: row ? round((successfulChecks / totalChecks) * 100) : null,
    averageResponseTimeMs: row ? round(Number(row.responseTimeSumMs) / totalChecks) : null,
    lastCheck: row
      ? {
          executionId: row.lastExecutionId,
          checkedAt: row.lastCheckedAt,
          success: row.lastSuccess,
          statusCode: row.lastStatusCode,
          responseTimeMs: row.lastResponseTimeMs,
        }
      : null,
  });
});

export default routes;
