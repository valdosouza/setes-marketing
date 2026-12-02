ALTER TABLE tb_tenant_config MODIFY config_json JSON NULL;
ALTER TABLE tb_channel_link
  ADD UNIQUE KEY uk_channel_chat_global (channel, chat_id),
  ADD UNIQUE KEY uk_channel_code_global (code_hash);
ALTER TABLE tb_tenant_token
  MODIFY token_hash CHAR(64) NULL,
  ADD UNIQUE KEY uk_token_global (token_hash);
ALTER TABLE tb_connection MODIFY credential_enc VARBINARY(4096) NULL;
ALTER TABLE tb_post
  MODIFY theme VARCHAR(200) NULL,
  MODIFY script_json JSON NULL,
  MODIFY caption TEXT NULL;
ALTER TABLE tb_decision_log MODIFY decision_json JSON NULL;
