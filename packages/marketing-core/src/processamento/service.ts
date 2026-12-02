import type { RowDataPacket } from 'mysql2/promise';
import { lerConfigAtiva } from '../config/service.js';
import type { TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import { inicioSemanaIso } from '../editorial/calendario.js';
import { classificacao, lerIdeia, salvarClassificacao } from '../editorial/ideias.js';
import { listarPostsDaSemana } from '../editorial/posts.js';
import { conferirLimiteIdeias, gravarDecisao, gravarUso, type Consumo } from '../editorial/uso.js';
import { TenantContext } from '../tenant/context.js';

export type TarefaIdeia = { tipo: 'transcrever' | 'classificar_ideia'; tenant_id: number; id: number; revisao: number };
export type TarefaSemana = { tipo: 'enviar_resumo_semana'; tenant_id: number; semana: string; revisao: number };
export type Tarefa = TarefaIdeia | TarefaSemana;

type LinhaIdeia = RowDataPacket & {
  id: number; type: string; media_path: string | null; content: string | null; transcription: string | null;
  processing_revision: number; classification_failures: number; urgent: 'S' | 'N';
};

async function ideiaPendente(db: TenantScopedRepository, tarefa: TarefaIdeia) {
  const [rows] = await db.execute<LinhaIdeia[]>(
    `SELECT id, type, media_path, content, transcription, processing_revision, classification_failures, urgent
      FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND processing_revision = :revisao
        AND status = 'capturada' AND processing_failed = 'N' AND deleted = 'N'`,
    { id: tarefa.id, revisao: tarefa.revisao }
  );
  return rows[0];
}

export class ProcessamentoService {
  constructor(private readonly pool: MarketingPool) {}

  async clientesAtivos(): Promise<TenantContext[]> {
    const [rows] = await this.pool.execute<(RowDataPacket & { id: number })[]>(
      "SELECT id FROM tb_tenant WHERE status = 'ativo' AND deleted = 'N' ORDER BY id"
    );
    return rows.map(({ id }) => TenantContext.create(id));
  }

  async ativo(context: TenantContext): Promise<boolean> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM tb_tenant WHERE id = :tb_tenant_id AND status = 'ativo' AND deleted = 'N'"
    );
    return rows.length === 1;
  }

  async pendentes(context: TenantContext): Promise<Tarefa[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const [ideias] = await db.execute<LinhaIdeia[]>(
      `SELECT id, type, transcription, processing_revision FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id
        AND status = 'capturada' AND processing_failed = 'N' AND deleted = 'N' ORDER BY id LIMIT 100`
    );
    const [semanas] = await db.execute<(RowDataPacket & { week: string; ready_revision: number })[]>(
      `SELECT week, ready_revision FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND status = 'pronta'
        AND ready_revision > summary_done_revision AND deleted = 'N' ORDER BY week LIMIT 30`
    );
    return [
      ...ideias.map((i): TarefaIdeia => ({
        tipo: i.type === 'audio' && !i.transcription ? 'transcrever' : 'classificar_ideia',
        tenant_id: context.tenantId, id: i.id, revisao: i.processing_revision
      })),
      ...semanas.map((s): TarefaSemana => ({
        tipo: 'enviar_resumo_semana', tenant_id: context.tenantId, semana: s.week, revisao: s.ready_revision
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
      const ideia = await ideiaPendente(db, tarefa);
      await gravarUso(db, consumo);
      if (!ideia || ideia.transcription || !texto) return false;
      await db.execute(
        `UPDATE tb_idea SET transcription = :texto, updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND id = :id`, { id: tarefa.id, texto }
      );
      return true;
    });
  }

  registrarClassificacao(
    context: TenantContext, tarefa: TarefaIdeia, resposta: unknown, consumo: Consumo, config: TenantConfig
  ): Promise<'classificada' | 'inválida' | 'encerrada'> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideia = await ideiaPendente(db, tarefa);
      const parse = classificacao.safeParse(resposta);
      await gravarUso(db, consumo);
      if (!ideia) {
        await gravarDecisao(db, { job: consumo.job, entidade: 'ideia', entidade_id: tarefa.id,
          dados: { aplicada: false }, motivo: 'Ideia alterada durante o processamento', modelo: consumo.modelo });
        return 'encerrada';
      }
      const atual = await lerConfigAtiva(db);
      if (!parse.success || !classificacaoPermitida(config, parse.data) || !classificacaoPermitida(atual.config, parse.data)) {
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
      return 'classificada';
    });
  }

  resumo(context: TenantContext, tarefa: TarefaSemana) {
    inicioSemanaIso(tarefa.semana);
    return inTenantTransaction(this.pool, context, async (db) => {
      const [rows] = await db.execute<RowDataPacket[]>(
        `SELECT week FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND status = 'pronta'
          AND ready_revision = :revisao AND summary_done_revision < :revisao AND deleted = 'N'`,
        { semana: tarefa.semana, revisao: tarefa.revisao }
      );
      return rows.length ? listarPostsDaSemana(db, tarefa.semana) : undefined;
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
        await db.execute(
          `UPDATE tb_week SET summary_done_revision = :revisao
            WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND ready_revision = :revisao AND deleted = 'N'`,
          { semana: tarefa.semana, revisao: tarefa.revisao }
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

function classificacaoPermitida(config: TenantConfig, dados: { pilar: string; publico: string; serie: string }) {
  return config.pilares.some(({ id }) => id === dados.pilar) &&
    config.publicos.some(({ id }) => id === dados.publico) &&
    config.series.some(({ id, pilar_id }) => id === dados.serie && pilar_id === dados.pilar);
}
