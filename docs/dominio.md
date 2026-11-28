# Domínio de monitoramento

O Uptime Core PI ajuda desenvolvedores, DevOps e administradores a acompanhar disponibilidade de serviços HTTP. Um usuário configura o alvo. O scheduler aplica o intervalo, e o administrador consulta as execuções, incidentes e alertas. O servidor monitorado responde à verificação com um status HTTP ou falha de transporte. SMTP atende à recuperação de conta.

## Glossário

| Termo | Significado no produto |
|---|---|
| Monitor | Cadastro de uma URL com dono, nome, intervalo e estado ativo ou pausado |
| Checagem | Uma tentativa HTTP de consultar o alvo. Seu resultado inclui disponibilidade, código quando recebido, latência e motivo de falha |
| Execução de checagem | Registro persistido de uma checagem. Guarda código HTTP ou `null` e tempo de resposta |
| Intervalo | Frequência avaliada pelo módulo do minuto da hora. A cada tick, só monitores ativos elegíveis são selecionados |
| Disponibilidade | Sucesso da requisição segundo o comportamento padrão do Axios, com timeout de dez segundos configurado |
| Incidente | Registro operacional de indisponibilidade, com estados `OPEN` e `RESOLVED` |
| Alerta | Registro da notificação operacional simulada. Identifica o monitor, a transição associada e a mensagem |
| Usuário e administrador | Identidade autenticada por JWT. A role de administrador permite acessar o histórico operacional e executar as ações administrativas existentes |

Uma execução é um fato pontual. Um incidente representa um período de indisponibilidade. O resultado da checagem inclui nome do dono, nome do monitor e URL para montar a mensagem simulada de alerta.

## Regras verificadas no código

- Monitores ativos são selecionados por `minuto % intervalo === 0` e processados sequencialmente no ciclo. Falhas são isoladas por monitor.
- A execução e seu evento são gravados juntos. A primeira falha sem incidente aberto inicia uma ocorrência. A falha seguinte a mantém aberta e a recuperação a resolve.
- A abertura e a recuperação automáticas persistem alerta simulado quando a política permite. A política `NONE` suprime alertas do monitor provisionado. A resolução e a reabertura administrativas preservam seu comportamento direto.
- O dono pode gerenciar seus monitores. Administradores têm as permissões previstas nas rotas e nos controllers. O histórico operacional exige autenticação e role de administrador.
- Há no máximo um incidente aberto por monitor. A transição vencedora e seu alerta são gravados junto com o recibo da checagem. O cron pula um tick enquanto o anterior ainda está em execução na mesma instância.
- A reserva do provisionamento só vira um cadastro ativo após a confirmação da política. A disponibilidade consulta contadores alimentados por eventos, com consistência eventual.

## Event Storming preliminar

Modelagem técnica derivada da implementação e dos testes. Os fatos operacionais das checagens e as etapas de provisionamento passam pelo RabbitMQ, com transações locais por serviço.

| Ator ou política | Comando | Fato conceitual | Regra ou reação | Contexto |
|---|---|---|---|---|
| Usuário autenticado | Cadastrar monitor | Monitor cadastrado | Associa dono, URL e intervalo | Monitoramento |
| Tick do scheduler | Executar checagem elegível | Checagem executada | Requisição ao alvo HTTP e gravação do resultado | Monitoramento |
| Resultado de falha | Avaliar disponibilidade | Incidente aberto quando não há ocorrência aberta | Falha repetida conserva ocorrência existente | Incidentes |
| Resultado de sucesso | Avaliar disponibilidade | Incidente resolvido se havia ocorrência aberta | Grava data de resolução | Incidentes |
| Transição automática | Registrar alerta | Alerta registrado | Monta mensagem e simula entrega | Notificações |
| Administrador | Resolver ou reabrir ocorrência | Incidente alterado manualmente | Exige role administrativa e estado compatível | Incidentes |
| Usuário autenticado | Solicitar provisionamento | Reserva criada | O monitor aguarda confirmação da política de alerta | Monitoramento |
| Prazo ou rejeição da política | Cancelar provisionamento | Reserva liberada e política cancelada | O estado termina após o recibo de Incidentes | Monitoramento e Notificações |
| Evento de checagem | Atualizar resumo | Disponibilidade projetada | Deduplica pelo ID da execução e preserva a última checagem | Monitoramento |
| Usuário | Solicitar recuperação | Token de recuperação gerado | Persiste token temporário e aciona SMTP | Identidade e acesso |

Os cenários e o encadeamento técnico estão no [fluxo de monitoramento](services.md).

O Núcleo possui usuários, monitores, execuções e a projeção de disponibilidade. Incidentes possui ocorrências, alertas e políticas e referencia monitores por ID. A política de rede pode recusar um destino antes de produzir uma checagem. Eventos pendentes aguardam o broker e reentregas da mesma execução reutilizam o recibo.
