# Arquitetura

O monorepo contém um backend TypeScript/ESM para receber ideias, montar uma pauta e enviar propostas à revisão humana. O MySQL guarda os dados de todos os clientes em um schema com escopo por cliente. A Setes tem seed próprio e é a única marca atendida pelo renderer atual.

## Stack em uso

| Camada | Versão no repositório |
|---|---|
| Runtime e pacotes | Node.js 24, pnpm 11.25.0, workspace pnpm |
| Linguagem e validação | TypeScript 5.9.3, Zod 3.25.76, ESM com resolução NodeNext |
| Persistência e fila | MySQL 8.0.36 no Compose, mysql2 3.14.1, Redis 7.4 no Compose, BullMQ 6.7.10 |
| Integrações | API HTTP do Telegram e da OpenAI via `fetch`, Anthropic SDK 1.14.0, MCP SDK 1.32.2 |
| Arte | Playwright Core 1.65.2 e Chromium, Roboto e Roboto Condensed 5.3.1 via Fontsource |
| Verificação | Vitest 3.2.4, ESLint 9.29.0 |

Consulte os manifests e o lockfile para as versões resolvidas. A imagem do Compose descreve o ambiente local.

## Componentes

| Componente | Responsabilidade |
|---|---|
| [Core](../packages/marketing-core/src/index.ts) | Contexto do cliente, regras editoriais, configurações, persistência, criptografia, consumo e auditoria |
| [Admin CLI](../apps/admin-cli/src/cli.ts) | Migrações, seed, cadastro, configuração, vínculos e tokens, suspensão, exportação e anonimização |
| [Captura](../apps/captura/src/http.ts) | Webhook, adaptação do Telegram, comandos, captura privada e ações de revisão |
| [Orquestrador](../apps/orquestrador/src/fila.ts) | Agenda tarefas persistidas, transcreve, classifica, gera propostas ou carrosséis e envia notificações |
| [MCP de ideias](../mcps/ideias/src/server.ts) | Onze ferramentas de ideias, posts, calendário e plano, mais um recurso editorial. O cliente MCP conduz a sessão de rascunhos |
| [Renderer de arte](../apps/captura/src/arte.ts) | Renderiza capa, três slides de conteúdo e slide final em PNG 1080 × 1350 com identidade, fontes e logos locais |

## Fluxos

- **Captura.** O Telegram entrega texto, voz, áudio ou foto a `POST /telegram/webhook`. A captura resolve o vínculo do chat, grava a ideia no MySQL e salva anexos na pasta de mídia do cliente. O orquestrador lê trabalhos pendentes e usa a fila BullMQ para transcrição e classificação. A regra de catálogo da configuração ativa é aplicada antes de gravar.
- **Semana editorial.** O cliente MCP consulta ideias, plano e calendário, cria ou edita rascunhos e marca a semana pronta para revisão. O calendário respeita fuso e rodízio do cliente. A cota mensal conta ideias criadas no mês local, inclusive descartadas. A cota semanal conta os posts ativos da semana. O worker entrega o resumo no Telegram e registra o progresso por destinatário e bloco. [Guia semanal](montar-semana.md).
- **Revisão.** Com a arte habilitada, a fila gera o roteiro com o provedor configurado ou reaproveita uma proposta textual aprovada via `/arte`. O texto aprovado na proposta não muda: a geração só acrescenta a figura e os slides do meio. O Chromium gera cinco PNGs. O bot envia o álbum e depois a legenda com três botões. Ajustar registra a mudança solicitada e abre outra versão. `/revisar` reenvia a última versão, pela captura, ou abre outra, mesmo de uma arte aprovada. Aprovar e descartar registram a decisão sobre a versão indicada. O caminho de duas opções de texto segue disponível com a arte desabilitada. [Uso no Telegram](../README.md#carrossel-no-telegram).

- **Publicação.** Com o Instagram ligado, a arte aprovada ganha o botão **Publicar agora**. O worker converte os PNGs para JPEG, expõe as imagens por instantes em `/publico/` na captura e publica o carrossel uma vez só. [Uso, ligação da conta e garantias](publicar-instagram.md).
- **Agenda.** Para o cliente com `agenda` na configuração, o worker monta a semana em `tb_post`, pede a arte de cada dia e cria o pedido de publicação na hora marcada, só para arte aprovada. [Regras](agenda.md).
- **Série em partes.** Cada parte é uma ideia com posição em `tb_idea_episode` e roteiro já escrito. Agenda, aprovação e publicação respeitam a ordem. [Regras](serie-em-partes.md).

## Dados, autenticação e falhas

- O contexto do cliente vem do vínculo autenticado, do token MCP ou da CLI. `TenantScopedRepository` exige escopo nas consultas de negócio. A trava da linha do cliente protege transações que numeram IDs locais. Veja [escopo e transações](../packages/marketing-core/src/db/scoped.ts) e [migrações 0001 a 0008](../db/migrations/).
- Os dados editoriais ficam em `tb_idea`, `tb_post` e `tb_week`, com vínculos entre entidades. `tb_idea_proposal` guarda as opções de texto e `tb_idea_carousel` guarda o roteiro, as referências dos PNGs, entrega e decisão por versão. O post feito com uma arte guarda só a referência à versão aprovada, em `tb_idea_carousel_idea_id` e `tb_idea_carousel_version`, e lê dela roteiro, legenda e palavra. `tb_approval` segue sem uso. Consumo medido e auditoria ficam em `tb_usage` e `tb_decision_log`.
- O webhook confere o segredo do Telegram e aceita conversas privadas. Código de vínculo de uso único expira em 24 horas. A revisão de carrossel exige papel de aprovador, destinatário vinculado e versão válida. O MCP usa token por cliente no stdio e Bearer por requisição no HTTP. O HTTP escuta no loopback e verifica `Host` e `Origin`.
- Tokens MCP e códigos são guardados como hash, e as credenciais persistidas pelo core são cifradas com AES-256-GCM. Mídia e PNGs ficam fora do repositório. O renderer trabalha offline, carrega recursos locais, confere fontes e margens e valida o hash do PNG antes do envio.
- A fila identifica trabalhos por cliente, entidade e revisão. Uma trava no MySQL serializa o processamento por cliente. Falhas transitórias do worker têm retentativas e falhas finais geram aviso. O carrossel registra álbum e mensagem de revisão em duas etapas. Uma interrupção depois do aceite do Telegram e antes de gravar o progresso pode repetir a etapa em trânsito.
- `GET /health` na captura informa se o banco e o worker respondem, só com `true` ou `false`, e guarda o resultado por 5 s. O worker publica a própria saúde apenas em `127.0.0.1`.
- Captura, worker e MCP HTTP aguardam o MySQL no início e conferem a última migração. Falha que não se resolve sozinha encerra o processo com erro.
- O MySQL recusa referência inexistente ou de outro cliente e valor fora dos domínios fechados, por chaves compostas com `tb_tenant_id` e por `CHECK`. Cada conexão do pool fixa UTC, `REPEATABLE READ` e modo estrito.

## Limites atuais

A aprovação do carrossel registra a decisão editorial na própria versão, e a publicação só aceita a versão `aprovada`. A publicação foi provada com um Instagram simulado. Métricas, Reels e painel são fases futuras. A integração com WhatsApp também está no planejamento. O MCP externo aguarda desenho conforme o [andamento](progress.md).
