import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { lerConfigAtiva } from '../config/service.js';
import { erroClassificacao, type TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import { inicioSemanaIso } from '../editorial/calendario.js';
import { classificacao, lerIdeia, salvarClassificacao } from '../editorial/ideias.js';
import { listarPostsDaSemana } from '../editorial/posts.js';
import { enfileirarCarrossel } from '../editorial/carrossel.js';
import { enfileirarPropostas } from '../editorial/propostas.js';
import { conferirLimiteIdeias, gravarDecisao, gravarUso, type Consumo } from '../editorial/uso.js';
import { TenantContext } from '../tenant/context.js';

export type TarefaIdeia = { tipo: 'transcrever' | 'classificar_ideia'; tenant_id: number; id: number; revisao: number };
export type TarefaSemana = { tipo: 'enviar_resumo_semana'; tenant_id: number; semana: string; revisao: number; tentativa?: number | undefined };
export type Tarefa = TarefaIdeia | TarefaSemana;

type LinhaIdeia = RowDataPacket & {
  id: number; origin: string; type: string; media_path: string | null; content: string | null; transcription: string | null;
  processing_revision: number; classification_failures: number; urgent: 'S' | 'N';
};

async function ideiaPendente(db: TenantScopedRepository, tarefa: TarefaIdeia) {
  const [rows] = await db.execute<LinhaIdeia[]>(
    `SELECT id, origin, type, media_path, content, transcription, processing_revision, classification_failures, urgent
      FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND processing_revision = :revisao
        AND status = 'capturada' AND processing_failed = 'N' AND deleted = 'N'`,
    { id: tarefa.id, revisao: tarefa.revisao }
  );
  return rows[0];
}

const resumoPendente = `tb_tenant_id = :tb_tenant_id AND week = :semana AND status = 'pronta'
  AND ready_revision = :revisao AND summary_done_revision < :revisao
  AND summary_failed_revision < :revisao AND summary_attempt = :tentativa AND deleted = 'N'`;

function chaveResumo({ semana, revisao, tentativa = 0 }: TarefaSemana) {
  return { semana, revisao, tentativa };
}

async function clienteAtivo(db: TenantScopedRepository): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM tb_tenant WHERE id = :tb_tenant_id AND status = 'ativo' AND deleted = 'N'"
  );
  return rows.length === 1;
}

const progressoResumo = z.record(z.number().int().nonnegative()).nullable();

export class ProcessamentoService {
  constructor(private readonly pool: MarketingPool) {}

  async clientesAtivos(): Promise<TenantContext[]> {
    const [rows] = await this.pool.execute<(RowDataPacket & { id: number })[]>(
      "SELECT id FROM tb_tenant WHERE status = 'ativo' AND deleted = 'N' ORDER BY id"
    );
    return rows.map(({ id }) => TenantContext.create(id));
  }

  async ativo(context: TenantContext): Promise<boolean> {
    return clienteAtivo(new TenantScopedRepository(this.pool, context));
  }

  async pendentes(context: TenantContext): Promise<Tarefa[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const [ideias] = await db.execute<LinhaIdeia[]>(
      `SELECT id, type, transcription, processing_revision FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id
        AND status = 'capturada' AND processing_failed = 'N' AND deleted = 'N' ORDER BY id LIMIT 100`
    );
    const [semanas] = await db.execute<(RowDataPacket & { week: string; ready_revision: number; summary_attempt: number })[]>(
      `SELECT week, ready_revision, summary_attempt FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND status = 'pronta'
        AND ready_revision > summary_done_revision AND ready_revision > summary_failed_revision AND deleted = 'N' ORDER BY week LIMIT 30`
    );
    return [
      ...ideias.map((i): TarefaIdeia => ({
        tipo: i.type === 'audio' && !i.transcription ? 'transcrever' : 'classificar_ideia',
        tenant_id: context.tenantId, id: i.id, revisao: i.processing_revision
      })),
      ...semanas.map((s): TarefaSemana => ({
        tipo: 'enviar_resumo_semana', tenant_id: context.tenantId, semana: s.week, revisao: s.ready_revision, tentativa: s.summary_attempt
      }))
    ];
  }

