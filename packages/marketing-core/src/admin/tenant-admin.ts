import type { Pool, RowDataPacket } from 'mysql2/promise';
import { parseTenantConfig } from '../config/tenant-config.js';
import { sha256Hex } from '../crypto.js';
import { withTransaction } from '../db/scoped.js';
import { SECRET_COLUMNS, TENANT_TABLES } from '../db/tables.js';
import { CanalVinculoRepository, TenantTokenRepository, type Canal, type PapelVinculo } from '../repos/access-repos.js';
import { TenantConfigRepository } from '../repos/tenant-config-repo.js';
import { TenantContext } from '../tenant-context.js';

/**
 * Operações de administração do produto (D-M19). São as únicas que atravessam
 * tenants — por isso ficam aqui, separadas dos repositórios de negócio,
 * e sempre resolvem o tenant pelo slug antes de agir.
 */

export type TenantStatus = 'ativo' | 'suspenso';

export interface TenantRow {
  id: number;
  nome: string;
  slug: string;
  status: TenantStatus;
  plano: string;
  fuso: string;
  criado_em: Date;
  atualizado_em: Date;
}

export class AdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminError';
  }
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CreateTenantInput {
  nome: string;
  slug: string;
  plano?: string;
  fuso?: string;
  config: unknown;
  /** Só para o seed: força o id (a Setes é o tenant 1). */
  id?: number;
}

