/**
 * Tabelas que guardam dados de um tenant, com a coluna que aponta para ele.
 * Fonte única para exportação e exclusão (LGPD) e para o teste que garante
 * que nenhuma tabela nova fica de fora.
 * Ordem = ordem segura para apagar (filhas antes das mães).
 */
export const TENANT_TABLES = [
  { table: 'mk_post_ideia', column: 'tenant_id' },
  { table: 'mk_aprovacao', column: 'tenant_id' },
  { table: 'mk_post', column: 'tenant_id' },
  { table: 'mk_ideia', column: 'tenant_id' },
  { table: 'mk_semana', column: 'tenant_id' },
  { table: 'mk_decisao_log', column: 'tenant_id' },
  { table: 'mk_uso', column: 'tenant_id' },
  { table: 'mk_conexao', column: 'tenant_id' },
  { table: 'mk_tenant_token', column: 'tenant_id' },
  { table: 'mk_canal_vinculo', column: 'tenant_id' },
  { table: 'mk_tenant_config', column: 'tenant_id' },
  { table: 'mk_tenant', column: 'id' },
] as const;

export type TenantTable = (typeof TENANT_TABLES)[number]['table'];

/** Tabelas sem dado de tenant (controle interno). */
export const SYSTEM_TABLES = ['mk_schema_migration'] as const;

/** Colunas nunca exportadas em claro. */
export const SECRET_COLUMNS: Partial<Record<TenantTable, string[]>> = {
  mk_conexao: ['credencial_enc'],
  mk_tenant_token: ['token_hash'],
  mk_canal_vinculo: ['codigo_hash'],
};
