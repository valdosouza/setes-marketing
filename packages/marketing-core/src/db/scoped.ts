import type { QueryResult } from 'mysql2';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { requireTenantContext, type TenantContext } from '../tenant/context.js';
import type { MarketingPool } from './pool.js';

export type Parameters = Record<string, string | number | boolean | Date | Buffer | null>;
type Executor = MarketingPool | PoolConnection;
type TenantLocks = Set<number>;
const activeTransactions = new WeakMap<Executor, TenantLocks>();
const numberedTables = ['tb_idea', 'tb_post', 'tb_channel_link', 'tb_tenant_token', 'tb_connection'] as const;

export class TenantScopedRepository {
  readonly #context: TenantContext;
  readonly #db: Executor;
  readonly #transaction: TenantLocks | undefined;

  constructor(db: Executor, context: TenantContext) {
    this.#db = db;
    this.#context = requireTenantContext(context);
    this.#transaction = activeTransactions.get(db);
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

  async lockTenant(activeOnly: boolean): Promise<void> {
    const locks = this.#activeTransaction();
    const [rows] = await this.execute<RowDataPacket[]>(
      "SELECT status FROM tb_tenant WHERE id = :tb_tenant_id AND deleted = 'N' FOR UPDATE"
    );
    if (!rows[0]) throw new Error('Cliente não encontrado');
    if (activeOnly && rows[0].status !== 'ativo') throw new Error('Cliente suspenso');
    locks.add(this.#context.tenantId);
  }

  async nextId(table: typeof numberedTables[number]): Promise<number> {
    if (!this.#activeTransaction().has(this.#context.tenantId)) {
      throw new Error('Trave a linha do cliente antes de gerar um ID');
    }
    if (!numberedTables.includes(table)) throw new Error('Tabela sem numeração por cliente');
    // A linha do cliente serializa a numeração sem travar lacunas do índice de outros clientes.
    const [rows] = await this.execute<RowDataPacket[]>(`
      SELECT id FROM ${table} WHERE tb_tenant_id = :tb_tenant_id ORDER BY id DESC LIMIT 1`
    );
    return Number(rows[0]?.id ?? 0) + 1;
  }

  #activeTransaction(): TenantLocks {
    if (!this.#transaction || activeTransactions.get(this.#db) !== this.#transaction) {
      throw new Error('A operação exige uma transação ativa');
    }
    return this.#transaction;
  }
}

export async function inTransaction<T>(
  pool: MarketingPool, operation: (connection: PoolConnection) => Promise<T>
): Promise<T> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    activeTransactions.set(connection, new Set());
    const result = await operation(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    activeTransactions.delete(connection);
    connection.release();
  }
}

export function inTenantTransaction<T>(
  pool: MarketingPool, context: TenantContext, operation: (db: TenantScopedRepository) => Promise<T>, activeOnly = true
): Promise<T> {
  return inTransaction(pool, async (connection) => {
    const db = new TenantScopedRepository(connection, context);
    await db.lockTenant(activeOnly);
    return operation(db);
  });
}
