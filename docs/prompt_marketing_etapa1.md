# Prompt de execução — Automação Instagram Setes · Etapa 1

> Captura pelo Telegram, banco de ideias e motor de texto — **multi-cliente desde a primeira linha, com a Setes como cliente 1**.
> Plano técnico completo: "Automação do Instagram Setes — plano técnico dos MCPs" (claude.ai).
> Executar no Claude Code ou no Cursor. Trabalhe **uma fase por vez**: ao fim de cada fase, pare, mostre o relatório da fase e aguarde "ok" antes de seguir.

---

## 1. Papel

Você é um engenheiro sênior Node.js/TypeScript construindo um sistema pequeno, previsível e auditável, que vai virar produto. Prioridades, nesta ordem: correção, isolamento entre clientes, simplicidade, testes, e só depois elegância. Não invente requisitos; quando algo não estiver aqui, pergunte.

## 2. Contexto

O Valdo (Setes, Curitiba) tem ideias de conteúdo para o Instagram da Setes ao longo do dia, mas não tem tempo de escrever posts. Nesta etapa, ele manda texto, áudio ou foto para um bot do Telegram; o sistema transcreve, classifica e guarda as ideias. Às quintas, ele pede no Claude Desktop "monta a semana", e o Claude usa o **setes-ideias-mcp** e a skill **setes-agencia-conteudo** para transformar as ideias em posts em rascunho. Um resumo chega no Telegram.

O sistema será oferecido depois a outros clientes (Etapa 4). **Ativar um cliente novo tem de ser configuração, nunca mudança de código.** Por isso, tudo nasce com `tenant_id`, e tudo que hoje é "da Setes" é configuração do tenant 1.

Nas etapas seguintes entram artes, aprovação por botão, publicação, métricas e o produto. Não construa nada disso agora, mas não feche portas para elas.

## 3. Decisões (não reabrir)

| ID | Decisão |
| --- | --- |
| D-M1 | Canal: Telegram. Todo envio e recebimento passa pela interface `CanalMensagem`, para o WhatsApp entrar depois como segundo adaptador. |
| D-M2 | Hospedagem: uma instância na SaveInCloud, com HTTPS público (webhook do Telegram). Mídias em `/data/media/{tenant_id}/`, fora do repositório. |
| D-M3 | Redis + BullMQ próprios do marketing, separados da setes-api. |
| D-M4 | Modelos padrão por variável de ambiente: `CLAUDE_MODEL_LEVE=claude-haiku-5-5` (classificação) e `CLAUDE_MODEL_CRIATIVO=claude-sonnet-5-5` (a partir da Etapa 2). O plano do tenant pode sobrescrever. |
| D-M5 | Base de demonstração para prints (Etapa 2 em diante): cópia mascarada da GG Escapamentos. Nada dela entra nesta etapa. |
| D-M6 | MySQL, schema próprio `marketing`, separado dos schemas dos clientes do ERP. |
| D-M7 | Regras de negócio só no `marketing-core`. Apps e MCPs são camadas finas que chamam o core. |
| D-M8 | A IA só entra onde há julgamento (classificar, montar a semana). Fila, agenda, transições de status e envio de mensagens são código determinístico. |
| D-M9 | Repositório privado. `.env` no `.gitignore` desde o primeiro commit. Nenhum token em log, banco (sem criptografia) ou mensagem de erro. |
| D-M10 | Padrões da casa: soft delete com `deleted CHAR(1) NOT NULL DEFAULT 'N'`; datas gravadas em UTC e exibidas no fuso do tenant. |
| D-M11 | Transcrição com Whisper (`whisper-1`, idioma `pt`), reaproveitando a lógica que já existe na setes-api. Copie o módulo para o core; não chame a setes-api. |
| D-M12 | **Multi-cliente em schema único:** `tenant_id BIGINT NOT NULL` em todas as tabelas de negócio, primeiro campo de todos os índices. A Setes é o tenant 1, criada por seed. |
| D-M13 | **Contexto obrigatório:** todo repositório e serviço recebe um `TenantContext` no construtor ou na chamada; não existe consulta sem tenant. Um teste de isolamento tenta ler e alterar dados de outro tenant e precisa falhar. |
| D-M14 | **Configuração por tenant** em `mk_tenant_config` (JSON validado por Zod, versionado): plano editorial, fuso, horários, aprovadores, perfil de voz. O que estava fixo para a Setes vira o seed do tenant 1. |
| D-M15 | **Bot único do produto.** Cada chat é vinculado a um tenant por código de ativação (`/vincular CÓDIGO`); mensagem de chat sem vínculo é ignorada. A Setes usa o mesmo fluxo. |
| D-M16 | **Credenciais por tenant** em `mk_conexao`, criptografadas com AES-256-GCM e chave mestra em variável de ambiente. Nesta etapa a tabela nasce vazia; na Etapa 3 recebe o token do Instagram. |
| D-M17 | **Medição de consumo:** toda chamada ao Claude e ao Whisper grava em `mk_uso` (tenant, job, modelo, tokens ou minutos, custo estimado em USD). Limites do plano aplicados no core. |
| D-M18 | **MCP sem escolha de tenant:** o token de acesso do MCP é amarrado a um tenant (`mk_tenant_token`, guardado como hash). Nenhuma ferramenta recebe `tenant_id` como parâmetro. No stdio local, o tenant vem de `MCP_TENANT_TOKEN`. |
| D-M19 | **Administração por CLI** (`apps/admin-cli`): criar tenant, gerar código de vínculo, gerar token de MCP, suspender, exportar e apagar todos os dados de um tenant (LGPD). Painel só na Etapa 4. |

