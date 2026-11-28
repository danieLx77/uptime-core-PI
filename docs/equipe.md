# 👥 Organização da Equipe

## Integrantes e Papéis

- **Daniel de Jesus Moreira**: Desenvolvedor Backend e Arquitetura.
- **João Pedro Lara**: Desenvolvedor Front-end e Integração de APIs.
- **João Guilherme Santos Ribeiro**: DevOps, Infraestrutura, Testes e Documentação (ADRs).

## Processo e Organização da Equipe

- **Comunicação interna**: Grupo de WhatsApp/Discord para alinhamentos diários e resolução de impedimentos.
- **Gestão de Tarefas**: GitHub Projects com quadro Kanban (To Do, In Progress, Review, Done).
- **Fluxo de Trabalho Git**:
  - A branch `main` permanecerá protegida e sempre estável.
  - O desenvolvimento de cada desafio ocorrerá em branches dedicadas (ex: `desafio-01`, `desafio-02`).
  - Todo código integrado passará por Pull Requests (PR) obrigatoriamente aprovados com o pipeline de CI verde.
- **Reuniões de Alinhamento**:
  - Reunião rápida quinzenal pré-entrega para revisão geral dos entregáveis.

## Cartões dos desafios

O quadro da equipe usa as colunas `Todo`, `In Progress`, `Review` e `Done`. Mova os cartões de D4 a D6 para `Done` conforme os PRs forem integrados à `main`. [Kanban do Uptime Core PI](https://github.com/users/jpedroreiss/projects/1/views/1)

| Desafio | Cartão e evidência | Situação inicial no quadro |
|---|---|---|
| D1 · Fundação | Repositório, visão, documentação e CI. [PR #2](https://github.com/danieLx77/uptime-core-PI/pull/2) | Done |
| D2 · Monólito modular | Contextos e fluxo ponta a ponta. [PR #3](https://github.com/danieLx77/uptime-core-PI/pull/3) | Done |
| D3 · Microsserviços | Núcleo, Incidentes, Gateway, contratos e bancos separados. [PR #4](https://github.com/danieLx77/uptime-core-PI/pull/4) | Done |
| D4 · Mensageria | RabbitMQ, Outbox e consumidor idempotente. [PR #5](https://github.com/danieLx77/uptime-core-PI/pull/5) | Review |
| D5 · SAGA | Provisionamento e compensação com teste de falha. [PR #6](https://github.com/danieLx77/uptime-core-PI/pull/6) | Review |
| D6 · CQRS | Consulta de disponibilidade alimentada por eventos. [PR #7](https://github.com/danieLx77/uptime-core-PI/pull/7) | Review |
| D7 · Resiliência e observabilidade | Circuit breaker, retry, timeouts, rastreamento e Correlation ID. [Issue #8](https://github.com/danieLx77/uptime-core-PI/issues/8) | Todo |
| D8 · Entrega e operação | Deploy, CD, README reproduzível e roteiro de injeção de falhas. [Issue #9](https://github.com/danieLx77/uptime-core-PI/issues/9) | Todo |
