import { consume, provisioningId, relayOutbox, runMessaging } from '@uptime/messaging';
import {
  advanceProvisioning,
  expireProvisionings,
  projectAvailability,
  publishNextCheck,
  recordCheck,
  replayAvailability,
  scheduler,
} from './modules/monitoring/index.js';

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

export function startCoreMessaging() {
  runMessaging(process.env.AMQP_URL, (channel, signal) =>
    relayOutbox(channel, signal, publishNextCheck)
  );
  runMessaging(process.env.AMQP_URL, (channel, signal) =>
    consume(
      channel,
      'uptime.core.provisioning',
      {
        'alert.configured.v1': (_id, body) =>
          advanceProvisioning(provisioningId(body), 'CONFIGURED'),
        'alert.rejected.v1': (_id, body) => advanceProvisioning(provisioningId(body), 'REJECTED'),
        'alert.cancelled.v1': (_id, body) => advanceProvisioning(provisioningId(body), 'CANCELLED'),
      },
      signal
    )
  );
  runMessaging(process.env.AMQP_URL, async (channel, signal) => {
    await replayAvailability(signal);
    if (signal.aborted) return;
    await consume(
      channel,
      'uptime.core.availability',
      {
        'check.recorded.v1': projectAvailability,
      },
      signal
    );
  });
}

export async function sweepProvisionings() {
  try {
    await expireProvisionings();
  } catch (error) {
    console.error('Falha ao expirar provisionamentos:', error.code ?? error.name);
  } finally {
    setTimeout(sweepProvisionings, 1000).unref();
  }
}
