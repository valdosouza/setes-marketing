-- Reversão para desenvolvimento. Exige tabelas sem registros anonimizados.
ALTER TABLE tb_decision_log MODIFY decision_json JSON NOT NULL;
ALTER TABLE tb_post
  MODIFY theme VARCHAR(200) NOT NULL,
  MODIFY script_json JSON NOT NULL,
  MODIFY caption TEXT NOT NULL;
ALTER TABLE tb_connection MODIFY credential_enc VARBINARY(4096) NOT NULL;
ALTER TABLE tb_tenant_token DROP KEY uk_token_global, MODIFY token_hash CHAR(64) NOT NULL;
ALTER TABLE tb_channel_link DROP KEY uk_channel_chat_global, DROP KEY uk_channel_code_global;
ALTER TABLE tb_tenant_config MODIFY config_json JSON NOT NULL;
