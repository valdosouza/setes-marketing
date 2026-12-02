import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { lerConfigAtiva } from '../config/service.js';
import type { TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, nextScopedId, TenantScopedRepository, type Parameters } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { ideiaStatus, transicaoIdeia, type IdeiaStatus } from './estados.js';
import { conferirLimiteIdeias, gravarDecisao, gravarUso, type Consumo } from './uso.js';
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
  summary: string | null; urgent: 'S' | 'N'; created_at: Date; merged_tb_idea_id: number | null;
};

function paraIdeia(linha: LinhaIdeia): Ideia {
  return {
    id: linha.id, texto: linha.content, transcricao: linha.transcription, status: linha.status,
    pilar: linha.pillar, publico: linha.audience, serie: linha.suggested_series,
    resumo: linha.summary, urgente: linha.urgent === 'S', criadaEm: linha.created_at, mescladaEm: linha.merged_tb_idea_id
  };
}

const campos = 'id, content, transcription, status, pillar, audience, suggested_series, summary, urgent, created_at, merged_tb_idea_id';

export async function lerIdeia(db: TenantScopedRepository, id: number): Promise<Ideia> {
  const [rows] = await db.execute<LinhaIdeia[]>(
    `SELECT ${campos} FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: idEditorial.parse(id) }
  );
  if (!rows[0]) throw new Error('Ideia não encontrada');
  return paraIdeia(rows[0]);
}

export async function consultarIdeias(
  db: TenantScopedRepository, input: FiltrarIdeias, focos: string[] = []
): Promise<Ideia[]> {
  const filtro = filtros.parse(input);
  const conditions = ["tb_tenant_id = :tb_tenant_id", "deleted = 'N'"];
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

function validarClassificacao(config: TenantConfig, dados: EditarIdeia) {
  if (dados.pilar && !config.pilares.some(({ id }) => id === dados.pilar)) throw new Error('Pilar fora do plano editorial');
  if (dados.publico && !config.publicos.some(({ id }) => id === dados.publico)) throw new Error('Público fora do plano editorial');
  if (dados.serie && !config.series.some(({ id }) => id === dados.serie)) throw new Error('Série fora do plano editorial');
}

async function inserir(db: TenantScopedRepository, dados: z.output<typeof criacao>, agora: Date) {
  const id = await nextScopedId(db, 'tb_idea');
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
    `UPDATE tb_idea SET status = :status, merged_tb_idea_id = :consolidada, updated_at = UTC_TIMESTAMP()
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

  criar(context: TenantContext, input: CriarIdeia): Promise<Ideia> {
    const dados = criacao.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const agora = new Date();
      await conferirLimiteIdeias(db, await lerConfigAtiva(db), agora);
      return inserir(db, dados, agora);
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
      const id = await nextScopedId(db, 'tb_idea');
      await db.execute(
        `INSERT INTO tb_idea (tb_tenant_id, id, origin, author_link_id, type, content, media_path,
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
      const filtro = papel === 'aprovador' ? '' : 'AND author_link_id = :autor';
      const [rows] = await db.execute<LinhaIdeia[]>(
        `SELECT ${campos} FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND deleted = 'N' ${filtro}
          ORDER BY created_at DESC, id DESC LIMIT 5`, { autor: vinculo.id }
      );
      return rows.map(paraIdeia);
    });
  }

  descartarDoCanal(vinculo: VínculoCanal, canal: string, id: number): Promise<boolean> {
    return inTenantTransaction(this.pool, vinculo.context, async (db) => {
      const papel = await confirmarVinculo(db, vinculo.id, canal);
      const [rows] = await db.execute<(LinhaIdeia & { author_link_id: number | null })[]>(
        `SELECT ${campos}, author_link_id FROM tb_idea
          WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`, { id: idEditorial.parse(id) }
      );
      const row = rows[0];
      if (!row || (papel !== 'aprovador' && row.author_link_id !== vinculo.id)) return false;
      if (row.status === 'descartada') return true;
      if (row.status !== 'capturada' && row.status !== 'classificada') {
        throw new RecusaCaptura('Só é possível descartar ideias capturadas ou classificadas.');
      }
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

  editar(context: TenantContext, id: number, input: EditarIdeia): Promise<Ideia> {
    const dados = edicao.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideia = await lerIdeia(db, id);
      if (ideia.status === 'usada') throw new Error('Ideia usada não pode ser editada');
      validarClassificacao((await lerConfigAtiva(db)).config, dados);
      const pedido = dados.status ?? (dados.pilar && ideia.status === 'capturada' ? 'classificada' : ideia.status);
      const estado = pedido === ideia.status ? pedido : transicaoIdeia(ideia.status, pedido);
      if (estado === 'classificada' && !(dados.pilar ?? ideia.pilar)) throw new Error('Classificação exige um pilar');
      return salvarClassificacao(db, ideia, dados, estado);
    });
  }

  mesclar(context: TenantContext, ids: number[], textoConsolidado: string): Promise<Ideia> {
    const originais = z.array(idEditorial).min(2).max(50).parse(ids);
    if (new Set(originais).size !== originais.length) throw new Error('IDs de ideias repetidos');
    const dados = criacao.parse({ texto: textoConsolidado });
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideias = await Promise.all(originais.map((id) => lerIdeia(db, id)));
      if (ideias.some(({ status }) => status !== 'capturada' && status !== 'classificada')) {
        throw new Error('A mesclagem exige ideias capturadas ou classificadas');
      }
      const agora = new Date();
      await conferirLimiteIdeias(db, await lerConfigAtiva(db), agora);
      const consolidada = await inserir(db, dados, agora);
      for (const ideia of ideias) await mudarIdeia(db, ideia, 'usada', consolidada.id);
      return consolidada;
    });
  }

  classificar(context: TenantContext, id: number, input: ClassificarIdeia, consumo: Consumo): Promise<Ideia> {
    const dados = classificacao.parse(input);
    return inTenantTransaction(this.pool, context, async (db) => {
      const ideia = await lerIdeia(db, id);
      if (ideia.status !== 'capturada') throw new Error('A classificação por IA exige uma ideia capturada');
      validarClassificacao((await lerConfigAtiva(db)).config, dados);
      const resultado = await salvarClassificacao(db, ideia, dados, transicaoIdeia(ideia.status, 'classificada'));
      await gravarUso(db, consumo);
      await gravarDecisao(db, {
        job: consumo.job, entidade: 'ideia', entidade_id: ideia.id, dados, modelo: consumo.modelo
      });
      return resultado;
    });
  }
}
