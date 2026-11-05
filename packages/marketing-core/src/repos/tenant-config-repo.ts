import type { RowDataPacket } from 'mysql2/promise';
import { parseTenantConfig, type TenantConfig } from '../config/tenant-config.js';
import { TenantScopedRepository, type Queryable } from '../db/scoped.js';
import type { TenantContext } from '../tenant-context.js';

interface ConfigRow extends RowDataPacket {
  version: number;
  config_json: unknown;
}

/** Configuração versionada do tenant: só uma versão ativa por vez. */
export class TenantConfigRepository extends TenantScopedRepository {
  constructor(db: Queryable, ctx: TenantContext) {
    super(db, ctx);
  }

  async getActive(): Promise<{ versao: number; config: TenantConfig } | null> {
    const row = await this.selectOne<ConfigRow>(
      `SELECT version, config_json FROM tb_tenant_config
        WHERE tb_tenant_id = :tb_tenant_id AND active = 'S' AND deleted = 'N'
        ORDER BY version DESC LIMIT 1`,
    );
    if (!row) return null;
    // MySQL devolve JSON como objeto; MariaDB (JSON = LONGTEXT) como texto.
    const raw: unknown = typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
    return { versao: row.version, config: parseTenantConfig(raw) };
  }

  /**
   * Grava uma nova versão e desativa as anteriores. Valida antes de gravar:
   * config inválida nunca chega ao banco. Chamar dentro de transação (trava o cliente — D-M21).
   */
  async saveNewVersion(input: unknown, now: Date): Promise<number> {
    const config = parseTenantConfig(input);
    await this.lockTenant();
    const last = await this.selectOne<RowDataPacket & { v: number | null }>(
      'SELECT MAX(version) AS v FROM tb_tenant_config WHERE tb_tenant_id = :tb_tenant_id FOR UPDATE',
    );
    const versao = (last?.v ?? 0) + 1;
    await this.exec(
      `UPDATE tb_tenant_config SET active = 'N', updated_at = :agora WHERE tb_tenant_id = :tb_tenant_id AND active = 'S'`,
      { agora: now },
    );
    await this.exec(
      `INSERT INTO tb_tenant_config (tb_tenant_id, version, config_json, active, created_at, updated_at)
       VALUES (:tb_tenant_id, :versao, :config_json, 'S', :agora, :agora)`,
      { versao, config_json: JSON.stringify(config), agora: now },
    );
    return versao;
  }
}
