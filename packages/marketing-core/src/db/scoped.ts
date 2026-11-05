import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { TenantContext, TenantContextError } from '../tenant-context.js';
import type { SystemIdTable } from './tables.js';

export type Queryable = Pool | PoolConnection;
export type SqlValue = string | number | bigint | boolean | Date | Buffer | null;
export type Params = Record<string, SqlValue>;

/**
 * Base de todo repositório de negócio (D-M13).
 *
 * Regras garantidas em tempo de execução, não por disciplina:
 *  1. O repositório só existe com um TenantContext.
 *  2. Todo SQL precisa citar o marcador nomeado `:tb_tenant_id`.
 *  3. O valor de `:tb_tenant_id` sempre vem do contexto; quem chama não pode passá-lo.
 *  4. Número novo (id, versão) só se cunha dentro de transação, depois da trava do cliente (D-M21).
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
    if (!/:tb_tenant_id\b/.test(sql)) {
      throw new TenantContextError('SQL de repositório sem filtro :tb_tenant_id');
    }
    if ('tb_tenant_id' in params) {
      throw new TenantContextError('tb_tenant_id vem do contexto e não pode ser passado como parâmetro');
    }
    return { ...params, tb_tenant_id: this.ctx.tenantId };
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

  /**
   * Trava a linha do cliente (D-M21; PADROES_BANCO.md §9 regra 7, forma (a)). É o 1º lock de
   * toda transação que cunha número ou versão do cliente: serializa só os cunhadores daquele
   * cliente. A linha precisa existir (§9 regra 12) — sem ela não há trava e a operação é recusada.
   */
  protected async lockTenant(): Promise<void> {
    this.requireTransaction();
    const row = await this.selectOne('SELECT id FROM tb_tenant WHERE id = :tb_tenant_id FOR UPDATE');
    if (!row) throw new TenantContextError(`Tenant ${this.ctx.tenantId} não existe`);
  }

  /**
   * Próximo id da tabela dentro do cliente (D-M21: o sistema numera, sem AUTO_INCREMENT).
   * Chamar dentro de transação, DEPOIS de `lockTenant()`; o INSERT vem na mesma transação.
   */
  protected async nextId(table: SystemIdTable): Promise<number> {
    this.requireTransaction();
    const row = await this.selectOne<RowDataPacket & { n: number | string }>(
      `SELECT COALESCE(MAX(id), 0) + 1 AS n FROM \`${table}\` WHERE tb_tenant_id = :tb_tenant_id FOR UPDATE`,
    );
    return Number(row?.n ?? 1);
  }

  /** Trava e numeração só valem dentro de transação: o Pool (autocommit) é recusado. */
  private requireTransaction(): void {
    if ('getConnection' in this.db) {
      throw new TenantContextError('Cunhar número exige transação: passe a conexão de withTransaction');
    }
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
