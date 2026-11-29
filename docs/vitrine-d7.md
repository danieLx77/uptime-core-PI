# Vitrine do D7 · Resiliência e observabilidade

## Preparação

Suba uma composição descartável conforme o [guia de testes ao vivo](testes.md#testes-ao-vivo-com-compose). Abra a API no Swagger e deixe visíveis `gateway/src/app.js`, `packages/observability/index.js` e `services/incidents/src/coreClient.js`.

## Roteiro de seis minutos

| Tempo | Demonstração |
|---|---|
| 0:00–1:00 | Mostre a chamada pelo Gateway e o `x-correlation-id` retornado. |
| 1:00–2:00 | Filtre os logs por esse ID e mostre os spans encadeados Gateway → Núcleo, com o mesmo `traceId` e spans pai/filho. |
| 2:00–4:00 | Pare o Núcleo e faça quatro chamadas `GET /api/health` pelo Gateway. Mostre os 502/504 das três falhas e o 503 rápido com `Retry-After` na quarta chamada, quando o circuito já está aberto. |
| 4:00–5:00 | Reinicie o Núcleo, aguarde cinco segundos e mostre a sondagem de meia-abertura fechando o circuito. |
| 5:00–6:00 | Explique que o cliente Incidentes → Núcleo repete uma vez a consulta interna somente de leitura; o Gateway não repete escritas. Mostre `services/incidents/src/coreClient.js` e o estado do breaker no módulo de observabilidade. |

Para acompanhar o cenário, use:

```bash
docker compose logs --tail 100 gateway core incidents
```

Filtre as linhas JSON pelo `correlationId` da chamada. O ADR 0007 documenta limiares, timeout e consequência da escolha.
