CREATE TABLE IF NOT EXISTS tb_tenant (
  id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(60) NOT NULL,
  status VARCHAR(15) NOT NULL DEFAULT 'ativo',
  plan VARCHAR(30) NOT NULL DEFAULT 'interno',
  timezone VARCHAR(40) NOT NULL DEFAULT 'America/Sao_Paulo',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenant_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_tenant_config (
  tb_tenant_id INT NOT NULL,
  version INT NOT NULL,
  config_json JSON NOT NULL,
  active CHAR(1) NOT NULL DEFAULT 'S',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, version),
  KEY ix_tenant_config_active (tb_tenant_id, active),
  CONSTRAINT fk_tenant_config_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_channel_link (
  tb_tenant_id INT NOT NULL,
  id INT NOT NULL,
  channel VARCHAR(20) NOT NULL,
  chat_id VARCHAR(64) NULL,
  code_hash CHAR(64) NULL,
  expires_at DATETIME NULL,
  role VARCHAR(15) NOT NULL DEFAULT 'aprovador',
  linked_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  UNIQUE KEY uk_channel_chat (tb_tenant_id, channel, chat_id),
  UNIQUE KEY uk_channel_code_hash (tb_tenant_id, code_hash),
  KEY ix_channel_link_chat (tb_tenant_id, chat_id),
  CONSTRAINT fk_channel_link_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_tenant_token (
  tb_tenant_id INT NOT NULL,
  id INT NOT NULL,
  `usage` VARCHAR(20) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  description VARCHAR(120) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  revoked CHAR(1) NOT NULL DEFAULT 'N',
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  UNIQUE KEY uk_tenant_token_hash (tb_tenant_id, token_hash),
  KEY ix_tenant_token_active (tb_tenant_id, revoked, deleted),
  CONSTRAINT fk_tenant_token_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_connection (
  tb_tenant_id INT NOT NULL,
  id INT NOT NULL,
  provider VARCHAR(20) NOT NULL,
  external_account VARCHAR(64) NULL,
  credential_enc VARBINARY(4096) NOT NULL,
  expires_at DATETIME NULL,
  status VARCHAR(15) NOT NULL DEFAULT 'ativa',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  UNIQUE KEY uk_connection_provider (tb_tenant_id, provider),
  CONSTRAINT fk_connection_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_usage (
  id INT NOT NULL AUTO_INCREMENT,
  tb_tenant_id INT NOT NULL,
  job VARCHAR(40) NOT NULL,
  provider VARCHAR(20) NOT NULL,
  model VARCHAR(40) NOT NULL,
  tokens_in INT NULL,
  tokens_out INT NULL,
  tokens_cache INT NULL,
  minutes DECIMAL(8,2) NULL,
  cost_usd DECIMAL(10,5) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (id),
  KEY ix_usage_tenant_created (tb_tenant_id, created_at),
  CONSTRAINT fk_usage_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_idea (
  tb_tenant_id INT NOT NULL,
  id INT NOT NULL,
  origin VARCHAR(20) NOT NULL,
  author_link_id INT NULL,
  type VARCHAR(10) NOT NULL,
  content TEXT NULL,
  transcription TEXT NULL,
  media_path VARCHAR(255) NULL,
  pillar VARCHAR(30) NULL,
  audience VARCHAR(30) NULL,
  suggested_series VARCHAR(60) NULL,
  summary VARCHAR(200) NULL,
  urgent CHAR(1) NOT NULL DEFAULT 'N',
  status VARCHAR(20) NOT NULL DEFAULT 'capturada',
  merged_tb_idea_id INT NULL,
  channel_message_id VARCHAR(64) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  KEY ix_idea_status (tb_tenant_id, status, deleted),
  KEY ix_idea_pillar (tb_tenant_id, pillar, status),
  CONSTRAINT fk_idea_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_post (
  tb_tenant_id INT NOT NULL,
  id INT NOT NULL,
  week CHAR(8) NOT NULL,
  day VARCHAR(10) NOT NULL,
  format VARCHAR(12) NOT NULL,
  series VARCHAR(60) NOT NULL,
  theme VARCHAR(200) NOT NULL,
  script_json JSON NOT NULL,
  caption TEXT NOT NULL,
  keyword VARCHAR(20) NULL,
  status VARCHAR(25) NOT NULL DEFAULT 'rascunho',
  version INT NOT NULL DEFAULT 1,
  scheduled_at DATETIME NULL,
  ig_media_id VARCHAR(40) NULL,
  published_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  KEY ix_post_week (tb_tenant_id, week, status),
  CONSTRAINT fk_post_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_post_has_idea (
  tb_tenant_id INT NOT NULL,
  post_id INT NOT NULL,
  idea_id INT NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, post_id, idea_id),
  KEY ix_post_has_idea_idea (tb_tenant_id, idea_id),
  CONSTRAINT fk_post_has_idea_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_approval (
  tb_tenant_id INT NOT NULL,
  id INT NOT NULL,
  post_id INT NOT NULL,
  version INT NOT NULL,
  decision VARCHAR(10) NOT NULL,
  comment TEXT NULL,
  channel_link_id INT NOT NULL,
  decided_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, id),
  KEY ix_approval_post (tb_tenant_id, post_id, version),
  CONSTRAINT fk_approval_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_week (
  tb_tenant_id INT NOT NULL,
  week CHAR(8) NOT NULL,
  cycle VARCHAR(10) NOT NULL,
  theme VARCHAR(200) NULL,
  status VARCHAR(15) NOT NULL DEFAULT 'aberta',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, week),
  CONSTRAINT fk_week_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_decision_log (
  id INT NOT NULL AUTO_INCREMENT,
  tb_tenant_id INT NOT NULL,
  job VARCHAR(40) NOT NULL,
  entity VARCHAR(20) NOT NULL,
  entity_id INT NULL,
  input_summary VARCHAR(500) NULL,
  decision_json JSON NOT NULL,
  reason VARCHAR(500) NULL,
  model VARCHAR(40) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (id),
  KEY ix_decision_log_tenant_created (tb_tenant_id, created_at),
  CONSTRAINT fk_decision_log_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
