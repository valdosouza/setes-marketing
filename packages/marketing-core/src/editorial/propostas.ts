import { createHash } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { VínculoCanal } from '../captura/canal.js';
import { lerConfigAtiva } from '../config/service.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { gravarDecisao, gravarUso, type Consumo } from './uso.js';
import { motivoDaRecusa } from './recusa.js';

const opcao = z.object({
  gancho: z.string().trim().min(1).max(100).refine((valor) => valor.split(/\s+/u).length <= 8),
  texto: z.string().trim().min(1).max(450),
  legenda: z.string().trim().min(1).max(900)
}).strict();
const opcoesSchema = z.tuple([opcao, opcao]).superRefine(([a, b], ctx) => {
  const normalizar = (texto: string) => texto.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (normalizar(a.gancho) === normalizar(b.gancho) || normalizar(a.texto) === normalizar(b.texto)) {
    ctx.addIssue({ code: 'custom', message: 'As duas propostas precisam ser diferentes' });
  }
});
const entreguesSchema = z.array(z.number().int().positive()).nullable();

export type OpcoesPost = z.infer<typeof opcoesSchema>;
export type TarefaProposta = { tipo: 'gerar_propostas'; tenant_id: number; id: number; revisao: number };
type Escolha = 'A' | 'B';
type Estado = 'pendente' | 'pronta' | 'enviada' | 'falhou' | 'aprovada';
type Linha = RowDataPacket & {
  attempt: number; status: Estado; source_hash: string | null;
  options_json: unknown; delivered_json: unknown; chosen_option: Escolha | null;
};
type Vinculo = Pick<VínculoCanal, 'context' | 'id'>;
type Fonte = {
  texto: string; resumo: string; pilar: string | null; publico: string | null; serie: string | null;
};

async function fonte(db: TenantScopedRepository, id: number): Promise<Fonte | undefined> {
  const [rows] = await db.execute<(RowDataPacket & {
    transcription: string | null; content: string | null; summary: string | null;
    pillar: string | null; audience: string | null; suggested_series: string | null;
  })[]>(
    `SELECT transcription, content, summary, pillar, audience, suggested_series FROM tb_idea
      WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND status = 'classificada' AND deleted = 'N'`, { id }
  );
  const ideia = rows[0];
  const texto = ideia && (ideia.transcription?.trim() || ideia.content?.trim() || ideia.summary?.trim());
  if (!ideia || !texto) return undefined;
  return { texto, resumo: ideia.summary ?? '', pilar: ideia.pillar, publico: ideia.audience, serie: ideia.suggested_series };
}

function assinatura(ideia: Fonte): string {
  return createHash('sha256').update(JSON.stringify(ideia)).digest('hex');
}

async function ler(db: TenantScopedRepository, id: number): Promise<Linha | undefined> {
  const [rows] = await db.execute<Linha[]>(
    `SELECT attempt, status, source_hash, options_json, delivered_json, chosen_option FROM tb_idea_proposal
      WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND deleted = 'N'`, { id }
  );
  return rows[0];
}

