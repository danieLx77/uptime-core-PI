# Como testar o Uptime Core PI

Use Node.js 24, npm e Docker Compose v2. Separe os bancos do Jest do ambiente de demonstração. As suítes alteram registros e algumas apagam fixtures para isolar cenários.

## Testes automatizados com dois PostgreSQL

Crie `.env.test` na raiz com credenciais exclusivas de teste. Para as portas e os usuários padrão do Compose de teste, use esta configuração local.

```dotenv
CORE_DATABASE_URL=postgresql://uptime_core:uptime_core_local@127.0.0.1:55431/uptime_core
INCIDENTS_DATABASE_URL=postgresql://uptime_incidents:uptime_incidents_local@127.0.0.1:55432/uptime_incidents
JWT_SECRET=chave-local-exclusiva-do-jest
INTERNAL_SERVICE_TOKEN=credencial-local-exclusiva-do-jest
```

No PowerShell, execute os comandos da raiz. No Bash, use `npm` no lugar de `npm.cmd` e `export HUSKY=0`.

```powershell
$env:HUSKY = '0'
docker compose --env-file .env.test -p uptime_pi_test -f docker-compose.yml -f compose.test.yaml up -d --wait core-db incidents-db
npm.cmd ci
npm.cmd run db:validate
npm.cmd run db:generate
npm.cmd run test:db-setup
npm.cmd run lint
npm.cmd run test:architecture
npm.cmd run test:contracts
npm.cmd test -- --coverage
```

O override publica os bancos no loopback. Se mudar `CORE_TEST_PORT` ou `INCIDENTS_TEST_PORT`, use as mesmas portas nas URLs. Se a sessão já tiver variáveis de conexão ou autenticação exportadas, confira seus valores antes de rodar o Jest. Os testes usam processos HTTP locais, bancos PostgreSQL reais, alvos controlados e SMTP simulado. Os fluxos de RabbitMQ real são exercitados no Compose.

No Windows, se o Prettier apontar apenas finais de linha CRLF, use `npm.cmd run lint:fix` e confira `git diff` antes de publicar.

Ao terminar, remova o projeto de teste com `docker compose --env-file .env.test -p uptime_pi_test -f docker-compose.yml -f compose.test.yaml down --volumes`. A cobertura fica em `coverage/`.

## O que os testes verificam

| Fluxo | Evidência automatizada |
|---|---|
| Apresentação, Gateway e OpenAPI | [app](../tests/integration/app.test.js), [Gateway](../tests/integration/gatewayContract.test.js) e [contratos HTTP](../tests/integration/openapi.test.js). Verificam health, roteamento, isolamento da API interna e respostas selecionadas contra o schema. |
| Cadastro, login, perfil e recuperação | [Usuários](../tests/integration/user.test.js), [sessão](../tests/integration/session.test.js), [perfil](../tests/integration/profile.test.js) e [senha](../tests/integration/password.test.js). Incluem controle de acesso e consumo único de token sob concorrência. |
| Monitores e sondagens | [Monitores](../tests/integration/monitor.test.js), [política de destino](../tests/unit/destinationPolicy.test.js) e [agendador](../tests/unit/scheduler.test.js). Verificam propriedade, URLs permitidas e seleção por intervalo. |
| Operações administrativas | [Estado](../tests/integration/admin.test.js), [execuções](../tests/integration/adminCheckExecution.test.js), [incidentes](../tests/integration/adminIncident.test.js) e [alertas](../tests/integration/adminAlert.test.js). Exercitam autorização, consultas, filtros e operações sobre registros. |
| D4 · Outbox e consumidor | [Fluxo de monitoramento](../tests/integration/monitoringWorkflow.test.js), [falha parcial](../tests/integration/partialFailure.test.js) e [concorrência e reentrega](../tests/integration/incidentConcurrency.test.js). Verificam execução com evento pendente, abertura única, recuperação e duplicata após resolução. |
| D5 · Provisionamento | [SAGA](../tests/integration/monitorProvisioning.test.js). Valida formato e status de criação e consulta, cabeçalho `Location`, autorização, ativação, rejeição, expiração e confirmação tardia. |
| D6 · Disponibilidade | [Projeção](../tests/integration/monitorAvailability.test.js). Valida o contrato da consulta, métricas vazias e preenchidas, acesso, replay, reentrega concorrente, eventos atrasados e exclusão. |

