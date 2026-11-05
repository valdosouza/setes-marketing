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
| D-M20 | **Nomes no padrão da casa** (Valdo, 2026-11-05, P-1a): toda tabela do banco `marketing` começa com `tb_`, em inglês e no singular (ex.: `mk_ideia` → `tb_idea`, `mk_canal_vinculo` → `tb_channel_link`); colunas em inglês, com `created_at`, `updated_at` e `deleted` (`PADROES_BANCO.md` §1 e §3). O bot e o MCP seguem falando português. Refazer a migração 0001 e os repositórios da F1 antes da F2 (BASE.E2.P1.T2); o §5 abaixo é o desenho original e será reescrito nessa troca. |
| D-M21 | **Numeração dos registros** (Valdo, 2026-11-05, P-1b): nas tabelas de negócio o `id` é gerado pelo sistema, sem `AUTO_INCREMENT` (`PADROES_BANCO.md` §4 e a serialização do §9 regra 7); as duas tabelas de log — consumo (`mk_uso`) e decisões da IA (`mk_decisao_log`), só inserção — ficam com `AUTO_INCREMENT` como **exceção registrada**, pelo mesmo motivo do `setes_central.tb_crashlytics` (log não pode falhar por disputa de número). Aplicar na troca da migração 0001 (BASE.E2.P1.T2). |
| D-M22 | **Numeração própria do cliente do marketing** (Valdo, 2026-11-05, P-1c — escolheu (b) contra a recomendação (a) "o cliente é a institution do `setes_central`"): o marketing mantém o seu próprio cadastro de clientes (`tb_tenant`, coluna `tb_tenant_id` nas tabelas, pelo D-M20) e pode atender quem não está no cadastro central. **Exceção registrada** ao `PADROES_BANCO.md` §11 regra 1 (banco de serviço escopado por `tb_institution_id`). Consequência aceita: a cobrança pelo ERP web (Etapa 4, PROD.E3) vai precisar de uma ligação entre o número do cliente do marketing e a institution — a decidir na Etapa 4. Sem chave estrangeira para outro banco. |
| D-M23 | **Saída do cliente pela LGPD = anonimizar, não apagar** (Valdo, 2026-11-05, P-1d — escolheu (b) contra a recomendação (a) "apagar de verdade como exceção"; substitui a D-F1-8): o `tenant:purge` não faz DELETE. As linhas do cliente ficam, marcadas `deleted = 'S'`, com o conteúdo pessoal apagado (textos e transcrições das ideias, roteiros e legendas, `chat_id`, nome e slug do cliente, caminhos de mídia, credenciais e hashes de token); os números de consumo (`mk_uso`) e as datas ficam para histórico. Os arquivos de mídia do cliente são apagados do disco. Segue o `PADROES_BANCO.md` §3.1 sem exceção. Consequência aceita: toda coluna nova de tabela com cliente precisa estar classificada (anonimiza / não é dado pessoal) — um teste-cerca recusa coluna de texto sem classificação, no molde do teste da F1 "toda tabela com tenant está na lista LGPD". Aplicar na troca da migração 0001 (BASE.E2.P1.T2). |
| D-M24 | **O código mora em `D:\Instagram\setes-marketing`** (Valdo, 2026-11-05, P-2 — escolheu (b) contra a recomendação (a) `D:\Gestao2027\setes-marketing`): exceção à regra de organização das pastas da casa. O remoto privado no GitHub e o espelho `Infra-IA\setes-marketing` apontam para esta pasta. |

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

