-- Reverte 0001_fundacao. Idempotente: pode rodar depois de um up que falhou no meio.
DROP TABLE IF EXISTS mk_decisao_log;
DROP TABLE IF EXISTS mk_semana;
DROP TABLE IF EXISTS mk_aprovacao;
DROP TABLE IF EXISTS mk_post_ideia;
DROP TABLE IF EXISTS mk_post;
DROP TABLE IF EXISTS mk_ideia;
DROP TABLE IF EXISTS mk_uso;
DROP TABLE IF EXISTS mk_conexao;
DROP TABLE IF EXISTS mk_tenant_token;
DROP TABLE IF EXISTS mk_canal_vinculo;
DROP TABLE IF EXISTS mk_tenant_config;
DROP TABLE IF EXISTS mk_tenant;
