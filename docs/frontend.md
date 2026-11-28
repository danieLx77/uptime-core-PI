# Vitrine React da API

A interface apresenta o UptimeCore em funcionamento. Ela mostra quais rotas do Gateway respondem e permite operar monitores, acompanhar uma tentativa de provisionamento SAGA e consultar a projeção de disponibilidade. Uma sessão com a role `ADMIN` também consulta incidentes e alertas do monitor selecionado.

O frontend usa React e Vite com Node.js 24. O proxy local encaminha as chamadas HTTP ao Gateway. O navegador recebe apenas o JWT da sessão, mantido em memória até sair ou recarregar a página.

## Executar localmente

Use a branch `frontend-vitrine`, baseada no D6. Configure o `.env` conforme o [README](../README.md#executar-com-docker-compose). Use um projeto Compose descartável se for registrar checagens da demonstração.

```powershell
$env:COMPOSE_PROJECT_NAME = 'uptime_vitrine_web'
docker compose up -d --build --wait
npm.cmd --prefix demo ci
npm.cmd --prefix demo run dev
```

Abra `http://127.0.0.1:5173`. Se a porta do Gateway mudar, defina `DEMO_GATEWAY_URL` com a origem correspondente antes de iniciar o Vite. No Bash, use `export` para configurar as variáveis e `npm` para os comandos.

Para produzir o bundle e testá-lo localmente com o mesmo proxy

```powershell
npm.cmd --prefix demo run build
npm.cmd --prefix demo run preview
```

## Apresentar o projeto

1. Verifique os serviços HTTP e abra o Swagger pelo menu.
2. Crie uma conta descartável ou entre com uma conta do ambiente de demonstração. Cadastre um monitor e selecione-o na projeção CQRS.
3. Inicie outra tentativa com **SAGA · E-mail** e acompanhe `COMPLETED`. Repita com **SAGA · Webhook (rejeição)** para observar `COMPENSATED` e `CHANNEL_UNAVAILABLE`.
4. Para uma projeção reproduzível, use um monitor novo com URL `https://monitor.example.invalid`. Pause o monitor, copie seu ID e registre uma falha e uma recuperação no Compose descartável. A fixture simula o resultado HTTP no ponto de entrada do Núcleo. A Outbox, o RabbitMQ e o consumidor CQRS são reais.

```powershell
npm.cmd --prefix demo run cenario -- ID_DO_MONITOR ciclo
```

Em **Atualizar dados**, a projeção do monitor deve chegar a duas checagens, 50% de disponibilidade e 24 ms de latência média. A última checagem retorna HTTP 200. Use `falha` e `recuperacao` separadamente para mostrar as duas transições. Em **Ver resposta JSON**, compare o painel com o payload da API.

Ao terminar, pare o Vite e remova os volumes apenas do projeto Compose descartável com `docker compose down --volumes`. [Rotas e contratos](api.md) · [Vitrine do D6](vitrine-d6.md)
