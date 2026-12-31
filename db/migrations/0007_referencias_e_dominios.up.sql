-- Revisão do banco de 2026-12-31, decisões P-9 e P-10 do Valdo.
-- 1. Confere os dados antes do primeiro ALTER. O MySQL confirma cada DDL sozinho, então uma migração interrompida no
--    meio não volta atrás: é melhor recusar aqui, com o schema intacto. Se falhar com ER_CHECK_CONSTRAINT_VIOLATED,
--    rode os SELECT abaixo um a um, corrija os dados e repita.
DROP TABLE IF EXISTS tb_migration_0007_check;
CREATE TABLE tb_migration_0007_check (
  problems INT NOT NULL,
  CONSTRAINT ck_migration_0007_dados_invalidos CHECK (problems = 0)
) ENGINE=InnoDB;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_tenant WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`status` IS NULL OR `status` COLLATE utf8mb4_0900_bin IN ('ativo', 'suspenso')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_tenant_config WHERE NOT (`active` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_channel_link WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`role` IS NULL OR `role` COLLATE utf8mb4_0900_bin IN ('aprovador', 'colaborador')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_tenant_token WHERE NOT (`revoked` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_connection WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_usage WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea WHERE NOT (`urgent` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND `processing_failed` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`type` IS NULL OR `type` COLLATE utf8mb4_0900_bin IN ('texto', 'audio', 'imagem'))
  AND (`status` IS NULL OR `status` COLLATE utf8mb4_0900_bin IN ('capturada', 'classificada', 'em_pauta', 'usada', 'descartada')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea_proposal WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`status` IS NULL OR `status` COLLATE utf8mb4_0900_bin IN ('pendente', 'pronta', 'enviada', 'falhou', 'aprovada'))
  AND (`chosen_option` IS NULL OR `chosen_option` COLLATE utf8mb4_0900_bin IN ('A', 'B')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea_carousel WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`status` IS NULL OR `status` COLLATE utf8mb4_0900_bin IN ('pendente', 'pronta', 'enviada', 'ajustando', 'aprovada', 'descartada', 'substituida', 'falhou')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_post WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`format` IS NULL OR `format` COLLATE utf8mb4_0900_bin IN ('reel', 'carrossel', 'story', 'trial_reel'))
  AND (`status` IS NULL OR `status` COLLATE utf8mb4_0900_bin IN ('rascunho', 'aguardando_aprovacao', 'aprovado', 'agendado', 'publicado', 'falhou', 'descartado')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_post_has_idea WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_approval WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`decision` IS NULL OR `decision` COLLATE utf8mb4_0900_bin IN ('aprovado', 'ajustar', 'descartar')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_week WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')
  AND (`status` IS NULL OR `status` COLLATE utf8mb4_0900_bin IN ('aberta', 'pronta', 'aprovada')));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_decision_log WHERE NOT (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea o LEFT JOIN tb_channel_link r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.author_link_id WHERE o.author_link_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea o LEFT JOIN tb_idea r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.merged_tb_idea_id WHERE o.merged_tb_idea_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_post_has_idea o LEFT JOIN tb_post r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.post_id WHERE o.post_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_post_has_idea o LEFT JOIN tb_idea r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.idea_id WHERE o.idea_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_approval o LEFT JOIN tb_post r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.post_id WHERE o.post_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_approval o LEFT JOIN tb_channel_link r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.channel_link_id WHERE o.channel_link_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea_proposal o LEFT JOIN tb_channel_link r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.approver_link_id WHERE o.approver_link_id IS NOT NULL AND r.id IS NULL;
INSERT INTO tb_migration_0007_check SELECT COUNT(*) FROM tb_idea_carousel o LEFT JOIN tb_channel_link r
  ON r.tb_tenant_id = o.tb_tenant_id AND r.id = o.decided_by WHERE o.decided_by IS NOT NULL AND r.id IS NULL;
DROP TABLE tb_migration_0007_check;

-- 2. Referências no padrão da casa: tb_<tabela>_id ou tb_<tabela>_<papel>_id.
ALTER TABLE tb_idea
  RENAME COLUMN author_link_id TO tb_channel_link_author_id,
  RENAME COLUMN merged_tb_idea_id TO tb_idea_merged_id;
ALTER TABLE tb_post_has_idea
  RENAME COLUMN post_id TO tb_post_id,
  RENAME COLUMN idea_id TO tb_idea_id;
ALTER TABLE tb_approval
  RENAME COLUMN post_id TO tb_post_id,
  RENAME COLUMN channel_link_id TO tb_channel_link_id;
ALTER TABLE tb_idea_proposal
  RENAME COLUMN idea_id TO tb_idea_id,
  RENAME COLUMN approver_link_id TO tb_channel_link_approver_id;
ALTER TABLE tb_idea_carousel
  RENAME COLUMN idea_id TO tb_idea_id,
  RENAME COLUMN decided_by TO tb_channel_link_decider_id;

-- 3. O post aponta para a versão exata da arte aprovada. Roteiro, legenda e palavra são lidos dela, sem cópia.
ALTER TABLE tb_post
  ADD COLUMN tb_idea_carousel_idea_id INT NULL AFTER keyword,
  ADD COLUMN tb_idea_carousel_version INT NULL AFTER tb_idea_carousel_idea_id;

-- As datas do carrossel passam a ser gravadas em UTC pelo código, sem depender do fuso da sessão.
ALTER TABLE tb_idea_carousel
  MODIFY created_at DATETIME NOT NULL,
  MODIFY updated_at DATETIME NOT NULL;

-- 4. Chaves estrangeiras sempre dentro do mesmo cliente.
ALTER TABLE tb_idea
  ADD KEY ix_idea_author (tb_tenant_id, tb_channel_link_author_id),
  ADD CONSTRAINT fk_idea_author FOREIGN KEY (tb_tenant_id, tb_channel_link_author_id) REFERENCES tb_channel_link (tb_tenant_id, id),
  ADD KEY ix_idea_merged (tb_tenant_id, tb_idea_merged_id),
  ADD CONSTRAINT fk_idea_merged FOREIGN KEY (tb_tenant_id, tb_idea_merged_id) REFERENCES tb_idea (tb_tenant_id, id);
ALTER TABLE tb_post_has_idea
  ADD CONSTRAINT fk_post_has_idea_post FOREIGN KEY (tb_tenant_id, tb_post_id) REFERENCES tb_post (tb_tenant_id, id),
  ADD CONSTRAINT fk_post_has_idea_idea FOREIGN KEY (tb_tenant_id, tb_idea_id) REFERENCES tb_idea (tb_tenant_id, id);
ALTER TABLE tb_approval
  ADD CONSTRAINT fk_approval_post FOREIGN KEY (tb_tenant_id, tb_post_id) REFERENCES tb_post (tb_tenant_id, id),
  ADD KEY ix_approval_channel_link (tb_tenant_id, tb_channel_link_id),
  ADD CONSTRAINT fk_approval_channel_link FOREIGN KEY (tb_tenant_id, tb_channel_link_id) REFERENCES tb_channel_link (tb_tenant_id, id);
ALTER TABLE tb_idea_proposal
  ADD KEY ix_idea_proposal_approver (tb_tenant_id, tb_channel_link_approver_id),
  ADD CONSTRAINT fk_idea_proposal_approver FOREIGN KEY (tb_tenant_id, tb_channel_link_approver_id) REFERENCES tb_channel_link (tb_tenant_id, id);
ALTER TABLE tb_idea_carousel
  ADD KEY ix_idea_carousel_decider (tb_tenant_id, tb_channel_link_decider_id),
  ADD CONSTRAINT fk_idea_carousel_decider FOREIGN KEY (tb_tenant_id, tb_channel_link_decider_id) REFERENCES tb_channel_link (tb_tenant_id, id);
ALTER TABLE tb_post
  ADD KEY ix_post_carousel (tb_tenant_id, tb_idea_carousel_idea_id, tb_idea_carousel_version),
  ADD CONSTRAINT fk_post_carousel FOREIGN KEY (tb_tenant_id, tb_idea_carousel_idea_id, tb_idea_carousel_version)
    REFERENCES tb_idea_carousel (tb_tenant_id, tb_idea_id, version);

-- 5. Domínios fechados. A colação binária sem preenchimento recusa caixa diferente e espaço no fim.
ALTER TABLE tb_tenant
  ADD CONSTRAINT ck_tenant_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('ativo', 'suspenso')),
  ADD CONSTRAINT ck_tenant_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_tenant_config
  ADD CONSTRAINT ck_tenant_config_flags CHECK (`active` COLLATE utf8mb4_0900_bin IN ('S', 'N')
    AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_channel_link
  ADD CONSTRAINT ck_channel_link_role CHECK (`role` COLLATE utf8mb4_0900_bin IN ('aprovador', 'colaborador')),
  ADD CONSTRAINT ck_channel_link_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_tenant_token
  ADD CONSTRAINT ck_tenant_token_flags CHECK (`revoked` COLLATE utf8mb4_0900_bin IN ('S', 'N')
    AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_connection
  ADD CONSTRAINT ck_connection_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_usage
  ADD CONSTRAINT ck_usage_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_idea
  ADD CONSTRAINT ck_idea_type CHECK (`type` COLLATE utf8mb4_0900_bin IN ('texto', 'audio', 'imagem')),
  ADD CONSTRAINT ck_idea_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('capturada', 'classificada', 'em_pauta', 'usada', 'descartada')),
  ADD CONSTRAINT ck_idea_flags CHECK (`urgent` COLLATE utf8mb4_0900_bin IN ('S', 'N')
    AND `processing_failed` COLLATE utf8mb4_0900_bin IN ('S', 'N')
    AND `deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_idea_proposal
  ADD CONSTRAINT ck_idea_proposal_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('pendente', 'pronta', 'enviada', 'falhou', 'aprovada')),
  ADD CONSTRAINT ck_idea_proposal_chosen_option CHECK (`chosen_option` COLLATE utf8mb4_0900_bin IN ('A', 'B')),
  ADD CONSTRAINT ck_idea_proposal_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_idea_carousel
  ADD CONSTRAINT ck_idea_carousel_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('pendente', 'pronta', 'enviada', 'ajustando', 'aprovada', 'descartada', 'substituida', 'falhou')),
  ADD CONSTRAINT ck_idea_carousel_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_post
  ADD CONSTRAINT ck_post_format CHECK (`format` COLLATE utf8mb4_0900_bin IN ('reel', 'carrossel', 'story', 'trial_reel')),
  ADD CONSTRAINT ck_post_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('rascunho', 'aguardando_aprovacao', 'aprovado', 'agendado', 'publicado', 'falhou', 'descartado')),
  ADD CONSTRAINT ck_post_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N')),
  ADD CONSTRAINT ck_post_carousel CHECK ((tb_idea_carousel_idea_id IS NULL) = (tb_idea_carousel_version IS NULL)
    AND (tb_idea_carousel_version IS NULL OR `format` = 'carrossel'));
ALTER TABLE tb_post_has_idea
  ADD CONSTRAINT ck_post_has_idea_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_approval
  ADD CONSTRAINT ck_approval_decision CHECK (`decision` COLLATE utf8mb4_0900_bin IN ('aprovado', 'ajustar', 'descartar')),
  ADD CONSTRAINT ck_approval_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_week
  ADD CONSTRAINT ck_week_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('aberta', 'pronta', 'aprovada')),
  ADD CONSTRAINT ck_week_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));
ALTER TABLE tb_decision_log
  ADD CONSTRAINT ck_decision_log_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'));

-- 6. A tabela de palavra por série (SETES-MARKETING#10) sai do código e entra na configuração da Setes.
UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_SET(c.config_json, '$.arte', CAST('{"modelo":"setes","palavras":[
    {"serie":"prompt_semana","palavra":"PROMPT"},{"serie":"pilula_ia","palavra":"PROMPT"},
    {"serie":"nota_sem_susto","palavra":"NOTA"},{"serie":"reforma_60","palavra":"NOTA"},
    {"serie":"funciona_assim","palavra":"DEMO"},{"serie":"um_dia_loja","palavra":"DEMO"},
    {"serie":"legado_ia","palavra":"LEGADO"},{"serie":"diario_migracao","palavra":"LEGADO"},
    {"serie":"zero_contrato","palavra":"PROJETO"}]}' AS JSON)), c.updated_at = UTC_TIMESTAMP()
  WHERE t.slug = 'setes' AND c.active = 'S' AND c.deleted = 'N' AND JSON_EXTRACT(c.config_json, '$.arte') IS NULL;
