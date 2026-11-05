-- =====================================================================
-- 0001 — Fundação multi-cliente (Etapa 1, F1; ajustada ao padrão da casa em BASE.E2)
--
-- Padrão de banco da casa (Infra-IA/database/PADROES_BANCO.md), com as decisões do Valdo:
--  * D-M20: tabelas `tb_` em inglês e no singular; colunas em inglês; toda tabela com
--    created_at, updated_at e deleted ('N' | 'S').
--  * D-M21: id gerado pelo SISTEMA (MAX+1 sob a trava do cliente — sem AUTO_INCREMENT).
--    EXCEÇÃO registrada: tb_usage e tb_decision_log (só inserção) usam AUTO_INCREMENT,
--    pelo mesmo motivo do setes_central.tb_crashlytics — log não pode falhar por
--    disputa de número.
--  * D-M22: o cliente do marketing tem numeração própria (tb_tenant); toda tabela de
--    negócio tem tb_tenant_id como primeira coluna da chave e dos índices (D-M12).
--    EXCEÇÃO registrada ao §11 regra 1 (banco de serviço escopado por tb_institution_id).
--  * D-M23: nada se apaga — a saída do cliente pela LGPD anonimiza (tb_tenant.deleted = 'S'
--    e o conteúdo pessoal limpo). Por isso as colunas de conteúdo pessoal aceitam NULL.
-- Datas em UTC (D-M10). Valores de domínio (status, papel, formato) seguem em português:
-- são o vocabulário do bot e do MCP.
-- =====================================================================

