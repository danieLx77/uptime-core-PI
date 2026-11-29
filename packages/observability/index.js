import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes, randomUUID } from 'node:crypto';
import { format } from 'node:util';

const contextStorage = new AsyncLocalStorage();
const traceparentPattern = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i;
const correlationPattern = /^[a-zA-Z0-9._:-]{1,64}$/;

function newSpanId() {
  return randomBytes(8).toString('hex');
}

function validTraceparent(value) {
  const match = traceparentPattern.exec(value ?? '');
  if (!match || /^0+$/.test(match[1]) || /^0+$/.test(match[2])) return null;
  return { traceId: match[1].toLowerCase(), parentSpanId: match[2].toLowerCase() };
}

function emitSpan(event) {
  console.info(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      event: 'trace.span',
      ...event,
    })
  );
}

export function currentTrace() {
  return contextStorage.getStore() ?? null;
}

export function installContextualConsole(service) {
  const marker = Symbol.for('uptime.contextual-console');
  if (console[marker]) return;
  Object.defineProperty(console, marker, { value: true });
  for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      const first = args[0];
      if (
        typeof first === 'string' &&
        first.startsWith('{') &&
        first.includes('"event":"trace.span"')
      ) {
        original(first);
        return;
      }
      const context = currentTrace();
      original(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: level === 'log' ? 'info' : level,
          service,
          correlationId: context?.correlationId ?? 'system',
          traceId: context?.traceId ?? null,
          message: format(...args),
        })
      );
    };
  }
}

function emitCircuitState(name, state, failures) {
  const context = currentTrace();
  console.warn(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'warn',
      event: 'resilience.circuit',
      dependency: name,
      state,
      failures,
      correlationId: context?.correlationId ?? 'system',
      traceId: context?.traceId ?? null,
    })
  );
}

export function requestTrace(service) {
  return (req, res, next) => {
    const incoming = validTraceparent(req.get('traceparent'));
    const suppliedCorrelation = req.get('x-correlation-id');
    const correlationId = correlationPattern.test(suppliedCorrelation ?? '')
      ? suppliedCorrelation
      : randomUUID();
    const context = {
      service,
      traceId: incoming?.traceId ?? randomBytes(16).toString('hex'),
      spanId: newSpanId(),
      parentSpanId: incoming?.parentSpanId ?? null,
      correlationId,
    };
    const startedAt = process.hrtime.bigint();
    let finished = false;
    res.setHeader('x-correlation-id', correlationId);

    const finish = () => {
      if (finished) return;
      finished = true;
      emitSpan({
        kind: 'server',
        service,
        name: `${req.method} ${req.path}`,
        traceId: context.traceId,
        spanId: context.spanId,
        parentSpanId: context.parentSpanId,
        correlationId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
      });
    };
    res.once('finish', finish);
    res.once('close', finish);
    contextStorage.run(context, next);
  };
}

export function startClientSpan(service, name) {
  const parent = currentTrace();
  const context = {
    service,
    traceId: parent?.traceId ?? randomBytes(16).toString('hex'),
    spanId: newSpanId(),
    parentSpanId: parent?.spanId ?? null,
    correlationId: parent?.correlationId ?? randomUUID(),
  };
  const startedAt = process.hrtime.bigint();
  let finished = false;
  return {
    headers: {
      traceparent: `00-${context.traceId}-${context.spanId}-01`,
      'x-correlation-id': context.correlationId,
    },
    finish(statusCode, error) {
      if (finished) return;
      finished = true;
      emitSpan({
        kind: 'client',
        service,
        name,
        traceId: context.traceId,
        spanId: context.spanId,
        parentSpanId: context.parentSpanId,
        correlationId: context.correlationId,
        statusCode: statusCode ?? null,
        error: error ? String(error.code ?? error.name ?? 'Error') : undefined,
        durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
      });
    },
  };
}

export class CircuitBreaker {
  constructor({ name, failureThreshold = 3, resetTimeoutMs = 5000 } = {}) {
    this.name = name ?? 'dependency';
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
    this.failures = 0;
    this.state = 'CLOSED';
    this.openedAt = 0;
    this.probeInFlight = false;
  }

  allowRequest() {
    if (this.state === 'CLOSED') return true;
    if (this.state === 'OPEN') {
      if (Date.now() - this.openedAt < this.resetTimeoutMs) return false;
      this.state = 'HALF_OPEN';
    }
    if (this.probeInFlight) return false;
    this.probeInFlight = true;
    return true;
  }

  recordSuccess() {
    this.failures = 0;
    this.state = 'CLOSED';
    this.probeInFlight = false;
  }

  recordFailure() {
    this.probeInFlight = false;
    this.failures += 1;
    if (this.state === 'HALF_OPEN' || this.failures >= this.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = Date.now();
      emitCircuitState(this.name, this.state, this.failures);
    }
  }

  retryAfterSeconds() {
    return Math.max(1, Math.ceil((this.resetTimeoutMs - (Date.now() - this.openedAt)) / 1000));
  }
}

export async function fetchWithResilience({
  service,
  name,
  url,
  init = {},
  timeoutMs = 3000,
  breaker,
  retryable = false,
  maxAttempts = 2,
}) {
  if (!breaker.allowRequest()) {
    const error = new Error(`${name} circuit is open.`);
    error.code = 'CIRCUIT_OPEN';
    error.retryAfterSeconds = breaker.retryAfterSeconds();
    throw error;
  }

  const attempts = retryable ? Math.max(1, maxAttempts) : 1;
  const deadline = AbortSignal.timeout(timeoutMs);
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (deadline.aborted) throw lastError ?? new DOMException('Request timed out.', 'TimeoutError');
    const span = startClientSpan(service, `${init.method ?? 'GET'} ${name}`);
    const headers = new Headers(init.headers);
    for (const [key, value] of Object.entries(span.headers)) headers.set(key, value);
    try {
      const response = await fetch(url, {
        ...init,
        headers,
        signal: AbortSignal.any([deadline, AbortSignal.timeout(Math.ceil(timeoutMs / attempts))]),
        redirect: 'error',
      });
      span.finish(response.status);
      if (response.status >= 500) breaker.recordFailure();
      else breaker.recordSuccess();
      if (attempt < attempts && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
        continue;
      }
      return response;
    } catch (error) {
      span.finish(undefined, error);
      lastError = error;
      breaker.recordFailure();
      if (attempt === attempts) throw error;
    }
  }
  throw lastError;
}
