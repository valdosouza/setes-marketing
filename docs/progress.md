# Andamento

Atualizado em 2026-12-31. Estado técnico do código na `main`, base `a82ffc1`. Os aceites da operação e da governança seguem com seus donos.

| Área | Estado observado | Evidência |
|---|---|---|
| F1 · Fundação | Monorepo, MySQL, seis migrações, seed Setes, escopo por cliente, credenciais e administração implementados | [Migrações](../db/migrations/) e [revisão das F1–F5](revisao-fases-1-a-5.md) |
| F2 · Editorial | Ideias, rascunhos, configuração, calendário, cotas, consumo e auditoria implementados | [Core editorial](../packages/marketing-core/src/editorial/) e [correções da revisão](revisao-fases-1-a-5.md#itens-2-a-4--calendário-auditoria-e-aceite-real) |
| F3 · Telegram | Vínculo, captura de texto e anexos, comandos e webhook implementados. Texto e áudio têm evidência de uso real em ensaios anteriores | [Captura](../apps/captura/src/) e [repasse F6](repasse-f6.md) |
| F4 · Fila | Transcrição, classificação, provedores selecionáveis, envio e reenvio de resumo implementados. Áudio real até classificação consta no repasse | [Fila](../apps/orquestrador/src/fila.ts) e [repasse F6](repasse-f6.md) |
| F5 · MCP | Onze ferramentas e recurso editorial pelos transportes stdio e HTTP local. Integração exercitada em MySQL | [MCP](../mcps/ideias/src/server.ts) e [guia semanal](montar-semana.md) |
| F6 · SaveInCloud | Nó atualizado para `a82ffc1` em 2026-12-31, com a migração `0006` e os três processos no ar. Áudio comprovado em versão anterior. Arte habilitada sem verificação no nó | [Handoff](handoff.md) e [repasse F6](repasse-f6.md) |
| Arte no Telegram | Álbum de dois PNGs, legenda, ajuste e aprovação validados com o bot local em 2026-12-17. A ideia 1 chegou à versão 3 e a aprovação apareceu no Telegram e na auditoria. Descarte coberto por teste automatizado | [Handoff](handoff.md) e [teste de carrossel](../apps/orquestrador/test/verificar-carrossel.ts) |
| Publicação e produto | Integração de publicação com a Meta, painel e onboarding seguem planejados. Aprovar no Telegram grava uma decisão editorial | [Especificações e requisitos](specifications/README.md) |

## Pendências e bloqueios

- **Operação F6.** Faltam `/health`, definição da entrada externa do MCP e comprovação de logs estruturados no ambiente. O script de referência do webhook já inclui `callback_query`. O repasse cita registro manual e o utilitário `set-webhook` segue como lacuna de automação. O ambiente voltou ao ar em 2026-12-31. Ao ligar, os processos falharam ao iniciar, provavelmente porque o MySQL ainda não respondia, e só voltaram com o reinício do nó. O código precisa tentar de novo. O Chromium no nó e o registro do webhook com `callback_query` esperam o acesso por Web SSH, que recusa o login. [Repasse F6](repasse-f6.md).
- **Regras da arte.** P-6, P-7 e P-8 foram decididas em 2026-12-31 e esperam código: palavra-chave por série em tabela fixa, série de carrossel no pilar `projeto` e legenda até 1.500 caracteres. Hoje o código usa palavra-chave por pilar, até 900 caracteres e não gera arte no pilar `projeto`. Seguem abertos o nome dessa série e a regra que reconhece o caso `WEB`. O ajuste por texto está implementado. A resposta de DM e a criação de `tb_post` por aprovação seguem fora do fluxo entregue. [Decisões](decisions.md) e [desenho](desenho-artes-aprovacao-telegram.md#9-o-que-está-aberto).
- **Aceites restantes.** Faltam evidência da semana completa no Claude Desktop com Valdo e confirmação de fixtures anonimizadas originadas de eventos reais de texto, voz, áudio e foto. O ensaio local de carrossel usou o bot de teste do Rodrigo. A prova do MCP Inspector desta auditoria está no [handoff](handoff.md).
- **Riscos conhecidos.** O repasse registra uma transcrição real de “Setes” como “SETS”, com classificação correta. A revisão anterior registra o risco de DDL parcial se uma migração com vários `ALTER TABLE` for interrompida. Uma falha entre aceite do Telegram e persistência da confirmação pode repetir o envio em trânsito. [Repasse](repasse-f6.md) · [Revisão](revisao-fases-1-a-5.md) · [Arquitetura](architecture.md#dados-autenticação-e-falhas).
- **Governança.** A árvore de medição ainda referencia o código legado. Com P-4 e P-5 decididas em 2026-12-31, ela será refeita sobre a `main` e a implementação baseada na fila está confirmada. A publicação automática depende das permissões e do aceite de Valdo. [Fontes de governança](specifications/README.md#fontes-no-vault).

Próxima tarefa recomendada: fazer os processos tentarem o MySQL de novo no início, conforme o [handoff](handoff.md). O ensaio do Chromium no nó, com o [script de teste](../deploy/saveincloud/teste-chromium-no.sh), continua obrigatório antes de habilitar as artes no ambiente e espera o Web SSH.
