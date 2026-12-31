-- Devolve ao post o conteúdo que ele lia da arte, no formato de slides que a versão anterior conhece.
UPDATE tb_post p JOIN tb_idea_carousel c ON c.tb_tenant_id = p.tb_tenant_id
    AND c.tb_idea_id = p.tb_idea_carousel_idea_id AND c.version = p.tb_idea_carousel_version
  SET p.script_json = JSON_OBJECT('slides', JSON_ARRAY(
        JSON_OBJECT('titulo', c.script_json->>'$.gancho', 'corpo', c.script_json->>'$.destaque'),
        JSON_OBJECT('titulo', c.script_json->>'$.pergunta', 'corpo', c.script_json->>'$.palavra'))),
      p.caption = c.script_json->>'$.legenda', p.keyword = c.script_json->>'$.palavra'
  WHERE c.script_json IS NOT NULL;
UPDATE tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id
  SET c.config_json = JSON_REMOVE(c.config_json, '$.arte') WHERE t.slug = 'setes' AND c.config_json IS NOT NULL;
ALTER TABLE tb_tenant
  DROP CHECK ck_tenant_status,
  DROP CHECK ck_tenant_flags;
ALTER TABLE tb_tenant_config
  DROP CHECK ck_tenant_config_flags;
ALTER TABLE tb_channel_link
  DROP CHECK ck_channel_link_role,
  DROP CHECK ck_channel_link_flags;
ALTER TABLE tb_tenant_token
  DROP CHECK ck_tenant_token_flags;
ALTER TABLE tb_connection
  DROP CHECK ck_connection_flags;
ALTER TABLE tb_usage
  DROP CHECK ck_usage_flags;
ALTER TABLE tb_idea
  DROP CHECK ck_idea_type,
  DROP CHECK ck_idea_status,
  DROP CHECK ck_idea_flags;
ALTER TABLE tb_idea_proposal
  DROP CHECK ck_idea_proposal_status,
  DROP CHECK ck_idea_proposal_chosen_option,
  DROP CHECK ck_idea_proposal_flags;
ALTER TABLE tb_idea_carousel
  DROP CHECK ck_idea_carousel_status,
  DROP CHECK ck_idea_carousel_flags;
ALTER TABLE tb_post
  DROP CHECK ck_post_format,
  DROP CHECK ck_post_status,
  DROP CHECK ck_post_flags,
  DROP CHECK ck_post_carousel;
ALTER TABLE tb_post_has_idea
  DROP CHECK ck_post_has_idea_flags;
ALTER TABLE tb_approval
  DROP CHECK ck_approval_decision,
  DROP CHECK ck_approval_flags;
ALTER TABLE tb_week
  DROP CHECK ck_week_status,
  DROP CHECK ck_week_flags;
ALTER TABLE tb_decision_log
  DROP CHECK ck_decision_log_flags;
ALTER TABLE tb_idea
  DROP FOREIGN KEY fk_idea_author,
  DROP FOREIGN KEY fk_idea_merged,
  DROP KEY ix_idea_author,
  DROP KEY ix_idea_merged;
ALTER TABLE tb_post_has_idea
  DROP FOREIGN KEY fk_post_has_idea_post,
  DROP FOREIGN KEY fk_post_has_idea_idea;
ALTER TABLE tb_approval
  DROP FOREIGN KEY fk_approval_post,
  DROP FOREIGN KEY fk_approval_channel_link,
  DROP KEY ix_approval_channel_link;
ALTER TABLE tb_idea_proposal
  DROP FOREIGN KEY fk_idea_proposal_approver,
  DROP KEY ix_idea_proposal_approver;
ALTER TABLE tb_idea_carousel
  DROP FOREIGN KEY fk_idea_carousel_decider,
  DROP KEY ix_idea_carousel_decider;
ALTER TABLE tb_post
  DROP FOREIGN KEY fk_post_carousel,
  DROP KEY ix_post_carousel,
  DROP COLUMN tb_idea_carousel_version,
  DROP COLUMN tb_idea_carousel_idea_id;
ALTER TABLE tb_idea_carousel
  MODIFY created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE tb_idea
  RENAME COLUMN tb_channel_link_author_id TO author_link_id,
  RENAME COLUMN tb_idea_merged_id TO merged_tb_idea_id;
ALTER TABLE tb_post_has_idea
  RENAME COLUMN tb_post_id TO post_id,
  RENAME COLUMN tb_idea_id TO idea_id;
ALTER TABLE tb_approval
  RENAME COLUMN tb_post_id TO post_id,
  RENAME COLUMN tb_channel_link_id TO channel_link_id;
ALTER TABLE tb_idea_proposal
  RENAME COLUMN tb_idea_id TO idea_id,
  RENAME COLUMN tb_channel_link_approver_id TO approver_link_id;
ALTER TABLE tb_idea_carousel
  RENAME COLUMN tb_idea_id TO idea_id,
  RENAME COLUMN tb_channel_link_decider_id TO decided_by;
