import {
  consume,
  InvalidEvent,
  provisioningId,
  relayOutbox,
  runMessaging,
} from '@uptime/messaging';
import { applyOnce, incidentService } from './modules/incidents/index.js';
import {
  alertService,
  applyAlertCommand,
  publishNextAlertEvent,
} from './modules/notifications/index.js';

function validId(id) {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 80;
}

export function validCheckResult(result) {
  if (!result) return false;
  const { executionId, checkedAt, monitorId, success, statusCode, errorLog, monitor } = result;
  return (
    validId(executionId) &&
    validId(monitorId) &&
    typeof checkedAt === 'string' &&
    Number.isFinite(Date.parse(checkedAt)) &&
    typeof success === 'boolean' &&
    (statusCode === null ||
      (Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599)) &&
    (errorLog === null || typeof errorLog === 'string') &&
    Boolean(monitor) &&
    ['name', 'url', 'ownerName'].every((field) => typeof monitor[field] === 'string')
  );
}

export function applyCheckResult(result) {
  return applyOnce(result.executionId, async (tx) => {
    const { monitorId, success, errorLog, monitor } = result;
    const { stateChanged, incident } = await incidentService.handleStatus(tx, result);
    if (stateChanged) {
      await alertService.sendMockEmail(
        tx,
        monitorId,
        incident.id,
        success ? 'RECUPERACAO' : 'FALHA',
        success ? null : errorLog,
        monitor
      );
    }
    return { stateChanged, incidentId: incident?.id ?? null };
  });
}

export function startIncidentsMessaging() {
  runMessaging(process.env.AMQP_URL, (channel, signal) =>
    consume(
      channel,
      'uptime.incidents.checks',
      {
        'check.recorded.v1': async (id, payload) => {
          if (!validCheckResult(payload) || id !== payload.executionId) {
            throw new InvalidEvent('Resultado de monitoramento inválido.');
          }
          await applyCheckResult(payload);
        },
      },
      signal
    )
  );
  runMessaging(process.env.AMQP_URL, (channel, signal) =>
    consume(
      channel,
      'uptime.incidents.provisioning',
      {
        'alert.configure.v1': (_id, body) => {
          const id = provisioningId(body);
          if (!['EMAIL', 'NONE', 'WEBHOOK'].includes(body.channel)) {
            throw new InvalidEvent('Canal de alerta inválido.');
          }
          return applyAlertCommand(id, body.channel);
        },
        'alert.cancel.v1': (_id, body) => applyAlertCommand(provisioningId(body), null),
      },
      signal
    )
  );
  runMessaging(process.env.AMQP_URL, (channel, signal) =>
    relayOutbox(channel, signal, publishNextAlertEvent)
  );
}
