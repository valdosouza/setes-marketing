import type { QueryResult } from 'mysql2';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { requireTenantContext, type TenantContext } from '../tenant/context.js';
import type { MarketingPool } from './pool.js';

export type Parameters = Record<string, string | number | boolean | Date | Buffer | null>;
type Executor = MarketingPool | PoolConnection;

export class TenantScopedRepository {
  readonly #context: TenantContext;
  readonly #db: Executor;

  constructor(db: Executor, context: TenantContext) {
    this.#db = db;
    this.#context = requireTenantContext(context);
  }

  // SQL é definido pelo repositório. O marcador deve ser usado no filtro ou no INSERT.
  execute<T extends QueryResult>(sql: string, parameters: Parameters = {}): Promise<[T, unknown]> {
    if (!/:tb_tenant_id\b/.test(sql) || 'tb_tenant_id' in parameters) {
      throw new Error('SQL escopado exige :tb_tenant_id vindo do TenantContext');
    }
    return this.#db.execute<T>(
      { sql, namedPlaceholders: true },
      { ...parameters, tb_tenant_id: this.#context.tenantId }
    );
  }
}

export async function inTransaction<T>(
  pool: MarketingPool, operation: (connection: PoolConnection) => Promise<T>
): Promise<T> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await operation(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function lockTenant(
  db: TenantScopedRepository, activeOnly = false
): Promise<void> {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT status FROM tb_tenant WHERE id = :tb_tenant_id AND deleted = 'N' FOR UPDATE"
  );
  if (!rows[0]) throw new Error('Cliente não encontrado');
  if (activeOnly && rows[0].status !== 'ativo') throw new Error('Cliente suspenso');
}

export function inTenantTransaction<T>(
  pool: MarketingPool, context: TenantContext, operation: (db: TenantScopedRepository) => Promise<T>
): Promise<T> {
  return inTransaction(pool, async (connection) => {
    const db = new TenantScopedRepository(connection, context);
    await lockTenant(db, true);
    return operation(db);
  });
}

// A linha do cliente serializa as gravações. A leitura simples evita bloquear lacunas no índice de outros clientes.
export async function nextScopedId(
  db: TenantScopedRepository, table: 'tb_idea' | 'tb_post' | 'tb_channel_link' | 'tb_tenant_token'
): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM ' + table + ' WHERE tb_tenant_id = :tb_tenant_id ORDER BY id DESC LIMIT 1'
  );
  return Number(rows[0]?.id ?? 0) + 1;
}