## 4. Stack e estrutura

- Node.js LTS, TypeScript `strict`, pnpm workspaces, ESM.
- Validação com Zod (variáveis de ambiente, configuração de tenant, entradas de ferramentas, saídas da IA).
- Testes com Vitest. MySQL via `mysql2` com migrações SQL versionadas.
- Telegram Bot API por HTTP (sem framework de bot pesado).
- Claude pelo SDK oficial `@anthropic-ai/sdk`; MCP pelo `@modelcontextprotocol/sdk`.

```
setes-marketing/
├─ packages/
│  └─ marketing-core/        # domínio, TenantContext, repositórios, clientes (telegram, whisper, claude), config, uso, cripto
├─ apps/
│  ├─ captura/               # webhook do Telegram
│  ├─ orquestrador/          # workers BullMQ
│  └─ admin-cli/             # ativação e LGPD
├─ mcps/
│  └─ ideias/                # setes-ideias-mcp (stdio + Streamable HTTP)
├─ db/
│  ├─ migrations/
│  └─ seeds/tenant-setes.json   # configuração do tenant 1
├─ docs/
│  └─ montar-semana.md       # roteiro de uso no Claude Desktop
└─ .env.example
```

## 5. Modelo de dados (Etapa 1)

Ponto de partida; ajuste tipos se necessário e justifique no relatório da fase.

