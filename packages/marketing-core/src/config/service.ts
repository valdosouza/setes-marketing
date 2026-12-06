import type { RowDataPacket } from 'mysql2/promise';
import type { MarketingPool } from '../db/pool.js';
import { TenantScopedRepository } from '../db/scoped.js';
import { requireTenantContext, type TenantContext } from '../tenant/context.js';
import { TenantConfigPersistidaSchema, type TenantConfig } from './tenant-config.js';

export type ConfigAtiva = { version: number; config: TenantConfig; fuso: string };
type Entrada = { expiresAt: number; data: Promise<ConfigAtiva> };
type Cache = Map<number, Entrada>;
const caches = new WeakMap<MarketingPool, Cache>();

export async function lerConfigAtiva(db: TenantScopedRepository): Promise<ConfigAtiva> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT c.version, c.config_json, t.timezone FROM tb_tenant_config c JOIN tb_tenant t ON t.id = c.tb_tenant_id ' +
    "WHERE c.tb_tenant_id = :tb_tenant_id AND c.active = 'S' AND c.deleted = 'N' AND t.deleted = 'N'"
  );
  const row = rows[0];
  if (!row) throw new Error('Configuração ativa não encontrada');
  return { version: Number(row.version), config: TenantConfigPersistidaSchema.parse(row.config_json), fuso: String(row.timezone) };
}

export function invalidarConfig(pool: MarketingPool, tenantId: number): void {
  caches.get(pool)?.delete(tenantId);
}

export class ConfigService {
  readonly #cache: Cache;

  constructor(private readonly pool: MarketingPool) {
    this.#cache = caches.get(pool) ?? new Map();
    caches.set(pool, this.#cache);
  }

  async ativa(context: TenantContext): Promise<ConfigAtiva> {
    const id = requireTenantContext(context).tenantId;
    const agora = Date.now();
    const cached = this.#cache.get(id);
    if (cached && cached.expiresAt > agora) return structuredClone(await cached.data);
    const data = lerConfigAtiva(new TenantScopedRepository(this.pool, context));
    this.#cache.set(id, { expiresAt: agora + 60_000, data });
    try {
      return structuredClone(await data);
    } catch (error) {
      if (this.#cache.get(id)?.data === data) invalidarConfig(this.pool, id);
      throw error;
    }
  }
}
