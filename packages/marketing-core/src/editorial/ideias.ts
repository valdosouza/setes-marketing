import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { lerConfigAtiva } from '../config/service.js';
import { erroClassificacao } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository, type Parameters } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { ideiaStatus, transicaoIdeia, type IdeiaStatus } from './estados.js';
import { auditarMcp, conferirLimiteIdeias, gravarDecisao, gravarUso, type AuditoriaMcp, type Consumo } from './uso.js';
import { RecusaCaptura, type VínculoCanal } from '../captura/canal.js';

export const idEditorial = z.number().int().positive().max(2_147_483_647);
const texto = z.string().trim().min(1).max(16_000);
const status = z.enum(ideiaStatus);
const pilar = z.string().trim().min(1).max(30);
const publico = z.string().trim().min(1).max(30);
const serie = z.string().trim().min(1).max(60);
const criacao = z.object({ texto, urgente: z.boolean().default(false) }).strict();
const captura = z.object({
  chave: z.string().min(1).max(64),
  texto: z.string().trim().max(16_000).nullable(),
  urgente: z.boolean(),
  tipo: z.enum(['texto', 'audio', 'imagem'])
}).strict();
const filtros = z.object({
  status: status.optional(),
  pilar: pilar.optional(),
  publico: publico.optional(),
  desde: z.date().optional(),
  limite: z.number().int().min(1).max(50).default(50)
}).strict();
export const classificacao = z.object({
  pilar, publico, serie, urgente: z.boolean(), resumo: z.string().trim().min(1).max(140)
}).strict();
const edicao = classificacao.partial().extend({
  status: z.enum(['capturada', 'classificada', 'descartada']).optional()
}).strict();

export { criacao as CriarIdeiaSchema, filtros as FiltrarIdeiasSchema, edicao as EditarIdeiaSchema };
export type CriarIdeia = z.input<typeof criacao>;
export type FiltrarIdeias = z.input<typeof filtros>;
export type EditarIdeia = z.input<typeof edicao>;
export type ClassificarIdeia = z.input<typeof classificacao>;
export type Ideia = {
  id: number; texto: string | null; transcricao: string | null;
  status: IdeiaStatus; pilar: string | null; publico: string | null; serie: string | null;
  resumo: string | null; urgente: boolean; criadaEm: Date; mescladaEm: number | null;
};

type LinhaIdeia = RowDataPacket & {
  id: number; content: string | null; transcription: string | null;
  status: IdeiaStatus; pillar: string | null; audience: string | null; suggested_series: string | null;
  summary: string | null; urgent: 'S' | 'N'; created_at: Date; tb_idea_merged_id: number | null;
};

function paraIdeia(linha: LinhaIdeia): Ideia {
  return {
    id: linha.id, texto: linha.content, transcricao: linha.transcription, status: linha.status,
    pilar: linha.pillar, publico: linha.audience, serie: linha.suggested_series,
    resumo: linha.summary, urgente: linha.urgent === 'S', criadaEm: linha.created_at, mescladaEm: linha.tb_idea_merged_id
  };
}

const campos = 'id, content, transcription, status, pillar, audience, suggested_series, summary, urgent, created_at, tb_idea_merged_id';

export async function lerIdeia(db: TenantScopedRepository, id: number): Promise<Ideia> {
  const [rows] = await db.execute<LinhaIdeia[]>(
    `SELECT ${campos} FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: idEditorial.parse(id) }
  );
  if (!rows[0]) throw new Error('Ideia não encontrada');
  return paraIdeia(rows[0]);
}

const temVinculo = `EXISTS (
  SELECT 1 FROM tb_post_has_idea pi
  JOIN tb_post p ON p.tb_tenant_id = pi.tb_tenant_id AND p.id = pi.tb_post_id
  WHERE pi.tb_tenant_id = tb_idea.tb_tenant_id AND pi.tb_idea_id = tb_idea.id
    AND pi.deleted = 'N' AND p.deleted = 'N' AND p.status <> 'descartado'
)`;

/** As partes de uma série têm a própria lista, em /serie. Aqui elas esconderiam as ideias de Valdo. */
const foraDeSerie = `NOT EXISTS (SELECT 1 FROM tb_idea_episode e
  WHERE e.tb_tenant_id = tb_idea.tb_tenant_id AND e.tb_idea_id = tb_idea.id)`;

export async function temPostAtivo(db: TenantScopedRepository, id: number): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND ${temVinculo}`, { id }
  );
  return rows.length > 0;
}

