import type { RowDataPacket } from 'mysql2/promise';
import { lerConfigAtiva } from '../config/service.js';
import type { TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, type TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { cicloDaSemana, proximaSemanaIso } from './calendario.js';
import { transicaoSemana, type SemanaStatus } from './estados.js';
import { consultarIdeias } from './ideias.js';
import { listarPostsDaSemana, type Post } from './posts.js';

async function semanaGravada(db: TenantScopedRepository, semana: string) {
  const [rows] = await db.execute<(RowDataPacket & { theme: string | null; status: SemanaStatus })[]>(
    "SELECT theme, status FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'",
    { semana }
  );
  return rows[0];
}

// Cada post ocupa uma única posição, ainda que existam posições com formatos em comum.
function temSemanaCompleta(posts: Post[], agenda: TenantConfig['semana_padrao']) {
  if (posts.length !== agenda.length || posts.some((post) => post.status !== 'rascunho')) return false;
  const ocupadas = new Map<number, Post>();
  function encaixar(post: Post, visitadas: Set<number>): boolean {
    for (const [indice, { dia, formatos }] of agenda.entries()) {
      if (dia !== post.dia || !formatos.includes(post.formato) || visitadas.has(indice)) continue;
      visitadas.add(indice);
      const atual = ocupadas.get(indice);
      if (!atual || encaixar(atual, visitadas)) {
        ocupadas.set(indice, post);
        return true;
      }
    }
    return false;
  }
  return posts.every((post) => encaixar(post, new Set()));
}

export class SemanaService {
  constructor(private readonly pool: MarketingPool) {}

  obter(context: TenantContext, semana?: string, agora = new Date()) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      const chave = semana ?? proximaSemanaIso(agora, ativa.fuso);
      const ciclo = cicloDaSemana(ativa.config.rodizio, chave);
      const gravada = await semanaGravada(db, chave);
      return {
        semana: chave, ciclo: ciclo.rotulo, tema: gravada?.theme ?? ciclo.nome,
        status: gravada?.status ?? 'aberta',
        posts: await listarPostsDaSemana(db, chave),
        candidatas: await consultarIdeias(db, { status: 'classificada', limite: 15 }, ciclo.pilares_foco)
      };
    });
  }

  marcarPronta(context: TenantContext, semana: string): Promise<{ ok: true }> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      const ciclo = cicloDaSemana(ativa.config.rodizio, semana);
      const atual = await semanaGravada(db, semana);
      if (atual?.status === 'pronta') return { ok: true };
      const estado = transicaoSemana(atual?.status ?? 'aberta', 'pronta');
      if (!temSemanaCompleta(await listarPostsDaSemana(db, semana), ativa.config.semana_padrao)) {
        throw new Error('A semana precisa de um rascunho para cada posição da semana-padrão');
      }
      const params = { semana, estado, ciclo: ciclo.rotulo };
      if (atual) {
        await db.execute(
          `UPDATE tb_week SET status = :estado, cycle = :ciclo, ready_revision = ready_revision + 1, updated_at = UTC_TIMESTAMP()
            WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'`, params
        );
      } else {
        await db.execute(
          `INSERT INTO tb_week (tb_tenant_id, week, status, cycle, ready_revision, created_at, updated_at)
            VALUES (:tb_tenant_id, :semana, :estado, :ciclo, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, params
        );
      }
      return { ok: true };
    });
  }
}
