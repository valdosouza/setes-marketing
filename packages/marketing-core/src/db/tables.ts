// Classificação explícita: preservadas, apagadas na saída e omitidas da exportação.
const control = 'tb_tenant_id created_at updated_at deleted';

export const tenantTables = {
  tb_tenant_config: [`${control} version active`, 'config_json', ''],
  tb_channel_link: [`${control} id channel expires_at role linked_at`, 'chat_id', 'code_hash'],
  tb_tenant_token: [`${control} id usage revoked`, 'description', 'token_hash'],
  tb_connection: [`${control} id provider expires_at status`, 'external_account', 'credential_enc'],
  tb_usage: [`${control} id job provider model tokens_in tokens_out tokens_cache minutes cost_usd`, '', ''],
  tb_idea: [`${control} id origin tb_channel_link_author_id type pillar audience suggested_series urgent status tb_idea_merged_id processing_revision classification_failures processing_failed`,
    'content transcription media_path summary channel_message_id', ''],
  tb_idea_episode: [`${control} tb_idea_id series position label held`, 'script_json', ''],
  tb_idea_proposal: [`${control} tb_idea_id attempt status chosen_option tb_channel_link_approver_id approved_at`,
    'source_hash options_json delivered_json', ''],
  tb_idea_carousel: [`${control} tb_idea_id version status tb_channel_link_decider_id decided_at`,
    'source_hash script_json images_json delivery_json adjustment', ''],
  tb_idea_carousel_publication: [`${control} tb_idea_carousel_idea_id tb_idea_carousel_version attempt status failure tb_channel_link_requester_id published_at notified_at`,
    'container_id ig_media_id permalink', ''],
  tb_post: [`${control} id week day format series keyword tb_idea_carousel_idea_id tb_idea_carousel_version status version scheduled_at ig_media_id published_at`,
    'theme script_json caption', ''],
  tb_post_has_idea: [`${control} tb_post_id tb_idea_id`, '', ''],
  tb_approval: [`${control} id tb_post_id version decision tb_channel_link_id decided_at`, 'comment', ''],
  tb_week: [`${control} week cycle status ready_revision summary_done_revision summary_failed_revision summary_attempt agenda_notified_at`, 'theme summary_delivery_json', ''],
  tb_decision_log: [`${control} id job entity entity_id model`, 'input_summary decision_json reason', '']
} as const;

export function columns(list: string): string[] {
  return list ? list.split(' ') : [];
}

export function identifier(column: string): string {
  return '`' + column + '`';
}
