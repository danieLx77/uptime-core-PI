# ADR 0006 — Projeção CQRS de disponibilidade

O histórico de checagens é adequado para auditoria. Uma consulta de disponibilidade precisa responder com totais, porcentagem de sucesso, latência média e a última checagem em um custo independente do número de execuções. A fila `uptime.core.availability` recebe os mesmos eventos `check.recorded.v1` usados por Incidentes. O consumidor mantém agregados próprios, consultados em `GET /api/monitors/{id}/availability` pelo dono do monitor ou por um administrador.

O ID da execução identifica um recibo gravado na mesma transação que os agregados. Uma reentrega não altera contadores. Uma checagem atrasada conta no histórico sem substituir uma checagem mais recente. O instante do evento e o ID da execução definem a ordenação. A disponibilidade divide sucessos pelo total de checagens e a latência média inclui sucessos e falhas.

O consumidor registra sua fila antes de completar o modelo com eventos retidos na Outbox. Em seguida processa as mensagens do RabbitMQ. Esse replay usa os mesmos recibos e funciona também após reconexão. Checagens anteriores ao D4 são anteriores ao histórico de eventos disponível. Monitores sem eventos retornam contadores zerados e métricas nulas. A consulta usa o cadastro do monitor para autorização, e a exclusão do cadastro remove em cascata a projeção e seus recibos.