```sql
CREATE SCHEMA IF NOT EXISTS marketing;

-- ===== Produto =====
CREATE TABLE marketing.mk_tenant (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  nome          VARCHAR(120) NOT NULL,
  slug          VARCHAR(60)  NOT NULL UNIQUE,
  status        VARCHAR(15)  NOT NULL DEFAULT 'ativo',   -- ativo | suspenso
  plano         VARCHAR(30)  NOT NULL DEFAULT 'interno', -- define limites (ver plano no core)
  fuso          VARCHAR(40)  NOT NULL DEFAULT 'America/Sao_Paulo',
  criado_em     DATETIME     NOT NULL,
  atualizado_em DATETIME     NOT NULL,
  deleted       CHAR(1)      NOT NULL DEFAULT 'N'
);

CREATE TABLE marketing.mk_tenant_config (
  tenant_id   BIGINT   NOT NULL,
  versao      INT      NOT NULL,
  config_json JSON     NOT NULL,        -- validado pelo schema Zod TenantConfig
  ativa       CHAR(1)  NOT NULL DEFAULT 'S',
  criada_em   DATETIME NOT NULL,
  PRIMARY KEY (tenant_id, versao)
);

CREATE TABLE marketing.mk_canal_vinculo (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id   BIGINT       NOT NULL,
  canal       VARCHAR(20)  NOT NULL,    -- telegram | whatsapp
  chat_id     VARCHAR(64)  NULL,        -- preenchido no /vincular
  codigo_hash CHAR(64)     NULL,        -- SHA-256 do código de ativação
  expira_em   DATETIME     NULL,
  papel       VARCHAR(15)  NOT NULL DEFAULT 'aprovador', -- aprovador | colaborador
  criado_em   DATETIME     NOT NULL,
  deleted     CHAR(1)      NOT NULL DEFAULT 'N',
  UNIQUE KEY uk_canal_chat (canal, chat_id)
);

CREATE TABLE marketing.mk_tenant_token (
  id         BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id  BIGINT      NOT NULL,
  uso        VARCHAR(20) NOT NULL,      -- mcp
  token_hash CHAR(64)    NOT NULL UNIQUE,
  criado_em  DATETIME    NOT NULL,
  revogado   CHAR(1)     NOT NULL DEFAULT 'N'
);

CREATE TABLE marketing.mk_conexao (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id       BIGINT       NOT NULL,
  provedor        VARCHAR(20)  NOT NULL,  -- instagram (Etapa 3)
  conta_externa   VARCHAR(64)  NULL,
  credencial_enc  VARBINARY(4096) NOT NULL, -- AES-256-GCM
  expira_em       DATETIME     NULL,
  status          VARCHAR(15)  NOT NULL DEFAULT 'ativa',
  atualizada_em   DATETIME     NOT NULL,
  UNIQUE KEY uk_conexao (tenant_id, provedor)
);

CREATE TABLE marketing.mk_uso (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id   BIGINT        NOT NULL,
  job         VARCHAR(40)   NOT NULL,
  provedor    VARCHAR(20)   NOT NULL,  -- anthropic | openai
  modelo      VARCHAR(40)   NOT NULL,
  tokens_in   INT           NULL,
  tokens_out  INT           NULL,
  tokens_cache INT          NULL,
  minutos     DECIMAL(8,2)  NULL,
  custo_usd   DECIMAL(10,5) NOT NULL,
  criado_em   DATETIME      NOT NULL,
  INDEX ix_uso_tenant_mes (tenant_id, criado_em)
);

-- ===== Negócio (todas com tenant_id) =====
CREATE TABLE marketing.mk_ideia (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id       BIGINT       NOT NULL,
  origem          VARCHAR(20)  NOT NULL,              -- telegram | manual
  autor_vinculo_id BIGINT      NULL,                  -- quem mandou (mk_canal_vinculo)
  tipo            VARCHAR(10)  NOT NULL,              -- texto | audio | imagem
  conteudo        TEXT         NULL,
  transcricao     TEXT         NULL,
  midia_path      VARCHAR(255) NULL,
  pilar           VARCHAR(30)  NULL,                  -- valores vêm da config do tenant
  publico         VARCHAR(30)  NULL,
  serie_sugerida  VARCHAR(60)  NULL,
  resumo          VARCHAR(200) NULL,
  urgente         CHAR(1)      NOT NULL DEFAULT 'N',
  status          VARCHAR(20)  NOT NULL DEFAULT 'capturada', -- capturada | classificada | em_pauta | usada | descartada
  mesclada_em_id  BIGINT       NULL,
  canal_msg_id    VARCHAR(64)  NULL,
  criada_em       DATETIME     NOT NULL,
  atualizada_em   DATETIME     NOT NULL,
  deleted         CHAR(1)      NOT NULL DEFAULT 'N',
  INDEX ix_ideia_status (tenant_id, status, deleted),
  INDEX ix_ideia_pilar  (tenant_id, pilar, status)
);

CREATE TABLE marketing.mk_post (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id      BIGINT       NOT NULL,
  semana         CHAR(8)      NOT NULL,               -- ISO: 2026-W44
  dia            VARCHAR(10)  NOT NULL,
  formato        VARCHAR(12)  NOT NULL,               -- reel | carrossel | story | trial_reel
  serie          VARCHAR(60)  NOT NULL,
  tema           VARCHAR(200) NOT NULL,
  roteiro_json   JSON         NOT NULL,
  legenda        TEXT         NOT NULL,
  palavra_chave  VARCHAR(20)  NULL,
  status         VARCHAR(25)  NOT NULL DEFAULT 'rascunho', -- rascunho | aguardando_aprovacao | aprovado | agendado | publicado | falhou | descartado
  versao         INT          NOT NULL DEFAULT 1,
  agendado_para  DATETIME     NULL,
  ig_media_id    VARCHAR(40)  NULL,
  publicado_em   DATETIME     NULL,
  criado_em      DATETIME     NOT NULL,
  atualizado_em  DATETIME     NOT NULL,
  deleted        CHAR(1)      NOT NULL DEFAULT 'N',
  INDEX ix_post_semana (tenant_id, semana, status)
);

CREATE TABLE marketing.mk_post_ideia (
  tenant_id BIGINT NOT NULL,
  post_id   BIGINT NOT NULL,
  ideia_id  BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, post_id, ideia_id)
);

CREATE TABLE marketing.mk_aprovacao (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id   BIGINT      NOT NULL,
  post_id     BIGINT      NOT NULL,
  versao      INT         NOT NULL,
  decisao     VARCHAR(10) NOT NULL,                   -- aprovado | ajustar | descartar
  comentario  TEXT        NULL,
  vinculo_id  BIGINT      NOT NULL,                   -- quem decidiu
  decidido_em DATETIME    NOT NULL,
  INDEX ix_aprov_post (tenant_id, post_id, versao)
);

CREATE TABLE marketing.mk_semana (
  tenant_id     BIGINT       NOT NULL,
  semana        CHAR(8)      NOT NULL,
  ciclo         VARCHAR(10)  NOT NULL,                -- rótulo do rodízio da config (ex.: A | B | C | D)
  tema          VARCHAR(200) NULL,
  status        VARCHAR(15)  NOT NULL DEFAULT 'aberta', -- aberta | pronta | aprovada
  atualizada_em DATETIME     NOT NULL,
  PRIMARY KEY (tenant_id, semana)
);

CREATE TABLE marketing.mk_decisao_log (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id      BIGINT       NOT NULL,
  job            VARCHAR(40)  NOT NULL,
  entidade       VARCHAR(20)  NOT NULL,
  entidade_id    BIGINT       NULL,
  entrada_resumo VARCHAR(500) NULL,
  decisao_json   JSON         NOT NULL,
  motivo         VARCHAR(500) NULL,
  modelo         VARCHAR(40)  NULL,
  criado_em      DATETIME     NOT NULL,
  INDEX ix_log_tenant (tenant_id, criado_em)
);
```

