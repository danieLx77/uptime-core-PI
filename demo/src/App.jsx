import { useState } from 'react';
import { request, useResource } from './api.js';
import Workspace from './Workspace.jsx';

const services = [
  { name: 'Gateway', path: '/gateway/health', operation: 'Entrada da API' },
  { name: 'Núcleo', path: '/api/health', operation: 'Monitores e checagens' },
  { name: 'Incidentes', path: '/api/docs/incidents.json', operation: 'Contrato de incidentes' },
];

function ServiceStatus({ service, refresh }) {
  const result = useResource(service.path, undefined, refresh);
  const label = result.loading ? 'Consultando' : result.error ? 'Indisponível' : 'Respondeu';
  return (
    <article className="service">
      <div className="service-name">
        <span className="service-icon" aria-hidden="true">
          ▣
        </span>
        <div>
          <h3>{service.name}</h3>
          <small>{service.operation}</small>
        </div>
      </div>
      <div className="service-result" aria-live="polite">
        <span className={`badge ${result.error ? 'negative' : result.loading ? '' : 'positive'}`}>
          <span className="dot" aria-hidden="true" /> {label}
        </span>
        <code>{service.path}</code>
      </div>
      {result.error && <small className="error">{result.error}</small>}
    </article>
  );
}

function Diagram() {
  return (
    <figure className="diagram">
      <figcaption>Fluxo de dados</figcaption>
      <div className="diagram-node primary">
        <strong>API Gateway</strong>
        <span>HTTP</span>
      </div>
      <div className="diagram-branches">
        <div className="diagram-node">
          <strong>Núcleo</strong>
          <span>PostgreSQL</span>
        </div>
        <div className="diagram-node">
          <strong>Incidentes</strong>
          <span>PostgreSQL</span>
        </div>
      </div>
      <div className="diagram-node broker">
        <strong>RabbitMQ</strong>
        <span>Eventos AMQP</span>
      </div>
    </figure>
  );
}

function AccessForm({ onSession }) {
  const [register, setRegister] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: form.get('email').trim(), password: form.get('password') };
    setPending(true);
    setError('');
    try {
      if (register) {
        await request('/api/auth/register', {
          method: 'POST',
          body: { ...credentials, name: form.get('name').trim() },
        });
      }
      const session = await request('/api/auth/login', { method: 'POST', body: credentials });
      onSession(session);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  function changeMode(value) {
    setRegister(value);
    setError('');
  }

  return (
    <section className="panel access" aria-labelledby="acesso">
      <h3 id="acesso">Sessão da API</h3>
      <div className="segmented" aria-label="Modo de acesso">
        <button
          type="button"
          aria-pressed={!register}
          onClick={() => changeMode(false)}
          disabled={pending}
        >
          Entrar
        </button>
        <button
          type="button"
          aria-pressed={register}
          onClick={() => changeMode(true)}
          disabled={pending}
        >
          Criar conta
        </button>
      </div>
      <form key={register} onSubmit={submit}>
        {register && (
          <label>
            Nome
            <input name="name" autoComplete="name" required />
          </label>
        )}
        <label>
          E-mail
          <input type="email" name="email" autoComplete="username" required />
        </label>
        <label>
          Senha
          <input
            type="password"
            name="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary-button" type="submit" disabled={pending}>
          {pending ? 'Aguarde…' : register ? 'Cadastrar e entrar' : 'Entrar na API'}
        </button>
      </form>
    </section>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [refresh, setRefresh] = useState(0);

  return (
    <>
      <a className="skip-link" href="#conteudo">
        Ir para o conteúdo
      </a>
      <header className="topbar">
        <div className="frame topbar-inner">
          <a href="#inicio" className="brand">
            <span className="brand-icon" aria-hidden="true">
              ∿
            </span>
            <span>
              Uptime<span className="brand-core">Core</span>
              <small>PROJETO INTEGRADOR I</small>
            </span>
          </a>
          <nav aria-label="Navegação principal">
            <a href="#servicos">Serviços</a>
            <a href="#laboratorio">Laboratório</a>
            <a href="/api/docs/" target="_blank" rel="noreferrer">
              Swagger
            </a>
          </nav>
        </div>
      </header>
      <main className="frame" id="conteudo">
        <section className="hero" id="inicio" aria-labelledby="titulo">
          <div className="hero-content">
            <p className="eyebrow">Vitrine técnica</p>
            <h1 id="titulo">
              A API <span>em ação.</span>
            </h1>
            <p className="lead">
              Veja como o UptimeCore registra checagens HTTP, provisiona monitores e transforma
              eventos em métricas de disponibilidade.
            </p>
            <a className="button primary-button" href="#laboratorio">
              Abrir laboratório
            </a>
          </div>
          <Diagram />
        </section>

        <section className="section" id="servicos" aria-labelledby="titulo-servicos">
          <div className="section-heading">
            <div>
              <h2 id="titulo-servicos">Serviços HTTP</h2>
              <p>Respostas ao vivo pelo Gateway.</p>
            </div>
            <button
              className="button secondary-button"
              type="button"
              onClick={() => setRefresh((n) => n + 1)}
            >
              Verificar serviços
            </button>
          </div>
          <div className="service-grid">
            {services.map((service) => (
              <ServiceStatus key={service.name} service={service} refresh={refresh} />
            ))}
          </div>
        </section>

        <section className="section" id="laboratorio" aria-labelledby="titulo-laboratorio">
          <div className="section-heading">
            <div>
              <h2 id="titulo-laboratorio">Laboratório</h2>
              <p>Operações na API de monitoramento.</p>
            </div>
            {session && (
              <div className="session-label">
                <span>
                  {session.user.name} <code>{session.user.role}</code>
                </span>
                <button
                  className="button secondary-button"
                  type="button"
                  onClick={() => setSession(null)}
                >
                  Sair
                </button>
              </div>
            )}
          </div>
          {session ? (
            <Workspace session={session} />
          ) : (
            <div className="workspace-grid">
              <AccessForm onSession={setSession} />
              <article className="panel instructions">
                <h3>Roteiro da demonstração</h3>
                <ol>
                  <li>
                    <strong>Monitores.</strong> Entre e cadastre um alvo HTTP para ver seu registro.
                  </li>
                  <li>
                    <strong>SAGA.</strong> Provisionar com e-mail permite ver a ativação. Com
                    Webhook, a tentativa é compensada.
                  </li>
                  <li>
                    <strong>CQRS.</strong> Selecione um monitor e consulte as métricas produzidas
                    pelas checagens.
                  </li>
                </ol>
              </article>
            </div>
          )}
        </section>
      </main>
      <footer className="frame footer">
        <span>UptimeCore PI</span>
        <a href="https://github.com/danieLx77/uptime-core-PI" target="_blank" rel="noreferrer">
          Repositório
        </a>
      </footer>
    </>
  );
}
