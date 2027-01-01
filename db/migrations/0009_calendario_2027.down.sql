UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_REMOVE(c.config_json, '$.calendario'), c.updated_at = UTC_TIMESTAMP()
  WHERE t.slug = 'setes' AND JSON_EXTRACT(c.config_json, '$.calendario') IS NOT NULL;