`mk_aprovacao` e `mk_conexao` nascem já nesta etapa para a trava de publicação e o token do Instagram (Etapa 3) chegarem sobre estruturas prontas.

## 6. Configuração do tenant (TenantConfig)

Schema Zod `TenantConfig` no core, versionado. Tudo abaixo vem da config — **nenhum valor da Setes fixo no código**.

```ts
TenantConfig = {
  marca: { nome, descricao_curta, site, whatsapp_comercial },
  voz: { perfil_markdown },                 // na Setes: conteúdo da skill setes-agencia-conteudo
  pilares: [{ id, nome, peso_percentual }],
  publicos: [{ id, nome }],
  series: [{ id, nome, pilar_id, formato }],
  rodizio: { ancora_semana_iso, ciclos: [{ rotulo, nome, pilares_foco: [] }] },
  semana_padrao: [{ dia, formato, papel }], // papel: conhecimento | dor | produto | prova
  palavras_chave: [{ palavra, destino }],
  horarios: { montar_semana: { dia, hora }, publicacao: [{ dia, hora }] },
  limites: { ideias_mes, posts_semana }     // preenchidos a partir do plano
}
```

**Seed do tenant 1 (Setes)** em `db/seeds/tenant-setes.json`:

- **Pilares:** IA no mundo real (30%), Reforma tributária e fiscal (20%), Produto em ação (25%), Bastidores da modernização (15%), Projeto do zero (10%).
- **Públicos:** lojista, software house, dev.
- **Séries:** Pílula de IA, Prompt da semana, Reforma em 60 segundos, Nota sem susto, Um dia na loja, Funciona assim, Diário da migração, Legado com IA, Do zero ao contrato.
- **Rodízio:** A Fiscal + produto · B IA em legado · C Segmento do mês · D IA para quem constrói. Âncora: a semana ISO que começa em **2026-10-26** é A.
- **Semana-padrão:** segunda Reel (conhecimento), quarta carrossel (dor), quinta Reel (produto), sexta carrossel ou Reel (prova + palavra-chave), mais 1 trial reel.
- **Palavras-chave:** NOTA, DEMO, LEGADO, PROMPT, PROJETO, WEB.
- **Fuso:** America/Sao_Paulo. **Plano:** interno (sem limites).

