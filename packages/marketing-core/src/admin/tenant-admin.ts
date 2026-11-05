import type { Pool, RowDataPacket } from 'mysql2/promise';
import { parseTenantConfig } from '../config/tenant-config.js';
import { sha256Hex } from '../crypto.js';
import { withTransaction } from '../db/scoped.js';
import { SECRET_COLUMNS, TENANT_TABLES, type TenantTableDef } from '../db/tables.js';
import { CanalVinculoRepository, TenantTokenRepository, type Canal, type PapelVinculo } from '../repos/access-repos.js';
import { TenantConfigRepository } from '../repos/tenant-config-repo.js';
import { TenantContext } from '../tenant-context.js';

/**
 * Operações de administração do produto (D-M19). São as únicas que atravessam
 * tenants — por isso ficam aqui, separadas dos repositórios de negócio,
 * e sempre resolvem o tenant pelo slug antes de agir.
 */

export type TenantStatus = 'ativo' | 'suspenso';

/** Linha de tb_tenant (nomes das colunas — D-M20). */
export interface TenantRow {
  id: number;
  name: string;
  slug: string;
  status: TenantStatus;
  plan: string;
  time_zone: string;
  created_at: Date;
  updated_at: Date;
}

export class AdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminError';
  }
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TENANT_COLS = 'id, name, slug, status, plan, time_zone, created_at, updated_at';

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
      `SELECT ${TENANT_COLS} FROM tb_tenant WHERE slug = ? AND deleted = 'N'`,
      [slug],
    );
    return (rows[0] as TenantRow | undefined) ?? null;
  }

  async list(): Promise<TenantRow[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(`SELECT ${TENANT_COLS} FROM tb_tenant WHERE deleted = 'N' ORDER BY id`);
    return rows as TenantRow[];
  }

  private async require(slug: string): Promise<TenantRow> {
    const t = await this.findBySlug(slug);
    if (!t) throw new AdminError(`Tenant não encontrado: ${slug}`);
    return t;
  }

  /**
   * Cria o tenant e a versão 1 da config numa transação. Config inválida não cria nada.
   * O id é gerado pelo sistema (D-M21): MAX+1 sob trava, dentro da transação. Dois `create`
   * simultâneos que pegassem o mesmo número falham alto na PK (nunca sobrescrevem).
   */
  async create(input: CreateTenantInput): Promise<TenantRow> {
    if (!SLUG_RE.test(input.slug)) throw new AdminError('slug aceita minúsculas, números e hífen (ex.: gg-escapamentos)');
    if (!input.nome.trim()) throw new AdminError('nome é obrigatório');
    parseTenantConfig(input.config); // falha cedo, antes de abrir transação
    if (await this.findBySlug(input.slug)) throw new AdminError(`Já existe tenant com slug ${input.slug}`);

    const now = this.clock();
    const id = await withTransaction(this.pool, async (conn) => {
      let tenantId = input.id;
      if (tenantId === undefined) {
        const [rows] = await conn.query<RowDataPacket[]>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tb_tenant FOR UPDATE');
        tenantId = Number(rows[0]!.n);
      }
      await conn.execute(
        'INSERT INTO tb_tenant (id, name, slug, plan, time_zone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [tenantId, input.nome.trim(), input.slug, input.plano ?? 'interno', input.fuso ?? 'America/Sao_Paulo', now, now],
      );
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
    const { codigo, expiraEm } = await withTransaction(this.pool, (conn) =>
      new CanalVinculoRepository(conn, TenantContext.of(t.id)).createLinkCode({
        canal: opts.canal ?? 'telegram',
        papel: opts.papel ?? 'aprovador',
        validadeHoras: opts.validadeHoras ?? 24,
        now: this.clock(),
      }),
    );
    return { codigo, expiraEm };
  }

  async mcpToken(slug: string, descricao?: string): Promise<{ id: number; token: string }> {
    const t = await this.require(slug);
    if (t.status !== 'ativo') throw new AdminError(`Tenant ${slug} está ${t.status}`);
    return withTransaction(this.pool, (conn) =>
      new TenantTokenRepository(conn, TenantContext.of(t.id)).create({
        uso: 'mcp',
        ...(descricao ? { descricao } : {}),
        now: this.clock(),
      }),
    );
  }

  async setStatus(slug: string, status: TenantStatus): Promise<TenantRow> {
    const t = await this.require(slug);
    await this.pool.execute('UPDATE tb_tenant SET status = ?, updated_at = ? WHERE id = ?', [status, this.clock(), t.id]);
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
   * Saída do cliente pela LGPD (D-M23): ANONIMIZA, não apaga (PADROES_BANCO.md §3.1).
   * Cada linha do tenant fica com `deleted = 'S'` e cada coluna de conteúdo pessoal recebe o
   * valor da classificação em `TENANT_TABLES` (texto, transcrição, chat, credenciais, nome…);
   * consumo, datas e ids ficam. Exige repetir o slug. Não toca as mídias em disco: o chamador
   * remove /data/media/{tenant_id}/.
   */
  async purge(slug: string, confirmacao: string): Promise<{ tenantId: number; anonimizados: Record<string, number> }> {
    if (confirmacao !== slug) throw new AdminError('Confirmação não confere: digite exatamente o slug do tenant');
    const t = await this.require(slug);
    const now = this.clock();
    const anonimizados = await withTransaction(this.pool, async (conn) => {
      // 1º lock: a linha do cliente (a mesma ordem de quem cunha número — D-M21).
      await conn.execute('SELECT id FROM tb_tenant WHERE id = ? FOR UPDATE', [t.id]);
      const out: Record<string, number> = {};
      for (const def of TENANT_TABLES as readonly TenantTableDef[]) {
        const [res] = await conn.query(`UPDATE \`${def.table}\` SET ${anonymizeSet(def)} WHERE \`${def.column}\` = ?`, [
          now,
          t.id,
        ]);
        out[def.table] = (res as { affectedRows: number }).affectedRows;
      }
      return out;
    });
    return { tenantId: t.id, anonimizados };
  }

  /**
   * Resolve o token do MCP para um contexto (D-M18). Tenant suspenso ou anonimizado,
   * ou token revogado → null. O chamador nunca escolhe o tenant.
   */
  async resolveToken(token: string, uso: 'mcp' = 'mcp'): Promise<TenantContext | null> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT t.id FROM tb_tenant_token k
         JOIN tb_tenant t ON t.id = k.tb_tenant_id
        WHERE k.token_hash = ? AND k.purpose = ? AND k.revoked = 'N' AND k.deleted = 'N'
          AND t.status = 'ativo' AND t.deleted = 'N'`,
      [sha256Hex(token), uso],
    );
    const id = rows[0]?.id as number | undefined;
    return id ? TenantContext.of(Number(id)) : null;
  }
}

/**
 * SET da anonimização de uma tabela: as colunas classificadas com valor (constantes do
 * código, nunca entrada de usuário), `deleted = 'S'` e `updated_at = ?`.
 */
export function anonymizeSet(def: TenantTableDef): string {
  const sets = Object.entries(def.columns)
    .filter(([, rule]) => rule !== 'keep')
    .map(([col, rule]) => `\`${col}\` = ${rule}`);
  sets.push("`deleted` = 'S'", '`updated_at` = ?');
  return sets.join(', ');
}
