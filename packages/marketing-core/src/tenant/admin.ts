import { rm, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { TenantConfigSchema, type TenantConfig } from '../config/tenant-config.js';
import { generateSecret, hashSecret } from '../crypto.js';
import type { MarketingPool } from '../db/pool.js';
import { inTransaction, lockTenant, nextScopedId, TenantScopedRepository } from '../db/scoped.js';
import { invalidarConfig } from '../config/service.js';
import { columns, identifier, tenantTables } from '../db/tables.js';
import { TenantContext } from './context.js';

export const TenantInputSchema = z.object({
  nome: z.string().trim().min(1).max(120),
  slug: z.string().max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .refine((slug) => !slug.startsWith('removido-'), 'Prefixo reservado'),
  status: z.enum(['ativo', 'suspenso']).default('ativo'),
  plano: z.string().trim().min(1).max(30).default('interno'),
  fuso: z.string().trim().min(1).max(40).refine((zone) => {
    try {
      new Intl.DateTimeFormat('pt-BR', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, 'Fuso horário inválido')
});

const tenantFields = 'id, name, slug, status, plan, timezone, created_at, updated_at, deleted';
type TenantRow = RowDataPacket & { id: number; status: string; deleted: string };

async function putConfig(db: TenantScopedRepository, config: TenantConfig): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT version FROM tb_tenant_config WHERE tb_tenant_id = :tb_tenant_id ORDER BY version DESC LIMIT 1 FOR UPDATE'
  );
  const version = Number(rows[0]?.version ?? 0) + 1;
  await db.execute(
    "UPDATE tb_tenant_config SET active = 'N', updated_at = UTC_TIMESTAMP() WHERE tb_tenant_id = :tb_tenant_id AND active = 'S'"
  );
  await db.execute(
    `INSERT INTO tb_tenant_config (tb_tenant_id, version, config_json, created_at, updated_at)
     VALUES (:tb_tenant_id, :version, :config, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
    { version, config: JSON.stringify(config) }
  );
  return version;
}

async function createTenantRow(
  connection: PoolConnection, id: number, tenant: z.output<typeof TenantInputSchema>, config: TenantConfig
): Promise<TenantContext> {
  const context = TenantContext.create(id);
  const db = new TenantScopedRepository(connection, context);
  await db.execute(
    `INSERT INTO tb_tenant (id, name, slug, status, plan, timezone, created_at, updated_at)
     VALUES (:tb_tenant_id, :name, :slug, :status, :plan, :zone, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
    { name: tenant.nome, slug: tenant.slug, status: tenant.status, plan: tenant.plano, zone: tenant.fuso }
  );
  await putConfig(db, config);
  return context;
}

export class TenantAdminService {
  constructor(private readonly pool: MarketingPool) {}

  async create(input: unknown, configInput: unknown, seedId?: number): Promise<TenantContext> {
    const tenant = TenantInputSchema.parse(input);
    const config = TenantConfigSchema.parse(configInput);
    return inTransaction(this.pool, async (connection) => {
      if (seedId !== undefined) {
        const [matches] = await connection.execute<(TenantRow & { slug: string })[]>(
          'SELECT id, slug, deleted FROM tb_tenant WHERE id = ? OR slug = ? FOR UPDATE',
          [seedId, tenant.slug]
        );
        if (matches.length > 0) {
          const existing = matches[0];
          if (matches.length === 1 && existing?.id === seedId &&
              existing.slug === tenant.slug && existing.deleted === 'N') {
            return TenantContext.create(seedId);
          }
          throw new Error('O ID ou o slug do seed já está em uso');
        }
        return createTenantRow(connection, seedId, tenant, config);
      }
      const [rows] = await connection.execute<RowDataPacket[]>(
        'SELECT id FROM tb_tenant ORDER BY id DESC LIMIT 1 FOR UPDATE'
      );
      const id = Math.max(1, Number(rows[0]?.id ?? 0)) + 1;
      return createTenantRow(connection, id, tenant, config);
    });
  }

  async list(): Promise<TenantRow[]> {
    const [rows] = await this.pool.execute<TenantRow[]>(
      `SELECT ${tenantFields} FROM tb_tenant WHERE deleted = 'N' ORDER BY id`
    );
    return rows;
  }

  async bySlug(slug: string): Promise<TenantContext> {
    const [rows] = await this.pool.execute<TenantRow[]>(
      "SELECT id FROM tb_tenant WHERE slug = ? AND deleted = 'N'", [slug]
    );
    if (!rows[0]) throw new Error('Cliente não encontrado');
    return TenantContext.create(rows[0].id);
  }

  async config(context: TenantContext): Promise<{ version: number; config: TenantConfig }> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT version, config_json FROM tb_tenant_config
       WHERE tb_tenant_id = :tb_tenant_id AND active = 'S' AND deleted = 'N'`
    );
    if (!rows[0]) throw new Error('Configuração ativa não encontrada');
    return { version: Number(rows[0].version), config: TenantConfigSchema.parse(rows[0].config_json) };
  }

  async setConfig(context: TenantContext, input: unknown): Promise<number> {
    const config = TenantConfigSchema.parse(input);
    const version = await this.withTenant(context, (db) => putConfig(db, config));
    invalidarConfig(this.pool, context.tenantId);
    return version;
  }

  async suspend(context: TenantContext): Promise<void> {
    await this.withTenant(context, (db) => db.execute(
      "UPDATE tb_tenant SET status = 'suspenso', updated_at = UTC_TIMESTAMP() WHERE id = :tb_tenant_id"
    ));
  }

  async linkCode(context: TenantContext, role: 'aprovador' | 'colaborador' = 'aprovador') {
    const validRole = z.enum(['aprovador', 'colaborador']).parse(role);
    return this.withTenant(context, async (db) => {
      const id = await nextScopedId(db, 'tb_channel_link');
      const code = generateSecret();
      await db.execute(
        `INSERT INTO tb_channel_link (tb_tenant_id, id, channel, code_hash, expires_at, role, created_at, updated_at)
         VALUES (:tb_tenant_id, :id, 'telegram', :hash, UTC_TIMESTAMP() + INTERVAL 24 HOUR,
                 :role, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        { id, hash: hashSecret(code), role: validRole }
      );
      return { id, code };
    }, true);
  }

  async mcpToken(context: TenantContext, description?: string) {
    const validDescription = z.string().trim().min(1).max(120).optional().parse(description);
    return this.withTenant(context, async (db) => {
      const id = await nextScopedId(db, 'tb_tenant_token');
      const token = generateSecret();
      await db.execute(
        `INSERT INTO tb_tenant_token
           (tb_tenant_id, id, \`usage\`, token_hash, description, created_at, updated_at)
         VALUES (:tb_tenant_id, :id, 'mcp', :hash, :description, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        { id, hash: hashSecret(token), description: validDescription ?? null }
      );
      return { id, token };
    }, true);
  }

  async resolveToken(token: string): Promise<TenantContext | undefined> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT tok.tb_tenant_id FROM tb_tenant_token tok JOIN tb_tenant t ON t.id = tok.tb_tenant_id
       WHERE tok.token_hash = ? AND tok.\`usage\` = 'mcp' AND tok.revoked = 'N' AND tok.deleted = 'N'
         AND t.status = 'ativo' AND t.deleted = 'N'`, [hashSecret(token)]
    );
    return rows[0] ? TenantContext.create(Number(rows[0].tb_tenant_id)) : undefined;
  }

  async revokeToken(context: TenantContext, id: number): Promise<boolean> {
    return this.withTenant(context, async (db) => {
      const [result] = await db.execute<import('mysql2').ResultSetHeader>(
        `UPDATE tb_tenant_token SET revoked = 'S', updated_at = UTC_TIMESTAMP()
         WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND revoked = 'N' AND deleted = 'N'`,
        { id }
      );
      return result.affectedRows === 1;
    });
  }

  async export(context: TenantContext): Promise<Record<string, RowDataPacket[]>> {
    return this.withTenant(context, async (db) => {
      const [tenant] = await db.execute<RowDataPacket[]>(
        `SELECT ${tenantFields} FROM tb_tenant WHERE id = :tb_tenant_id`
      );
      const data: Record<string, RowDataPacket[]> = { tb_tenant: tenant };
      for (const [table, [keep, clear]] of Object.entries(tenantTables)) {
        const fields = [...columns(keep), ...columns(clear)].map(identifier).join(', ');
        const [rows] = await db.execute<RowDataPacket[]>(
          `SELECT ${fields} FROM ${table} WHERE tb_tenant_id = :tb_tenant_id`
        );
        data[table] = rows;
      }
      return data;
    });
  }

  async purge(context: TenantContext, confirmedSlug: string, mediaRoot: string): Promise<void> {
    await this.withTenant(context, async (db) => {
      const [rows] = await db.execute<RowDataPacket[]>(
        'SELECT slug FROM tb_tenant WHERE id = :tb_tenant_id FOR UPDATE'
      );
      if (rows[0]?.slug !== confirmedSlug) throw new Error('Confirmação deve ser igual ao slug');
      for (const [table, [, personal, secret]] of Object.entries(tenantTables)) {
        const clear = [...columns(personal), ...columns(secret)].map((column) => `${identifier(column)} = NULL`);
        if (table === 'tb_tenant_config') clear.push("active = 'N'");
        if (table === 'tb_tenant_token') clear.push("revoked = 'S'");
        await db.execute(
          `UPDATE ${table} SET ${[...clear, "deleted = 'S'", 'updated_at = UTC_TIMESTAMP()'].join(', ')}
           WHERE tb_tenant_id = :tb_tenant_id`
        );
      }
      await db.execute(
        `UPDATE tb_tenant SET name = '[removido]', slug = CONCAT('removido-', id),
         status = 'suspenso', deleted = 'S', updated_at = UTC_TIMESTAMP() WHERE id = :tb_tenant_id`
      );
      const root = await realpath(mediaRoot).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      if (root) await rm(join(root, String(context.tenantId)), { recursive: true, force: true });
    });
    invalidarConfig(this.pool, context.tenantId);
  }

  private withTenant<T>(
    context: TenantContext, operation: (db: TenantScopedRepository) => Promise<T>, activeOnly = false
  ): Promise<T> {
    return inTransaction(this.pool, (connection) => {
      const db = new TenantScopedRepository(connection, context);
      return lockTenant(db, activeOnly).then(() => operation(db));
    });
  }
}