async function aindaAprovador(db: TenantScopedRepository, id: number): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND id = :id
      AND channel = 'telegram' AND role = 'aprovador' AND chat_id IS NOT NULL AND deleted = 'N'`, { id }
  );
  return rows.length === 1;
}

export async function enfileirarPropostas(db: TenantScopedRepository, id: number): Promise<void> {
  await db.execute(
    `INSERT INTO tb_idea_proposal (tb_tenant_id, tb_idea_id, created_at, updated_at)
      VALUES (:tb_tenant_id, :id, UTC_TIMESTAMP(), UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE tb_idea_id = tb_idea_id`, { id }
  );
}

export function formatarPropostas(id: number, revisao: number, opcoes: OpcoesPost): string {
  const [a, b] = opcoes;
  return [
    'Duas opções de post para a ideia #' + id,
    ['Opção A · ' + a.gancho, a.texto, 'Legenda: ' + a.legenda].join('\n'),
    ['Opção B · ' + b.gancho, b.texto, 'Legenda: ' + b.legenda].join('\n'),
    'Para aprovar, envie /aprovar ' + id + '-' + revisao + ' A ou /aprovar ' + id + '-' + revisao + ' B.'
  ].join('\n\n');
}

export class PropostaService {
  constructor(private readonly pool: MarketingPool) {}

  solicitar(vinculo: Vinculo, id: number): Promise<string> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await aindaAprovador(db, vinculo.id))) return 'Só um aprovador pode solicitar propostas.';
      const ideia = await fonte(db, id);
      if (!ideia) return motivoDaRecusa(db, id);
      const atual = await ler(db, id);
      if (!atual) {
        await enfileirarPropostas(db, id);
        return 'Geração solicitada para a ideia #' + id + '.';
      }
      if (atual.status === 'aprovada') return 'A opção ' + atual.chosen_option + ' já foi aprovada para a ideia #' + id + '.';
      if (atual.status === 'enviada' && atual.source_hash === assinatura(ideia)) {
        return formatarPropostas(id, atual.attempt, opcoesSchema.parse(atual.options_json));
      }
      if (atual.status === 'pendente' || atual.status === 'pronta') return 'Propostas em processamento para a ideia #' + id + '.';
      const reaproveitar = atual.source_hash === assinatura(ideia) && atual.options_json !== null;
      await db.execute(
        `UPDATE tb_idea_proposal SET attempt = attempt + 1, status = :status, options_json = :opcoes,
          source_hash = :hash, delivered_json = NULL, updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND deleted = 'N'`,
        { id, status: reaproveitar ? 'pronta' : 'pendente', hash: reaproveitar ? atual.source_hash : null,
          opcoes: reaproveitar ? JSON.stringify(atual.options_json) : null }
      );
      return 'Nova tentativa solicitada para a ideia #' + id + '.';
    });
  }

  aprovar(vinculo: Vinculo, id: number, revisao: number, escolha: Escolha): Promise<string> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      if (!(await aindaAprovador(db, vinculo.id))) return 'Só um aprovador pode escolher uma opção.';
      const atual = await ler(db, id);
      if (!atual || atual.attempt !== revisao) return 'Proposta indisponível ou substituída.';
      if (atual.status === 'aprovada') return 'A opção ' + atual.chosen_option + ' já foi aprovada para a ideia #' + id + '.';
      const entregue = (entreguesSchema.parse(atual.delivered_json) ?? []).includes(vinculo.id);
      if (atual.status !== 'enviada' && !(atual.status === 'pronta' && entregue)) {
        return 'Ainda não há opções disponíveis para aprovar neste chat.';
      }
      const ideia = await fonte(db, id);
      if (!ideia || assinatura(ideia) !== atual.source_hash) {
        return 'A ideia mudou desde a geração. Use /gerar ' + id + ' para solicitar opções atualizadas.';
      }
      await db.execute(
        `UPDATE tb_idea_proposal SET status = 'aprovada', chosen_option = :escolha, tb_channel_link_approver_id = :vinculo,
          approved_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND deleted = 'N'`,
        { id, escolha, vinculo: vinculo.id }
      );
      await gravarDecisao(db, { job: 'aprovar_proposta', entidade: 'ideia', entidade_id: id,
        dados: { tentativa: revisao, opcao: escolha, vinculo_id: vinculo.id } });
      return 'Opção ' + escolha + ' aprovada para a ideia #' + id + '.';
    });
  }

  async pendentes(context: TenantContext): Promise<TarefaProposta[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<(RowDataPacket & { tb_idea_id: number; attempt: number })[]>(
      `SELECT tb_idea_id, attempt FROM tb_idea_proposal WHERE tb_tenant_id = :tb_tenant_id
        AND status IN ('pendente', 'pronta') AND deleted = 'N' ORDER BY tb_idea_id LIMIT 50`
    );
    return rows.map(({ tb_idea_id, attempt }) => ({ tipo: 'gerar_propostas', tenant_id: context.tenantId, id: tb_idea_id, revisao: attempt }));
  }

  preparar(context: TenantContext, tarefa: TarefaProposta) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const atual = await ler(db, tarefa.id);
      if (!atual || atual.attempt !== tarefa.revisao || !['pendente', 'pronta'].includes(atual.status)) return undefined;
      const ideia = await fonte(db, tarefa.id);
      if (!ideia || (atual.source_hash && atual.source_hash !== assinatura(ideia))) return { etapa: 'obsoleta' } as const;
      const [destinos] = await db.execute<(RowDataPacket & { id: number; chat_id: string })[]>(
        `SELECT id, chat_id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id
          AND channel = 'telegram' AND role = 'aprovador' AND chat_id IS NOT NULL AND deleted = 'N' ORDER BY id`
      );
      if (!destinos.length) return { etapa: 'sem_aprovador' } as const;
      if (atual.status === 'pronta') {
        const entregues = entreguesSchema.parse(atual.delivered_json) ?? [];
        return { etapa: 'entregar', opcoes: opcoesSchema.parse(atual.options_json),
          destinos: destinos.filter(({ id }) => !entregues.includes(id)) } as const;
      }
      return { etapa: 'gerar', ideia, hash: assinatura(ideia), config: (await lerConfigAtiva(db)).config } as const;
    });
  }

  registrar(context: TenantContext, tarefa: TarefaProposta, hash: string, dados: unknown, consumo: Consumo) {
    return inTenantTransaction(this.pool, context, async (db) => {
      const atual = await ler(db, tarefa.id);
      const ideia = await fonte(db, tarefa.id);
      await gravarUso(db, consumo);
      if (!atual || atual.attempt !== tarefa.revisao || atual.status !== 'pendente' || !ideia || assinatura(ideia) !== hash) return false;
      const opcoes = opcoesSchema.safeParse(dados);
      await gravarDecisao(db, { job: consumo.job, entidade: 'ideia', entidade_id: tarefa.id, modelo: consumo.modelo,
        dados: { tentativa: tarefa.revisao, resposta_valida: opcoes.success } });
      if (!opcoes.success) return false;
      await db.execute(
        `UPDATE tb_idea_proposal SET status = 'pronta', source_hash = :hash, options_json = :opcoes, updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND deleted = 'N'`,
        { id: tarefa.id, hash, opcoes: JSON.stringify(opcoes.data) }
      );
      return true;
    });
  }

  async confirmarEnvio(context: TenantContext, tarefa: TarefaProposta, destino: number): Promise<void> {
    await inTenantTransaction(this.pool, context, async (db) => {
      await db.execute(
        `UPDATE tb_idea_proposal SET delivered_json = JSON_ARRAY_APPEND(COALESCE(delivered_json, JSON_ARRAY()), '$', :destino),
          updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND attempt = :revisao AND status = 'pronta' AND deleted = 'N'`,
        { id: tarefa.id, revisao: tarefa.revisao, destino }
      );
    });
  }

  async finalizar(context: TenantContext, tarefa: TarefaProposta, falhou: boolean): Promise<void> {
    await inTenantTransaction(this.pool, context, async (db) => {
      await db.execute(
        `UPDATE tb_idea_proposal SET status = :status, updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND attempt = :revisao
            AND status IN ('pendente', 'pronta') AND deleted = 'N'`,
        { id: tarefa.id, revisao: tarefa.revisao, status: falhou ? 'falhou' : 'enviada' }
      );
    });
  }
}
