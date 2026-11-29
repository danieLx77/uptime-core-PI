import express from 'express';
import { requestTrace } from '@uptime/observability';
import spec from '../openapi/openapi.json' with { type: 'json' };
import { default as authenticate } from './auth.js';
import { default as requireAdmin } from './isAdmin.js';
import { adminRoutes as incidentRoutes } from './modules/incidents/index.js';
import { adminRoutes as notificationRoutes } from './modules/notifications/index.js';
import { applyCheckResult, validCheckResult } from './checkResults.js';
import { requireService } from './serviceAuth.js';

const app = express();
app.disable('x-powered-by');
app.use(requestTrace('incidents'));
app.use(express.json());
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/openapi.json', (_req, res) => res.json(spec));
app.use('/api/admin', authenticate, requireAdmin, incidentRoutes, notificationRoutes);

app.post('/internal/check-results', requireService, async (req, res) => {
  if (!validCheckResult(req.body)) {
    return res.status(400).json({ error: 'Resultado de monitoramento inválido.' });
  }
  return res.json(await applyCheckResult(req.body));
});

app.use((_req, res) => res.status(404).json({ status: 'fail', message: 'Rota não encontrada.' }));
app.use((error, _req, res, _next) => {
  const status = error.status === 400 || error.status === 413 ? error.status : 500;
  if (status === 500) console.error('Falha no serviço de incidentes:', error.code ?? error.name);
  res
    .status(status)
    .json({ error: status === 500 ? 'Erro interno do servidor.' : 'Corpo JSON inválido.' });
});

export default app;
