DROP TABLE tb_idea_episode;
-- A série sai da configuração pela posição em que está. As ideias continuam no banco, sem a ordem.
UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_REMOVE(c.config_json,
    TRIM(TRAILING '.id' FROM JSON_UNQUOTE(JSON_SEARCH(c.config_json, 'one', 'por_dentro_do_vault', NULL, '$.series[*].id'))),
    TRIM(TRAILING '.palavra' FROM JSON_UNQUOTE(JSON_SEARCH(c.config_json, 'one', 'VAULT', NULL, '$.palavras_chave[*].palavra'))),
    TRIM(TRAILING '.serie' FROM JSON_UNQUOTE(JSON_SEARCH(c.config_json, 'one', 'por_dentro_do_vault', NULL, '$.arte.palavras[*].serie')))),
    c.updated_at = UTC_TIMESTAMP()
  WHERE t.slug = 'setes' AND JSON_CONTAINS(c.config_json, '{"id":"por_dentro_do_vault"}', '$.series')
    AND JSON_CONTAINS(c.config_json, '{"palavra":"VAULT"}', '$.palavras_chave')
    AND JSON_CONTAINS(c.config_json, '{"serie":"por_dentro_do_vault"}', '$.arte.palavras');
