# ADR 0005 — SAGA orquestrada para monitor e alertas

Um monitor com política de alertas escolhida pelo usuário só entra em operação após Incidentes confirmar a configuração. O Núcleo orquestra a sequência e conserva o estado consultável. Essa escolha concentra o prazo e as decisões de compensação num só lugar. Cada banco efetua apenas transações locais.

1. `POST /api/monitors/provisioning` cria a reserva e enfileira `alert.configure.v1`. A resposta `202` indica o endereço de acompanhamento.
2. Incidentes grava a política `EMAIL` ou `NONE` e sua confirmação na Outbox local. Uma solicitação de `WEBHOOK` recebe uma rejeição de domínio porque esse canal ainda não está disponível.
3. O Núcleo promove a reserva a monitor ativo na confirmação. Na rejeição, no vencimento de 30 segundos ou se a conta tiver sido removida, libera a reserva e publica `alert.cancel.v1`.
4. Incidentes desativa a configuração em uma transação que grava o recibo de cancelamento. O Núcleo finaliza o estado `COMPENSATED` quando recebe esse recibo.

Os estados persistidos e os locks por tentativa protegem contra reentrega e disputa entre expiração e confirmação. Incidentes mantém um registro `CANCELLED` para impedir que um pedido antigo volte a ativar a política. Enquanto Incidentes está fora do ar, a reserva já pode ter sido liberada e o status fica em `COMPENSATING` até o recibo remoto. Cada tentativa tem seu próprio identificador.
