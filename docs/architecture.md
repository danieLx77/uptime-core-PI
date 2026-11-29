# Arquitetura do Uptime Core PI

O Uptime Core PI atende operadores que cadastram serviços HTTP e administradores que investigam indisponibilidades. O [ADR 0002](adr/0002-decomposicao-d3.md) registra a decomposição e o [ADR 0003](adr/0003-garantias-do-monitoramento.md) registra as proteções de domínio.

## C4 · Contexto e contêineres

```mermaid
flowchart TD
    Operator["Operador e administrador"] --> PI["Uptime Core PI"]
    PI --> Target["Serviço HTTP monitorado"]
    PI --> Mail["Servidor SMTP de recuperação"]
```

```mermaid
flowchart TD
    User["Cliente HTTP"] --> Gateway["Gateway · Express"]
    Gateway --> Core["Núcleo · Express e cron"]
    Gateway --> Incidents["Incidentes · Express"]
    Incidents -->|Consulta interna de monitores| Core
    Core <-->|AMQP| Broker["RabbitMQ"]
    Incidents <-->|AMQP| Broker
    Core --> CoreDB[("PostgreSQL Núcleo")]
    Incidents --> IncDB[("PostgreSQL Incidentes")]
    Core --> Target["Alvo HTTP e SMTP"]
```

## C4 · Componentes e mapa de contextos

```mermaid
flowchart TD
    subgraph Core["Núcleo"]
      Identity["Identidade e acesso"]
      Monitoring["Monitoramento"]
      CoreFlow["Composição HTTP, scheduler e mensageria"]
      CoreFlow --> Identity
      CoreFlow --> Monitoring
    end
    subgraph Ops["Incidentes"]
      Intake["Composição HTTP e consumidores"]
      Lifecycle["Incidentes"]
      Notifications["Notificações"]
      Intake --> Lifecycle
      Intake --> Notifications
    end
    CoreFlow <-->|Checagens e SAGA| Broker["RabbitMQ"]
    Intake <-->|Checagens e SAGA| Broker
    Intake -->|Projeção em lote| CoreFlow
```

| Contexto | Serviço e dados | Fronteira |
|---|---|---|
| Identidade e acesso | Núcleo, `User` | Usuários, JWT, autorização e recuperação via SMTP |
| Monitoramento | Núcleo, monitores, execuções, reservas e projeção | Cadastro, política de destinos, scheduler, Outbox, orquestração de provisionamento e consulta de disponibilidade |
| Incidentes | Incidentes, ocorrências e recibos de checagem | Consumo idempotente, transições automáticas, operações administrativas e histórico |
| Notificações | Incidentes, alertas e políticas | Configuração do canal pelo participante da SAGA, registro de alerta simulado e consulta operacional |

O Núcleo preserva as cascatas entre usuários, monitores e execuções. Incidentes preserva a FK de alertas para incidentes dentro do próprio PostgreSQL, com `SET NULL` na exclusão. `monitorId` é uma referência externa, sem FK. Ao excluir o cadastro, o Núcleo remove suas execuções e a outra unidade mantém o histórico operacional. Respostas enriquecidas usam `monitor: null` para registros cujo cadastro deixou de existir. Consultas combinadas deduplicam IDs e consultam o Núcleo em lotes de 500. O Gateway só encaminha, sem cliente Prisma.

O guard verifica imports estáticos, ciclos por proibição de imports entre contextos, acesso à persistência, reexports e imports entre unidades. O ponto de configuração Prisma de cada serviço é o único consumidor do cliente gerado daquele serviço. A configuração do banco não é um contrato público. A checagem estática cobre JavaScript em produção e mantém imports dinâmicos e comportamento em runtime fora de seu alcance.

## Sequências de execução

```mermaid
sequenceDiagram
    participant O as Operador
    participant G as Gateway
    participant N as Núcleo
    participant D as Banco do Núcleo
    O->>G: Login
    G->>N: Encaminha credenciais
    N->>D: Lê identidade e verifica senha
    N-->>O: JWT via Gateway
    O->>G: Cadastro de monitor com JWT
    G->>N: Encaminha JSON e JWT
    N->>D: Valida URL e grava monitor do dono
    N-->>O: 201 via Gateway
```

