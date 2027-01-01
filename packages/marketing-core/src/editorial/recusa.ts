import type { RowDataPacket } from 'mysql2/promise';
import type { TenantScopedRepository } from '../db/scoped.js';
import type { IdeiaStatus } from './estados.js';

const motivos: Record<IdeiaStatus, string> = {
  capturada: 'ainda não foi classificada. Mande /ideias para acompanhar.',
  classificada: 'não tem texto para gerar o post.',
  em_pauta: 'já está na pauta da semana.',
  usada: 'já foi usada em um post.',
  descartada: 'foi descartada.'
};

/** Explica ao aprovador por que a ideia pedida não pode gerar texto ou arte. */
export async function motivoDaRecusa(db: TenantScopedRepository, id: number): Promise<string> {
  const [rows] = await db.execute<(RowDataPacket & { status: IdeiaStatus })[]>(
    "SELECT status FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'", { id }
  );
  const ideia = rows[0];
  if (!ideia) return 'Não encontrei a ideia #' + id + '. Mande /ideias para ver os números.';
  return 'A ideia #' + id + ' ' + motivos[ideia.status];
}
