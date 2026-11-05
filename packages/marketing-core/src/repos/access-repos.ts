import type { PoolConnection } from 'mysql2/promise';
import { generateAccessToken, generateLinkCode, sha256Hex } from '../crypto.js';
import { TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant-context.js';

export type Canal = 'telegram' | 'whatsapp';
export type PapelVinculo = 'aprovador' | 'colaborador';

/**
 * Vínculos de canal (D-M15). Aqui só a emissão do código;
 * o consumo pelo /vincular entra na F3.
 * Cunha número (D-M21): só existe sobre a conexão de uma transação.
 */
export class CanalVinculoRepository extends TenantScopedRepository {
  constructor(conn: PoolConnection, ctx: TenantContext) {
    super(conn, ctx);
  }

  /** Gera um código de uso único. Só o hash vai para o banco; o código aparece uma vez. */
  async createLinkCode(opts: { canal: Canal; papel: PapelVinculo; validadeHoras: number; now: Date }): Promise<{
    id: number;
    codigo: string;
    expiraEm: Date;
  }> {
    const expiraEm = new Date(opts.now.getTime() + opts.validadeHoras * 3_600_000);
    await this.lockTenant();
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const codigo = generateLinkCode();
      const id = await this.nextId('tb_channel_link');
      try {
        await this.exec(
          `INSERT INTO tb_channel_link (tb_tenant_id, id, channel, code_hash, expires_at, role, created_at, updated_at)
           VALUES (:tb_tenant_id, :id, :canal, :hash, :expira, :papel, :agora, :agora)`,
          { id, canal: opts.canal, hash: sha256Hex(codigo), expira: expiraEm, papel: opts.papel, agora: opts.now },
        );
        return { id, codigo, expiraEm };
      } catch (err) {
        // Colisão de código (uk_channel_link_code): sorteia outro. Só o comando é desfeito.
        if ((err as { code?: string }).code !== 'ER_DUP_ENTRY') throw err;
      }
    }
    throw new Error('Não foi possível gerar um código de vínculo único');
  }
}

/** Tokens de acesso do tenant (D-M18). Guardados só como hash. Cunha número: só em transação. */
export class TenantTokenRepository extends TenantScopedRepository {
  constructor(conn: PoolConnection, ctx: TenantContext) {
    super(conn, ctx);
  }

  async create(opts: { uso: 'mcp'; descricao?: string; now: Date }): Promise<{ id: number; token: string }> {
    const token = generateAccessToken('smk');
    await this.lockTenant();
    const id = await this.nextId('tb_tenant_token');
    await this.exec(
      `INSERT INTO tb_tenant_token (tb_tenant_id, id, purpose, description, token_hash, created_at, updated_at)
       VALUES (:tb_tenant_id, :id, :uso, :descricao, :hash, :agora, :agora)`,
      { id, uso: opts.uso, descricao: opts.descricao ?? null, hash: sha256Hex(token), agora: opts.now },
    );
    return { id, token };
  }

  async revoke(id: number, now: Date): Promise<boolean> {
    const res = await this.exec(
      `UPDATE tb_tenant_token SET revoked = 'S', updated_at = :agora
        WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND revoked = 'N' AND deleted = 'N'`,
      { id, agora: now },
    );
    return res.affectedRows === 1;
  }
}
