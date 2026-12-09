CREATE TABLE tb_idea_proposal (
  tb_tenant_id INT NOT NULL,
  idea_id INT NOT NULL,
  attempt INT NOT NULL DEFAULT 1,
  status VARCHAR(15) NOT NULL DEFAULT 'pendente',
  source_hash CHAR(64) NULL,
  options_json JSON NULL,
  delivered_json JSON NULL,
  chosen_option CHAR(1) NULL,
  approver_link_id INT NULL,
  approved_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, idea_id),
  KEY ix_idea_proposal_status (tb_tenant_id, status, deleted),
  CONSTRAINT fk_idea_proposal_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id),
  CONSTRAINT fk_idea_proposal_idea FOREIGN KEY (tb_tenant_id, idea_id) REFERENCES tb_idea (tb_tenant_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
