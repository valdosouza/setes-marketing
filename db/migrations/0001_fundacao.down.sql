-- Reverte 0001_fundacao. Idempotente: pode rodar depois de um up que falhou no meio.
-- DDL de migração (PADROES_BANCO.md §3.1: não é "apagar dado").
DROP TABLE IF EXISTS tb_decision_log;
DROP TABLE IF EXISTS tb_week;
DROP TABLE IF EXISTS tb_approval;
DROP TABLE IF EXISTS tb_post_has_idea;
DROP TABLE IF EXISTS tb_post;
DROP TABLE IF EXISTS tb_idea;
DROP TABLE IF EXISTS tb_usage;
DROP TABLE IF EXISTS tb_connection;
DROP TABLE IF EXISTS tb_tenant_token;
DROP TABLE IF EXISTS tb_channel_link;
DROP TABLE IF EXISTS tb_tenant_config;
DROP TABLE IF EXISTS tb_tenant;
