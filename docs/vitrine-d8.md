# Vitrine do D8 · Entrega e operação

## Preparação

Esta vitrine usa um projeto Docker Compose descartável para demonstrar falha e recuperação. Ela não pressupõe uma hospedagem nem altera um ambiente compartilhado. Prepare o `.env` conforme o [README](../README.md#executar-com-docker-compose), abra a aba Actions para mostrar a CI e o workflow de entrega ao GHCR, e use um terminal na raiz do repositório.

No PowerShell:

```powershell
$env:COMPOSE_PROJECT_NAME = 'uptime_pi_vitrine_d8'
$env:GATEWAY_PORT = '3308'
$env:GATEWAY_URL = 'http://127.0.0.1:3308'
docker compose up -d --build --wait
node scripts/smoke-compose.mjs --chaos
```

No Bash, use os mesmos valores com `export` antes dos comandos. O nome de projeto próprio impede que o ensaio pare serviços de outra composição.

O ensaio para o contêiner `incidents` e o inicia novamente. Mesmo se uma etapa falhar, confira `docker compose ps` e os logs. Ao terminar, apague somente o projeto descartável da vitrine:

```powershell
docker compose down --volumes
```

## Roteiro de seis minutos

| Tempo | Demonstração |
|---|---|
| 0:00–1:00 | Explique a entrega: a CI valida código e Compose; depois da CI verde em `main`, o CD publica imagens multi-arquitetura identificadas pelo SHA. Não há atualização automática de um host. |
| 1:00–1:40 | Mostre no README como criar a configuração local e iniciar uma composição do zero. Mostre que `.env` é local e que os valores demonstrativos não devem ser reutilizados em produção. |
| 1:40–3:00 | Execute `node scripts/smoke-compose.mjs --chaos`. O ensaio para Incidentes: a consulta combinada falha com `502` ou `504`, mas o health check e a consulta do Núcleo continuam respondendo `200`. |
| 3:00–4:30 | Incidentes volta, e a consulta retorna o mesmo registro. O ensaio interrompe Incidentes novamente durante o provisionamento; a SAGA passa por `COMPENSATING` e termina `COMPENSATED` depois da recuperação, sem criar o monitor. |
| 4:30–5:30 | Mostre o workflow de CD e o SHA das imagens no GHCR. Explique o escopo mínimo do `GITHUB_TOKEN` e que nenhum segredo da aplicação é incorporado às imagens. |
| 5:30–6:00 | Resuma o procedimento planejado para backups e migrations e aponte os limites que ainda dependem da escolha do ambiente de implantação. |

## Evidências esperadas

- O Gateway segue disponível durante a interrupção de Incidentes.
- A falha da consulta combinada é explícita e temporária; o Núcleo continua operacional.
- Após o serviço voltar, a consulta devolve o registro original.
- A SAGA registra `COMPENSATING`, conclui `COMPENSATED` após o recibo de compensação e não deixa monitor parcialmente provisionado.
- O CD publica as três imagens apenas para um push em `main` cuja execução completa da CI terminou com sucesso. Cada artefato aponta para o SHA validado.
- O ensaio limpa seus registros e reinicia Incidentes no bloco `finally`; a remoção do projeto descartável apaga bancos e filas de demonstração.

O workflow e a política de entrega estão no [ADR 0008](adr/0008-entrega-de-imagens.md). O estado de operação e o procedimento para segredos e migrations estão em [Operação local](operations.md).
