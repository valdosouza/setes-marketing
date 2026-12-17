# Handoff

- **Atualização.** 2026-12-17, Codex.
- **Base Git.** `main`, `0d0b9a6` na abertura, sincronizada com a referência local `origin/main`. O checkout estava limpo.
- **Objetivo da sessão.** Auditar a implementação, os requisitos e a documentação, e preparar a retomada entre Codex e Claude Code.
- **Última entrega funcional.** Carrossel de dois slides na fila existente. No bot de teste local, o ajuste gerou e entregou a versão 3 da ideia 1. A aprovação registrou um evento no MySQL e Rodrigo confirmou a mensagem no Telegram.
- **Atividade documental.** README reorganizado. Entradas compartilhadas em `AGENTS.md` e `CLAUDE.md`. Navegação, arquitetura, desenvolvimento, progresso, decisões e requisitos em [docs/](../README.md#documentação).
- **Entrega.** A revisão contém somente documentação. Consulte `git log -1 -- docs/handoff.md` para identificar o commit que publicou esta retomada.
- **Decisão da sessão.** Usar o Git como memória da implementação e retomada. Manter os documentos de origem e referenciar o Vault para requisitos e ratificações. Claude Code importa as regras de `AGENTS.md`.
- **Verificações.** Em Node.js 24.22.0 e pnpm 11.25.0, build e lint passaram. A suíte com MySQL e Redis locais teve 107 testes aprovados e 1 ignorado, o MCP Inspector opcional. A primeira tentativa usou um nome de schema fora do contrato da suíte. O novo schema com sufixo alfanumérico foi aceito e os schemas descartáveis foram limpos. Links relativos e diff da documentação foram conferidos.
- **Pendências para confirmar.** O estado atual da SaveInCloud, o Chromium no nó e o aceite de uma semana real por Valdo seguem sem verificação nesta auditoria. Também falta observar o carregamento das instruções em uma sessão real do Claude Code. Consulte [progresso](progress.md) para as decisões editoriais abertas.
- **Próxima ação.** Quando Valdo disponibilizar o nó, rodar o [ensaio de Chromium](../deploy/saveincloud/teste-chromium-no.sh) e registrar o resultado antes de habilitar arte lá. Enquanto isso, a F6 tem trabalho local no endpoint `/health` descrito no [repasse](repasse-f6.md).

Para retomar, confira o diff e leia somente a [especificação da tarefa](specifications/README.md).
