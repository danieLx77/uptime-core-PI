# SonarQube Cloud

O job de persistência da [CI](../.github/workflows/ci.yml) gera o LCOV com Jest. O scanner analisa os serviços e o Gateway. A configuração também inclui o pacote de mensageria quando ele existe na revisão analisada e exclui os clientes Prisma gerados. [Configuração do scanner](../sonar-project.properties)

1. Importe `danieLx77/uptime-core-PI` no SonarQube Cloud. Selecione análise por GitHub Actions e desative a análise automática do projeto.
2. Em **Settings → Secrets and variables → Actions**, cadastre as variáveis `SONAR_ORGANIZATION` e `SONAR_PROJECT_KEY` com as chaves do projeto. Salve o token de análise como secret `SONAR_TOKEN`.
3. Execute a primeira análise na `main`. Acompanhe a cobertura e o Quality Gate no painel do projeto. A CI também pode analisar PRs abertos a partir do próprio repositório.

O scanner aguarda o Quality Gate e a etapa falha se o gate reprovar. Com a configuração incompleta ou em PRs de forks, a etapa é ignorada e a suíte da API roda normalmente. [Integração com GitHub Actions](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud)
