# Visão do produto · Uptime Core PI

## Problema e público-alvo

A indisponibilidade de APIs e serviços web sem aviso pode afetar receita e operação. Muitas equipes descobrem uma falha pelo relato de clientes. O Uptime Core PI atende engenheiros de software, equipes de DevOps e administradores de sistemas que precisam verificar disponibilidade e investigar ocorrências.

## Escopo atual

Usuários autenticados cadastram URLs HTTP ou HTTPS acessíveis publicamente e configuram seus intervalos. A aplicação checa alvos ativos, guarda tempo de resposta e registra indisponibilidades e recuperações. Administradores consultam monitores, execuções, incidentes e alertas. A recuperação de senha usa SMTP. Os alertas operacionais de e-mail são simulados e persistidos.

## Fluxo que atravessa contextos

1. **Identidade e acesso** autentica o usuário que cadastra o monitor.
2. **Monitoramento** agenda, realiza e registra as verificações HTTP.
3. **Incidentes** abre uma ocorrência na primeira falha e a resolve quando o alvo volta a responder.
4. **Notificações** registra alertas nas transições automáticas. Cada monitor tem no máximo um incidente aberto. As falhas repetidas mantêm o incidente aberto até a recuperação.

O produto tem uma entrada pública única e dois serviços implantáveis, com [contextos delimitados](architecture.md). O Núcleo comunica os resultados a Incidentes pelo RabbitMQ. A transição do incidente e seu alerta simulado são registrados juntos.

## Provisionamento com política de alertas

A [SAGA do D5](adr/0005-saga-provisionamento.md) permite cadastrar um monitor com alerta simulado por e-mail ou com notificações desativadas. O Núcleo reserva nome, URL e intervalo. O monitor entra na agenda após Incidentes confirmar a política. Em caso de rejeição ou prazo excedido, o Núcleo libera a reserva e solicita o cancelamento da política.

A [consulta de disponibilidade do D6](adr/0006-projecao-disponibilidade.md) apresenta ao dono ou a um administrador o total de checagens, a taxa de sucesso, a latência média e a última amostra do monitor.