  preparar(context: TenantContext, tarefa: TarefaIdeia) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideia = await ideiaPendente(db, tarefa);
      if (!ideia) return undefined;
      const precisaTranscricao = ideia.type === 'audio' && !ideia.transcription;
      if ((tarefa.tipo === 'transcrever') !== precisaTranscricao) return undefined;
      const ativa = await lerConfigAtiva(db);
      await conferirLimiteIdeias(db, ativa, new Date(), true);
      return {
        tipo: ideia.type, caminho: ideia.media_path, texto: ideia.transcription ?? ideia.content,
        falhas: ideia.classification_failures, config: ativa.config
      };
    });
  }

  registrarTranscricao(context: TenantContext, tarefa: TarefaIdeia, texto: string, consumo: Consumo) {
    return inTenantTransaction(this.pool, context, async (db) => {
      await gravarUso(db, consumo);
      if (!(await clienteAtivo(db))) return false;
      const ideia = await ideiaPendente(db, tarefa);
      if (!ideia || ideia.transcription || !texto) return false;
      await db.execute(
        `UPDATE tb_idea SET transcription = :texto, updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND id = :id`, { id: tarefa.id, texto }
      );
      return true;
    }, false);
  }

  registrarClassificacao(
    context: TenantContext, tarefa: TarefaIdeia, resposta: unknown, consumo: Consumo, config: TenantConfig,
    gerarPropostas = false, comArte = false
  ): Promise<'classificada' | 'inválida' | 'encerrada'> {
    return inTenantTransaction(this.pool, context, async (db) => {
      await gravarUso(db, consumo);
      const ativo = await clienteAtivo(db);
      const ideia = ativo ? await ideiaPendente(db, tarefa) : undefined;
      if (!ideia) {
        await gravarDecisao(db, { job: consumo.job, entidade: 'ideia', entidade_id: tarefa.id,
          dados: { aplicada: false }, motivo: ativo ? 'Ideia alterada durante o processamento' : 'Cliente suspenso durante o processamento', modelo: consumo.modelo });
        return 'encerrada';
      }
      const atual = await lerConfigAtiva(db);
      const parse = classificacao.safeParse(resposta);
      if (!parse.success || erroClassificacao(config, parse.data) || erroClassificacao(atual.config, parse.data)) {
        await gravarDecisao(db, { job: consumo.job, entidade: 'ideia', entidade_id: tarefa.id,
          dados: { resposta_valida: false }, motivo: 'Resposta fora do esquema ou do plano editorial', modelo: consumo.modelo });
        await db.execute(
          `UPDATE tb_idea SET classification_failures = classification_failures + 1, updated_at = UTC_TIMESTAMP()
            WHERE tb_tenant_id = :tb_tenant_id AND id = :id`, { id: tarefa.id }
        );
        return 'inválida';
      }
      const anterior = await lerIdeia(db, tarefa.id);
      const decisao = { ...parse.data, urgente: parse.data.urgente || ideia.urgent === 'S' };
      await salvarClassificacao(db, anterior, decisao, 'classificada');
      await gravarDecisao(db, { job: consumo.job, entidade: 'ideia', entidade_id: tarefa.id,
        dados: decisao, modelo: consumo.modelo });
      if (gerarPropostas && ideia.origin === 'telegram' && ideia.type !== 'imagem') {
        if (comArte) await enfileirarCarrossel(db, tarefa.id, atual.config);
        else await enfileirarPropostas(db, tarefa.id);
      }
      return 'classificada';
    }, false);
  }

  resumo(context: TenantContext, tarefa: TarefaSemana) {
    inicioSemanaIso(tarefa.semana);
    return inTenantTransaction(this.pool, context, async (db) => {
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT summary_delivery_json FROM tb_week WHERE ${resumoPendente}`, chaveResumo(tarefa)
      );
      if (!rows[0]) return undefined;
      const progresso = progressoResumo.parse(rows[0].summary_delivery_json) ?? {};
      const [chats] = await db.execute<(RowDataPacket & { id: number; chat_id: string })[]>(
        `SELECT id, chat_id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND channel = 'telegram'
          AND deleted = 'N' AND chat_id IS NOT NULL ORDER BY id`
      );
      return {
        posts: await listarPostsDaSemana(db, tarefa.semana),
        destinos: chats.map(({ id, chat_id }) => ({ id, chat: chat_id, confirmados: progresso[id] ?? 0 }))
      };
    });
  }

  confirmarEnvio(context: TenantContext, tarefa: TarefaSemana, vinculoId: number, confirmados: number) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE tb_week SET
            summary_delivery_json = JSON_SET(COALESCE(summary_delivery_json, JSON_OBJECT()), :caminho, :confirmados),
            updated_at = UTC_TIMESTAMP()
          WHERE ${resumoPendente}`,
        { ...chaveResumo(tarefa), caminho: '$."' + vinculoId + '"', confirmados }
      );
      return result.affectedRows === 1;
    });
  }

  chats(context: TenantContext, aprovadores: boolean): Promise<string[]> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const [rows] = await db.execute<(RowDataPacket & { chat_id: string })[]>(
        `SELECT chat_id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND channel = 'telegram'
          AND deleted = 'N' AND chat_id IS NOT NULL AND (:aprovadores = 0 OR role = 'aprovador') ORDER BY id`,
        { aprovadores: aprovadores ? 1 : 0 }
      );
      return rows.map(({ chat_id }) => chat_id);
    });
  }

  finalizar(context: TenantContext, tarefa: Tarefa, falhou: boolean): Promise<void> {
    return inTenantTransaction(this.pool, context, async (db) => {
      if (tarefa.tipo === 'enviar_resumo_semana') {
        const coluna = falhou ? 'summary_failed_revision' : 'summary_done_revision';
        await db.execute(
          `UPDATE tb_week SET ${coluna} = :revisao, updated_at = UTC_TIMESTAMP() WHERE ${resumoPendente}`,
          chaveResumo(tarefa)
        );
      } else if (falhou) {
        await db.execute(
          `UPDATE tb_idea SET processing_failed = 'S'
            WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND processing_revision = :revisao
              AND status = 'capturada' AND deleted = 'N'`, { id: tarefa.id, revisao: tarefa.revisao }
        );
      }
    });
  }
}
