# ADR 0008 — Entrega contínua de imagens

## Status

Aceito

## Contexto

O Gateway, o Núcleo e Incidentes têm Dockerfiles independentes, e a CI já constrói as imagens e valida uma composição com smoke test. O D8 requer uma cadeia reproduzível de entrega. O ambiente de implantação ainda não foi escolhido; portanto, esta decisão prepara os artefatos sem iniciar serviços em um host.

## Decisão

- Manter a CI responsável por lint, contratos, persistência, testes, builds e smoke do Compose.
- Depois de uma execução bem-sucedida da CI em um push para `main`, construir uma imagem para cada serviço e publicá-las no GitHub Container Registry.
- Publicar imagens para `linux/amd64` e `linux/arm64`, com uma tag imutável igual ao SHA do commit validado.
- Dar permissão `packages: write` somente ao job de publicação. Usar o `GITHUB_TOKEN` fornecido pelo Actions; nenhum segredo da aplicação entra no build.
- Não implantar as imagens automaticamente. Escolha do host, configuração de runtime, TLS, segredos e ativação ficam para uma decisão posterior.
- Antes de uma implantação futura, salvar e conferir backups dos dois bancos e aplicar migrations compatíveis em uma única etapa controlada, seguindo expandir e contrair.

## Consequências

Os três artefatos são reproduzíveis e vinculados ao commit aprovado pela CI, prontos para uma etapa de implantação que será definida depois. A publicação não comprova funcionamento em um host nem substitui smoke, health checks ou estratégia de rollback no ambiente alvo. Os procedimentos de segredos e migrations estão no [guia operacional](../operations.md).
