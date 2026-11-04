-- =====================================================================
-- 0001 — Fundação multi-cliente (Etapa 1, F1)
-- Todas as tabelas de negócio têm tenant_id como primeira coluna dos índices (D-M12).
-- Datas em UTC (D-M10). Soft delete com deleted = 'N' | 'S'.
-- =====================================================================

-- ===== Produto =====
CREATE TABLE mk_tenant (
  id            BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  nome          VARCHAR(120) NOT NULL,
  slug          VARCHAR(60)  NOT NULL,
  status        VARCHAR(15)  NOT NULL DEFAULT 'ativo',     -- ativo | suspenso
  plano         VARCHAR(30)  NOT NULL DEFAULT 'interno',
  fuso          VARCHAR(40)  NOT NULL DEFAULT 'America/Sao_Paulo',
  criado_em     DATETIME     NOT NULL,
  atualizado_em DATETIME     NOT NULL,
  deleted       CHAR(1)      NOT NULL DEFAULT 'N',
  UNIQUE KEY uk_tenant_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_tenant_config (
  tenant_id   BIGINT   NOT NULL,
  versao      INT      NOT NULL,
  config_json JSON     NOT NULL,                 -- validado pelo schema Zod TenantConfig
  ativa       CHAR(1)  NOT NULL DEFAULT 'S',
  criada_em   DATETIME NOT NULL,
  PRIMARY KEY (tenant_id, versao),
  KEY ix_config_ativa (tenant_id, ativa)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_canal_vinculo (
  id          BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id   BIGINT       NOT NULL,
  canal       VARCHAR(20)  NOT NULL,             -- telegram | whatsapp
  chat_id     VARCHAR(64)  NULL,                 -- preenchido no /vincular
  codigo_hash CHAR(64)     NULL,                 -- SHA-256 do código; NULL depois de usado
  expira_em   DATETIME     NULL,
  papel       VARCHAR(15)  NOT NULL DEFAULT 'aprovador', -- aprovador | colaborador
  vinculado_em DATETIME    NULL,
  criado_em   DATETIME     NOT NULL,
  deleted     CHAR(1)      NOT NULL DEFAULT 'N',
  UNIQUE KEY uk_canal_chat (canal, chat_id),
  UNIQUE KEY uk_canal_codigo (codigo_hash),
  KEY ix_vinculo_tenant (tenant_id, canal, deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_tenant_token (
  id         BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id  BIGINT      NOT NULL,
  uso        VARCHAR(20) NOT NULL,                -- mcp
  descricao  VARCHAR(100) NULL,
  token_hash CHAR(64)    NOT NULL,
  criado_em  DATETIME    NOT NULL,
  revogado   CHAR(1)     NOT NULL DEFAULT 'N',
  UNIQUE KEY uk_token_hash (token_hash),
  KEY ix_token_tenant (tenant_id, uso)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_conexao (
  id             BIGINT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id      BIGINT          NOT NULL,
  provedor       VARCHAR(20)     NOT NULL,        -- instagram (Etapa 3)
  conta_externa  VARCHAR(64)     NULL,
  credencial_enc VARBINARY(4096) NOT NULL,        -- AES-256-GCM (D-M16)
  expira_em      DATETIME        NULL,
  status         VARCHAR(15)     NOT NULL DEFAULT 'ativa',
  atualizada_em  DATETIME        NOT NULL,
  UNIQUE KEY uk_conexao (tenant_id, provedor)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_uso (
  id           BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id    BIGINT        NOT NULL,
  job          VARCHAR(40)   NOT NULL,
  provedor     VARCHAR(20)   NOT NULL,            -- anthropic | openai
  modelo       VARCHAR(40)   NOT NULL,
  tokens_in    INT           NULL,
  tokens_out   INT           NULL,
  tokens_cache INT           NULL,
  minutos      DECIMAL(8,2)  NULL,
  custo_usd    DECIMAL(10,5) NOT NULL,
  criado_em    DATETIME      NOT NULL,
  KEY ix_uso_tenant_mes (tenant_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== Negócio =====
CREATE TABLE mk_ideia (
  id               BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id        BIGINT       NOT NULL,
  origem           VARCHAR(20)  NOT NULL,         -- telegram | manual
  autor_vinculo_id BIGINT       NULL,
  tipo             VARCHAR(10)  NOT NULL,         -- texto | audio | imagem
  conteudo         TEXT         NULL,
  transcricao      TEXT         NULL,
  midia_path       VARCHAR(255) NULL,
  pilar            VARCHAR(30)  NULL,             -- valores vêm da config do tenant
  publico          VARCHAR(30)  NULL,
  serie_sugerida   VARCHAR(60)  NULL,
  resumo           VARCHAR(200) NULL,
  urgente          CHAR(1)      NOT NULL DEFAULT 'N',
  status           VARCHAR(20)  NOT NULL DEFAULT 'capturada',
  mesclada_em_id   BIGINT       NULL,
  canal_msg_id     VARCHAR(64)  NULL,
  criada_em        DATETIME     NOT NULL,
  atualizada_em    DATETIME     NOT NULL,
  deleted          CHAR(1)      NOT NULL DEFAULT 'N',
  KEY ix_ideia_status (tenant_id, status, deleted),
  KEY ix_ideia_pilar  (tenant_id, pilar, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_post (
  id            BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT       NOT NULL,
  semana        CHAR(8)      NOT NULL,            -- ISO: 2026-W44
  dia           VARCHAR(10)  NOT NULL,
  formato       VARCHAR(12)  NOT NULL,            -- reel | carrossel | story | trial_reel
  serie         VARCHAR(60)  NOT NULL,
  tema          VARCHAR(200) NOT NULL,
  roteiro_json  JSON         NOT NULL,
  legenda       TEXT         NOT NULL,
  palavra_chave VARCHAR(20)  NULL,
  status        VARCHAR(25)  NOT NULL DEFAULT 'rascunho',
  versao        INT          NOT NULL DEFAULT 1,
  agendado_para DATETIME     NULL,
  ig_media_id   VARCHAR(40)  NULL,
  publicado_em  DATETIME     NULL,
  criado_em     DATETIME     NOT NULL,
  atualizado_em DATETIME     NOT NULL,
  deleted       CHAR(1)      NOT NULL DEFAULT 'N',
  KEY ix_post_semana (tenant_id, semana, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_post_ideia (
  tenant_id BIGINT NOT NULL,
  post_id   BIGINT NOT NULL,
  ideia_id  BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, post_id, ideia_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_aprovacao (
  id          BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id   BIGINT      NOT NULL,
  post_id     BIGINT      NOT NULL,
  versao      INT         NOT NULL,
  decisao     VARCHAR(10) NOT NULL,               -- aprovado | ajustar | descartar
  comentario  TEXT        NULL,
  vinculo_id  BIGINT      NOT NULL,
  decidido_em DATETIME    NOT NULL,
  KEY ix_aprov_post (tenant_id, post_id, versao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_semana (
  tenant_id     BIGINT       NOT NULL,
  semana        CHAR(8)      NOT NULL,
  ciclo         VARCHAR(10)  NOT NULL,
  tema          VARCHAR(200) NULL,
  status        VARCHAR(15)  NOT NULL DEFAULT 'aberta',  -- aberta | pronta | aprovada
  atualizada_em DATETIME     NOT NULL,
  PRIMARY KEY (tenant_id, semana)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE mk_decisao_log (
  id             BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id      BIGINT       NOT NULL,
  job            VARCHAR(40)  NOT NULL,
  entidade       VARCHAR(20)  NOT NULL,
  entidade_id    BIGINT       NULL,
  entrada_resumo VARCHAR(500) NULL,
  decisao_json   JSON         NOT NULL,
  motivo         VARCHAR(500) NULL,
  modelo         VARCHAR(40)  NULL,
  criado_em      DATETIME     NOT NULL,
  KEY ix_log_tenant (tenant_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
