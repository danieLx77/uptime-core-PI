# Uptime Core PI

<img width="1347" height="638" alt="image" src="https://github.com/user-attachments/assets/20b0f046-1fe9-460c-9426-6e2dbc4c14ee" />


Projeto de monitoramento HTTP da disciplina Projeto Integrador I da Universidade Federal de Lavras. Usuários cadastram monitores. O Núcleo verifica o alvo e persiste o resultado. Incidentes acompanha indisponibilidade e registra alertas simulados. O Gateway fornece a entrada pública.

- [Visão do produto](docs/visao-produto.md)
- [Equipe](docs/equipe.md)
- [Quadro de desafios no GitHub Projects](https://github.com/users/jpedroreiss/projects/1/views/1)
- [Arquitetura e decisões](docs/architecture.md)
- [Rotas, Swagger e exemplos](docs/api.md)
- [Vitrine React da API](docs/frontend.md)
- [Guia de desenvolvimento](docs/development.md)
- [Testes e cenários de falha](docs/testes.md)
- [Operação local](docs/operations.md)
- [Vitrine D7 · Resiliência e observabilidade](docs/vitrine-d7.md)
- [ADR 0007 · Resiliência e rastreamento](docs/adr/0007-resiliencia-observabilidade.md)
- [ADR 0002 · Decomposição em dois serviços](docs/adr/0002-decomposicao-d3.md)
- [Licença e atribuição da API original](LICENSE.uptime-core-api)

## Executar com Docker Compose

Requisitos: Docker com Compose v2. Para executar verificações fora dos contêineres, use Node.js 24 e npm.

Copie `.env.example` para `.env` se precisar criar a configuração. Defina **dois valores aleatórios distintos** em `JWT_SECRET` e `INTERNAL_SERVICE_TOKEN`. Use credenciais separadas para os dois bancos. Os valores de banco do exemplo servem ao ambiente local. Ative SMTP no Núcleo apenas para usar recuperação de senha pelo canal real.

```bash
cp -n .env.example .env
docker compose up --build --wait
node scripts/smoke-compose.mjs
```

O smoke cria e remove um usuário e um monitor de teste. Use-o em uma composição descartável. Se alterar a porta padrão, configure `GATEWAY_URL` para o smoke.

| Entrada pelo Gateway | Caminho |
|---|---|
| Apresentação da API | `http://localhost:3000/api` |
| Health do Núcleo | `http://localhost:3000/api/health` |
| Health do Gateway | `http://localhost:3000/gateway/health` |
| Swagger UI | `http://localhost:3000/api/docs/` |
| Contratos JSON | `/api/docs/core.json`, `/api/docs/incidents.json` |

Compose executa as migrations de cada serviço durante a inicialização. Os bancos, o RabbitMQ e os serviços de aplicação usam portas internas. Só o Gateway publica uma porta. Para validar a inicialização independente, execute `docker compose up -d --build --wait core` ou `docker compose up -d --build --wait incidents` em um projeto Compose isolado.

## Testes

O [guia de testes](docs/testes.md) mostra como criar os dois bancos descartáveis, aplicar migrations, executar a suíte com cobertura e testar o sistema pelo Gateway. Os cenários da vitrine podem ser executados individualmente com `--d4`, `--d5` ou `--d6`.

## Vitrines dos desafios

Cada roteiro reserva seis minutos para a demonstração ao vivo, o código, a decisão arquitetural e o que quebrou. Os checks no PR registram a evidência automatizada.

| Desafio | Demonstração | Pull request |
|---|---|---|
| D4 · Mensageria | [Broker, Outbox e reentrega](docs/vitrine-d4.md) | [PR #5](https://github.com/danieLx77/uptime-core-PI/pull/5) |
| D5 · SAGA | [Provisionamento e compensação](docs/vitrine-d5.md) | [PR #6](https://github.com/danieLx77/uptime-core-PI/pull/6) |
| D6 · CQRS | [Projeção e replay](docs/vitrine-d6.md) | [PR #7](https://github.com/danieLx77/uptime-core-PI/pull/7) |

| D7 · Resiliência e observabilidade | [Circuit Breaker e rastreamento ponta a ponta](docs/vitrine-d7.md) | Em andamento |

Roteiros históricos do [D2](docs/vitrine-d2.md) e [D3](docs/vitrine-d3.md).