## 7. setes-ideias-mcp — especificação das ferramentas

O tenant vem **sempre** do token do MCP (D-M18); nenhuma ferramenta aceita `tenant_id`. Descrições em português, objetivas, dizendo quando usar cada ferramenta. Toda entrada validada com Zod; enums (pilar, público, série, palavra-chave) validados contra a config do tenant. Erros de regra voltam como mensagem clara, nunca como stack trace.

| Ferramenta | Entrada | Saída | Regra |
| --- | --- | --- | --- |
| `ideas_add` | `texto`, `urgente?` | `{ id }` | Origem `manual`, status `capturada`; enfileira `classificar_ideia` |
| `ideas_list` | `status?`, `pilar?`, `publico?`, `desde?`, `limite?` (máx. 50) | lista com id, resumo, pilar, público, série, urgente, status, data | Ignora `deleted='S'`; urgentes primeiro, depois mais recentes |
| `ideas_update` | `id`, `pilar?`, `publico?`, `serie?`, `urgente?`, `status?` | ideia atualizada | Valida contra a config e a transição de status |
| `ideas_merge` | `ids[]` (2+), `texto_consolidado` | `{ id }` da nova ideia | Originais viram `usada` com `mesclada_em_id` |
| `posts_create_draft` | `semana`, `dia`, `formato`, `serie`, `tema`, `roteiro`, `legenda`, `palavra_chave?`, `ideia_ids[]` | `{ post_id }` | Valida contra a config; respeita `limites.posts_semana`; ideias ligadas passam para `em_pauta` |
| `posts_get` | `id` | post completo + ideias ligadas | — |
| `posts_update` | `id` + campos editáveis | post atualizado | Se o post já saiu de `rascunho`, incrementa `versao` e volta para `rascunho` |
| `calendar_get_week` | `semana?` (padrão: próxima) | ciclo, tema, posts existentes, até 15 ideias candidatas | Ciclo calculado pelo rodízio da config; candidatas priorizam urgentes e os pilares em foco |
| `plan_get` | — | config do tenant em markdown legível (marca, voz, pilares, séries, rodízio, palavras-chave) | Também exposto como resource MCP |
| `week_mark_ready` | `semana` | `{ ok }` | Exige o número de posts da semana-padrão em rascunho; marca a semana como `pronta` e enfileira `enviar_resumo_semana` |

**Transportes:** stdio (Claude Desktop e Cursor, tenant via `MCP_TENANT_TOKEN`) e Streamable HTTP (escuta em `127.0.0.1` por padrão; `Authorization: Bearer <token do tenant>`).

