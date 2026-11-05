/**
 * Tabelas que guardam dados de um tenant, com a coluna que aponta para ele e a
 * CLASSIFICAÇÃO LGPD de cada coluna (D-M23). Fonte única para a exportação, para a
 * anonimização (`tenant:purge`) e para o teste-cerca que recusa tabela ou coluna nova
 * sem classificação.
 *
 * Cada coluna (fora das de sistema) é:
 *  - `keep`: não é dado pessoal — fica como está depois da saída do cliente
 *    (números de consumo, datas, ids, valores de domínio vindos da config);
 *  - uma expressão SQL CONSTANTE: o valor que ela recebe na anonimização
 *    (`NULL` para conteúdo pessoal; a coluna precisa aceitar NULL).
 */
export type ColumnRule = 'keep' | 'NULL' | `CONCAT(${string})` | `'${string}'`;

export interface TenantTableDef {
  table: string;
  /** Coluna que aponta para o tenant (`id` na própria tb_tenant). */
  column: 'tb_tenant_id' | 'id';
  columns: Record<string, ColumnRule>;
}

/** Colunas de controle, presentes em toda tabela e nunca anonimizadas. */
export const SYSTEM_COLUMNS = ['id', 'tb_tenant_id', 'created_at', 'updated_at', 'deleted'] as const;

export const TENANT_TABLES = [
  {
    table: 'tb_post_has_idea',
    column: 'tb_tenant_id',
    columns: { tb_post_id: 'keep', tb_idea_id: 'keep' },
  },
  {
    table: 'tb_approval',
    column: 'tb_tenant_id',
    columns: {
      tb_post_id: 'keep',
      version: 'keep',
      decision: 'keep',
      comment: 'NULL',
      tb_channel_link_id: 'keep',
      decided_at: 'keep',
    },
  },
  {
    table: 'tb_post',
    column: 'tb_tenant_id',
    columns: {
      week: 'keep',
      day: 'keep',
      format: 'keep',
      series: 'keep',
      theme: 'NULL',
      script_json: 'NULL',
      caption: 'NULL',
      keyword: 'keep',
      status: 'keep',
      version: 'keep',
      scheduled_at: 'keep',
      ig_media_id: 'keep',
      published_at: 'keep',
    },
  },
  {
    table: 'tb_idea',
    column: 'tb_tenant_id',
    columns: {
      origin: 'keep',
      tb_channel_link_id: 'keep',
      kind: 'keep',
      content: 'NULL',
      transcript: 'NULL',
      media_path: 'NULL',
      pillar: 'keep',
      audience: 'keep',
      suggested_series: 'keep',
      summary: 'NULL',
      urgent: 'keep',
      status: 'keep',
      merged_tb_idea_id: 'keep',
      channel_message_id: 'NULL',
    },
  },
  {
    table: 'tb_week',
    column: 'tb_tenant_id',
    columns: { week: 'keep', cycle: 'keep', theme: 'NULL', status: 'keep' },
  },
  {
    table: 'tb_decision_log',
    column: 'tb_tenant_id',
    columns: {
      job: 'keep',
      entity: 'keep',
      entity_id: 'keep',
      input_summary: 'NULL',
      decision_json: 'NULL',
      reason: 'NULL',
      model: 'keep',
    },
  },
  {
    table: 'tb_usage',
    column: 'tb_tenant_id',
    columns: {
      job: 'keep',
      provider: 'keep',
      model: 'keep',
      tokens_in: 'keep',
      tokens_out: 'keep',
      tokens_cache: 'keep',
      minutes: 'keep',
      cost_usd: 'keep',
    },
  },
  {
    table: 'tb_connection',
    column: 'tb_tenant_id',
    columns: {
      provider: 'keep',
      external_account: 'NULL',
      credential_enc: 'NULL',
      expires_at: 'keep',
      status: 'keep',
    },
  },
  {
    table: 'tb_tenant_token',
    column: 'tb_tenant_id',
    columns: { purpose: 'keep', description: 'NULL', token_hash: 'NULL', revoked: "'S'" },
  },
  {
    table: 'tb_channel_link',
    column: 'tb_tenant_id',
    columns: {
      channel: 'keep',
      chat_id: 'NULL',
      code_hash: 'NULL',
      expires_at: 'keep',
      role: 'keep',
      linked_at: 'keep',
    },
  },
  {
    table: 'tb_tenant_config',
    column: 'tb_tenant_id',
    columns: { version: 'keep', config_json: 'NULL', active: "'N'" },
  },
  {
    table: 'tb_tenant',
    column: 'id',
    columns: {
      name: "'[removido]'",
      slug: "CONCAT('removido-', id)",
      status: "'suspenso'",
      plan: 'keep',
      time_zone: 'keep',
    },
  },
] as const satisfies readonly TenantTableDef[];

export type TenantTable = (typeof TENANT_TABLES)[number]['table'];

/** Tabelas de negócio cujo id é gerado pelo sistema (D-M21): PK (tb_tenant_id, id). */
export type SystemIdTable = 'tb_channel_link' | 'tb_tenant_token' | 'tb_connection' | 'tb_idea' | 'tb_post' | 'tb_approval';

/** Exceção D-M21: id por AUTO_INCREMENT (log só de inserção, molde do tb_crashlytics). */
export const AUTO_INCREMENT_TABLES = ['tb_usage', 'tb_decision_log'] as const;

/** Tabelas sem dado de tenant (controle interno). */
export const SYSTEM_TABLES = ['tb_schema_migration'] as const;

/** Colunas nunca exportadas em claro. */
export const SECRET_COLUMNS: Partial<Record<TenantTable, string[]>> = {
  tb_connection: ['credential_enc'],
  tb_tenant_token: ['token_hash'],
  tb_channel_link: ['code_hash'],
};
