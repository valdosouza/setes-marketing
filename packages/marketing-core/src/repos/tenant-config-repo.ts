import type { RowDataPacket } from 'mysql2/promise';
import { parseTenantConfig, type TenantConfig } from '../config/tenant-config.js';
import { TenantScopedRepository, type Queryable } from '../db/scoped.js';
import type { TenantContext } from '../tenant-context.js';

interface ConfigRow extends RowDataPacket {
  versao: number;
  config_json: unknown;
}

/** Configuração versionada do tenant: só uma versão ativa por vez. */
export class TenantConfigRepository extends TenantScopedRepository {
  constructor(db: Queryable, ctx: TenantContext) {
    super(db, ctx);
  }

  async getActive(): Promise<{ versao: number; config: TenantConfig } | null> {
    const row = await this.selectOne<ConfigRow>(
      `SELECT versao, config_json FROM mk_tenant_config
        WHERE tenant_id = :tenant_id AND ativa = 'S'
        ORDER BY versao DESC LIMIT 1`,
    );
    if (!row) return null;
    // MySQL devolve JSON como objeto; MariaDB (JSON = LONGTEXT) como texto.
    const raw: unknown = typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
    return { versao: row.versao, config: parseTenantConfig(raw) };
  }

  /**
   * Grava uma nova versão e desativa as anteriores. Valida antes de gravar:
   * config inválida nunca chega ao banco. Chamar dentro de transação.
   */
  async saveNewVersion(input: unknown, now: Date): Promise<number> {
    const config = parseTenantConfig(input);
    const last = await this.selectOne<RowDataPacket & { v: number | null }>(
      'SELECT MAX(versao) AS v FROM mk_tenant_config WHERE tenant_id = :tenant_id FOR UPDATE',
    );
    const versao = (last?.v ?? 0) + 1;
    await this.exec(`UPDATE mk_tenant_config SET ativa = 'N' WHERE tenant_id = :tenant_id AND ativa = 'S'`);
    await this.exec(
      `INSERT INTO mk_tenant_config (tenant_id, versao, config_json, ativa, criada_em)
       VALUES (:tenant_id, :versao, :config_json, 'S', :agora)`,
      { versao, config_json: JSON.stringify(config), agora: now },
    );
    return versao;
  }
}