> **Modelo vigente (BASE.E2, 2026-11-05):** a fonte é `db/migrations/0001_fundacao.up.sql`, já no padrão da casa (D-M20 a D-M23). O SQL abaixo é o **desenho original** e fica como registro: os nomes mudaram assim —
>
> | Antes | Agora |
> | --- | --- |
> | `mk_tenant`, `mk_tenant_config`, `mk_tenant_token` | `tb_tenant`, `tb_tenant_config`, `tb_tenant_token` |
> | `mk_canal_vinculo`, `mk_conexao`, `mk_uso` | `tb_channel_link`, `tb_connection`, `tb_usage` |
> | `mk_ideia`, `mk_post`, `mk_post_ideia` | `tb_idea`, `tb_post`, `tb_post_has_idea` |
> | `mk_aprovacao`, `mk_semana`, `mk_decisao_log` | `tb_approval`, `tb_week`, `tb_decision_log` |
> | `mk_schema_migration` | `tb_schema_migration` |
> | `tenant_id`; `criado_em`/`atualizado_em` | `tb_tenant_id`; `created_at`/`updated_at` (+ `deleted` em toda tabela) |
> | `autor_vinculo_id` / `vinculo_id`; `mesclada_em_id` | `tb_channel_link_id`; `merged_tb_idea_id` |
> | demais colunas em português | em inglês (`pilar` → `pillar`, `publico` → `audience`, `resumo` → `summary`, `semana` → `week`, `roteiro_json` → `script_json`, `legenda` → `caption`, …) |
>
> Ids: `INT`; nas tabelas de negócio a chave é `(tb_tenant_id, id)` e o número é **por cliente**, gerado pelo sistema sob a trava da linha do cliente (D-M21); `tb_usage` e `tb_decision_log` usam `AUTO_INCREMENT` (exceção). Colunas de conteúdo pessoal aceitam `NULL` para a anonimização (D-M23). Os **valores** de domínio (status, papel, formato) seguem em português.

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

#### Desenho da F2 (proposta de 2026-11-05 — aguardando o Valdo)

O §8 não diz quais transições de status valem. Proposta (os nomes de status são os do §5):

**Ideia**

| De | Para | Quando |
| --- | --- | --- |
| capturada | classificada | a IA classificou (job `classificar_ideia`, F4) ou alguém preencheu o pilar por `ideas_update` |
| capturada, classificada | descartada | `/descartar` no bot ou `ideas_update` |
| capturada, classificada | usada | `ideas_merge`: as originais viram `usada` com `merged_tb_idea_id` |
| classificada | em_pauta | `posts_create_draft` liga a ideia a um post |
| em_pauta | classificada | o post ligado é descartado — a ideia volta para o banco |
| em_pauta | usada | o post ligado é publicado (Etapa 3); na Etapa 1 a ideia fica `em_pauta` |
| descartada | capturada | desfazer o descarte (`ideas_update`); a IA classifica de novo |
| usada | — | final |

**Post** (editar um post que já saiu de `rascunho` faz `versao + 1` e volta para `rascunho` — §7 `posts_update`)

| De | Para | Quando |
| --- | --- | --- |
| rascunho | aguardando_aprovacao | enviado para aprovação (Etapa 2) |
| rascunho, aguardando_aprovacao, falhou | descartado | descartado |
| aguardando_aprovacao | aprovado / rascunho | botão Aprovar / Ajustar (Etapa 2) |
| aprovado | agendado | entrou na fila de publicação (Etapa 3) |
| agendado | publicado / falhou | resultado da publicação (Etapa 3) |
| falhou | agendado | nova tentativa |
| aguardando_aprovacao, aprovado, agendado, falhou | rascunho | editado (`versao + 1`) |
| publicado, descartado | — | finais |

**Semana:** `aberta → pronta` (`week_mark_ready`), `pronta → aprovada` (Etapa 2), `pronta → aberta` (um post da semana foi descartado ou voltou a rascunho).

**Serviços** (todos com `TenantContext`; regras só no core, D-M7): `ConfigService` (versão ativa, cache em memória de 60 s por tenant, invalidado quando a config muda pela CLI do mesmo processo); `IdeiaService`, `PostService` e `SemanaService` (as transições acima numa função pura por entidade, recusa com mensagem clara); ciclo da semana = `(semanas ISO entre a âncora e a semana) mod nº de ciclos`; `UsoService` (grava `tb_usage` e confere `limites.ideias_mes` e `limites.posts_semana`); `DecisaoLogService` (grava `tb_decision_log` em toda decisão de IA). Ids por `nextId` sob a trava do cliente (D-M21).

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
| F1 Fundação multi-cliente | **concluída — "ok" do Valdo em 2026-11-05** | Ajuste BASE.E2 feito (D-M20 a D-M23): build, lint e 64 testes verdes, cobertura 97,98% de linhas, em MariaDB 10.4.20 com Node 22. O "ok" veio sem resultado no MySQL 8: a BASE.E1.P1.T3 segue aberta (ação do Valdo); D-E2-1…7 aceitas com o "ok". |
| F2 Core e consumo | **desenho proposto — aguardando o Valdo** (2026-11-05) | Transições de ideia, post e semana em §8 "Desenho da F2" |
| F3 Captura | pendente | |
| F4 Orquestrador | pendente | |
| F5 MCP | pendente | |
| F6 Deploy | pendente | |

