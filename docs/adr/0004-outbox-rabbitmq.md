# ADR 0004 — RabbitMQ com Outbox transacional

O agendador precisa persistir resultados durante uma indisponibilidade de Incidentes ou do broker. O Núcleo grava a execução e a Outbox no mesmo commit. Um relay serializado por banco envia mensagens persistentes e espera a confirmação do RabbitMQ antes de registrar a publicação. Uma interrupção entre a confirmação e o commit permite nova entrega do mesmo evento.

Incidentes deduplica pelo ID da execução em uma transação que também grava a mudança de estado e o alerta simulado. A fila durável tem um consumidor ativo com prefetch de uma mensagem. Falhas transitórias são reenfileiradas e mensagens inválidas vão para `uptime.invalid`. Os resultados de um monitor saem na ordem da Outbox porque a gravação por monitor é serializada.

As tabelas de Outbox e recibos conservam o histórico nesta entrega. Este ambiente Compose tem um único nó RabbitMQ e persiste seu estado em volume local.
