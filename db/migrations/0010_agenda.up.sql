-- Agenda: o bot monta a semana, pede a aprovação e publica na hora. O post marcado usa tb_post (agendado e scheduled_at).
-- agenda_notified_at registra que os aprovadores já receberam o quadro daquela semana.
ALTER TABLE tb_week ADD COLUMN agenda_notified_at DATETIME NULL;
-- Cada dia da Setes ganha o seu assunto, e os cinco dias passam a aceitar carrossel. A montagem passa para a sexta.
UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_SET(c.config_json,
    '$.agenda', CAST('{"dias":[{"dia":"segunda","pilares":["ia"]},{"dia":"terça","pilares":["produto","bastidores"]},{"dia":"quarta","pilares":["ia"]},{"dia":"quinta","pilares":["fiscal"]},{"dia":"sexta","pilares":["ia"]}]}' AS JSON),
    '$.semana_padrao', CAST('[{"dia":"segunda","formatos":["reel","carrossel"],"papel":"conhecimento"},{"dia":"terça","formatos":["trial_reel","carrossel"],"papel":"conhecimento"},{"dia":"quarta","formatos":["carrossel"],"papel":"dor"},{"dia":"quinta","formatos":["reel","carrossel"],"papel":"produto"},{"dia":"sexta","formatos":["carrossel","reel"],"papel":"prova"}]' AS JSON),
    '$.horarios.montar_semana.dia', 'sexta'), c.updated_at = UTC_TIMESTAMP()
  WHERE t.slug = 'setes' AND c.active = 'S' AND c.deleted = 'N' AND JSON_EXTRACT(c.config_json, '$.agenda') IS NULL;
