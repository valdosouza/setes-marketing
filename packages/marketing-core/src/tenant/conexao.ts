import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { decryptCredential, encryptCredential } from '../crypto.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from './context.js';

const provedor = 'instagram';
const filtro = "tb_tenant_id = :tb_tenant_id AND provider = 'instagram' AND deleted = 'N'";
const dadosSchema = z.object({
  token: z.string().min(20).max(2000).regex(/^\S+$/), conta: z.string().regex(/^\d{1,40}$/), expiraEm: z.date()
});
export type DadosConexao = z.infer<typeof dadosSchema>;
export type ConexaoInstagram = DadosConexao & { atualizadaEm: Date };

export async function instagramLigado(db: TenantScopedRepository): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id FROM tb_connection WHERE ' + filtro + " AND status = 'ativa'");
  return rows.length === 1;
}

/** Guarda a autorização do Instagram cifrada. O token só sai daqui em memória, para quem vai chamar a Meta. */
export class ConexaoService {
  constructor(private readonly pool: MarketingPool, private readonly chave: string) {}

  async salvar(context: TenantContext, entrada: DadosConexao): Promise<void> {
    const dados = dadosSchema.parse(entrada);
    const credencial = encryptCredential(dados.token, this.chave, context, provedor);
    await inTenantTransaction(this.pool, context, async (db) => {
      const id = await db.nextId('tb_connection');
      await db.execute(
        `INSERT INTO tb_connection (tb_tenant_id, id, provider, external_account, credential_enc, expires_at, status, created_at, updated_at)
          VALUES (:tb_tenant_id, :id, 'instagram', :conta, :credencial, :expira, 'ativa', UTC_TIMESTAMP(), UTC_TIMESTAMP())
          ON DUPLICATE KEY UPDATE external_account = :conta, credential_enc = :credencial, expires_at = :expira,
            status = 'ativa', deleted = 'N', updated_at = UTC_TIMESTAMP()`,
        { id, conta: dados.conta, credencial, expira: dados.expiraEm }
      );
    });
  }

  async obter(context: TenantContext): Promise<ConexaoInstagram | undefined> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<(RowDataPacket & {
      external_account: string; credential_enc: Buffer; expires_at: Date; updated_at: Date;
    })[]>('SELECT external_account, credential_enc, expires_at, updated_at FROM tb_connection WHERE ' + filtro + " AND status = 'ativa'");
    const row = rows[0];
    return row && {
      token: decryptCredential(row.credential_enc, this.chave, context, provedor), conta: row.external_account,
      expiraEm: row.expires_at, atualizadaEm: row.updated_at
    };
  }

  async invalidar(context: TenantContext): Promise<void> {
    await inTenantTransaction(this.pool, context, (db) => db.execute(
      "UPDATE tb_connection SET status = 'invalida', updated_at = UTC_TIMESTAMP() WHERE " + filtro
    ));
  }
}
