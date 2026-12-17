# Instruções do setes-marketing

O projeto automatiza a preparação de conteúdo para Instagram, com isolamento por cliente e aprovação humana. A Setes é o primeiro cliente.

## Ao iniciar uma sessão

1. Leia este arquivo e [docs/handoff.md](docs/handoff.md).
2. Confira `git status --short --branch`, o commit atual e o diff relevante. Compare com o handoff e preserve alterações locais.
3. Identifique o objetivo do usuário. Consulte [progresso](docs/progress.md) se precisar situar a tarefa.
4. Busque os arquivos afetados com `rg` e `git diff`. Leia só as [especificações](docs/specifications/README.md) e o código relacionados. Use [arquitetura](docs/architecture.md) e [desenvolvimento](docs/development.md) sob demanda. Uma auditoria completa só cabe quando a tarefa exige.

## Como trabalhar

- Use o repositório como memória compartilhada da implementação. Consulte [decisões](docs/decisions.md) e a origem no Vault quando a tarefa envolver requisitos pendentes.
- Antes de mudar comportamento, identifique a especificação e os critérios de aceite. Registre a lacuna se a regra estiver em aberto e preserve as decisões já aprovadas.
- Mantenha regras de negócio no core. Preserve `TenantContext`, o escopo das consultas, os papéis e a aprovação humana. Use os serviços e padrões TypeScript/ESM existentes e valide entradas com Zod nas fronteiras.
- Preserve compatibilidade com dados existentes. Novas alterações no DDL usam migração versionada. Valide retries e transações quando a mudança afeta estado ou entrega.
- Mantenha o texto dos documentos em português do Brasil e a nomenclatura do módulo que estiver alterando. Faça mudanças pequenas dentro da tarefa.
- Mantenha `.env`, mídia, chaves, tokens e dados do cliente fora do Git e dos registros. Commit, push, mudança de branch e deploy dependem de autorização.
- Para código, rode as verificações aplicáveis com `pnpm build`, `pnpm lint` e `pnpm test`. Consulte [desenvolvimento](docs/development.md#validação) para testes de integração e cobertura. Para documentação, valide os links, comandos citados e o diff.

## Ao concluir ou passar o trabalho

1. Atualize [o handoff](docs/handoff.md) no encerramento e após marcos de tarefas longas. Substitua o conteúdo obsoleto e registre base Git, mudanças locais, evidência, dúvidas e a próxima ação.
2. Atualize [o progresso](docs/progress.md) quando mudar o andamento geral e [as decisões](docs/decisions.md) quando houver decisão nova. Atualize arquitetura e especificações quando o que elas descrevem mudar.
3. Informe os testes executados, os resultados reais, o que ficou sem verificação e a próxima ação. Deixe no handoff só o contexto necessário para quem assume.

Economize contexto com buscas e diffs direcionados. Referencie documentos e código existentes, sem colar arquivos ou logs. Ignore dependências instaladas, builds e binários nas buscas de rotina. Confirme no código as informações das quais a tarefa depende.
