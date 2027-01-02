import type { RowDataPacket } from 'mysql2/promise';
import type { ResultSetHeader } from 'mysql2';
import { z } from 'zod';
import { hashSecret } from '../crypto.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction } from '../db/scoped.js';
import { TenantContext } from '../tenant/context.js';

export type VínculoCanal = { context: TenantContext; id: number; papel: 'aprovador' | 'colaborador' };
type LinhaVinculo = RowDataPacket & {
  tb_tenant_id: number; id: number; role: VínculoCanal['papel'];
};

const chatSchema = z.string().min(1).max(64);
const codigoSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export class VinculoCanalService {
  constructor(private readonly pool: MarketingPool) {}

  async resolver(canal: string, chat: string): Promise<VínculoCanal | undefined> {
    // A identidade externa é resolvida antes de existir um TenantContext.
    const [rows] = await this.pool.execute<LinhaVinculo[]>(
      `SELECT l.tb_tenant_id, l.id, l.role FROM tb_channel_link l
        JOIN tb_tenant t ON t.id = l.tb_tenant_id
        WHERE l.channel = ? AND l.chat_id = ? AND l.deleted = 'N' AND t.deleted = 'N' AND t.status = 'ativo'`,
      [canal, chatSchema.parse(chat)]
    );
    const row = rows[0];
    return row ? { context: TenantContext.create(row.tb_tenant_id), id: row.id, papel: row.role } : undefined;
  }

  async vincular(canal: string, chat: string, codigo: string): Promise<boolean> {
    const parsed = codigoSchema.safeParse(codigo);
    if (!parsed.success) return false;
    const chatId = chatSchema.parse(chat);
    const hash = hashSecret(parsed.data);
    const [rows] = await this.pool.execute<LinhaVinculo[]>(
      `SELECT l.tb_tenant_id, l.id FROM tb_channel_link l JOIN tb_tenant t ON t.id = l.tb_tenant_id
        WHERE l.channel = ? AND l.code_hash = ? AND l.chat_id IS NULL AND l.deleted = 'N'
          AND l.expires_at > UTC_TIMESTAMP() AND t.deleted = 'N' AND t.status = 'ativo'`, [canal, hash]
    );
    const candidato = rows[0];
    if (!candidato) return false;
    try {
      return await inTenantTransaction(this.pool, TenantContext.create(candidato.tb_tenant_id), async (db) => {
        const [result] = await db.execute<ResultSetHeader>(
          `UPDATE tb_channel_link
            SET chat_id = :chat, code_hash = NULL, expires_at = NULL,
                linked_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
            WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND channel = :canal AND code_hash = :hash
              AND expires_at > UTC_TIMESTAMP() AND chat_id IS NULL AND deleted = 'N'`,
          { id: candidato.id, canal, chat: chatId, hash }
        );
        return result.affectedRows === 1;
      });
    } catch (error) {
      // Em duas tentativas simultâneas de vincular o mesmo chat, a chave única preserva o primeiro vínculo.
      if (error instanceof Error && 'code' in error && error.code === 'ER_DUP_ENTRY') return false;
      throw error;
    }
  }
}

type Anexo = { id: string; tipo: 'audio' | 'imagem'; tamanho?: number | undefined };
export type MensagemRecebida = {
  chat: string;
  id: string;
  texto?: string | undefined;
  legenda?: string | undefined;
  anexo?: Anexo | undefined;
  respostaAoBot?: string | undefined;
};

export type ArquivoCanal = { bytes: Uint8Array; extensao: string };

export type CliqueCanal = { chat: string; mensagemId: string; mensagemTexto?: string | undefined; id: string; dados: string };

export interface CanalMensagem {
  readonly nome: string;
  enviar(chat: string, texto: string): Promise<void>;
  baixar(anexo: Anexo): Promise<ArquivoCanal>;
  responderClique?(id: string, texto: string): Promise<void>;
  atualizarDecisao?(chat: string, mensagemId: string, texto: string, anterior?: string): Promise<void>;
  /** `diaLivre` acrescenta o botão que põe a arte na agenda. */
  oferecerPublicacao?(chat: string, texto: string, id: number, versao: number, diaLivre?: string): Promise<void>;
  pedirResposta?(chat: string, texto: string): Promise<void>;
  enviarAlbum?(chat: string, imagens: readonly Uint8Array[]): Promise<void>;
  enviarDecisoes?(chat: string, texto: string, id: number, versao: number): Promise<void>;
}

export class RecusaCaptura extends Error {}