export class TenantAdminService {
  constructor(
    private readonly pool: Pool,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async findBySlug(slug: string): Promise<TenantRow | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id, nome, slug, status, plano, fuso, criado_em, atualizado_em
         FROM mk_tenant WHERE slug = ? AND deleted = 'N'`,
      [slug],
    );
    return (rows[0] as TenantRow | undefined) ?? null;
  }

  async list(): Promise<TenantRow[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, nome, slug, status, plano, fuso, criado_em, atualizado_em
         FROM mk_tenant WHERE deleted = 'N' ORDER BY id`,
    );
    return rows as TenantRow[];
  }

  private async require(slug: string): Promise<TenantRow> {
    const t = await this.findBySlug(slug);
    if (!t) throw new AdminError(`Tenant não encontrado: ${slug}`);
    return t;
  }

  /** Cria o tenant e a versão 1 da config numa transação. Config inválida não cria nada. */
  async create(input: CreateTenantInput): Promise<TenantRow> {
    if (!SLUG_RE.test(input.slug)) throw new AdminError('slug aceita minúsculas, números e hífen (ex.: gg-escapamentos)');
    if (!input.nome.trim()) throw new AdminError('nome é obrigatório');
    parseTenantConfig(input.config); // falha cedo, antes de abrir transação
    if (await this.findBySlug(input.slug)) throw new AdminError(`Já existe tenant com slug ${input.slug}`);

    const now = this.clock();
    const id = await withTransaction(this.pool, async (conn) => {
      const cols = ['nome', 'slug', 'plano', 'fuso', 'criado_em', 'atualizado_em'];
      const vals: unknown[] = [input.nome.trim(), input.slug, input.plano ?? 'interno', input.fuso ?? 'America/Sao_Paulo', now, now];
      if (input.id !== undefined) {
        cols.unshift('id');
        vals.unshift(input.id);
      }
      const [res] = await conn.execute(
        `INSERT INTO mk_tenant (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        vals as (string | number | Date)[],
      );
      const tenantId = (res as { insertId: number }).insertId;
      await new TenantConfigRepository(conn, TenantContext.of(tenantId)).saveNewVersion(input.config, now);
      return tenantId;
    });
    return (await this.findBySlug(input.slug)) ?? Promise.reject(new AdminError(`Falha ao ler o tenant ${id} criado`));
  }

  async updateConfig(slug: string, config: unknown): Promise<number> {
    const t = await this.require(slug);
    return withTransaction(this.pool, (conn) =>
      new TenantConfigRepository(conn, TenantContext.of(t.id)).saveNewVersion(config, this.clock()),
    );
  }

  async linkCode(
    slug: string,
    opts: { canal?: Canal; papel?: PapelVinculo; validadeHoras?: number } = {},
  ): Promise<{ codigo: string; expiraEm: Date }> {
    const t = await this.require(slug);
    if (t.status !== 'ativo') throw new AdminError(`Tenant ${slug} está ${t.status}`);
    return new CanalVinculoRepository(this.pool, TenantContext.of(t.id)).createLinkCode({
      canal: opts.canal ?? 'telegram',
      papel: opts.papel ?? 'aprovador',
      validadeHoras: opts.validadeHoras ?? 24,
      now: this.clock(),
    });
  }

  async mcpToken(slug: string, descricao?: string): Promise<{ id: number; token: string }> {
    const t = await this.require(slug);
    if (t.status !== 'ativo') throw new AdminError(`Tenant ${slug} está ${t.status}`);
    return new TenantTokenRepository(this.pool, TenantContext.of(t.id)).create({
      uso: 'mcp',
      ...(descricao ? { descricao } : {}),
      now: this.clock(),
    });
  }

  async setStatus(slug: string, status: TenantStatus): Promise<TenantRow> {
    const t = await this.require(slug);
    await this.pool.execute('UPDATE mk_tenant SET status = ?, atualizado_em = ? WHERE id = ?', [status, this.clock(), t.id]);
    return { ...t, status };
  }

  /**
   * Exporta todos os dados do tenant (LGPD). Hashes e credenciais cifradas
   * saem como "[omitido]": não servem ao titular e não devem circular.
   */
  async export(slug: string): Promise<{ gerado_em: string; tenant: TenantRow; tabelas: Record<string, unknown[]> }> {
    const t = await this.require(slug);
    const tabelas: Record<string, unknown[]> = {};
    for (const { table, column } of TENANT_TABLES) {
      const [rows] = await this.pool.query<RowDataPacket[]>(`SELECT * FROM \`${table}\` WHERE \`${column}\` = ?`, [t.id]);
      const secret = SECRET_COLUMNS[table] ?? [];
      tabelas[table] = rows.map((r) => {
        const out: Record<string, unknown> = { ...r };
        for (const c of secret) if (out[c] !== null && out[c] !== undefined) out[c] = '[omitido]';
        return out;
      });
    }
    return { gerado_em: this.clock().toISOString(), tenant: t, tabelas };
  }

  /**
   * Apaga definitivamente todos os dados do tenant (LGPD). Exige repetir o slug.
   * Não apaga as mídias em disco: o chamador remove /data/media/{tenant_id}/.
   */
  async purge(slug: string, confirmacao: string): Promise<{ tenantId: number; removidos: Record<string, number> }> {
    if (confirmacao !== slug) throw new AdminError('Confirmação não confere: digite exatamente o slug do tenant');
    const t = await this.require(slug);
    const removidos = await withTransaction(this.pool, async (conn) => {
      const out: Record<string, number> = {};
      for (const { table, column } of TENANT_TABLES) {
        const [res] = await conn.query(`DELETE FROM \`${table}\` WHERE \`${column}\` = ?`, [t.id]);
        out[table] = (res as { affectedRows: number }).affectedRows;
      }
      return out;
    });
    return { tenantId: t.id, removidos };
  }

  /**
   * Resolve o token do MCP para um contexto (D-M18). Tenant suspenso ou
   * token revogado → null. O chamador nunca escolhe o tenant.
   */
  async resolveToken(token: string, uso: 'mcp' = 'mcp'): Promise<TenantContext | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT t.id FROM mk_tenant_token k
         JOIN mk_tenant t ON t.id = k.tenant_id
        WHERE k.token_hash = ? AND k.uso = ? AND k.revogado = 'N'
          AND t.status = 'ativo' AND t.deleted = 'N'`,
      [sha256Hex(token), uso],
    );
    const id = rows[0]?.id as number | undefined;
    return id ? TenantContext.of(Number(id)) : null;
  }
}
