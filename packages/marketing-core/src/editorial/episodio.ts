import type { RowDataPacket } from 'mysql2/promise';
import type { TenantScopedRepository } from '../db/scoped.js';
import type { IdeiaStatus } from './estados.js';
import { soltarPost, type PostMarcado } from './vaga.js';

/** Uma ideia que é parte numerada de uma série. A parte seguinte só sai depois dela. */
export type Episodio = {
  ideia: number; serie: string; posicao: number; rotulo: string; roteiro: unknown; retido: boolean;
  estado: IdeiaStatus; resumo: string | null;
  arte: string | null; versaoDaArte: number | null;
  /** Dia marcado, enquanto o post espera a aprovação ou a hora. */
  quando: Date | null;
};
type Linha = RowDataPacket & {
  tb_idea_id: number; series: string; position: number; label: string; script_json: unknown; held: 'S' | 'N';
  status: IdeiaStatus; summary: string | null; arte: string | null; arte_version: number | null; scheduled_at: Date | null;
};

const ultimaArte = (campo: string) => `(SELECT c.${campo} FROM tb_idea_carousel c WHERE c.tb_tenant_id = e.tb_tenant_id
  AND c.tb_idea_id = e.tb_idea_id AND c.deleted = 'N' ORDER BY c.version DESC LIMIT 1)`;
const consulta = `SELECT e.tb_idea_id, e.series, e.position, e.label, e.script_json, e.held, i.status, i.summary,
    ${ultimaArte('status')} AS arte, ${ultimaArte('version')} AS arte_version,
    (SELECT MAX(p.scheduled_at) FROM tb_post p JOIN tb_post_has_idea pi ON pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id
      AND pi.deleted = 'N' WHERE p.tb_tenant_id = e.tb_tenant_id AND pi.tb_idea_id = e.tb_idea_id AND p.deleted = 'N'
      AND p.status IN ('aguardando_aprovacao','agendado')) AS scheduled_at
  FROM tb_idea_episode e JOIN tb_idea i ON i.tb_tenant_id = e.tb_tenant_id AND i.id = e.tb_idea_id AND i.deleted = 'N'
  WHERE e.tb_tenant_id = :tb_tenant_id AND e.deleted = 'N'`;
const paraEpisodio = (row: Linha): Episodio => ({
  ideia: row.tb_idea_id, serie: row.series, posicao: row.position, rotulo: row.label, roteiro: row.script_json,
  retido: row.held === 'S', estado: row.status, resumo: row.summary, arte: row.arte, versaoDaArte: row.arte_version,
  quando: row.scheduled_at
});

export async function lerEpisodio(db: TenantScopedRepository, ideia: number): Promise<Episodio | undefined> {
  const [rows] = await db.execute<Linha[]>(`${consulta} AND e.tb_idea_id = :ideia`, { ideia });
  return rows[0] && paraEpisodio(rows[0]);
}

export async function lerEpisodios(db: TenantScopedRepository, serie: string): Promise<Episodio[]> {
  const [rows] = await db.execute<Linha[]>(`${consulta} AND e.series = :serie ORDER BY e.position`, { serie });
  return rows.map(paraEpisodio);
}

/** Já publicada, ou descartada por Valdo: a série segue adiante. */
export const concluido = ({ estado }: Episodio) => estado === 'usada' || estado === 'descartada';

/** Por que a série não pode marcar esta parte sozinha. Nada quando ela está livre. */
export function espera({ retido, arte, estado, ideia }: Episodio): string | undefined {
  if (retido) return 'foi tirada da agenda. Mande /serie continuar para retomar';
  if (estado === 'em_pauta') return 'não saiu. Publique pelo botão ou mande /serie continuar para marcar outro dia';
  if (arte === 'descartada') return 'teve a arte descartada. Mande /gerar ' + ideia + ' para uma nova versão ou /descartar ' + ideia + ' para pular';
  if (arte === 'falhou') return 'ficou sem arte. Mande /gerar ' + ideia;
  if (arte === 'ajustando') return 'espera o ajuste que você pediu';
  return undefined;
}

/** Próxima parte sem dia marcado que pode ocupar uma vaga. Nunca antes da parte anterior. */
export function proximoLivre(episodios: Episodio[], vaga: Date): Episodio | undefined {
  for (const episodio of episodios) {
    if (concluido(episodio)) continue;
    if (episodio.quando) {
      if (episodio.quando >= vaga) return undefined;
      continue;
    }
    return espera(episodio) ? undefined : episodio;
  }
  return undefined;
}

/** A parte que ainda falta sair antes desta. */
export async function parteAnterior(db: TenantScopedRepository, ideia: number): Promise<Episodio | undefined> {
  const atual = await lerEpisodio(db, ideia);
  if (!atual) return undefined;
  return (await lerEpisodios(db, atual.serie)).find((item) => item.posicao < atual.posicao && !concluido(item));
}

/** Solta o post e, numa série, também as partes seguintes, para nenhuma passar na frente. Devolve quantas andaram. */
export async function soltarEmOrdem(db: TenantScopedRepository, post: PostMarcado): Promise<number> {
  await soltarPost(db, post);
  const atual = await lerEpisodio(db, post.ideia);
  if (!atual) return 0;
  const [rows] = await db.execute<(RowDataPacket & PostMarcado)[]>(
    `SELECT p.id, e.tb_idea_id AS ideia, p.status, p.version AS versao, p.scheduled_at AS quando FROM tb_idea_episode e
      JOIN tb_post_has_idea pi ON pi.tb_tenant_id = e.tb_tenant_id AND pi.tb_idea_id = e.tb_idea_id AND pi.deleted = 'N'
      JOIN tb_post p ON p.tb_tenant_id = e.tb_tenant_id AND p.id = pi.tb_post_id AND p.deleted = 'N'
        AND p.status IN ('aguardando_aprovacao','agendado') AND p.scheduled_at IS NOT NULL
      WHERE e.tb_tenant_id = :tb_tenant_id AND e.series = :serie AND e.position > :posicao AND e.deleted = 'N'`,
    { serie: atual.serie, posicao: atual.posicao }
  );
  for (const seguinte of rows) await soltarPost(db, seguinte);
  return rows.length;
}