**Formato de `roteiro` (JSON):** `{ "gancho": string, "texto_tela": string[], "falas": string[] }` para Reel; `{ "slides": [{ "titulo": string, "corpo": string }] }` para carrossel (5 a 7 slides). Valide com Zod.

## 8. Fases

### F1 — Fundação multi-cliente
- Monorepo, TypeScript strict, ESLint, Vitest, scripts `build`, `test`, `lint`, `migrate`, `seed`.
- `.env.example` com todas as variáveis (incluindo `MASTER_KEY` para a criptografia); schema Zod das variáveis no core.
- Migrações da seção 5 com `up` e `down`; seed do tenant 1 com a config da seção 6.
- `TenantContext` e o padrão de repositório que o exige; utilitário de criptografia AES-256-GCM.
- `admin-cli` com: `tenant:create`, `tenant:link-code` (gera código de vínculo de uso único, expira em 24 h), `tenant:mcp-token`, `tenant:suspend`, `tenant:export`, `tenant:purge` (pede confirmação digitando o slug).
- **Aceite:** `pnpm build && pnpm test && pnpm lint` verdes; migração sobe e desce; seed cria a Setes; config inválida é recusada pelo Zod.

### F2 — Core de ideias, posts e consumo
- Serviços `IdeiaService`, `PostService`, `SemanaService`, `ConfigService` (lê a versão ativa da config, com cache) e `UsoService`.
- Cálculo do ciclo a partir do rodízio da config.
- Máquina de estados de ideia e de post com testes de todas as transições válidas e de pelo menos 5 inválidas.
- Registro em `mk_decisao_log` para toda decisão tomada por IA e em `mk_uso` para todo consumo.
- **Teste de isolamento:** com dois tenants no banco, cada operação de leitura e escrita feita no contexto do tenant A nunca enxerga nem altera dados do tenant B.
- **Aceite:** cobertura do core ≥ 80%; teste do ciclo da Setes confirma 2026-W44 = A, W45 = B, W48 = A; teste de isolamento verde.

### F3 — Captura (bot do Telegram)
- Webhook com verificação do cabeçalho `X-Telegram-Bot-Api-Secret-Token`.
- `/vincular CÓDIGO` liga o chat ao tenant (código de uso único, comparado por hash); chat sem vínculo recebe só a instrução de vínculo e nada é gravado.
- Texto → ideia; voz ou áudio → baixa o arquivo, grava em `/data/media/{tenant_id}/`, cria a ideia e enfileira `transcrever`; foto → grava a imagem com a legenda.
- Responde na hora: `anotado #123`. Comandos: `/ideias` (últimas 5), `/urgente <texto>`, `/descartar <id>`.
- Implementação atrás de `CanalMensagem` (D-M1).
- **Aceite:** testes com payloads reais do Telegram gravados como fixtures; chat não vinculado não cria nada; código expirado ou reutilizado é recusado.

### F4 — Orquestrador (workers)
- Todo job carrega `tenant_id`; tenant suspenso não processa jobs novos.
- `transcrever`: Whisper → grava `transcricao` → registra uso → enfileira `classificar_ideia`.
- `classificar_ideia`: Claude (`CLAUDE_MODEL_LEVE`) com os pilares, públicos e séries **da config do tenant** no prompt; saída JSON validada por Zod — `{ pilar, publico, serie, urgente, resumo }`, resumo com até 140 caracteres. Urgente só para novidade com data ou prazo. Resposta inválida → 1 nova tentativa → senão fica `capturada` e avisa no Telegram. Prompt com cache.
- `enviar_resumo_semana`: manda aos vínculos do tenant a lista dos posts da semana (dia, série, tema).
- Limite de concorrência por tenant; retentativas com backoff exponencial; falha final notifica os aprovadores do tenant.
- Limites do plano verificados antes de chamar a IA (`limites.ideias_mes`).
- **Aceite:** testes com clientes do Claude e do Whisper simulados; um áudio real de teste vai do Telegram até `classificada` e gera duas linhas em `mk_uso`.

