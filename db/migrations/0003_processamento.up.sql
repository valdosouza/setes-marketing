ALTER TABLE tb_idea
  ADD COLUMN processing_revision INT NOT NULL DEFAULT 1,
  ADD COLUMN classification_failures TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN processing_failed CHAR(1) NOT NULL DEFAULT 'N',
  ADD KEY ix_idea_pending (tb_tenant_id, status, processing_failed, deleted, id);
ALTER TABLE tb_week
  ADD COLUMN ready_revision INT NOT NULL DEFAULT 0,
  ADD COLUMN summary_done_revision INT NOT NULL DEFAULT 0;
UPDATE tb_week SET ready_revision = 1 WHERE status = 'pronta' AND deleted = 'N';
