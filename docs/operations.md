# Operação local do Uptime Core PI

O [README](../README.md) descreve o Compose local. O [guia de desenvolvimento](development.md) cobre migração e configuração.

| Componente | Rede | Porta | Saúde |
|---|---|---|---|
| Gateway | edge | 3000 publicada | `GET /gateway/health` |
| Núcleo | edge, core-data, messaging | 3001 interna | `GET /api/health` |
| Incidentes | edge, incidents-data, messaging | 3002 interna | `GET /api/health` |
| PostgreSQL Núcleo | core-data | 5432 interna | `pg_isready` |
| PostgreSQL Incidentes | incidents-data | 5432 interna | `pg_isready` |
| RabbitMQ | messaging | 5672 interna | `rabbitmq-diagnostics -q check_port_connectivity` |

## Resiliência e rastreamento

O Gateway mantém um Circuit Breaker separado para Núcleo e Incidentes. Após três falhas consecutivas de transporte (`502` ou `504`), o circuito rejeita novas chamadas por cinco segundos com `503` e o cabeçalho `Retry-After`. Um `503` emitido pelo serviço não conta como falha do próprio serviço: pode indicar que uma dependência dele está indisponível. Depois do intervalo, o Gateway permite uma chamada de prova; uma resposta disponível fecha o circuito. O Gateway nunca repete automaticamente uma escrita.

Incidentes repete uma vez a consulta interna somente de leitura ao Núcleo, com espera curta e timeout total de três segundos. Quando a dependência continua indisponível, a API responde `503`.

Toda requisição HTTP recebe `x-correlation-id` (gerado pelo Gateway se ausente ou inválido). O Gateway propaga também o contexto W3C `traceparent`; cada serviço registra um span JSON contendo `traceId`, `spanId`, `parentSpanId`, duração e status. Os logs da aplicação usam o mesmo `correlationId`. Em desenvolvimento, acompanhe a cadeia com:

```bash
docker compose logs --tail 100 gateway core incidents
```

Filtre a saída por `correlationId` para agrupar os spans da chamada. O health check informa se a API responde; ele não verifica o estado do broker, que pode estar indisponível enquanto a Outbox aguarda publicação.

Cada serviço aguarda a saúde de seu banco antes de aplicar migrations. Os health checks HTTP verificam a capacidade de responder. O smoke do Compose exercita cadastro, login e persistência pelo Gateway. O fluxo de checagem com dois bancos usa alvos locais em testes. Reinicie uma unidade com `docker compose restart core` ou `docker compose restart incidents` e espere a saúde voltar via `docker compose up -d --wait`.

O Gateway devolve `502` se o serviço estiver indisponível e `504` ao atingir oito segundos. A consulta de monitores feita por Incidentes ao Núcleo tem três segundos por lote. Um erro de composição do histórico retorna `503`. Os health checks HTTP continuam indicando que a API responde durante uma interrupção do broker. Nesse intervalo, os eventos persistidos aguardam na Outbox.

O Compose usa credenciais de desenvolvimento separadas, volumes e redes de persistência privadas. Gere chaves fora do Git. Antes de expor o ambiente, defina limites de saída e TLS conforme a plataforma. Consulte os [testes automatizados](testes.md) para reproduzir as verificações da CI.

## Segredos fora do Git

O `.env` é configuração local e está ignorado pelo Git. O `.env.example` contém apenas marcadores e credenciais de desenvolvimento; não reutilize esses valores em um ambiente hospedado. Injete os valores no armazenamento de segredos do host em tempo de execução; não os grave no repositório, em argumentos de build, nas imagens Docker ou nos logs.

Os valores sensíveis incluem `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN`, as credenciais de cada PostgreSQL, usuário e senha do RabbitMQ e, se habilitado, as credenciais SMTP. Gere valores aleatórios próprios para cada ambiente e mantenha `JWT_SECRET` e `INTERNAL_SERVICE_TOKEN` distintos. A CI usa credenciais fixas exclusivamente para bancos e serviços descartáveis dos testes.

O workflow de entrega usa somente o `GITHUB_TOKEN` de curta duração, com permissão `packages: write` no job que publica as imagens. Nenhum segredo de aplicação é necessário para construir os artefatos.

## Preparar uma mudança de schema

Os bancos pertencem a serviços diferentes. Antes de uma implantação futura:

1. Gere e confira um backup independente do banco do Núcleo e do banco de Incidentes; confirme que ambos podem ser restaurados em uma instância descartável.
2. Revise as migrations dos dois serviços. Prefira a sequência expandir e contrair: adicione estruturas compatíveis primeiro, mova a aplicação para usá-las e remova estruturas antigas em uma alteração posterior.
3. Execute `npm run db:migrate` uma vez como etapa controlada antes de iniciar as novas versões dos serviços. O comando raiz aplica as migrations de cada workspace usando `CORE_DATABASE_URL` e `INCIDENTS_DATABASE_URL`; a execução precisa alcançar os dois bancos corretos.
4. Só prossiga quando a migration dos dois bancos terminar. Em seguida, valide health checks e o smoke pelo Gateway.

Não execute migrations destrutivas em paralelo com réplicas antigas da aplicação. Se uma versão anterior ainda for compatível com o schema expandido, reverta primeiro a aplicação. Se o schema já tiver removido dados ou estruturas incompatíveis, restaure os backups conforme o procedimento do ambiente; não use `prisma migrate reset` em bancos persistentes.

O Compose local ainda aplica migrations no comando de inicialização de cada serviço. A implantação futura deve executar o comando acima como tarefa única, não depender de vários processos da aplicação competindo para migrar o mesmo banco. A configuração do host e a execução real do deploy não fazem parte deste roteiro.

## Ciclos de monitoramento

O Compose sobe uma instância do Núcleo. `node-cron` 4.2.1 impede sobreposição no processo e emite eventos de execução perdida e de sobreposição. Procure nos logs do Núcleo pelo início e pelo encerramento de cada ciclo, pelo tempo total em milissegundos e pelos avisos de tick descartado por sobreposição ou tick perdido. O aviso de tick perdido não informa o horário exato, pois a biblioteca pode reportar o próximo horário calculado em vez do horário perdido. Os erros de consulta e de checagem continuam registrados.

Um ciclo longo pode fazer uma verificação perder o horário previsto. Os ticks descartados ficam nos logs. A entrega assíncrona do D4 permite encerrar o trabalho local após o commit da checagem e da Outbox. Sondagens lentas ainda podem alongar o ciclo.

## Filas e acompanhamento

```bash
docker compose logs --tail 60 core incidents rabbitmq
docker compose exec rabbitmq su-exec rabbitmq rabbitmqctl -q list_queues name messages consumers
```

`uptime.invalid` recebe mensagens com envelope ou conteúdo inválido. `uptime.incidents.checks` recebe as checagens e `uptime.core.availability` alimenta a projeção. As filas de provisionamento transportam os comandos e recibos da SAGA. Durante uma interrupção de Incidentes, a tentativa que expirou fica em `COMPENSATING` até o recibo de cancelamento. Exercite essas falhas nos [cenários descartáveis](testes.md#testes-ao-vivo-com-compose).
