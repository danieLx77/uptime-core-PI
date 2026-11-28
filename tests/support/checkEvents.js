import { applyCheckResult } from '../../services/incidents/src/checkResults.js';
import { core } from './database.js';

export async function deliverChecksFor(monitorId) {
  const events = await core.outboxEvent.findMany({
    where: {
      type: 'check.recorded.v1',
      publishedAt: null,
      payload: { path: ['monitorId'], equals: monitorId },
    },
    orderBy: { sequence: 'asc' },
  });
  const transitions = [];
  for (const event of events) {
    transitions.push(await applyCheckResult(event.payload));
    await core.outboxEvent.update({
      where: { id: event.id },
      data: { publishedAt: new Date() },
    });
  }
  return transitions;
}
