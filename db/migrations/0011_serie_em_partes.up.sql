-- Série em partes: cada parte é uma ideia com posição fixa, que só sai depois da anterior.
-- O roteiro já vem escrito. held marca a parte que o aprovador tirou da agenda: a série espera nela.
CREATE TABLE tb_idea_episode (
  tb_tenant_id INT NOT NULL,
  tb_idea_id INT NOT NULL,
  series VARCHAR(60) NOT NULL,
  position INT NOT NULL,
  label VARCHAR(40) NOT NULL,
  script_json JSON NULL,
  held CHAR(1) NOT NULL DEFAULT 'N',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, tb_idea_id),
  UNIQUE KEY uq_episode_position (tb_tenant_id, series, position),
  CONSTRAINT fk_episode_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id),
  CONSTRAINT fk_episode_idea FOREIGN KEY (tb_tenant_id, tb_idea_id) REFERENCES tb_idea (tb_tenant_id, id),
  CONSTRAINT ck_episode_position CHECK (position > 0),
  CONSTRAINT ck_episode_flags CHECK (`held` COLLATE utf8mb4_0900_bin IN ('S', 'N') AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- A Setes ganha a série e a palavra de direct dela.
UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_ARRAY_APPEND(c.config_json,
    '$.series', CAST('{"id":"por_dentro_do_vault","nome":"Princípio do Vault","pilar_id":"ia","formato":"carrossel","em_partes":true}' AS JSON),
    '$.palavras_chave', CAST('{"palavra":"VAULT","destino":"conversa sobre centro de inteligência para IA"}' AS JSON),
    '$.arte.palavras', CAST('{"serie":"por_dentro_do_vault","palavra":"VAULT"}' AS JSON)), c.updated_at = UTC_TIMESTAMP()
  WHERE t.slug = 'setes' AND c.active = 'S' AND c.deleted = 'N' AND JSON_EXTRACT(c.config_json, '$.arte.palavras') IS NOT NULL
    AND NOT JSON_CONTAINS(c.config_json, '{"id":"por_dentro_do_vault"}', '$.series');
