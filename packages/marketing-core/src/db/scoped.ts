import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { TenantContext, TenantContextError } from '../tenant-context.js';

export type Queryable = Pool | PoolConnection;
export type SqlValue = string | number | bigint | boolean | Date | Buffer | null;
export type Params = Record<string, SqlValue>;

/**
 * Base de todo repositório de negócio (D-M13).
 *
 * Regras garantidas em tempo de execução, não por disciplina:
 *  1. O repositório só existe com um TenantContext.
 *  2. Todo SQL precisa citar o marcador nomeado `:tenant_id`.
 *  3. O valor de `:tenant_id` sempre vem do contexto; quem chama não pode passá-lo.
 */
export abstract class TenantScopedRepository {
  protected constructor(
    protected readonly db: Queryable,
    protected readonly ctx: TenantContext,
  ) {
    if (!(ctx instanceof TenantContext)) {
      throw new TenantContextError('Repositório criado sem TenantContext');
    }
  }

  protected bind(sql: string, params: Params = {}): Params {
    if (!/:tenant_id\b/.test(sql)) {
      throw new TenantContextError('SQL de repositório sem filtro :tenant_id');
    }
    if ('tenant_id' in params) {
      throw new TenantContextError('tenant_id vem do contexto e não pode ser passado como parâmetro');
    }
    return { ...params, tenant_id: this.ctx.tenantId };
  }

  protected async select<T>(sql: string, params: Params = {}): Promise<T[]> {
    const [rows] = await this.db.execute<RowDataPacket[]>({ sql, namedPlaceholders: true }, this.bind(sql, params));
    return rows as T[];
  }

  protected async selectOne<T>(sql: string, params: Params = {}): Promise<T | null> {
    const rows = await this.select<T>(sql, params);
    return rows[0] ?? null;
  }

  protected async exec(sql: string, params: Params = {}): Promise<ResultSetHeader> {
    const [res] = await this.db.execute<ResultSetHeader>({ sql, namedPlaceholders: true }, this.bind(sql, params));
    return res;
  }
}

/** Executa `fn` numa transação, com rollback em qualquer erro. */
export async function withTransaction<T>(pool: Pool, fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
