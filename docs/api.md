# API HTTP do Uptime Core PI

O Gateway é a entrada pública. Use `http://localhost:3000` no Compose padrão. O Swagger em `/api/docs/` permite alternar entre Núcleo e Incidentes, inserir um JWT e fazer requisições.

- [OpenAPI do Núcleo](../services/core/openapi/openapi.json) e [OpenAPI de Incidentes](../services/incidents/openapi/openapi.json)
- Para testar no Insomnia, importe os contratos atuais por `/api/docs/core.json` e `/api/docs/incidents.json`, usando a origem do Gateway como servidor. A [coleção histórica do D2](insomnia/UptimeCore_API_Insomnia_Collection.yaml) pertence à versão do monólito.

## Mapa das rotas

| Grupo | Métodos e caminhos | Acesso |
|---|---|---|
| Estado e apresentação | `GET /`, `GET /api`, `GET /api/health`, `GET /gateway/health` | Público |
| Documentação | `GET /api/docs/`, `GET /api/docs/core.json`, `GET /api/docs/incidents.json` | Público |
| Autenticação | `POST /api/auth/register`, `/login`, `/forgot-password`, `/reset-password` sob `/api/auth` | Público |
| Usuários | `GET /api/users` e `GET`, `PUT`, `DELETE /api/users/{id}` | JWT, com permissões do perfil |
| Monitores | `GET`, `POST /api/monitors` e `GET`, `PUT`, `DELETE /api/monitors/{id}` | JWT, com permissões do cadastro |
| Provisionamento D5 | `POST /api/monitors/provisioning` e `GET /api/monitors/provisioning/{id}` | JWT, consulta pelo dono da tentativa |
| Disponibilidade D6 | `GET /api/monitors/{id}/availability` | JWT do dono ou administrador |
| Estado administrativo | `GET /api/admin/status` | Admin |
| Execuções | `GET /api/admin/check-executions` e `GET`, `DELETE /api/admin/check-executions/{id}` | Admin |
| Incidentes | `GET /api/admin/incidents`, `GET`, `DELETE /api/admin/incidents/{id}`, `PATCH /api/admin/incidents/{id}/resolve` e `/reopen` | Admin |
| Alertas | `GET /api/admin/alerts` e `GET`, `DELETE /api/admin/alerts/{id}` | Admin |
| Comunicação entre serviços | `POST /internal/monitors/query` no Núcleo e `POST /internal/check-results` em Incidentes | `X-Service-Token`, na origem interna |

`POST /internal/check-results` atende clientes internos legados. No D4, o scheduler grava a execução e publica `check.recorded.v1` pela Outbox. O Gateway retorna `404` para caminhos internos. Consulte os detalhes da entrega em [Serviços e comunicação](services.md).

## Exercitar as rotas no PowerShell

Com o Compose rodando, crie uma conta descartável e obtenha seu JWT. Ajuste a porta se a vitrine usar `GATEWAY_PORT`.

```powershell
$base = 'http://127.0.0.1:3000'
$account = @{
  name = 'Teste de rotas'
  email = "rotas-$([guid]::NewGuid())@example.test"
  password = [guid]::NewGuid().ToString()
}
$user = Invoke-RestMethod "$base/api/auth/register" -Method Post -ContentType 'application/json' -Body ($account | ConvertTo-Json)
$login = @{ email = $account.email; password = $account.password } | ConvertTo-Json
$session = Invoke-RestMethod "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body $login
$headers = @{ Authorization = "Bearer $($session.token)" }
```

Faça um `POST` com a política de alerta e leia o endereço devolvido no cabeçalho `Location`.

```powershell
$payload = @{
  name = 'Monitor de teste'
  url = 'https://monitor.example.invalid'
  interval_minutes = 59
  alertChannel = 'EMAIL'
} | ConvertTo-Json
$response = Invoke-WebRequest -UseBasicParsing "$base/api/monitors/provisioning" -Method Post -Headers $headers -ContentType 'application/json' -Body $payload
$response.StatusCode
$location = [string]$response.Headers['Location']
$location
$provisioning = Invoke-RestMethod "$base$location" -Headers $headers
$provisioning
```

- `202` identifica a reserva criada. Enquanto o fluxo está em `PENDING`, consulte novamente o mesmo `Location`. O estado `COMPLETED` traz o `monitorId` do cadastro. Os canais `EMAIL` e `NONE` são aceitos por Incidentes.
- Uma solicitação de `WEBHOOK` recebe `202` e evolui para `COMPENSATED` com `CHANNEL_UNAVAILABLE`. Se Incidentes permanecer indisponível até vencerem os 30 segundos, a tentativa entra em `COMPENSATING` com `TIMEOUT` e termina após o recibo remoto.
- Dados inválidos retornam `400`. Credencial ausente ou inválida retorna `401`. Uma tentativa inexistente ou de outro usuário retorna `404`.

Após `COMPLETED`, faça a leitura com o dono da tentativa.

```powershell
$monitorId = $provisioning.monitorId
Invoke-RestMethod "$base/api/monitors/$monitorId" -Headers $headers
Invoke-RestMethod "$base/api/monitors/$monitorId/availability" -Headers $headers
```

O resumo retorna `200` com `totalChecks`, `successfulChecks`, `failedChecks`, `uptimePercent`, `averageResponseTimeMs` e `lastCheck`. Sem eventos projetados, os contadores vêm zerados e as métricas e última checagem vêm nulas. As métricas incluem eventos desde o D4 e refletem a consistência eventual. Para verificar métricas preenchidas com duas checagens determinísticas, rode `node scripts/smoke-compose.mjs --d6` no [projeto descartável](testes.md#testes-ao-vivo-com-compose). O endpoint devolve `404` para cadastro inexistente ou de outro dono e `401` sem JWT válido.

O alvo `monitor.example.invalid` serve ao cadastro de teste. Ao concluir, remova a conta descartável com `Invoke-RestMethod "$base/api/users/$($user.id)" -Method Delete -Headers $headers`. A exclusão do usuário remove seus cadastros por cascata.

## Erros operacionais

- O Gateway devolve `502` se a conexão com o serviço falhar e `504` ao atingir o prazo.
- Incidentes pode devolver `503` quando depende do Núcleo para completar o histórico. Um cadastro removido aparece como `monitor: null` em uma resposta bem-sucedida.
- A reabertura administrativa que conflita com outra ocorrência aberta retorna `409`. Cadastro ou edição com URL proibida retorna `400`.

A [documentação dos testes](testes.md) mostra os comandos, os ambientes e a cobertura por fluxo. A CI confere 34 operações nos dois OpenAPI e valida respostas selecionadas em execução.
