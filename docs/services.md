# Serviços e comunicação

O Núcleo grava `CheckExecution` e o evento `check.recorded.v1` na mesma transação. Um relay publica o evento no RabbitMQ. Incidentes processa o evento e registra o alerta simulado a partir do resultado HTTP, do instante da execução e dos dados do monitor incluídos no evento. O endpoint autenticado `POST /internal/check-results` continua disponível para clientes internos do D3 e usa a mesma rotina idempotente.

Incidentes usa `POST /internal/monitors/query` com IDs em lotes de até 500 para completar o histórico administrativo. O Gateway não publica rotas `/internal`. A listagem conserva os filtros e retorna `monitor: null` quando o cadastro foi removido. Um erro ao consultar o Núcleo gera `503`.

O relay marca a Outbox após confirmação do RabbitMQ. Incidentes confirma a entrega depois do commit que persiste o recibo, a transição e o alerta. Uma redelivery com o mesmo ID de execução reutiliza o recibo.

Contratos [Núcleo](../services/core/openapi/openapi.json) e [Incidentes](../services/incidents/openapi/openapi.json).

### Limites do enriquecimento administrativo

Incidentes valida as projeções recebidas do Núcleo, inclusive os IDs solicitados e duplicados. Uma projeção ausente em resposta válida resulta em `monitor: null`. Uma resposta inválida produz `503`.

Uma consulta de histórico pode exigir vários lotes sequenciais de até 500 IDs. O prazo de três segundos de cada lote pode se acumular e o prazo de oito segundos do Gateway pode se esgotar antes da consulta terminar. Essa chamada é um ponto para o D7 avaliar prazos e resiliência.

### Provisionamento e consulta de disponibilidade

`POST /api/monitors/provisioning` inicia o cadastro com política de alertas. A resposta `202` contém o endereço para acompanhar a SAGA. O monitor ativo aparece após a confirmação de Incidentes. [ADR 0005](adr/0005-saga-provisionamento.md)

`GET /api/monitors/{id}/availability` lê a projeção mantida pelos eventos de checagem. Ela entrega contadores, latência média, porcentagem de sucesso e a última checagem com consistência eventual. [ADR 0006](adr/0006-projecao-disponibilidade.md)
