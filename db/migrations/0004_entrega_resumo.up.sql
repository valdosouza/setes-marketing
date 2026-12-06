ALTER TABLE tb_week
  ADD COLUMN summary_failed_revision INT NOT NULL DEFAULT 0,
  ADD COLUMN summary_attempt INT NOT NULL DEFAULT 0,
  ADD COLUMN summary_delivery_json JSON NULL;