### F5 — setes-ideias-mcp
- As 10 ferramentas da seção 7, nos dois transportes, com o tenant resolvido pelo token.
- `docs/montar-semana.md`: como configurar o MCP no Claude Desktop (trecho de configuração pronto, com `MCP_TENANT_TOKEN`) e o pedido-padrão de quinta: "Monta a semana {semana} usando a skill setes-agencia-conteudo e o setes-ideias-mcp; crie os rascunhos e marque a semana como pronta".
- **Aceite:** todas as ferramentas exercitadas pelo MCP Inspector; token de um tenant não alcança dados de outro; uma sessão real no Claude Desktop cria os rascunhos da semana a partir de ideias do banco.

### F6 — Deploy na SaveInCloud
- Processos `captura`, `orquestrador` e Redis na instância; MySQL com o schema `marketing`.
- Domínio HTTPS para o webhook; script `set-webhook` que registra a URL e o token secreto no Telegram.
- Health check (`/health`) nos dois apps; logs estruturados com `tenant_id` e sem segredos.
- Ativação da Setes **pelo mesmo fluxo de um cliente novo**: `tenant:link-code` → `/vincular` no celular do Valdo → `tenant:mcp-token` para o Claude Desktop.
- **Aceite:** uma semana real de uso — pelo menos 10 ideias por áudio e um pacote de quinta que usa 3 ou mais delas, sem o Valdo digitar nada no computador.

## 9. Fora do escopo desta etapa

Templates e imagens, botões de aprovação, publicação no Instagram, métricas, WhatsApp, dados da GG Escapamentos, painel web, login OAuth da Meta, cobrança.

## 10. Relatório ao fim de cada fase

1. O que foi feito (arquivos principais).
2. Decisões tomadas que não estavam neste prompt, com o motivo.
3. Testes executados e resultado (incluindo o de isolamento, a partir da F2).
4. Pendências e riscos.
5. Atualize a seção 11.

## 11. Estado — RETOMAR POR AQUI

| Fase | Status | Observação |
| --- | --- | --- |
| F1 Fundação multi-cliente | **concluída — aguardando "ok"** (2026-11-04) | Build, lint e 55 testes verdes; cobertura 95%; migração sobe/desce em MariaDB 10.11. Falta rodar no MySQL 8 do Valdo. |
| F2 Core e consumo | pendente | |
| F3 Captura | pendente | |
| F4 Orquestrador | pendente | |
| F5 MCP | pendente | |
| F6 Deploy | pendente | |

Próximo passo: Valdo valida a F1 no MySQL 8 local (`pnpm migrate up --create-db`, `pnpm seed`, `pnpm test` com `MARKETING_TEST_DB_URL`) e dá "ok"; então iniciar F2.

### Relatório da F1 (2026-11-04)

**1. O que foi feito**

- Monorepo pnpm (`packages/marketing-core`, `apps/admin-cli`), TypeScript strict com project references, ESLint (typescript-eslint com checagem de tipos), Vitest com cobertura. Scripts: `build`, `test`, `test:cov`, `lint`, `migrate`, `seed`, `admin`.
- `.env.example` com todas as variáveis das seis fases; schemas Zod por grupo em `core/src/env.ts` (cada app valida só o que usa; erro cita o nome da variável, nunca o valor).
- `db/migrations/0001_fundacao.{up,down}.sql` com as 12 tabelas da seção 5 + controle `mk_schema_migration` (com checksum: migração aplicada e depois editada é recusada).
- `db/seeds/tenant-setes.json` (config da seção 6) e `pnpm seed` idempotente, pelo mesmo caminho de criação de qualquer cliente.
- `TenantContext` + `TenantScopedRepository` (`core/src/db/scoped.ts`): exige contexto, recusa SQL sem `:tenant_id` e recusa `tenant_id` vindo de parâmetro.
- AES-256-GCM com AAD (`core/src/crypto.ts`): o segredo fica amarrado ao dono (`tenant:1:instagram`) — copiado para outro tenant, não decifra.
- `TenantConfig` (Zod) com validação cruzada: pesos somam 100%, séries/ciclos/pilares apontam para ids existentes, sem ids repetidos.
- `TenantAdminService` (core) + `admin-cli` (camada fina): `tenant:list`, `create`, `config`, `link-code`, `mcp-token`, `suspend`, `export`, `purge`; e `resolveToken` já pronto para a F5.