Para repetir os cenários dos desafios após preparar os bancos

```powershell
npm.cmd test -- --runTestsByPath tests/integration/monitoringWorkflow.test.js tests/integration/partialFailure.test.js tests/integration/incidentConcurrency.test.js
npm.cmd test -- --runTestsByPath tests/integration/monitorProvisioning.test.js tests/integration/monitorAvailability.test.js
```

`npm run test:contracts` confere métodos e caminhos das especificações. A CI também executa o validador estrutural de OpenAPI e a transferência de dados do D2 em bancos descartáveis. As rotas da API e os exemplos de requisição estão em [API HTTP](api.md).

## Testes ao vivo com Compose

Prepare o `.env` conforme o [README](../README.md#executar-com-docker-compose). Em uma sessão separada dos testes Jest, selecione um projeto descartável e porta livre. Durante os cenários o script para serviços, acelera o vencimento de uma tentativa de SAGA e reenvia uma checagem por meio da Outbox. Os dados de mensageria ficam nos volumes até a limpeza.

```powershell
$env:COMPOSE_PROJECT_NAME = 'uptime_pi_vitrine'
$env:GATEWAY_PORT = '3300'
$env:GATEWAY_URL = 'http://127.0.0.1:3300'
docker compose up -d --build --wait
node scripts/smoke-compose.mjs
```

| Cenário | Comando | Resultado esperado |
|---|---|---|
| Rotas básicas | `node scripts/smoke-compose.mjs` | Health, contratos, cadastro, login, monitor no Gateway e bloqueio `403` de usuário comum em rota administrativa. |
| D4 | `node scripts/smoke-compose.mjs --d4` | Broker indisponível, checagem persistida com evento pendente, recuperação e reentrega. Um incidente resolvido e dois alertas. |
| D5 | `node scripts/smoke-compose.mjs --d5` | `EMAIL` chega a `COMPLETED`. `WEBHOOK` chega a `COMPENSATED` com `CHANNEL_UNAVAILABLE`. Com Incidentes parado, a tentativa vence e o cancelamento é confirmado após o retorno. |
| D6 | `node scripts/smoke-compose.mjs --d6` | Consulta começa vazia. Falha, recuperação e reenvio resultam em duas checagens, 50% de disponibilidade e 10 ms de média. |
| CI de ponta a ponta | `node scripts/smoke-compose.mjs --incidents-recovery` | Executa D3, D4, D5 e D6 no mesmo projeto. |

O processo termina com código diferente de zero quando uma verificação falha. Use `docker compose ps` e `docker compose logs --tail 60 core incidents rabbitmq` para investigar. No fim, `docker compose down --volumes` remove os dados do projeto descartável selecionado.

Consulte o [workflow da CI](../.github/workflows/ci.yml) e os checks do commit no PR para a evidência publicada.

## Análise no SonarQube Cloud

O job de persistência reutiliza o `coverage/lcov.info` produzido pelo Jest. O scanner analisa Núcleo, Incidentes, Gateway e o pacote de mensageria. Os clientes Prisma gerados são excluídos. O job aguarda o Quality Gate do projeto e falha se o gate reprovar. A ação e o escopo estão no [workflow](../.github/workflows/ci.yml) e em [sonar-project.properties](../sonar-project.properties).

Para ativar a integração, importe o repositório no SonarQube Cloud com a conta responsável pela organização. Selecione análise via GitHub Actions e desative a análise automática desse projeto. No GitHub, configure as variáveis de repositório `SONAR_ORGANIZATION` e `SONAR_PROJECT_KEY` com as chaves do projeto importado. Cadastre `SONAR_TOKEN` em **Actions secrets**. A etapa aparece como ignorada até a configuração ficar disponível e em PRs vindos de forks.

Faça a primeira análise na `main`. Depois, a CI analisa os PRs do próprio repositório. Confira o resultado do Quality Gate e a cobertura no painel do projeto. [Configuração com GitHub Actions](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud)