Próximo passo (2026-11-05): as perguntas que travavam a casa estão decididas — revisão da F1 (P-3: D-F1 ficam, salvo a D-F1-8), padrão de banco (P-1: D-M20 a D-M23) e pasta (P-2: D-M24). Agora, nesta ordem:

1. ✅ **Ajuste ao padrão (BASE.E2.P1.T2)** — FEITO em 2026-11-05 (relatório abaixo). Era: refazer a migração 0001, os repositórios, o `TenantAdminService` e os testes conforme D-M20 (nomes `tb_` em inglês, `created_at`/`updated_at`), D-M21 (id gerado pelo sistema; `AUTO_INCREMENT` só no consumo e no log de decisões), D-M22 (`tb_tenant` / `tb_tenant_id`) e D-M23 (purge = anonimizar + teste-cerca de classificação das colunas). Reescrever o §5 com o modelo novo. Ainda não há dado real: a 0001 pode ser reescrita no lugar (nenhum banco fora dos de teste a aplicou).
2. **Validação no MySQL 8 (BASE.E1.P1.T3)** — ação do Valdo, de preferência UMA vez, já com a 0001 nova. Nesta máquina falta: Node 22 LTS (o 21.7.3 daqui faz o `pnpm install` pular a peça nativa do vitest e o `pnpm test` não abre) e um MySQL 8 (o serviço `mysql` local é o MariaDB 10.4.20 do XAMPP). Conferido em 05/11: `pnpm install --frozen-lockfile`, `build` e `lint` passam aqui.
3. ✅ **"ok" da F1** (Valdo, 2026-11-05) → F2: desenho proposto no §8; código depois da resposta do Valdo.
4. Remoto PRIVADO no GitHub (só com o "sim" do Valdo) e espelho na Infra-IA (BASE.E3.P1.T3). Perguntado em 2026-11-05 depois do BASE.E2: Valdo respondeu "Ainda não" — o código segue só neste disco.

**Como rodar a suíte nesta máquina sem instalar nada** (enquanto o Node 22 LTS não estiver instalado): `npx -y -p node@22 -p pnpm@10.28.0 -c "pnpm install --frozen-lockfile --force && pnpm build && pnpm test"` com `MARKETING_TEST_DB_URL` apontando para um banco descartável.

### Relatório do ajuste ao padrão de banco — BASE.E2 (2026-11-05)

**1. O que foi feito**

- `db/migrations/0001_fundacao.{up,down}.sql` reescrita no lugar (nenhum banco real a aplicou): 12 tabelas `tb_` em inglês, todas com `created_at`, `updated_at`, `deleted`; ids `INT`; chave `(tb_tenant_id, id)` nas tabelas de negócio; `AUTO_INCREMENT` só em `tb_usage` e `tb_decision_log`; colunas de conteúdo pessoal aceitam `NULL`. Controle de migração: `tb_schema_migration`.
- `core/src/db/scoped.ts`: marcador `:tb_tenant_id`; `lockTenant()` (1º lock: a linha do cliente, que precisa existir) e `nextId(tabela)` (MAX+1 dentro do cliente, `FOR UPDATE`); os dois recusam rodar fora de transação.
- `core/src/db/tables.ts`: cada tabela do cliente com a classificação LGPD de cada coluna (`keep` ou o valor da anonimização).
- `TenantAdminService`: ids pelo sistema; `linkCode`/`mcpToken` em transação; `purge` = anonimização (UPDATE, nunca DELETE) na transação, com a linha do cliente travada primeiro. CLI com textos novos ("anonimiza", "Apague também as mídias").
- §5 ganhou a tabela de nomes antigos → novos; README atualizado.

**2. Decisões tomadas que não estavam no prompt (revise)**

