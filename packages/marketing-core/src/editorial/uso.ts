import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { lerConfigAtiva, type ConfigAtiva } from '../config/service.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, type TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { inicioSemanaIso, limitesDoMes } from './calendario.js';

export class LimiteIdeiasAtingido extends Error {
  constructor() {
    super('Limite mensal de ideias atingido');
  }
}

const tokens = z.number().int().min(0).max(2_147_483_647).nullish();
const consumo = z.object({
  job: z.string().trim().min(1).max(40),
  provedor: z.enum(['anthropic', 'openai']),
  modelo: z.string().trim().min(1).max(40),
  tokens_entrada: tokens,
  tokens_saida: tokens,
  tokens_cache: tokens,
  minutos: z.number().min(0).max(999_999.99).nullish(),
  custo_usd: z.number().min(0).max(99_999.99999)
}).strict();

const decisao = z.object({
  job: z.string().trim().min(1).max(40),
  entidade: z.string().trim().min(1).max(20),
  entidade_id: z.number().int().positive().max(2_147_483_647).nullish(),
  resumo_entrada: z.string().max(500).nullish(),
  dados: z.record(z.unknown()),
  motivo: z.string().max(500).nullish(),
  modelo: z.string().trim().min(1).max(40).nullish()
}).strict();

export type Consumo = z.input<typeof consumo>;
export type DecisaoIA = z.input<typeof decisao>;

export async function gravarUso(db: TenantScopedRepository, entrada: Consumo): Promise<void> {
  const dados = consumo.parse(entrada);
  await db.execute(
    `INSERT INTO tb_usage
      (tb_tenant_id, job, provider, model, tokens_in, tokens_out, tokens_cache, minutes, cost_usd, created_at, updated_at)
      VALUES (:tb_tenant_id, :job, :provider, :model, :tokensIn, :tokensOut, :tokensCache, :minutes,
              :cost, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
    { job: dados.job, provider: dados.provedor, model: dados.modelo, tokensIn: dados.tokens_entrada ?? null,
      tokensOut: dados.tokens_saida ?? null, tokensCache: dados.tokens_cache ?? null,
      minutes: dados.minutos ?? null, cost: dados.custo_usd }
  );
}

export async function gravarDecisao(db: TenantScopedRepository, entrada: DecisaoIA): Promise<void> {
  const dados = decisao.parse(entrada);
  await db.execute(
    `INSERT INTO tb_decision_log
      (tb_tenant_id, job, entity, entity_id, input_summary, decision_json, reason, model, created_at, updated_at)
      VALUES (:tb_tenant_id, :job, :entity, :id, :summary, :decision, :reason, :model, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
    { job: dados.job, entity: dados.entidade, id: dados.entidade_id ?? null, summary: dados.resumo_entrada ?? null,
      decision: JSON.stringify(dados.dados), reason: dados.motivo ?? null, model: dados.modelo ?? null }
  );
}

export type AuditoriaMcp = { modelo?: string | undefined };

export async function auditarMcp(
  db: TenantScopedRepository, auditoria: AuditoriaMcp | undefined, decisao: DecisaoIA
): Promise<void> {
  if (auditoria) await gravarDecisao(db, { ...decisao, modelo: auditoria.modelo ?? null });
}

export async function conferirLimiteIdeias(
  db: TenantScopedRepository, ativa: ConfigAtiva, agora: Date, aceitaTotalNoLimite = false
): Promise<void> {
  const limite = ativa.config.limites.ideias_mes;
  if (limite === null) return;
  const { inicio, fim } = limitesDoMes(agora, ativa.fuso);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM tb_idea
      WHERE tb_tenant_id = :tb_tenant_id AND deleted = 'N' AND created_at >= :inicio AND created_at < :fim`,
    { inicio, fim }
  );
  const total = Number(rows[0]?.total);
  if (total > limite || (!aceitaTotalNoLimite && total === limite)) throw new LimiteIdeiasAtingido();
}

export async function conferirLimitePosts(db: TenantScopedRepository, ativa: ConfigAtiva, semana: string): Promise<void> {
  const limite = ativa.config.limites.posts_semana;
  if (limite === null) return;
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM tb_post
      WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND status <> 'descartado' AND deleted = 'N'`,
    { semana }
  );
  if (Number(rows[0]?.total) >= limite) throw new Error('Limite semanal de posts atingido');
}

export class UsoService {
  constructor(private readonly pool: MarketingPool) {}

  registrar(context: TenantContext, entrada: Consumo): Promise<void> {
    return inTenantTransaction(this.pool, context, (db) => gravarUso(db, entrada));
  }

  conferirIdeias(context: TenantContext, agora = new Date()): Promise<void> {
    return inTenantTransaction(this.pool, context, async (db) => conferirLimiteIdeias(db, await lerConfigAtiva(db), agora));
  }

  conferirPosts(context: TenantContext, semana: string): Promise<void> {
    inicioSemanaIso(semana);
    return inTenantTransaction(this.pool, context, async (db) => conferirLimitePosts(db, await lerConfigAtiva(db), semana));
  }
}

export class DecisaoLogService {
  constructor(private readonly pool: MarketingPool) {}

  registrar(context: TenantContext, entrada: DecisaoIA): Promise<void> {
    return inTenantTransaction(this.pool, context, (db) => gravarDecisao(db, entrada));
  }
}
