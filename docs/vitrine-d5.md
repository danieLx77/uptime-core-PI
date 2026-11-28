# Vitrine do D5 · SAGA de provisionamento

## Preparação

Use `desafio-05` ou uma entrega posterior e siga a [preparação do Compose da vitrine D4](vitrine-d4.md#preparação) com `COMPOSE_PROJECT_NAME=uptime_vitrine_d5`. Abra o [Swagger do Gateway](http://127.0.0.1:3300/api/docs/) e selecione Núcleo. Cadastre uma conta descartável, faça login e autorize com o JWT da resposta.

## Roteiro de seis minutos

| Tempo | Mostre ao vivo |
|---|---|
| 0:00–0:40 | Mostre Núcleo, Incidentes e RabbitMQ em execução. A reserva fica no Núcleo e a política fica no banco de Incidentes. |
| 0:40–1:45 | No Swagger, envie o JSON abaixo com `alertChannel: EMAIL` para `POST /api/monitors/provisioning`. Mostre `202` e o cabeçalho `Location`. Consulte o endereço até `COMPLETED` e abra `GET /api/monitors/{id}` com o `monitorId` retornado. |
| 1:45–3:00 | Repita com `WEBHOOK`. A API aceita a tentativa e Incidentes rejeita o canal. Mostre `COMPENSATED`, `CHANNEL_UNAVAILABLE`, `monitorId: null` e `404` na consulta ao cadastro com o ID da tentativa. |
| 3:00–4:45 | Rode o ensaio com interrupção de Incidentes. A tentativa fica em `COMPENSATING` com `TIMEOUT` e o cadastro retorna `404`. Após o reinício, o recibo de cancelamento leva a `COMPENSATED`. |
| 4:45–6:00 | Abra `advanceProvisioning` e `applyAlertCommand`. Explique por que o prazo e a compensação ficam no orquestrador. Mostre como a condição de estado impede uma confirmação tardia de ativar o monitor e como Incidentes conserva o cancelamento contra reentrega. |

```json
{
  "name": "Monitor da vitrine",
  "url": "https://example.com",
  "interval_minutes": 59,
  "alertChannel": "EMAIL"
}
```

```bash
node scripts/smoke-compose.mjs --incidents-recovery
```

Em versões que incluem `--d5`, use `node scripts/smoke-compose.mjs --d5` para executar apenas a SAGA. O ensaio vence a reserva no banco descartável para abreviar a espera de 30 segundos. A rotina real de expiração e o cancelamento por mensageria fazem a compensação.

Código para a defesa

- [Orquestrador e compensação](../services/core/src/modules/monitoring/persistence.js)
- [Participante em Incidentes](../services/incidents/src/modules/notifications/persistence.js)
- [Teste com rejeição e confirmação tardia](../tests/integration/monitorProvisioning.test.js)
- [ADR 0005](adr/0005-saga-provisionamento.md) e [PR #6](https://github.com/danieLx77/uptime-core-PI/pull/6)

Ensaie com uma conta descartável e finalize o projeto Compose com `docker compose down --volumes`.