| ID | Decisão | Motivo |
| --- | --- | --- |
| D-E2-1 | O número é **por cliente**: chave `(tb_tenant_id, id)`; o "anotado #N" de cada cliente começa em 1 | Molde da casa (PK com a institution, ex. `tb_collaborator`); MAX+1 sob a trava do próprio cliente não disputa com os outros (§9 regra 7) |
| D-E2-2 | Ids `INT` (o F1 usava `BIGINT`) | `PADROES_BANCO.md` §4 |
| D-E2-3 | Valores de domínio seguem em português (`ativo`, `capturada`, `rascunho`, `aprovador`…) | São o vocabulário do bot e do MCP (§7); o D-M20 trata de nomes de tabela e coluna |
| D-E2-4 | Novo tenant: MAX+1 com `FOR UPDATE` em `tb_tenant`, sem trava nomeada | Só a CLI de administração cria tenant; dois ao mesmo tempo falham alto na PK, nunca sobrescrevem |
| D-E2-5 | Classificação LGPD: fica `pillar`, `audience`, `suggested_series`, `keyword`, `ig_media_id`, consumo, datas e ids; vira NULL texto, transcrição, mídia, resumo, tema, roteiro, legenda, comentário, chat, hashes, credencial, conta externa, config; o tenant vira `[removido]` / `removido-<id>` / `suspenso` | Valores de config e números não identificam pessoa; o slug fica livre para um cliente novo |
| D-E2-6 | `revoke` só vale para token ainda ativo (2ª revogação devolve "não") | Distinguir "revogou agora" de "já estava revogado" |
| D-E2-7 | Banco que tenha a 0001 antiga (nomes `mk_`) precisa ser recriado | A 0001 foi reescrita no lugar; o checksum recusa subir sobre a antiga |

**3. Testes** — Node 22.23.4 (portátil, via `npx`) e MariaDB 10.4.20 local, banco descartável `marketing_test`:

- 64 testes, todos verdes; cobertura 97,98% de linhas (96,42% dos comandos).
- Cercas novas: toda tabela é `tb_` com as três colunas de controle (D-M20); `AUTO_INCREMENT` só nas duas tabelas da exceção (D-M21); toda tabela com `tb_tenant_id` está na lista LGPD e **toda coluna está classificada**, e quem vira NULL aceita NULL (D-M23).
- Numeração: 10 tokens pedidos ao mesmo tempo para dois clientes saem 1…6 e 1…4, sem repetir nem travar; cunhar para tenant inexistente é recusado; Pool fora de transação é recusado.
- Saída LGPD: nenhuma linha apagada (contagem igual antes e depois em todas as tabelas); tudo do cliente marcado `deleted = 'S'`, as colunas pessoais em NULL, o consumo intacto (900/80 tokens, US$ 0,00123); o outro cliente intacto; o slug volta a ficar livre (o novo cliente sai #3).
- Ponta a ponta pela CLI (banco `marketing_e2e`): `migrate up --create-db` → `status` → `seed` (2×) → `tenant:create` (#2) → `link-code` → `mcp-token` (#1 em cada cliente) → `list` → `export` → `purge` (4 registros anonimizados; o tenant 2 virou `[removido]`/`removido-2`/`suspenso`, chat e hashes NULL) → `migrate down --all`. Os dois bancos de teste foram apagados no fim.

**4. Pendências e riscos**

- **Não aplicados nesta troca** (itens do padrão que o Valdo não decidiu): CHECK de domínio fechado com conferência no boot (§5, §11 regras 10/11), sessão estrita e REPEATABLE READ conferidos no boot (§9 regra 1, §11 regra 11 (e)). A numeração por MAX+1 depende do REPEATABLE READ (padrão do MySQL/MariaDB) — conferir no boot é tarefa da F2 ou da F6.
- O guardião conceitual e o `revisar-ddl` (Infra-IA) não foram rodados: esta frente não acessa `D:\Gestao2027`. As regras do `PADROES_BANCO.md` foram aplicadas direto.
- As exceções D-M21 (2 tabelas com `AUTO_INCREMENT`) e D-M22 (escopo por `tb_tenant_id`) precisam de linha no `PADROES_BANCO.md` — pedido à governança.
- Validação no MySQL 8 (BASE.E1.P1.T3) continua pendente.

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

> **Revisão do Valdo (2026-11-05, P-3):** D-F1-1 a D-F1-7, D-F1-9 e D-F1-10 **ficam como estão** ("Ficam como estão"). A D-F1-8 (purge físico) saiu desta revisão e é decidida junto com o padrão de banco da casa (P-1, `PADROES_BANCO.md` §3.1). → **D-F1-8 substituída pela D-M23** (anonimizar, P-1d).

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