export async function consultarIdeias(
  db: TenantScopedRepository, input: FiltrarIdeias, focos: string[] = [], somenteSemPost = false
): Promise<Ideia[]> {
  const filtro = filtros.parse(input);
  const conditions = ["tb_tenant_id = :tb_tenant_id", "deleted = 'N'", foraDeSerie];
  if (somenteSemPost) conditions.push('NOT ' + temVinculo);
  const params: Parameters = {};
  if (filtro.status) {
    conditions.push('status = :status');
    params.status = filtro.status;
  }
  if (filtro.pilar) {
    conditions.push('pillar = :pillar');
    params.pillar = filtro.pilar;
  }
  if (filtro.publico) {
    conditions.push('audience = :audience');
    params.audience = filtro.publico;
  }
  if (filtro.desde) {
    conditions.push('created_at >= :desde');
    params.desde = filtro.desde;
  }
  const focusArgs = focos.map((foco, index) => {
    params['foco' + index] = foco;
    return ':foco' + index;
  });
  const focusOrder = focusArgs.length ? 'CASE WHEN pillar IN (' + focusArgs.join(', ') + ') THEN 0 ELSE 1 END, ' : '';
  // MySQL 8 exige um inteiro em LIMIT. O valor já foi validado entre 1 e 50.
  const [rows] = await db.execute<LinhaIdeia[]>(
    `SELECT ${campos} FROM tb_idea WHERE ${conditions.join(' AND ')}
      ORDER BY urgent DESC, ${focusOrder}created_at DESC, id DESC LIMIT ${filtro.limite}`, params
  );
  return rows.map(paraIdeia);
}

async function inserir(db: TenantScopedRepository, dados: z.output<typeof criacao>, agora: Date) {
  const id = await db.nextId('tb_idea');
  await db.execute(
    `INSERT INTO tb_idea (tb_tenant_id, id, origin, type, content, urgent, created_at, updated_at)
      VALUES (:tb_tenant_id, :id, 'manual', 'texto', :texto, :urgente, :agora, :agora)`,
    { id, texto: dados.texto, urgente: dados.urgente ? 'S' : 'N', agora }
  );
  return lerIdeia(db, id);
}

export type CriarCaptura = z.input<typeof captura>;

async function confirmarVinculo(db: TenantScopedRepository, id: number, canal: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT role FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND id = :id
      AND channel = :canal AND chat_id IS NOT NULL AND deleted = 'N'`, { id, canal }
  );
  if (!rows[0]) throw new RecusaCaptura('Chat sem vínculo ativo.');
  return rows[0].role;
}

export async function mudarIdeia(
  db: TenantScopedRepository, ideia: Ideia, statusNovo: IdeiaStatus, consolidada: number | null = null
): Promise<void> {
  await db.execute(
    `UPDATE tb_idea SET status = :status, tb_idea_merged_id = :consolidada, updated_at = UTC_TIMESTAMP()
      WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: ideia.id, status: transicaoIdeia(ideia.status, statusNovo), consolidada }
  );
}

