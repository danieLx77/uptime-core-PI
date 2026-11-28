import { useCallback, useEffect, useState } from 'react';
import { request, useResource } from './api.js';

const pendingStates = ['PENDING', 'COMPENSATING'];
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
const statusLabels = {
  PENDING: 'Aguardando Incidentes',
  COMPLETED: 'Monitor ativado',
  COMPENSATING: 'Cancelamento em andamento',
  COMPENSATED: 'Reserva liberada',
};

function Detail({ title, children }) {
  return (
    <div className="detail">
      <dt>{title}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function JsonResult({ data }) {
  return (
    <details className="json">
      <summary>Ver resposta JSON</summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </details>
  );
}

function ProvisioningResult({ initial, token, onMonitor }) {
  const [attempt, setAttempt] = useState(initial);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState('');
  const isPending = pendingStates.includes(attempt.state);

  useEffect(() => {
    if (!isPending) return;
    const controller = new AbortController();
    const path = `/api/monitors/provisioning/${encodeURIComponent(initial.id)}`;
    const deadline = Date.now() + 50_000;
    let timer;

    async function poll() {
      try {
        const current = await request(path, { token, signal: controller.signal });
        if (controller.signal.aborted) return;
        setAttempt(current);
        setNotice('');
        if (current.state === 'COMPLETED') onMonitor(current.monitorId);
        if (!pendingStates.includes(current.state)) return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setNotice(error.message);
      }
      if (Date.now() < deadline) {
        timer = setTimeout(poll, 1100);
      } else {
        setNotice(
          'A tentativa ainda pode mudar de estado. Consulte novamente quando o serviço voltar.'
        );
      }
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [initial.id, isPending, token, onMonitor, retry]);

  const tone = attempt.state === 'COMPLETED' ? 'positive' : isPending ? 'waiting' : 'negative';
  return (
    <div className="saga-result">
      <div className="result-heading" aria-live="polite">
        <span className={`badge ${tone}`}>{attempt.state}</span>
        <p>{statusLabels[attempt.state] ?? attempt.state}</p>
      </div>
      <dl>
        <Detail title="ID da tentativa">
          <code>{attempt.id}</code>
        </Detail>
        {attempt.reason && (
          <Detail title="Motivo">
            <code>{attempt.reason}</code>
          </Detail>
        )}
        {attempt.monitorId && (
          <Detail title="Monitor ativado">
            <code>{attempt.monitorId}</code>
          </Detail>
        )}
      </dl>
      {notice && (
        <p className="error" role="status">
          {notice}
        </p>
      )}
      {isPending && (
        <button
          className="button secondary-button"
          type="button"
          onClick={() => setRetry((n) => n + 1)}
        >
          Consultar tentativa
        </button>
      )}
      <JsonResult data={attempt} />
    </div>
  );
}

function MonitorOperations({ token, onMonitor }) {
  const [policy, setPolicy] = useState('DIRECT');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(null);

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      name: form.get('name').trim(),
      url: form.get('url').trim(),
      interval_minutes: Number(form.get('interval')),
    };
    const direct = policy === 'DIRECT';
    setPending(true);
    setError('');
    setMessage('');
    try {
      if (direct) {
        const result = await request('/api/monitors', { token, method: 'POST', body });
        setMessage('Monitor cadastrado.');
        onMonitor(result.id);
      } else {
        const result = await request('/api/monitors/provisioning', {
          token,
          method: 'POST',
          body: { ...body, alertChannel: policy },
        });
        setAttempt(result);
        setMessage('Tentativa de provisionamento aceita.');
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="workspace-grid">
      <section className="panel" aria-labelledby="novo-monitor">
        <h3 id="novo-monitor">Novo monitor</h3>
        <form className="monitor-form" onSubmit={submit}>
          <label>
            Nome do monitor
            <input name="name" maxLength={120} placeholder="Minha API" required />
          </label>
          <label>
            URL do alvo
            <input
              name="url"
              type="url"
              maxLength={2048}
              placeholder="https://example.com"
              required
            />
          </label>
          <div className="form-grid">
            <label>
              Intervalo (minutos)
              <input name="interval" type="number" min="1" max="60" defaultValue="5" required />
            </label>
            <div className="field">
              <label htmlFor="monitor-flow">Fluxo</label>
              <select
                id="monitor-flow"
                value={policy}
                onChange={(event) => setPolicy(event.target.value)}
              >
                <option value="DIRECT">Cadastro direto</option>
                <option value="EMAIL">SAGA · E-mail</option>
                <option value="NONE">SAGA · Sem alertas</option>
                <option value="WEBHOOK">SAGA · Webhook (rejeição)</option>
              </select>
            </div>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="success" role="status">
              {message}
            </p>
          )}
          <button className="button primary-button" type="submit" disabled={pending}>
            {pending
              ? 'Enviando…'
              : policy === 'DIRECT'
                ? 'Cadastrar monitor'
                : 'Iniciar provisionamento'}
          </button>
        </form>
      </section>
      <section className="panel" aria-labelledby="saga">
        <h3 id="saga">Provisionamento SAGA</h3>
        <code className="endpoint">POST /api/monitors/provisioning</code>
        {attempt ? (
          <ProvisioningResult
            key={attempt.id}
            initial={attempt}
            token={token}
            onMonitor={onMonitor}
          />
        ) : (
          <p className="empty">
            Escolha um fluxo SAGA para acompanhar a ativação ou a compensação.
          </p>
        )}
      </section>
    </div>
  );
}

function Metrics({ data }) {
  return (
    <>
      <dl className="metrics">
        <Detail title="Disponibilidade">
          {data.uptimePercent === null ? '—' : `${number.format(data.uptimePercent)}%`}
        </Detail>
        <Detail title="Checagens">{number.format(data.totalChecks)}</Detail>
        <Detail title="Latência média">
          {data.averageResponseTimeMs === null
            ? '—'
            : `${number.format(data.averageResponseTimeMs)} ms`}
        </Detail>
      </dl>
      {data.totalChecks === 0 ? (
        <p className="empty compact">Aguardando a primeira checagem projetada.</p>
      ) : (
        <div className="samples">
          <span>
            Sucessos <strong>{data.successfulChecks}</strong>
          </span>
          <span>
            Falhas <strong>{data.failedChecks}</strong>
          </span>
          {data.lastCheck && (
            <span>
              Última checagem{' '}
              <strong>
                {data.lastCheck.statusCode === null
                  ? 'Sem resposta HTTP'
                  : `HTTP ${data.lastCheck.statusCode}`}
              </strong>
              <time dateTime={data.lastCheck.checkedAt}>
                {date.format(new Date(data.lastCheck.checkedAt))}
              </time>
            </span>
          )}
        </div>
      )}
      <JsonResult data={data} />
    </>
  );
}

function History({ token, monitorId, refresh }) {
  const query = monitorId ? `?monitorId=${encodeURIComponent(monitorId)}` : null;
  const incidents = useResource(query && `/api/admin/incidents${query}`, token, refresh);
  const alerts = useResource(query && `/api/admin/alerts${query}`, token, refresh);
  return (
    <section className="panel" aria-labelledby="historico">
      <h3 id="historico">Incidentes e alertas</h3>
      {!monitorId && <p className="empty compact">Selecione um monitor.</p>}
      {(incidents.loading || alerts.loading) && (
        <p className="muted" role="status">
          Consultando histórico…
        </p>
      )}
      {incidents.error && (
        <p className="error" role="alert">
          Incidentes: {incidents.error}
        </p>
      )}
      {alerts.error && (
        <p className="error" role="alert">
          Alertas: {alerts.error}
        </p>
      )}
      {incidents.data && (
        <>
          <p>{incidents.data.length} incidente(s)</p>
          <ul className="history-list">
            {incidents.data.map(({ id, status, startedAt, errorLog }) => (
              <li key={id}>
                <span className={`badge ${status === 'OPEN' ? 'negative' : 'positive'}`}>
                  {status}
                </span>
                <time dateTime={startedAt}>{date.format(new Date(startedAt))}</time>
                {errorLog && <span>{errorLog}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {alerts.data && (
        <>
          <p>{alerts.data.length} alerta(s)</p>
          <ul className="history-list">
            {alerts.data.map(({ id, type, message }) => (
              <li key={id}>
                <code>{type}</code>
                {message}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default function Workspace({ session }) {
  const { token, user } = session;
  const [refresh, setRefresh] = useState(0);
  const [readRefresh, setReadRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [updating, setUpdating] = useState(false);
  const [feedback, setFeedback] = useState({});
  const monitors = useResource('/api/monitors', token, refresh);
  const current = monitors.data?.find((monitor) => monitor.id === selectedId) ?? monitors.data?.[0];
  const monitorPath = current && `/api/monitors/${encodeURIComponent(current.id)}`;
  const availability = useResource(
    monitorPath && `${monitorPath}/availability`,
    token,
    readRefresh
  );

  const selectNew = useCallback((id) => {
    setSelectedId(id);
    setRefresh((n) => n + 1);
    setReadRefresh((n) => n + 1);
  }, []);

  async function changeStatus() {
    setFeedback({});
    setUpdating(true);
    try {
      await request(monitorPath, {
        token,
        method: 'PUT',
        body: { status: current.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' },
      });
      setRefresh((n) => n + 1);
    } catch (error) {
      setFeedback({ error: error.message });
    } finally {
      setUpdating(false);
    }
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(current.id);
      setFeedback({ message: 'ID copiado.' });
    } catch {
      setFeedback({ error: 'A cópia automática falhou. Selecione o ID exibido.' });
    }
  }

  return (
    <div className="workspace">
      <MonitorOperations token={token} onMonitor={selectNew} />
      <section className="panel monitor-panel" aria-labelledby="disponibilidade">
        <div className="section-heading inside">
          <div>
            <h3 id="disponibilidade">Disponibilidade CQRS</h3>
            <code className="endpoint">GET /api/monitors/&#123;id&#125;/availability</code>
          </div>
          <button
            className="button secondary-button"
            type="button"
            onClick={() => {
              setRefresh((n) => n + 1);
              setReadRefresh((n) => n + 1);
            }}
          >
            Atualizar dados
          </button>
        </div>
        {monitors.loading && (
          <p className="muted" role="status">
            Consultando monitores…
          </p>
        )}
        {monitors.error && (
          <p className="error" role="alert">
            {monitors.error}
          </p>
        )}
        {monitors.data?.length === 0 && (
          <p className="empty">Cadastre um monitor para consultar sua projeção.</p>
        )}
        {current && (
          <>
            <div className="monitor-tools">
              <div className="field">
                <label htmlFor="monitor-pick">Monitor</label>
                <select
                  id="monitor-pick"
                  value={current.id}
                  onChange={(event) => {
                    setSelectedId(event.target.value);
                    setFeedback({});
                  }}
                >
                  {monitors.data.map((monitor) => (
                    <option value={monitor.id} key={monitor.id}>
                      {monitor.name}
                    </option>
                  ))}
                </select>
              </div>
              <span className={`badge ${current.status === 'ACTIVE' ? 'positive' : 'waiting'}`}>
                {current.status === 'ACTIVE' ? 'Ativo' : 'Pausado'}
              </span>
              <button
                className="button secondary-button"
                type="button"
                onClick={changeStatus}
                disabled={updating || monitors.loading}
              >
                {current.status === 'ACTIVE' ? 'Pausar monitor' : 'Ativar monitor'}
              </button>
              <button className="button secondary-button" type="button" onClick={copyId}>
                Copiar ID
              </button>
            </div>
            <p className="monitor-id">
              <span>ID</span> <code>{current.id}</code>
            </p>
          </>
        )}
        {feedback.error && (
          <p className="error" role="alert">
            {feedback.error}
          </p>
        )}
        {feedback.message && (
          <p className="success" role="status">
            {feedback.message}
          </p>
        )}
        {availability.loading && (
          <p className="muted" role="status">
            Consultando projeção…
          </p>
        )}
        {availability.error && (
          <p className="error" role="alert">
            {availability.error}
          </p>
        )}
        {availability.data && <Metrics data={availability.data} />}
      </section>
      {user.role === 'ADMIN' && (
        <History token={token} monitorId={current?.id} refresh={readRefresh} />
      )}
    </div>
  );
}
