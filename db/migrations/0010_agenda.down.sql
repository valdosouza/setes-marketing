UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_SET(JSON_REMOVE(c.config_json, '$.agenda'),
    '$.semana_padrao', CAST('[{"dia":"segunda","formatos":["reel"],"papel":"conhecimento"},{"dia":"terça","formatos":["trial_reel"],"papel":"conhecimento"},{"dia":"quarta","formatos":["carrossel"],"papel":"dor"},{"dia":"quinta","formatos":["reel"],"papel":"produto"},{"dia":"sexta","formatos":["carrossel","reel"],"papel":"prova"}]' AS JSON),
    '$.horarios.montar_semana.dia', 'quinta'), c.updated_at = UTC_TIMESTAMP()
  WHERE t.slug = 'setes' AND JSON_EXTRACT(c.config_json, '$.agenda') IS NOT NULL;
ALTER TABLE tb_week DROP COLUMN agenda_notified_at;