-- ===== Produto =====
CREATE TABLE tb_tenant (
  id          INT          NOT NULL,
  name        VARCHAR(120) NOT NULL,
  slug        VARCHAR(60)  NOT NULL,
  status      VARCHAR(15)  NOT NULL DEFAULT 'ativo',     -- ativo | suspenso
  plan        VARCHAR(30)  NOT NULL DEFAULT 'interno',
  time_zone   VARCHAR(40)  NOT NULL DEFAULT 'America/Sao_Paulo',
  created_at  DATETIME     NOT NULL,
  updated_at  DATETIME     NOT NULL,
  deleted     CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenant_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_tenant_config (
  tb_tenant_id INT      NOT NULL,
  version      INT      NOT NULL,
  config_json  JSON     NULL,                     -- validado pelo schema Zod TenantConfig; NULL só depois da anonimização
  active       CHAR(1)  NOT NULL DEFAULT 'S',
  created_at   DATETIME NOT NULL,
  updated_at   DATETIME NOT NULL,
  deleted      CHAR(1)  NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, version),
  KEY ix_tenant_config_active (tb_tenant_id, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_channel_link (
  tb_tenant_id INT          NOT NULL,
  id           INT          NOT NULL,
  channel      VARCHAR(20)  NOT NULL,             -- telegram | whatsapp
  chat_id      VARCHAR(64)  NULL,                 -- preenchido no /vincular
  code_hash    CHAR(64)     NULL,                 -- SHA-256 do código; NULL depois de usado
  expires_at   DATETIME     NULL,
  role         VARCHAR(15)  NOT NULL DEFAULT 'aprovador', -- aprovador | colaborador
  linked_at    DATETIME     NULL,
  created_at   DATETIME     NOT NULL,
  updated_at   DATETIME     NOT NULL,
  deleted      CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  UNIQUE KEY uk_channel_link_chat (channel, chat_id),
  UNIQUE KEY uk_channel_link_code (code_hash),
  KEY ix_channel_link_tenant (tb_tenant_id, channel, deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_tenant_token (
  tb_tenant_id INT          NOT NULL,
  id           INT          NOT NULL,
  purpose      VARCHAR(20)  NOT NULL,             -- mcp
  description  VARCHAR(100) NULL,
  token_hash   CHAR(64)     NULL,                 -- NULL só depois da anonimização
  revoked      CHAR(1)      NOT NULL DEFAULT 'N',
  created_at   DATETIME     NOT NULL,
  updated_at   DATETIME     NOT NULL,
  deleted      CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  UNIQUE KEY uk_tenant_token_hash (token_hash),
  KEY ix_tenant_token_purpose (tb_tenant_id, purpose)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_connection (
  tb_tenant_id     INT             NOT NULL,
  id               INT             NOT NULL,
  provider         VARCHAR(20)     NOT NULL,      -- instagram (Etapa 3)
  external_account VARCHAR(64)     NULL,
  credential_enc   VARBINARY(4096) NULL,          -- AES-256-GCM (D-M16); NULL só depois da anonimização
  expires_at       DATETIME        NULL,
  status           VARCHAR(15)     NOT NULL DEFAULT 'ativa',
  created_at       DATETIME        NOT NULL,
  updated_at       DATETIME        NOT NULL,
  deleted          CHAR(1)         NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  UNIQUE KEY uk_connection_provider (tb_tenant_id, provider)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- EXCEÇÃO D-M21: log de consumo, só inserção, AUTO_INCREMENT.
CREATE TABLE tb_usage (
  id           INT           NOT NULL AUTO_INCREMENT,
  tb_tenant_id INT           NOT NULL,
  job          VARCHAR(40)   NOT NULL,
  provider     VARCHAR(20)   NOT NULL,            -- anthropic | openai
  model        VARCHAR(40)   NOT NULL,
  tokens_in    INT           NULL,
  tokens_out   INT           NULL,
  tokens_cache INT           NULL,
  minutes      DECIMAL(8,2)  NULL,
  cost_usd     DECIMAL(10,5) NOT NULL,
  created_at   DATETIME      NOT NULL,
  updated_at   DATETIME      NOT NULL,
  deleted      CHAR(1)       NOT NULL DEFAULT 'N',
  PRIMARY KEY (id),
  KEY ix_usage_tenant_month (tb_tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== Negócio =====
CREATE TABLE tb_idea (
  tb_tenant_id       INT          NOT NULL,
  id                 INT          NOT NULL,
  origin             VARCHAR(20)  NOT NULL,       -- telegram | manual
  tb_channel_link_id INT          NULL,           -- quem mandou
  kind               VARCHAR(10)  NOT NULL,       -- texto | audio | imagem
  content            TEXT         NULL,
  transcript         TEXT         NULL,
  media_path         VARCHAR(255) NULL,
  pillar             VARCHAR(30)  NULL,           -- valores vêm da config do tenant
  audience           VARCHAR(30)  NULL,
  suggested_series   VARCHAR(60)  NULL,
  summary            VARCHAR(200) NULL,
  urgent             CHAR(1)      NOT NULL DEFAULT 'N',
  status             VARCHAR(20)  NOT NULL DEFAULT 'capturada',
  merged_tb_idea_id  INT          NULL,           -- ideia em que esta foi mesclada
  channel_message_id VARCHAR(64)  NULL,
  created_at         DATETIME     NOT NULL,
  updated_at         DATETIME     NOT NULL,
  deleted            CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  KEY ix_idea_status (tb_tenant_id, status, deleted),
  KEY ix_idea_pillar (tb_tenant_id, pillar, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_post (
  tb_tenant_id INT          NOT NULL,
  id           INT          NOT NULL,
  week         CHAR(8)      NOT NULL,             -- ISO: 2026-W44
  day          VARCHAR(10)  NOT NULL,
  format       VARCHAR(12)  NOT NULL,             -- reel | carrossel | story | trial_reel
  series       VARCHAR(60)  NOT NULL,
  theme        VARCHAR(200) NULL,                 -- NULL só depois da anonimização
  script_json  JSON         NULL,
  caption      TEXT         NULL,
  keyword      VARCHAR(20)  NULL,
  status       VARCHAR(25)  NOT NULL DEFAULT 'rascunho',
  version      INT          NOT NULL DEFAULT 1,
  scheduled_at DATETIME     NULL,
  ig_media_id  VARCHAR(40)  NULL,
  published_at DATETIME     NULL,
  created_at   DATETIME     NOT NULL,
  updated_at   DATETIME     NOT NULL,
  deleted      CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  KEY ix_post_week (tb_tenant_id, week, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_post_has_idea (
  tb_tenant_id INT      NOT NULL,
  tb_post_id   INT      NOT NULL,
  tb_idea_id   INT      NOT NULL,
  created_at   DATETIME NOT NULL,
  updated_at   DATETIME NOT NULL,
  deleted      CHAR(1)  NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, tb_post_id, tb_idea_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_approval (
  tb_tenant_id       INT         NOT NULL,
  id                 INT         NOT NULL,
  tb_post_id         INT         NOT NULL,
  version            INT         NOT NULL,
  decision           VARCHAR(10) NOT NULL,        -- aprovado | ajustar | descartar
  comment            TEXT        NULL,
  tb_channel_link_id INT         NOT NULL,        -- quem decidiu
  decided_at         DATETIME    NOT NULL,
  created_at         DATETIME    NOT NULL,
  updated_at         DATETIME    NOT NULL,
  deleted            CHAR(1)     NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  KEY ix_approval_post (tb_tenant_id, tb_post_id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tb_week (
  tb_tenant_id INT          NOT NULL,
  week         CHAR(8)      NOT NULL,
  cycle        VARCHAR(10)  NOT NULL,
  theme        VARCHAR(200) NULL,
  status       VARCHAR(15)  NOT NULL DEFAULT 'aberta',  -- aberta | pronta | aprovada
  created_at   DATETIME     NOT NULL,
  updated_at   DATETIME     NOT NULL,
  deleted      CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, week)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- EXCEÇÃO D-M21: log das decisões da IA, só inserção, AUTO_INCREMENT.
CREATE TABLE tb_decision_log (
  id            INT          NOT NULL AUTO_INCREMENT,
  tb_tenant_id  INT          NOT NULL,
  job           VARCHAR(40)  NOT NULL,
  entity        VARCHAR(20)  NOT NULL,
  entity_id     INT          NULL,
  input_summary VARCHAR(500) NULL,
  decision_json JSON         NULL,                -- NULL só depois da anonimização
  reason        VARCHAR(500) NULL,
  model         VARCHAR(40)  NULL,
  created_at    DATETIME     NOT NULL,
  updated_at    DATETIME     NOT NULL,
  deleted       CHAR(1)      NOT NULL DEFAULT 'N',
  PRIMARY KEY (id),
  KEY ix_decision_log_tenant (tb_tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
