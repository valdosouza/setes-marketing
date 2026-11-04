import { generateAccessToken, generateLinkCode, sha256Hex } from '../crypto.js';
import { TenantScopedRepository, type Queryable } from '../db/scoped.js';
import type { TenantContext } from '../tenant-context.js';

export type Canal = 'telegram' | 'whatsapp';
export type PapelVinculo = 'aprovador' | 'colaborador';

/**
 * Vínculos de canal (D-M15). Aqui só a emissão do código;
 * o consumo pelo /vincular entra na F3.
 */
export class CanalVinculoRepository extends TenantScopedRepository {
  constructor(db: Queryable, ctx: TenantContext) {
    super(db, ctx);
  }

  /** Gera um código de uso único. Só o hash vai para o banco; o código aparece uma vez. */
  async createLinkCode(opts: { canal: Canal; papel: PapelVinculo; validadeHoras: number; now: Date }): Promise<{
    codigo: string;
    expiraEm: Date;
  }> {
    const expiraEm = new Date(opts.now.getTime() + opts.validadeHoras * 3_600_000);
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const codigo = generateLinkCode();
      try {
        await this.exec(
          `INSERT INTO mk_canal_vinculo (tenant_id, canal, codigo_hash, expira_em, papel, criado_em)
           VALUES (:tenant_id, :canal, :hash, :expira, :papel, :agora)`,
          { canal: opts.canal, hash: sha256Hex(codigo), expira: expiraEm, papel: opts.papel, agora: opts.now },
        );
        return { codigo, expiraEm };
      } catch (err) {
        // Colisão de código (uk_canal_codigo): sorteia outro.
        if ((err as { code?: string }).code !== 'ER_DUP_ENTRY') throw err;
      }
    }
    throw new Error('Não foi possível gerar um código de vínculo único');
  }
}

/** Tokens de acesso do tenant (D-M18). Guardados só como hash. */
export class TenantTokenRepository extends TenantScopedRepository {
  constructor(db: Queryable, ctx: TenantContext) {
    super(db, ctx);
  }

  async create(opts: { uso: 'mcp'; descricao?: string; now: Date }): Promise<{ id: number; token: string }> {
    const token = generateAccessToken('smk');
    const res = await this.exec(
      `INSERT INTO mk_tenant_token (tenant_id, uso, descricao, token_hash, criado_em)
       VALUES (:tenant_id, :uso, :descricao, :hash, :agora)`,
      { uso: opts.uso, descricao: opts.descricao ?? null, hash: sha256Hex(token), agora: opts.now },
    );
    return { id: res.insertId, token };
  }

  async revoke(id: number): Promise<boolean> {
    const res = await this.exec(
      `UPDATE mk_tenant_token SET revogado = 'S' WHERE tenant_id = :tenant_id AND id = :id`,
      { id },
    );
    return res.affectedRows === 1;
  }
}
