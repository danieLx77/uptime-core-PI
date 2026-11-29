import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { CircuitBreaker, requestTrace, startClientSpan } from '@uptime/observability';

const hopHeaders = new Set([
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-service-token',
]);

function forwardHeaders(headers) {
  const connection = new Set(
    String(headers.connection ?? '')
      .toLowerCase()
      .split(/\s*,\s*/)
  );
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !hopHeaders.has(name) && !connection.has(name))
  );
}

function baseOrigin(value) {
  const origin = new URL(value);
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    throw new Error('Configure uma origem HTTP interna válida para o gateway.');
  }
  return origin;
}

function proxy(origin, timeout, pathOverride, breaker, dependency) {
  const request = origin.protocol === 'https:' ? requestHttps : requestHttp;
  return (req, res) => {
    if (!breaker.allowRequest()) {
      res.setHeader('retry-after', breaker.retryAfterSeconds());
      return res.status(503).json({ error: 'Serviço temporariamente indisponível.' });
    }
    const span = startClientSpan('gateway', `${req.method} ${dependency}`);
    const headers = forwardHeaders(req.headers);
    headers.host = origin.host;
    Object.assign(headers, span.headers);
    const deadline = AbortSignal.timeout(timeout);
    const upstream = request(
      {
        protocol: origin.protocol,
        hostname: origin.hostname,
        port: origin.port,
        path: pathOverride ?? req.originalUrl,
        method: req.method,
        headers,
        signal: deadline,
      },
      (response) => {
        // Um 503 do serviço pode representar falha em outra dependência; o Gateway não deve
        // abrir o circuito para um serviço que respondeu. Falhas de transporte viram 502/504.
        const transportFailure = [502, 504].includes(response.statusCode);
        if (transportFailure) breaker.recordFailure();
        res.writeHead(response.statusCode, forwardHeaders(response.headers));
        response.on('error', (error) => {
          if (!transportFailure) breaker.recordFailure();
          span.finish(undefined, error);
          res.destroy(error);
        });
        response.once('end', () => {
          if (!transportFailure) breaker.recordSuccess();
          span.finish(response.statusCode);
        });
        response.pipe(res);
      }
    );
    upstream.on('error', () => {
      span.finish(
        undefined,
        deadline.aborted
          ? Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT' })
          : new Error('Upstream unavailable')
      );
      if (res.destroyed) return;
      breaker.recordFailure();
      if (res.headersSent) return res.destroy();
      const timedOut = deadline.aborted;
      return res.status(timedOut ? 504 : 502).json({
        error: timedOut
          ? 'Tempo limite do serviço interno excedido.'
          : 'Serviço interno indisponível.',
      });
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  };
}

export function createGateway({ coreUrl, incidentsUrl, timeout = 8000 }) {
  const core = baseOrigin(coreUrl);
  const incidents = baseOrigin(incidentsUrl);
  const coreBreaker = new CircuitBreaker({ name: 'core' });
  const incidentsBreaker = new CircuitBreaker({ name: 'incidents' });
  const app = express();
  app.disable('x-powered-by');
  app.use(requestTrace('gateway'));

  app.use(
    cors({
      origin: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Correlation-Id', 'Traceparent'],
      exposedHeaders: ['X-Correlation-Id'],
    })
  );

  app.get('/gateway/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/docs/core.json', proxy(core, timeout, '/api/openapi.json', coreBreaker, 'core'));
  app.get(
    '/api/docs/incidents.json',
    proxy(incidents, timeout, '/api/openapi.json', incidentsBreaker, 'incidents')
  );
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(null, {
      swaggerOptions: {
        urls: [
          { name: 'Núcleo', url: '/api/docs/core.json' },
          { name: 'Incidentes', url: '/api/docs/incidents.json' },
        ],
      },
    })
  );

  app.all(
    /^\/api\/admin\/(?:incidents|alerts)(?:\/|$)/i,
    proxy(incidents, timeout, undefined, incidentsBreaker, 'incidents')
  );
  app.all(
    /^\/api\/(?:auth|users|monitors)(?:\/|$)|^\/api\/admin(?:\/|$)/i,
    proxy(core, timeout, undefined, coreBreaker, 'core')
  );
  app.get(['/', '/api', '/api/health'], proxy(core, timeout, undefined, coreBreaker, 'core'));

  app.use((req, res) =>
    res.status(404).json({
      status: 'fail',
      message: `A rota ${req.originalUrl} não foi encontrada neste servidor.`,
    })
  );
  return app;
}