**2. Decisões fora do prompt (revise)**

| ID | Decisão | Motivo |
| --- | --- | --- |
| D-F1-1 | `semana_padrao[].formatos` é uma lista (prompt dizia `formato`) | A sexta é "carrossel **ou** reel"; a lista expressa isso sem inventar um formato híbrido |
| D-F1-2 | Trial reel fixado na **terça, 12:15** | O plano dizia "1 por semana" sem dia; fica longe dos posts das 7:45 e é configuração, muda sem código |
| D-F1-3 | Config ganhou `schema_version`, `marca.instagram` (opcional) e `pilares[].publicos` | Versionar o formato do JSON; ligar pilar a público ajuda a classificação na F4 |
| D-F1-4 | `limites` com `null` = sem limite | Plano interno da Setes; clientes recebem números pelo plano |
| D-F1-5 | Colunas extras: `mk_canal_vinculo.vinculado_em` + índice único em `codigo_hash`; `mk_tenant_token.descricao`; índices por tenant em vínculo, token e config | Auditoria do /vincular; código nunca repetido; saber qual token é de qual máquina |
| D-F1-6 | Nome do banco vem de `DB_DATABASE` (padrão `marketing`) e o SQL não prefixa `marketing.` | Permite banco de teste descartável sem tocar o real |
| D-F1-7 | Tabelas com `ENGINE=InnoDB`, `utf8mb4_unicode_ci` | Acentos e emojis nas ideias |
| D-F1-8 | `purge` apaga de fato (hard delete), inclusive `mk_tenant`; mídias em disco são removidas à parte | LGPD pede exclusão real; soft delete não atende |
| D-F1-9 | `typescript` fixado em 5.9 | typescript-eslint ainda não suporta o TypeScript 7 |
| D-F1-10 | Pastas `apps/captura`, `apps/orquestrador`, `mcps/ideias` ainda não existem | Nascem nas suas fases, para não deixar pacote vazio no build |

**3. Testes**

- 55 testes, todos verdes; cobertura 95% de linhas (excluídas só as CLIs finas de migrate/seed).
- Unidade: env, cripto (adulteração, chave errada, AAD de outro tenant), TenantContext, 11 casos de config inválida, guarda do repositório, carregamento de migrações.
- Integração (MariaDB 10.11): migração sobe/desce/sobe e é idempotente; checksum de migração editada; **toda tabela com `tenant_id` está na lista LGPD**; seed idempotente cria a Setes como #1; config inválida não grava nada; nova versão de config desativa a anterior; código e token só como hash; token resolve só o próprio tenant e para de valer revogado ou com tenant suspenso; revogar pelo contexto de outro tenant não tem efeito; config de um tenant invisível no contexto do outro; exportação omite segredos; purge exige o slug e apaga só o tenant pedido.
- Ponta a ponta pela CLI: `migrate up --create-db` → `status` → `seed` (2×) → `tenant:list` → `link-code` → `mcp-token` → `export` → `migrate down --all`.

**4. Pendências e riscos**

- Rodar no **MySQL 8** real: o tipo `JSON` é nativo lá e alias de texto no MariaDB; o código trata os dois, mas precisa da confirmação.
- No MySQL, DDL não é transacional: se o `up` falhar no meio, rodar `migrate down` (os DROPs são idempotentes) e subir de novo.
- `MASTER_KEY` ainda não é exigida por nenhum app (nenhuma credencial é gravada na Etapa 1); trocar a chave depois torna as credenciais ilegíveis — guardar fora do servidor.
- O teste de isolamento completo (todas as operações de ideias e posts) é da F2, quando esses repositórios existirem.
