# Vitrine do D6 · Projeção CQRS

## Preparação

Use `desafio-06` ou uma entrega posterior. Prepare o [Compose descartável](testes.md#testes-ao-vivo-com-compose) com `COMPOSE_PROJECT_NAME=uptime_vitrine_d6`. Abra o Swagger do Núcleo e deixe disponíveis o código do consumidor e o PR. Todos os integrantes devem ensaiar, pois a apresentação é ao vivo e o integrante é sorteado. A rubrica dos slides pede o PR aberto até 23h59 da véspera.

## Roteiro de seis minutos

| Tempo | Mostre ao vivo |
|---|---|
| 0:00–0:45 | Mostre a aplicação rodando no Compose e a operação `GET /api/monitors/{id}/availability` no Swagger. |
| 0:45–2:45 | Rode o comando abaixo. A primeira leitura tem zero amostras. Uma falha e um sucesso passam pelo RabbitMQ. A leitura seguinte mostra duas checagens, 50% de disponibilidade, 10 ms de latência média e o código `200` da última checagem. |
| 2:45–3:45 | Mostre a reentrega e os contadores estáveis. Explique o teste que entrega primeiro a checagem mais nova e conserva essa escolha após receber uma mais antiga. |
| 3:45–5:15 | Abra `projectAvailability`, `applyAvailability` e `replayAvailability`. Aponte o recibo e o agregado no mesmo commit. Explique o custo constante da consulta e a consistência eventual. |
| 5:15–6:00 | Conte o que quebrou na CI. A limpeza da fixture do D2 por `TRUNCATE` conflitou com as novas FKs. A correção exclui o usuário da fixture e valida as cascatas do PostgreSQL. |

```bash
node scripts/smoke-compose.mjs --d6
```

A saída imprime o ID do monitor descartável e o JSON de disponibilidade observado. Para explorar manualmente antes de apagar seus dados, siga os exemplos de [API HTTP](api.md#exercitar-as-rotas-no-powershell).

Código para a defesa

- [Consumidor e leitura](../services/core/src/modules/monitoring/availability.js)
- [Recibo e atualização do agregado](../services/core/src/modules/monitoring/persistence.js)
- [Teste de replay e ordem](../tests/integration/monitorAvailability.test.js)
- [ADR 0006](adr/0006-projecao-disponibilidade.md) e [PR #7](https://github.com/danieLx77/uptime-core-PI/pull/7)
