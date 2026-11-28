import { relayOutbox, runMessaging } from '@uptime/messaging';
import { publishNextCheck, recordCheck, scheduler } from './modules/monitoring/index.js';

export async function processCheckResult(monitorId, result) {
  try {
    await recordCheck(monitorId, result);
  } catch (error) {
    console.error(`Erro ao processar o resultado do monitor ${monitorId}:`, error.message);
  }
}

export function startMonitoring() {
  scheduler.start(processCheckResult);
}

export function startCheckRelay() {
  return runMessaging(process.env.AMQP_URL, (channel, signal) =>
    relayOutbox(channel, signal, publishNextCheck)
  );
}
