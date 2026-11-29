# ADR 0007 — Resiliência e rastreamento distribuído

## Status

Aceito

## Contexto

O Gateway encaminha chamadas HTTP para o Núcleo e Incidentes. Incidentes também consulta o Núcleo para completar o histórico administrativo. Um timeout protege cada chamada, mas chamadas repetidas durante uma indisponibilidade ainda consomem recursos e os logs não permitem relacionar uma requisição entre processos.

## Decisão

- Cada requisição recebe um `x-correlation-id` validado ou gerado na entrada do Gateway. O identificador acompanha a resposta e as chamadas internas.
- O contexto W3C `traceparent` é propagado entre Gateway, Incidentes e Núcleo. Cada salto grava um span JSON com `traceId`, `spanId`, `parentSpanId`, duração, status HTTP e correlação.
- Os logs da aplicação são estruturados e incluem `correlationId`; tarefas de fundo usam o valor `system`.
- O Gateway mantém um Circuit Breaker independente para cada serviço. Após três falhas de transporte (502/504), abre por cinco segundos, rejeita chamadas com 503 e `Retry-After`, e permite uma sondagem de meia-abertura. Um 503 vindo de um serviço não conta como falha de transporte desse serviço.
- O cliente Incidentes → Núcleo aplica o mesmo limite de falhas e permite uma repetição com espera curta na consulta interna, que é somente leitura. Escritas não são repetidas automaticamente.
- Os limites existentes permanecem: oito segundos no Gateway e três segundos na consulta de Incidentes ao Núcleo. A Outbox segue responsável por preservar eventos quando o broker não responde.

## Consequências

Falhas repetidas deixam de ocupar conexões até expirar o timeout, e uma chamada pode ser acompanhada por seu identificador nos logs de todos os serviços. A consulta interna pode consumir até três segundos no total, divididos entre as tentativas. Os spans são emitidos como logs JSON para o ambiente atual; a exportação para um coletor OpenTelemetry pode ser adicionada sem alterar o formato do contexto W3C.

## Evidências

- [Guia operacional](../operations.md#resiliencia-e-rastreamento)
- [Vitrine D7](../vitrine-d7.md)
