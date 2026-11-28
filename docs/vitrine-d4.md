# Vitrine do D4 · Mensageria

## Preparação

Use a branch `desafio-04` ou uma entrega posterior. Configure o `.env` conforme o [README](../README.md#executar-com-docker-compose). Use Node.js 24 e prepare o Compose em um projeto descartável. O ensaio para e reinicia serviços.

```powershell
$env:COMPOSE_PROJECT_NAME = 'uptime_vitrine_d4'
$env:GATEWAY_PORT = '3300'
$env:GATEWAY_URL = 'http://127.0.0.1:3300'
docker compose up -d --build --wait
docker compose ps
```

No Bash, use `export NOME=valor` para as mesmas três variáveis. Deixe as imagens prontas antes de iniciar os seis minutos.

## Roteiro de seis minutos

| Tempo | Mostre ao vivo |
|---|---|
| 0:00–0:45 | Mostre as duas APIs, os dois bancos, o Gateway e o RabbitMQ em `docker compose ps`. |
| 0:45–2:45 | Rode o ensaio abaixo. Durante a parada do RabbitMQ, o Núcleo registra a checagem e a consulta de incidentes permanece vazia. Após o retorno do broker, a falha abre um incidente e a checagem de sucesso o resolve. |
| 2:45–3:40 | Identifique no resultado o reenvio da execução antiga. A validação final exige um único incidente resolvido e dois alertas, um de falha e um de recuperação. |
| 3:40–5:15 | Abra `recordCheck` e `dispatchNext`. Aponte o commit conjunto da execução e da Outbox, a confirmação do broker e a marcação de `publishedAt`. Mostre `applyOnce` no consumidor e o ACK após o commit. |
| 5:15–6:00 | Explique a escolha por entrega pelo menos uma vez e recibo por execução. Cite a corrida no primeiro boot do RabbitMQ, corrigida ao executar o healthcheck com o usuário do broker. |

```bash
node scripts/smoke-compose.mjs --incidents-recovery
```

Em versões que incluem `--d4`, use `node scripts/smoke-compose.mjs --d4` para apresentar apenas o cenário de mensageria. A requisição de monitoramento é representada por resultados determinísticos gravados pelo ponto de entrada do Núcleo. A publicação, o consumo, a persistência e as consultas passam pelos serviços do Compose.

Código para a defesa

- [Transação do Núcleo](../services/core/src/modules/monitoring/persistence.js)
- [Relay e confirmação AMQP](../packages/messaging/index.js)
- [Recibo transacional](../services/incidents/src/modules/incidents/persistence.js)
- [ADR 0004](adr/0004-outbox-rabbitmq.md) e [PR #5](https://github.com/danieLx77/uptime-core-PI/pull/5)

Ao terminar, `docker compose down --volumes` remove o ambiente descartável selecionado.
