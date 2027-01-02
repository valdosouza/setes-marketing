# Andamento

Atualizado em 2027-01-01. Estado técnico do código na `main`, base `9f41922`. Os aceites da operação e da governança seguem com seus donos.

| Área | Estado observado | Evidência |
|---|---|---|
| F1 · Fundação | Monorepo, MySQL, nove migrações, seed Setes, escopo por cliente, credenciais e administração implementados | [Migrações](../db/migrations/) e [revisão das F1–F5](revisao-fases-1-a-5.md) |
| F2 · Editorial | Ideias, rascunhos, configuração, calendário, cotas, consumo e auditoria implementados | [Core editorial](../packages/marketing-core/src/editorial/) e [correções da revisão](revisao-fases-1-a-5.md#itens-2-a-4--calendário-auditoria-e-aceite-real) |
| F3 · Telegram | Vínculo, captura de texto e anexos, comandos e webhook implementados. Texto e áudio têm evidência de uso real em ensaios anteriores | [Captura](../apps/captura/src/) e [repasse F6](repasse-f6.md) |
| F4 · Fila | Transcrição, classificação, provedores selecionáveis, envio e reenvio de resumo implementados. Áudio real até classificação consta no repasse | [Fila](../apps/orquestrador/src/fila.ts) e [repasse F6](repasse-f6.md) |
| F5 · MCP | Onze ferramentas e recurso editorial pelos transportes stdio e HTTP local. Integração exercitada em MySQL | [MCP](../mcps/ideias/src/server.ts) e [guia semanal](montar-semana.md) |
| F6 · SaveInCloud | Nó atualizado para `9f41922` em 2027-01-01, com a migração `0010` e os três processos no ar. Arte de duas imagens e botões testados por Valdo no Telegram; a de cinco ainda não. Áudio comprovado em versão anterior | [Handoff](handoff.md) e [repasse F6](repasse-f6.md) |
| Arte no Telegram | Carrossel de cinco slides programado e testado em 2027-01-01, já no servidor e à espera do teste de Valdo no Telegram. Antes dele: álbum de dois PNGs, legenda, ajuste e aprovação validados com o bot local em 2026-12-17. A ideia 1 chegou à versão 3 e a aprovação apareceu no Telegram e na auditoria. Descarte coberto por teste automatizado | [Handoff](handoff.md) e [teste de carrossel](../apps/orquestrador/test/verificar-carrossel.ts) |
| Publicação no Instagram | Botão **Publicar agora** no servidor, com a conta `@webmastersetes` ligada pelo app Setes Marketing. Primeiro post real em 2027-01-01, visível para todos, segundo Valdo | [Guia](publicar-instagram.md) |
| Agenda | O bot monta a semana, pede a aprovação e publica no dia. Programada e testada no computador em 2027-01-01, com Telegram e Instagram simulados. No servidor desde o mesmo dia. Valdo confirmou que o quadro da semana chegou no Telegram. Nenhum post saiu ainda por ela | [Regras](agenda.md) e [teste](../apps/orquestrador/test/verificar-agenda.ts) |
| Série em partes | *Princípio do Vault*: oito posts com ordem garantida, cada um completo em si. Textos aprovados por Valdo em 2027-01-02. No servidor desde o mesmo dia, com as oito partes carregadas | [Regras](serie-em-partes.md) e [teste](../apps/orquestrador/test/verificar-serie.ts) |
| Produto | Painel e onboarding seguem planejados. | [Especificações e requisitos](specifications/README.md) |

## Pendências e bloqueios

- **Operação F6.** O `/health` está no ar desde 2027-01-01. Faltam definição da entrada externa do MCP e comprovação de logs estruturados no ambiente. O script de referência do webhook já inclui `callback_query`. O repasse cita registro manual e o utilitário `set-webhook` segue como lacuna de automação. O ambiente voltou ao ar em 2026-12-31. A falha ao iniciar sem o MySQL foi corrigida. O Chromium está instalado no nó e o webhook aceita `callback_query`. O Web SSH ainda recusa o login. [Repasse F6](repasse-f6.md).
- **Regras da arte.** A palavra-chave por série e a legenda de 1.500 caracteres estão no código. O pilar `projeto` ainda não gera arte. Seguem abertos o nome dessa série e a regra que reconhece o caso `WEB`. O ajuste por texto está implementado. O post pode apontar para a arte aprovada por `arte_ideia_id`. A resposta de DM segue fora do fluxo entregue. [Decisões](decisions.md) e [desenho](desenho-artes-aprovacao-telegram.md#9-o-que-está-aberto).
- **Aceites restantes.** Faltam evidência da semana completa no Claude Desktop com Valdo e confirmação de fixtures anonimizadas originadas de eventos reais de texto, voz, áudio e foto. O ensaio local de carrossel usou o bot de teste do Rodrigo. A prova do MCP Inspector desta auditoria está no [handoff](handoff.md).
- **Riscos conhecidos.** O repasse registra uma transcrição real de “Setes” como “SETS”, com classificação correta. A revisão anterior registra o risco de DDL parcial se uma migração com vários `ALTER TABLE` for interrompida. Uma falha entre aceite do Telegram e persistência da confirmação pode repetir o envio em trânsito. [Repasse](repasse-f6.md) · [Revisão](revisao-fases-1-a-5.md) · [Arquitetura](architecture.md#dados-autenticação-e-falhas).
- **Governança.** A árvore de medição ainda referencia o código legado. Com P-4 e P-5 decididas em 2026-12-31, ela será refeita sobre a `main` e a implementação baseada na fila está confirmada. A publicação automática depende das permissões e do aceite de Valdo. [Fontes de governança](specifications/README.md#fontes-no-vault).

Próxima tarefa recomendada: desenhar a entrada externa do MCP. Em 2027-01-01 Valdo testou no Telegram as imagens, os três botões e a recusa do `/gerar`, e tudo funcionou, conforme o [handoff](handoff.md).
