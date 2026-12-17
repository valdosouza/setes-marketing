# Andamento

Atualizado em 2026-12-17. Estado técnico do código na `main`, base `0d0b9a6`. Os aceites da operação e da governança seguem com seus donos.

| Área | Estado observado | Evidência |
|---|---|---|
| F1 · Fundação | Monorepo, MySQL, seis migrações, seed Setes, escopo por cliente, credenciais e administração implementados | [Migrações](../db/migrations/) e [revisão das F1–F5](revisao-fases-1-a-5.md) |
| F2 · Editorial | Ideias, rascunhos, configuração, calendário, cotas, consumo e auditoria implementados | [Core editorial](../packages/marketing-core/src/editorial/) e [correções da revisão](revisao-fases-1-a-5.md#itens-2-a-4--calendário-auditoria-e-aceite-real) |
| F3 · Telegram | Vínculo, captura de texto e anexos, comandos e webhook implementados. Texto e áudio têm evidência de uso real em ensaios anteriores | [Captura](../apps/captura/src/) e [repasse F6](repasse-f6.md) |
| F4 · Fila | Transcrição, classificação, provedores selecionáveis, envio e reenvio de resumo implementados. Áudio real até classificação consta no repasse | [Fila](../apps/orquestrador/src/fila.ts) e [repasse F6](repasse-f6.md) |
| F5 · MCP | Onze ferramentas e recurso editorial pelos transportes stdio e HTTP local. Integração exercitada em MySQL | [MCP](../mcps/ideias/src/server.ts) e [guia semanal](montar-semana.md) |
| F6 · SaveInCloud | Deploy e áudio comprovados em versão anterior conforme repasse. Atualização com a migração `0006` e arte habilitada sem verificação no nó | [Repasse F6](repasse-f6.md) |
| Arte no Telegram | Álbum de dois PNGs, legenda, ajuste e aprovação validados com o bot local em 2026-12-17. A ideia 1 chegou à versão 3 e a aprovação apareceu no Telegram e na auditoria. Descarte coberto por teste automatizado | [Handoff](handoff.md) e [teste de carrossel](../apps/orquestrador/test/verificar-carrossel.ts) |
| Publicação e produto | Integração de publicação com a Meta, painel e onboarding seguem planejados. Aprovar no Telegram grava uma decisão editorial | [Especificações e requisitos](specifications/README.md) |

## Pendências e bloqueios

- **Operação F6.** Faltam `/health`, definição da entrada externa do MCP e comprovação de logs estruturados no ambiente. O script de referência do webhook já inclui `callback_query`. O repasse cita registro manual e o utilitário `set-webhook` segue como lacuna de automação. A última notícia registrada do nó em 2026-12-11 era de ambiente parado. O estado atual, a atualização do commit novo e o Chromium no nó precisam de verificação com Valdo. [Repasse F6](repasse-f6.md).
- **Regras da arte.** P-6, P-7 e P-8 no Vault tratam da palavra-chave por série e do caso `WEB`, da série de carrossel no pilar `projeto` e do teto da legenda. O ensaio usa palavra-chave por pilar e até 900 caracteres. A configuração atual da Setes não oferece série de carrossel em `projeto`, o que impede a geração dessa arte. O ajuste por texto está implementado. A resposta de DM e a criação de `tb_post` por aprovação seguem fora do fluxo entregue. [Desenho e pontos em aberto](desenho-artes-aprovacao-telegram.md#9-o-que-está-aberto).
- **Aceites restantes.** Faltam evidência da semana completa no Claude Desktop com Valdo e confirmação de fixtures anonimizadas originadas de eventos reais de texto, voz, áudio e foto. O ensaio local de carrossel usou o bot de teste do Rodrigo. A prova do MCP Inspector desta auditoria está no [handoff](handoff.md).
- **Riscos conhecidos.** O repasse registra uma transcrição real de “Setes” como “SETS”, com classificação correta. A revisão anterior registra o risco de DDL parcial se uma migração com vários `ALTER TABLE` for interrompida. Uma falha entre aceite do Telegram e persistência da confirmação pode repetir o envio em trânsito. [Repasse](repasse-f6.md) · [Revisão](revisao-fases-1-a-5.md) · [Arquitetura](architecture.md#dados-autenticação-e-falhas).
- **Governança.** A árvore de medição ainda referencia o código legado. P-4 e P-5 pedem alinhamento com a `main` e com a implementação baseada na fila, já validada localmente. A publicação automática depende das permissões e do aceite de Valdo. [Fontes de governança](specifications/README.md#fontes-no-vault).

Próxima tarefa recomendada: ensaiar o Chromium no nó da SaveInCloud com Valdo antes de habilitar as artes no ambiente. Use o [script de teste do nó](../deploy/saveincloud/teste-chromium-no.sh) e registre a evidência. Enquanto o nó estiver indisponível, a F6 tem trabalho local independente no endpoint `/health`.
