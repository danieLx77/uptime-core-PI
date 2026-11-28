import { Router } from 'express';
import { DestinationBlocked, parseMonitorUrl } from './destinationPolicy.js';
import { beginProvisioning, findProvisioning } from './persistence.js';

const routes = Router();
const timeoutMs = 30_000;

function statusResponse({ id, state, expiresAt, reason }) {
  return { id, state, expiresAt, reason, monitorId: state === 'COMPLETED' ? id : null };
}

routes.use('/provisioning', (req, res, next) => {
  if (typeof req.userId !== 'string' || !req.userId) {
    return res.status(401).json({ error: 'Token inválido.' });
  }
  return next();
});

routes.post('/provisioning', async (req, res) => {
  const { name, url, interval_minutes = 5, alertChannel } = req.body ?? {};
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 120 ||
    typeof url !== 'string' ||
    url.length > 2048 ||
    !Number.isInteger(interval_minutes) ||
    interval_minutes < 1 ||
    interval_minutes > 60 ||
    !['EMAIL', 'NONE', 'WEBHOOK'].includes(alertChannel)
  ) {
    return res.status(400).json({ error: 'Dados de provisionamento inválidos.' });
  }
  try {
    parseMonitorUrl(url);
  } catch (error) {
    return res.status(400).json({
      error: error instanceof DestinationBlocked ? error.message : 'Formato de URL inválido.',
    });
  }
  const saga = await beginProvisioning({
    ownerId: req.userId,
    reservation: { name: name.trim(), url, intervalMinutes: interval_minutes },
    alertChannel,
    expiresAt: new Date(Date.now() + timeoutMs),
  });
  if (!saga) return res.status(404).json({ error: 'Usuário não encontrado.' });
  return res
    .location(`/api/monitors/provisioning/${saga.id}`)
    .status(202)
    .json(statusResponse(saga));
});

routes.get('/provisioning/:id', async (req, res) => {
  const saga = await findProvisioning(req.params.id, req.userId);
  if (!saga) return res.status(404).json({ error: 'Provisionamento não encontrado.' });
  return res.json(statusResponse(saga));
});

export default routes;
