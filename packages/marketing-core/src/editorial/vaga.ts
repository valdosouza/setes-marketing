import type { RowDataPacket } from 'mysql2/promise';
import type { TenantConfig } from '../config/tenant-config.js';
import type { TenantScopedRepository } from '../db/scoped.js';
import { diasDaSemana, inicioSemanaIso, semanaIso } from './calendario.js';
import { transicaoPost, type PostStatus } from './estados.js';
import { lerIdeia, mudarIdeia } from './ideias.js';

const diaMs = 86_400_000;

/** Um dia de post da agenda, com o instante exato em UTC. */
export type Vaga = { semana: string; dia: string; quando: Date; pilares: string[] };

/** Converte a data e a hora do cliente para UTC, inclusive nos fusos com mudança de horário. */
export function instanteLocal(inicioSemana: number, dia: string, hora: string, fuso: string): Date {
  const posicao = diasDaSemana.indexOf(dia);
  if (posicao < 0) throw new Error('Dia da semana inválido');
  const data = new Date(inicioSemana + posicao * diaMs).toISOString().slice(0, 10);
  const alvo = Date.parse(data + 'T' + hora + ':00Z');
  const formato = new Intl.DateTimeFormat('sv-SE', { timeZone: fuso, dateStyle: 'short', timeStyle: 'medium' });
  let instante = alvo;
  for (let volta = 0; volta < 2; volta += 1) {
    instante += alvo - Date.parse(formato.format(new Date(instante)).replace(' ', 'T') + 'Z');
  }
  return new Date(instante);
}

/** Vagas de uma semana. Vazio quando o cliente não usa a agenda. */
export function vagasDaSemana(config: TenantConfig, semana: string, fuso: string): Vaga[] {
  const inicio = inicioSemanaIso(semana);
  return (config.agenda?.dias ?? []).flatMap(({ dia, pilares }) => {
    const horario = config.horarios.publicacao.find((item) => item.dia === dia);
    return horario ? [{ semana, dia, pilares, quando: instanteLocal(inicio, dia, horario.hora, fuso) }] : [];
  }).sort((a, b) => a.quando.getTime() - b.quando.getTime());
}

/** A semana é montada na anterior, no dia e na hora da configuração. */
export function horaDeMontar({ horarios }: TenantConfig, semana: string, fuso: string): Date {
  return instanteLocal(inicioSemanaIso(semana) - 7 * diaMs, horarios.montar_semana.dia, horarios.montar_semana.hora, fuso);
}

/** Ex.: segunda, 4/1, às 07:45. */
export function descreverQuando(quando: Date, fuso: string): string {
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: fuso, weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(quando);
  const parte = (tipo: string) => partes.find(({ type }) => type === tipo)?.value ?? '';
  return parte('weekday').replace('-feira', '') + ', ' + Number(parte('day')) + '/' + Number(parte('month')) +
    ', às ' + parte('hour') + ':' + parte('minute');
}

export const semanasAdiante = (agora: Date, fuso: string, total: number) =>
  Array.from({ length: total }, (_, n) => semanaIso(agora, fuso, n));

export type PostMarcado = { id: number; ideia: number; status: PostStatus; versao: number; quando: Date };
type LinhaMarcada = RowDataPacket & { id: number; tb_idea_id: number; status: PostStatus; version: number; scheduled_at: Date };

const consulta = `SELECT p.id, pi.tb_idea_id, p.status, p.version, p.scheduled_at FROM tb_post p
  JOIN tb_post_has_idea pi ON pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id AND pi.deleted = 'N'
  WHERE p.tb_tenant_id = :tb_tenant_id AND p.deleted = 'N' AND p.scheduled_at IS NOT NULL`;
const paraMarcado = (row: LinhaMarcada): PostMarcado =>
  ({ id: row.id, ideia: row.tb_idea_id, status: row.status, versao: row.version, quando: row.scheduled_at });

/** Post da ideia que ainda espera a aprovação ou a hora de sair. */
export async function postMarcadoDaIdeia(db: TenantScopedRepository, ideia: number): Promise<PostMarcado | undefined> {
  const [rows] = await db.execute<LinhaMarcada[]>(
    `${consulta} AND pi.tb_idea_id = :ideia AND p.status IN ('aguardando_aprovacao','agendado') ORDER BY p.id DESC LIMIT 1`, { ideia }
  );
  return rows[0] && paraMarcado(rows[0]);
}

/** Posts cuja hora chegou e que ainda não têm desfecho. Um envio em andamento já está resolvendo o seu. */
export async function postsNaHora(db: TenantScopedRepository, agora: Date): Promise<PostMarcado[]> {
  const [rows] = await db.execute<LinhaMarcada[]>(
    `${consulta} AND p.status IN ('aguardando_aprovacao','agendado') AND p.scheduled_at <= :agora
      AND NOT EXISTS (SELECT 1 FROM tb_idea_carousel_publication u WHERE u.tb_tenant_id = p.tb_tenant_id
        AND u.tb_idea_carousel_idea_id = pi.tb_idea_id AND u.status = 'pendente' AND u.deleted = 'N')
      ORDER BY p.scheduled_at LIMIT 20`,
    { agora }
  );
  return rows.map(paraMarcado);
}

/** Tira o post da agenda. A ideia volta a ficar disponível, e a arte dela é preservada. */
export async function soltarPost(db: TenantScopedRepository, post: PostMarcado): Promise<void> {
  await db.execute(
    `UPDATE tb_post SET status = :estado, updated_at = UTC_TIMESTAMP()
      WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: post.id, estado: transicaoPost(post.status, 'descartado') }
  );
  const ideia = await lerIdeia(db, post.ideia);
  if (ideia.status === 'em_pauta') await mudarIdeia(db, ideia, 'classificada');
}

/** A arte aprovada vai mudar: o post guarda o dia e volta a esperar a aprovação. */
export async function reabrirPost(db: TenantScopedRepository, post: PostMarcado): Promise<void> {
  await db.execute(
    `UPDATE tb_post SET status = :estado, tb_idea_carousel_idea_id = NULL, tb_idea_carousel_version = NULL,
      updated_at = UTC_TIMESTAMP() WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: post.id, estado: transicaoPost(transicaoPost(post.status, 'rascunho'), 'aguardando_aprovacao') }
  );
}

/** Liga o post à versão aprovada e marca a saída. */
export async function marcarSaida(db: TenantScopedRepository, post: PostMarcado, versaoDaArte: number): Promise<void> {
  await db.execute(
    `UPDATE tb_post SET status = :estado, tb_idea_carousel_idea_id = :ideia, tb_idea_carousel_version = :arte,
      updated_at = UTC_TIMESTAMP() WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: post.id, ideia: post.ideia, arte: versaoDaArte,
      estado: transicaoPost(transicaoPost(post.status, 'aprovado'), 'agendado') }
  );
}
