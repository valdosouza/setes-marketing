import type { RowDataPacket } from 'mysql2/promise';
import { lerConfigAtiva } from '../config/service.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import type { TenantConfig } from '../config/tenant-config.js';
import { cicloDaSemana, periodoDaSemana, postsCabemNaSemana, proximaSemanaIso, semanaIso } from './calendario.js';
import { ideiasComArteAprovada } from './carrossel.js';
import { transicaoSemana, type SemanaStatus } from './estados.js';
import { consultarIdeias } from './ideias.js';
import { listarPostsDaSemana } from './posts.js';
import { auditarMcp, type AuditoriaMcp } from './uso.js';

async function semanaGravada(db: TenantScopedRepository, semana: string) {
  const [rows] = await db.execute<(RowDataPacket & {
    theme: string | null; status: SemanaStatus; ready_revision: number;
    summary_done_revision: number; summary_failed_revision: number;
  })[]>(
    `SELECT theme, status, ready_revision, summary_done_revision, summary_failed_revision
     FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'`,
    { semana }
  );
  return rows[0];
}

function estadoResumo(semana: Awaited<ReturnType<typeof semanaGravada>>) {
  if (!semana || semana.status !== 'pronta' || !semana.ready_revision) return 'indisponivel';
  if (semana.summary_done_revision === semana.ready_revision) return 'enviado';
  if (semana.summary_failed_revision === semana.ready_revision) return 'falhou';
  return 'pendente';
}

type ItemCalendario = NonNullable<TenantConfig['calendario']>[number];

function detalharTema(config: TenantConfig, item: ItemCalendario) {
  return {
    ...item, numero: Number(item.semana.slice(6)), periodo: periodoDaSemana(item.semana),
    nomePilar: config.pilares.find(({ id }) => id === item.pilar)?.nome ?? item.pilar,
    serieCarrossel: config.series.find(({ pilar_id, formato }) => pilar_id === item.pilar && formato === 'carrossel')?.nome
  };
}
export type TemaDaSemana = ReturnType<typeof detalharTema>;

export class SemanaService {
  constructor(private readonly pool: MarketingPool) {}

  /** Temas do calendário para esta semana e a próxima. */
  async temasAtuais(context: TenantContext, agora = new Date()): Promise<TemaDaSemana[]> {
    const { config, fuso } = await lerConfigAtiva(new TenantScopedRepository(this.pool, context));
    const chaves = [semanaIso(agora, fuso), proximaSemanaIso(agora, fuso)];
    return (config.calendario ?? []).filter(({ semana }) => chaves.includes(semana)).map((item) => detalharTema(config, item));
  }

  /** Tema pelo número da semana, a partir da semana atual. */
  async tema(context: TenantContext, numero: number, agora = new Date()): Promise<TemaDaSemana | undefined> {
    const { config, fuso } = await lerConfigAtiva(new TenantScopedRepository(this.pool, context));
    const atual = semanaIso(agora, fuso);
    const item = (config.calendario ?? []).filter(({ semana }) => semana >= atual && Number(semana.slice(6)) === numero)
      .sort((a, b) => a.semana.localeCompare(b.semana))[0];
    return item && detalharTema(config, item);
  }

  obter(context: TenantContext, semana?: string, agora = new Date()) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      const chave = semana ?? proximaSemanaIso(agora, ativa.fuso);
      const ciclo = cicloDaSemana(ativa.config, chave);
      const planejado = ativa.config.calendario?.find((item) => item.semana === chave);
      const gravada = await semanaGravada(db, chave);
      const candidatas = await consultarIdeias(db, { status: 'classificada', limite: 15 }, ciclo.pilares_foco, true);
      const comArte = await ideiasComArteAprovada(db);
      return {
        semana: chave, ciclo: ciclo.rotulo, tema: gravada?.theme ?? planejado?.tema ?? ciclo.nome,
        pauta: planejado ? { pilar: planejado.pilar, gancho: planejado.gancho, pilula_ia: planejado.pilula,
          conferir: planejado.conferir ?? null } : null,
        status: gravada?.status ?? 'aberta',
        resumo_status: estadoResumo(gravada),
        posts: await listarPostsDaSemana(db, chave),
        candidatas: candidatas.map((ideia) => ({ ...ideia, arteAprovada: comArte.has(ideia.id) }))
      };
    });
  }

  marcarPronta(
    context: TenantContext, semana: string, auditoria?: AuditoriaMcp, reenviarResumo = false
  ): Promise<{ ok: true }> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      const ciclo = cicloDaSemana(ativa.config, semana);
      const atual = await semanaGravada(db, semana);
      if (reenviarResumo) {
        if (estadoResumo(atual) !== 'falhou') throw new Error('A semana precisa ter um resumo com falha');
        await db.execute(
          `UPDATE tb_week SET summary_failed_revision = 0, summary_attempt = summary_attempt + 1,
              updated_at = UTC_TIMESTAMP()
           WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'`, { semana }
        );
        await auditarMcp(db, auditoria, {
          job: 'week_mark_ready', entidade: 'semana', dados: { semana, reenviar_resumo: true }
        });
        return { ok: true };
      }
      if (atual?.status === 'pronta') return { ok: true };
      const estado = transicaoSemana(atual?.status ?? 'aberta', 'pronta');
      const posts = await listarPostsDaSemana(db, semana);
      const agenda = ativa.config.semana_padrao;
      if (posts.length !== agenda.length || posts.some(({ status }) => status !== 'rascunho') ||
          !postsCabemNaSemana(posts, agenda)) {
        throw new Error('A semana precisa de um rascunho para cada posição da semana-padrão');
      }
      const params = { semana, estado, ciclo: ciclo.rotulo };
      if (atual) {
        await db.execute(
          `UPDATE tb_week SET status = :estado, cycle = :ciclo, ready_revision = ready_revision + 1,
            summary_failed_revision = 0, summary_attempt = 0, summary_delivery_json = NULL, updated_at = UTC_TIMESTAMP()
            WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'`, params
        );
      } else {
        await db.execute(
          `INSERT INTO tb_week (tb_tenant_id, week, status, cycle, ready_revision, created_at, updated_at)
            VALUES (:tb_tenant_id, :semana, :estado, :ciclo, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, params
        );
      }
      await auditarMcp(db, auditoria, {
        job: 'week_mark_ready', entidade: 'semana', dados: { semana, status: estado }
      });
      return { ok: true };
    });
  }
}