```mermaid
sequenceDiagram
    participant T as Alvo HTTP
    participant N as Núcleo
    participant D as Banco do Núcleo
    participant R as RabbitMQ
    participant I as Incidentes
    participant B as Banco de Incidentes
    N->>T: Checagem com destino validado
    T-->>N: Resposta ou falha de transporte
    N->>D: Grava CheckExecution e Outbox no mesmo commit
    N->>R: Publica check.recorded.v1 pelo relay
    R-->>N: Confirma publicação
    N->>D: Marca publicação
    R->>I: Entrega evento
    I->>B: Grava recibo, transição e alerta no mesmo commit
    I-->>R: ACK após commit
```

```mermaid
sequenceDiagram
    participant A as Administrador
    participant G as Gateway
    participant I as Incidentes
    participant B as Banco de Incidentes
    participant N as Núcleo
    A->>G: Consulta com JWT
    G->>I: Encaminha método e filtro
    I->>B: Lê ocorrências e alertas
    I->>N: Projeções dos monitores em lote
    N-->>I: Resumos disponíveis
    I-->>A: Histórico via Gateway
```

## Contratos, segurança e consistência

O [OpenAPI do Núcleo](../services/core/openapi/openapi.json) e o [de Incidentes](../services/incidents/openapi/openapi.json) são a fonte dos contratos. As rotas internas usam uma credencial dedicada e ficam fora do Gateway. Cada serviço valida JWT e roles localmente. As credenciais entre serviços não são encaminhadas pelo Gateway. Os clientes internos têm três segundos por operação, e o Gateway tem oito segundos. O [guia operacional](operations.md) descreve os códigos de falha.

Bloqueio de URL, destino de DNS ou redirecionamento não é queda do serviço monitorado. A política usa a resolução efetiva da conexão com validação de todos os endereços, agentes diretos e TLS padrão. Limites, exceção de teste e riscos residuais estão no ADR 0003. O armazenamento de senha segue com bcrypt, e o digest de recuperação é invalidado na mesma instrução que grava a senha nova.

O PostgreSQL impede dois incidentes abertos do mesmo monitor. O Núcleo grava a checagem e a Outbox juntos. Incidentes grava o recibo, a transição e o alerta simulado na mesma transação. A mesma execução pode ser reentregue sem reabrir uma ocorrência resolvida. A SAGA conserva o estado da tentativa durante falhas e a consulta de disponibilidade lê os agregados já materializados. Veja [Serviços e comunicação](services.md).

## Matriz de conformidade

| Critério | Evidência |
|---|---|
| Dois serviços e dois bancos | Workspaces, processos e Dockerfiles separados, invariantes e migrations próprias |
| Contratos OpenAPI | JSON versionado por serviço, validação sintática e estrutural e comparação de rotas na CI |
| Gateway | Encaminhamento HTTP, respostas de indisponibilidade e proteção das rotas internas |
| Docker Compose | Gateway, dois serviços, dois bancos e RabbitMQ com redes separadas e smoke no workflow |
| Contextos e fluxo ponta a ponta | Quatro contextos, PostgreSQL por serviço, Gateway, mensageria e alvo controlado |
| Decisões e CI | ADRs versionados, suites de contrato e persistência, e smoke com Compose |

A [documentação dos testes](testes.md) relaciona as suítes e os ensaios com broker e bancos reais.

## Continuidade

- D4: Monitoramento publica a checagem concluída via Outbox e Incidentes deduplica pelo ID da execução. [ADR 0004](adr/0004-outbox-rabbitmq.md)
- D5: o Núcleo coordena a ativação do monitor e o cancelamento da política de alertas após rejeição ou prazo excedido. [ADR 0005](adr/0005-saga-provisionamento.md)
- D6: uma fila dedicada alimenta a consulta de disponibilidade a partir dos eventos de checagem. [ADR 0006](adr/0006-projecao-disponibilidade.md)
- D7: o Gateway e o cliente interno de Incidentes usam Circuit Breaker, a consulta interna admite retry de leitura, e o contexto W3C correlaciona spans e logs. [ADR 0007](adr/0007-resiliencia-observabilidade.md)
- D8: após a CI verde em `main`, o CD entrega imagens multi-arquitetura do Gateway, Núcleo e Incidentes ao GHCR, identificadas pelo SHA do commit. A implantação em runtime continua fora deste fluxo. O ambiente alvo ainda precisa de TLS, segredos gerenciados, saída de rede controlada e execução planejada das migrations. [ADR 0008](adr/0008-entrega-de-imagens.md)
