# Requisitos e especificações

Use este índice para achar a fonte da tarefa. Os requisitos já existentes permanecem nos documentos de origem. O código e os testes dão a evidência da implementação. As decisões vigentes orientam mudanças de comportamento.

## Por escopo

| Escopo | Requisito e referência | Evidência e uso |
|---|---|---|
| F1 · Fundação | Prompt da etapa 1, seções 3, 5, 6 e 8 (F1), com decisões D-M20 a D-M23 | [Migrações](../../db/migrations/), [revisão de banco e isolamento](../revisao-fases-1-a-5.md) |
| F2 · Core editorial | Prompt da etapa 1, seção 8 (F2) e desenho das transições | [Plano da Setes](../../db/seeds/tenant-setes.json), [core editorial](../../packages/marketing-core/src/editorial/), [revisão](../revisao-fases-1-a-5.md) |
| F3/F4 · Captura e processamento | Prompt da etapa 1, seção 8 (F3/F4). Telegram é o canal desta etapa | [Captura e ensaio](../../README.md#captura-pelo-telegram), [testes do worker](../../apps/orquestrador/test/) |
| F5 · MCP editorial | Prompt da etapa 1, seções 7 e 8 (F5) | [Guia semanal e aceite](../montar-semana.md), [contrato implementado](../../mcps/ideias/src/server.ts) |
| F6 · Ambiente de teste | Prompt da etapa 1, seção 8 (F6) e decisões `SETES-MARKETING#3` e `#5` | [Repasse e operação](../repasse-f6.md), [scripts de referência](../../deploy/saveincloud/) |
| Arte e revisão | [Desenho do carrossel e da aprovação](../desenho-artes-aprovacao-telegram.md), [identidade visual](../identidade-instagram/README.md) e decisões `SETES-MARKETING#2`, `#6` e `#7` | [Uso e flags](../../README.md#carrossel-no-telegram), [teste de integração](../../apps/orquestrador/test/verificar-carrossel.ts) |
| Publicação no Instagram | `PUBLI.E1` e `PUBLI.E2` da árvore da governança do Vault, com o botão decidido em 2027-01-01 | [Guia](../publicar-instagram.md), [teste de integração](../../apps/orquestrador/test/verificar-publicacao.ts) |
| Agenda da semana e horário marcado | Pedido de Valdo em 2027-01-01, com regras e critérios em [agenda](../agenda.md) | No servidor desde 2027-01-01. [Teste de integração](../../apps/orquestrador/test/verificar-agenda.ts) |
| Série em partes | Pedido de Valdo em 2027-01-01, com regras e critérios em [série em partes](../serie-em-partes.md) | No servidor desde 2027-01-02. [Teste de integração](../../apps/orquestrador/test/verificar-serie.ts) |
| Métricas, WhatsApp e produto | Termo de abertura e árvore da governança do Vault | Planejamento. Consulte [andamento](../progress.md) antes de tratar como funcionalidade |

## Fontes no Vault

Caminhos a partir da raiz do Vault. Eles servem de referência à conversa com Valdo e aos requisitos que ainda dependem de ratificação. Os artefatos operacionais acima podem ser lidos em um checkout sozinho.

| Fonte | Uso |
|---|---|
| `projetos/setes-marketing/INDEX.md` | Entrada do projeto, escopo, áreas e referências |
| `projetos/setes-marketing/GERAL/README.md`, `CONHECIMENTO.md` e `projetoInstagram.txt` na mesma pasta | Referência histórica, mapa do conhecimento e pedido original |
| `projetos/setes-marketing/_REGISTRY/DECISIONS.md` | Decisões formais `SETES-MARKETING#N` |
| `prompts/prompt_marketing_etapa1.md` | Requisitos e fases F1 a F6, com decisões numeradas. A fotografia histórica da seção 11 precisa ser confrontada com a `main` |
| `governanca/dados/setes-marketing.md` | Termo de abertura, evidências formais e perguntas P-4 a P-8 |
| `projetos/setes-marketing/SUBJECT/ARTE/desenho-artes-aprovacao-telegram.md` | Origem do desenho de arte que também está versionado no repositório |

O prompt antigo contém referências a tabelas `mk_*` e a outra árvore de código. Para estado implementado, use o schema `tb_*`, o histórico e os testes desta `main`. Para alterar uma regra em aberto, cite sua origem e registre a decisão quando aprovada. [Decisões técnicas](../decisions.md).

Para uma tarefa nova, aponte a especificação existente e seus critérios de aceite. Se houver requisito novo sem documento equivalente, registre sua origem, comportamento esperado, critérios verificáveis e dúvidas antes da implementação. Nenhum conjunto separado de PRD, épicos, histórias ou artefatos BMAD foi identificado no checkout auditado.
