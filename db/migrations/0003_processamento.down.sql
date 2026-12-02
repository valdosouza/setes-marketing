ALTER TABLE tb_week DROP COLUMN summary_done_revision, DROP COLUMN ready_revision;
ALTER TABLE tb_idea DROP KEY ix_idea_pending, DROP COLUMN processing_failed,
  DROP COLUMN classification_failures, DROP COLUMN processing_revision;