export async function salvarClassificacao(
  db: TenantScopedRepository, ideia: Ideia, dados: EditarIdeia, estado: IdeiaStatus
): Promise<Ideia> {
  const reativada = ideia.status === 'descartada' && estado === 'capturada';
  const reabrir = reativada
    ? ", processing_revision = processing_revision + 1, classification_failures = 0, processing_failed = 'N'" : '';
  await db.execute(
    `UPDATE tb_idea SET pillar = :pilar, audience = :publico, suggested_series = :serie, summary = :resumo,
             urgent = :urgente, status = :estado, updated_at = UTC_TIMESTAMP()${reabrir}
      WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: ideia.id, pilar: dados.pilar ?? ideia.pilar, publico: dados.publico ?? ideia.publico,
      serie: dados.serie ?? ideia.serie, resumo: dados.resumo ?? ideia.resumo,
      urgente: (dados.urgente ?? ideia.urgente) ? 'S' : 'N', estado }
  );
  return lerIdeia(db, ideia.id);
}

export class IdeiaService {
  constructor(private readonly pool: MarketingPool) {}

  criar(context: TenantContext, input: CriarIdeia, auditoria?: AuditoriaMcp): Promise<Ideia> {
    const dados = criacao.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const agora = new Date();
      await conferirLimiteIdeias(db, await lerConfigAtiva(db), agora);
      const ideia = await inserir(db, dados, agora);
      await auditarMcp(db, auditoria, {
        job: 'ideas_add', entidade: 'ideia', entidade_id: ideia.id, dados: { urgente: ideia.urgente }
      });
      return ideia;
    });
  }

  capturar(
    vinculo: VínculoCanal, canal: string, input: CriarCaptura, guardar?: () => Promise<string>
  ): Promise<number> {
    const dados = captura.parse(input);
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      await confirmarVinculo(db, vinculo.id, canal);
      const [anterior] = await db.execute<RowDataPacket[]>(
        `SELECT id FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND origin = :canal
          AND channel_message_id = :chave AND deleted = 'N'`, { canal, chave: dados.chave }
      );
      if (anterior[0]) return Number(anterior[0].id);
      const agora = new Date();
      await conferirLimiteIdeias(db, await lerConfigAtiva(db), agora);
      const caminho = guardar ? await guardar() : null;
      if (dados.tipo === 'texto' ? !dados.texto || caminho !== null : !caminho) {
        throw new RecusaCaptura('A mensagem não contém uma ideia válida.');
      }
      const id = await db.nextId('tb_idea');
      await db.execute(
        `INSERT INTO tb_idea (tb_tenant_id, id, origin, tb_channel_link_author_id, type, content, media_path,
          urgent, channel_message_id, created_at, updated_at)
          VALUES (:tb_tenant_id, :id, :canal, :autor, :tipo, :texto, :caminho, :urgente, :chave, :agora, :agora)`,
        { id, canal, autor: vinculo.id, tipo: dados.tipo, texto: dados.texto, caminho,
          urgente: dados.urgente ? 'S' : 'N', chave: dados.chave, agora }
      );
      return id;
    });
  }

  ultimasDoCanal(vinculo: VínculoCanal, canal: string): Promise<Ideia[]> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      const papel = await confirmarVinculo(db, vinculo.id, canal);
      const filtro = papel === 'aprovador' ? '' : 'AND tb_channel_link_author_id = :autor';
      const [rows] = await db.execute<LinhaIdeia[]>(
        `SELECT ${campos} FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND deleted = 'N' AND ${foraDeSerie} ${filtro}
          ORDER BY created_at DESC, id DESC LIMIT 5`, { autor: vinculo.id }
      );
      return rows.map(paraIdeia);
    });
  }

  descartarDoCanal(vinculo: VínculoCanal, canal: string, id: number): Promise<boolean> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      const papel = await confirmarVinculo(db, vinculo.id, canal);
      const [rows] = await db.execute<(LinhaIdeia & { tb_channel_link_author_id: number | null })[]>(
        `SELECT ${campos}, tb_channel_link_author_id FROM tb_idea
          WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`, { id: idEditorial.parse(id) }
      );
      const row = rows[0];
      if (!row || (papel !== 'aprovador' && row.tb_channel_link_author_id !== vinculo.id)) return false;
      if (row.status === 'descartada') return true;
      if (row.status !== 'capturada' && row.status !== 'classificada') {
        throw new RecusaCaptura('Só é possível descartar ideias capturadas ou classificadas.');
      }
      if (await temPostAtivo(db, id)) throw new RecusaCaptura('Ideia vinculada a um post ativo');
      await mudarIdeia(db, paraIdeia(row), 'descartada');
      return true;
    });
  }

  obter(context: TenantContext, id: number): Promise<Ideia> {
    return lerIdeia(new TenantScopedRepository(this.pool, context), id);
  }

  listar(context: TenantContext, filtro: FiltrarIdeias = {}): Promise<Ideia[]> {
    return consultarIdeias(new TenantScopedRepository(this.pool, context), filtro);
  }

  editar(context: TenantContext, id: number, input: EditarIdeia, auditoria?: AuditoriaMcp): Promise<Ideia> {
    const dados = edicao.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideia = await lerIdeia(db, id);
      if (ideia.status === 'usada') throw new Error('Ideia usada não pode ser editada');
      const erro = erroClassificacao((await lerConfigAtiva(db)).config, {
        pilar: dados.pilar ?? ideia.pilar, publico: dados.publico ?? ideia.publico, serie: dados.serie ?? ideia.serie
      });
      if (erro) throw new Error(erro);
      const pedido = dados.status ?? (dados.pilar && ideia.status === 'capturada' ? 'classificada' : ideia.status);
      if (pedido !== ideia.status && (ideia.status === 'em_pauta' || await temPostAtivo(db, id))) {
        throw new Error('Ideia vinculada a um post ativo');
      }
      const estado = pedido === ideia.status ? pedido : transicaoIdeia(ideia.status, pedido);
      if (estado === 'classificada' && !(dados.pilar ?? ideia.pilar)) throw new Error('Classificação exige um pilar');
      const atualizada = await salvarClassificacao(db, ideia, dados, estado);
      const { status, pilar, publico, serie, urgente } = atualizada;
      await auditarMcp(db, auditoria, {
        job: 'ideas_update', entidade: 'ideia', entidade_id: id, dados: { status, pilar, publico, serie, urgente }
      });
      return atualizada;
    });
  }

  mesclar(context: TenantContext, ids: number[], textoConsolidado: string, auditoria?: AuditoriaMcp): Promise<Ideia> {
    const originais = z.array(idEditorial).min(2).max(50).parse(ids);
    if (new Set(originais).size !== originais.length) throw new Error('IDs de ideias repetidos');
    const dados = criacao.parse({ texto: textoConsolidado });
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideias = await Promise.all(originais.map((id) => lerIdeia(db, id)));
      if (ideias.some(({ status }) => status !== 'capturada' && status !== 'classificada')) {
        throw new Error('A mesclagem exige ideias capturadas ou classificadas');
      }
      for (const ideia of ideias) {
        if (await temPostAtivo(db, ideia.id)) throw new Error('Ideia vinculada a um post ativo');
      }
      const agora = new Date();
      await conferirLimiteIdeias(db, await lerConfigAtiva(db), agora);
      const consolidada = await inserir(db, dados, agora);
      for (const ideia of ideias) await mudarIdeia(db, ideia, 'usada', consolidada.id);
      await auditarMcp(db, auditoria, {
        job: 'ideas_merge', entidade: 'ideia', entidade_id: consolidada.id, dados: { originais }
      });
      return consolidada;
    });
  }

  classificar(context: TenantContext, id: number, input: ClassificarIdeia, consumo: Consumo): Promise<Ideia> {
    const dados = classificacao.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideia = await lerIdeia(db, id);
      if (ideia.status !== 'capturada') throw new Error('A classificação por IA exige uma ideia capturada');
      const erro = erroClassificacao((await lerConfigAtiva(db)).config, dados);
      if (erro) throw new Error(erro);
      const resultado = await salvarClassificacao(db, ideia, dados, transicaoIdeia(ideia.status, 'classificada'));
      await gravarUso(db, consumo);
      await gravarDecisao(db, {
        job: consumo.job, entidade: 'ideia', entidade_id: ideia.id, dados, modelo: consumo.modelo
      });
      return resultado;
    });
  }
}
