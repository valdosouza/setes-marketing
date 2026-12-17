import { createHash } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { VínculoCanal } from '../captura/canal.js';
import { lerConfigAtiva } from '../config/service.js';
import type { TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { gravarDecisao, gravarUso, type Consumo } from './uso.js';

const pilarSchema = z.enum(['ia', 'fiscal', 'produto', 'bastidores', 'projeto']);
const textoSlide = z.string().trim().min(1).max(100)
  .refine(texto => texto.split(/\s+/u).length <= 8 && !/[\p{Extended_Pictographic}\r\n]/u.test(texto));
const campos = {
  gancho: textoSlide, destaque: textoSlide, pergunta: textoSlide, legenda: z.string().trim().min(1).max(900)
};
function conferirDestaque(roteiro: { gancho: string; destaque: string }) {
  return roteiro.gancho.includes(roteiro.destaque);
}
export const textoCarrosselSchema = z.object(campos).strict().refine(conferirDestaque);
const roteiroSchema = z.object({
  ...campos, pilar: pilarSchema, serie: z.string().min(1).max(70), palavra: z.string().regex(/^[A-Z]{2,20}$/)
}).strict().refine(conferirDestaque);

const imagemSchema = z.object({
  caminho: z.string().regex(/^\d+\/[a-f0-9]{64}\.png$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), largura: z.literal(1080), altura: z.literal(1350)
});
const imagensSchema = z.tuple([imagemSchema, imagemSchema]);
const progressoSchema = z.record(z.union([z.literal(1), z.literal(2)])).nullable();
const palavras = { ia: 'PROMPT', fiscal: 'NOTA', produto: 'DEMO', bastidores: 'LEGADO', projeto: 'PROJETO' } as const;

export type RoteiroCarrossel = z.infer<typeof roteiroSchema>;
export type ImagensCarrossel = z.infer<typeof imagensSchema>;
export type TarefaCarrossel = { tipo: 'gerar_carrossel'; tenant_id: number; id: number; revisao: number };
export type AcaoCarrossel = 'aprovar' | 'ajustar' | 'descartar';
export type PedidoCarrossel = {
  ideia: string; voz: string; serie: string; palavra: string; ajuste: string | null; anterior: RoteiroCarrossel | null;
};

type Estado = 'pendente' | 'pronta' | 'enviada' | 'ajustando' | 'aprovada' | 'descartada' | 'substituida' | 'falhou';
type Linha = RowDataPacket & {
  version: number; status: Estado; source_hash: string; script_json: unknown; images_json: unknown;
  delivery_json: unknown; adjustment: string | null; decided_by: number | null;
};
type Fonte = RowDataPacket & {
  content: string | null; transcription: string | null; summary: string | null; pillar: string | null;
  suggested_series: string | null;
};
type Referencia = Pick<TarefaCarrossel, 'id' | 'revisao'>;

async function fonte(db: TenantScopedRepository, id: number): Promise<Fonte | undefined> {
  const [rows] = await db.execute<Fonte[]>(
    "SELECT content, transcription, summary, pillar, suggested_series FROM tb_idea " +
    "WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND status = 'classificada' AND deleted = 'N'", { id }
  );
  return rows[0];
}
function hashFonte(item: Fonte) {
  return createHash('sha256').update(JSON.stringify([item.content, item.transcription, item.summary, item.pillar, item.suggested_series])).digest('hex');
}
function editorial(config: TenantConfig, item: Fonte) {
  const pilar = pilarSchema.safeParse(item.pillar);
  if (!pilar.success) return undefined;
  const series = config.series.filter(s => s.pilar_id === pilar.data && s.formato === 'carrossel');
  const serie = series.find(s => s.id === item.suggested_series) ?? series[0];
  const palavra = palavras[pilar.data];
  if (!serie || !config.palavras_chave.some(p => p.palavra === palavra)) return undefined;
  return { pilar: pilar.data, serie: serie.nome, palavra };
}
async function ultimo(db: TenantScopedRepository, id: number) {
  const [rows] = await db.execute<Linha[]>(
    "SELECT * FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id AND idea_id = :id AND deleted = 'N' ORDER BY version DESC LIMIT 1", { id }
  );
  return rows[0];
}
async function clienteSetes(db: TenantScopedRepository) {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM tb_tenant WHERE id = :tb_tenant_id AND slug = 'setes' AND deleted = 'N'"
  );
  return rows.length === 1;
}
async function podeDecidir(db: TenantScopedRepository, vinculo: VínculoCanal) {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND id = :id " +
    "AND role = 'aprovador' AND channel = 'telegram' AND chat_id IS NOT NULL AND deleted = 'N'", { id: vinculo.id }
  );
  return rows.length === 1;
}
const filtro = "tb_tenant_id = :tb_tenant_id AND idea_id = :id AND version = :revisao AND deleted = 'N'";
function parametros(ref: Referencia) { return { id: ref.id, revisao: ref.revisao }; }

export async function enfileirarCarrossel(db: TenantScopedRepository, id: number, config: TenantConfig) {
  if (!(await clienteSetes(db))) return;
  const ideia = await fonte(db, id);
  if (!ideia || !editorial(config, ideia) || await ultimo(db, id)) return;
  await db.execute(
    "INSERT INTO tb_idea_carousel (tb_tenant_id, idea_id, version, status, source_hash) " +
    "VALUES (:tb_tenant_id, :id, 1, 'pendente', :hash)", { id, hash: hashFonte(ideia) }
  );
}

export class CarrosselService {
  constructor(private readonly pool: MarketingPool) {}

  solicitar(vinculo: VínculoCanal, id: number, daPropostaAprovada = false, perguntaDaArte?: string) {
    return inTenantTransaction(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode solicitar a arte.';
      if (!(await clienteSetes(db))) return 'O modelo de arte está disponível para a Setes.';
      const ideia = await fonte(db, id);
      if (!ideia) return 'A ideia precisa estar classificada antes de gerar a arte.';
      const { config } = await lerConfigAtiva(db);
      const base = editorial(config, ideia);
      if (!base) return 'Ainda não há uma série de carrossel e palavra de direct para esta ideia.';
      const atual = await ultimo(db, id);
      if (atual && atual.status !== 'falhou' && atual.status !== 'descartada') {
        return 'A arte da ideia #' + id + ' já existe (versão ' + atual.version + ', ' + atual.status + ').';
      }
      let roteiro: RoteiroCarrossel | null = null;
      if (daPropostaAprovada) {
        const [rows] = await db.execute<RowDataPacket[]>(
          "SELECT chosen_option, options_json FROM tb_idea_proposal WHERE tb_tenant_id = :tb_tenant_id " +
          "AND idea_id = :id AND status = 'aprovada' AND deleted = 'N'", { id }
        );
        const itens = z.array(z.object({ gancho: textoSlide, legenda: campos.legenda })).safeParse(rows[0]?.options_json);
        const escolhido = itens.success && itens.data[rows[0]?.chosen_option === 'B' ? 1 : 0];
        if (!escolhido) return 'Nenhuma opção de texto aprovada. Use /gerar ' + id + ' para criar o carrossel.';
        const trecho = escolhido.gancho.split(/\s+/u).slice(-2).join(' ');
        const destaque = escolhido.gancho.endsWith(trecho) ? trecho : escolhido.gancho;
        const pergunta = textoSlide.safeParse(perguntaDaArte ?? 'Quer ver como funciona na prática?');
        if (!pergunta.success) return 'A pergunta do slide final deve ter até oito palavras e caber em uma linha de texto.';
        roteiro = roteiroSchema.parse({ ...base, ...escolhido, destaque, pergunta: pergunta.data });
      }
      await db.execute(
        "INSERT INTO tb_idea_carousel (tb_tenant_id, idea_id, version, status, source_hash, script_json) " +
        "VALUES (:tb_tenant_id, :id, :versao, 'pendente', :hash, :roteiro)",
        { id, versao: (atual?.version ?? 0) + 1, hash: hashFonte(ideia), roteiro: roteiro && JSON.stringify(roteiro) }
      );
      return 'Solicitei o carrossel da ideia #' + id + '.';
    });
  }

  async pendentes(context: TenantContext, ideiaId: number | null = null): Promise<TarefaCarrossel[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<(RowDataPacket & { idea_id: number; version: number })[]>(
      "SELECT idea_id, version FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id " +
      "AND (:ideia IS NULL OR idea_id = :ideia) AND status IN ('pendente','pronta') AND deleted = 'N' ORDER BY idea_id LIMIT 50",
      { ideia: ideiaId }
    );
    return rows.map(row => ({ tipo: 'gerar_carrossel', tenant_id: context.tenantId, id: row.idea_id, revisao: row.version }));
  }

  preparar(context: TenantContext, ref: Referencia) {
    return inTenantTransaction(this.pool, context, async db => {
      const atual = await ultimo(db, ref.id);
      if (!atual || atual.version !== ref.revisao || !['pendente','pronta'].includes(atual.status)) return undefined;
      const ideia = await fonte(db, ref.id);
      if (!ideia || hashFonte(ideia) !== atual.source_hash) return { etapa: 'obsoleta' } as const;
      const roteiro = atual.script_json === null ? null : roteiroSchema.parse(atual.script_json);
      if (atual.status === 'pronta' && roteiro) {
        const [destinos] = await db.execute<(RowDataPacket & { id: number; chat_id: string })[]>(
          "SELECT id, chat_id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id " +
          "AND channel = 'telegram' AND role = 'aprovador' AND chat_id IS NOT NULL AND deleted = 'N' ORDER BY id"
        );
        const progresso = progressoSchema.parse(atual.delivery_json) ?? {};
        return { etapa: 'entregar', roteiro, imagens: imagensSchema.parse(atual.images_json),
          destinos: destinos.map(d => ({ id: d.id, chat: d.chat_id, progresso: progresso[d.id] ?? 0 })) } as const;
      }
      if (roteiro) return { etapa: 'renderizar', roteiro } as const;
      const { config } = await lerConfigAtiva(db);
      const base = editorial(config, ideia);
      if (!base) return { etapa: 'obsoleta' } as const;
      const [anteriores] = await db.execute<RowDataPacket[]>(
        "SELECT script_json FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id AND idea_id = :id " +
        "AND version < :revisao AND script_json IS NOT NULL AND deleted = 'N' ORDER BY version DESC LIMIT 1",
        parametros(ref)
      );
      const pedido: PedidoCarrossel = {
        ideia: ideia.transcription ?? ideia.content ?? ideia.summary ?? '', voz: config.voz.perfil_markdown,
        serie: base.serie, palavra: base.palavra, ajuste: atual.adjustment,
        anterior: anteriores[0] ? roteiroSchema.parse(anteriores[0].script_json) : null
      };
      return { etapa: 'gerar', base, pedido } as const;
    });
  }

  registrarRoteiro(context: TenantContext, ref: Referencia, base: Pick<RoteiroCarrossel, 'pilar' | 'serie' | 'palavra'>,
    dados: unknown, consumo: Consumo) {
    return inTenantTransaction(this.pool, context, async db => {
      await gravarUso(db, consumo);
      const parse = textoCarrosselSchema.safeParse(dados);
      const resultado = parse.success && new RegExp('\\b' + base.palavra + '\\b', 'iu').test(parse.data.legenda) &&
        /\bdirect\b/iu.test(parse.data.legenda) && !/\bcomente\b/iu.test(parse.data.legenda);
      if (!resultado || !parse.success) return false;
      const [mudou] = await db.execute<ResultSetHeader>(
        "UPDATE tb_idea_carousel SET script_json = :roteiro, updated_at = UTC_TIMESTAMP() WHERE " + filtro +
        " AND status = 'pendente' AND script_json IS NULL",
        { ...parametros(ref), roteiro: JSON.stringify(roteiroSchema.parse({ ...base, ...parse.data })) }
      );
      if (mudou.affectedRows === 1) await gravarDecisao(db, { job: 'gerar_carrossel', entidade: 'ideia',
        entidade_id: ref.id, modelo: consumo.modelo, dados: { versao: ref.revisao, serie: base.serie } });
      return mudou.affectedRows === 1;
    });
  }

  registrarImagens(context: TenantContext, ref: Referencia, imagens: ImagensCarrossel) {
    return inTenantTransaction(this.pool, context, async db => {
      const [result] = await db.execute<ResultSetHeader>(
        "UPDATE tb_idea_carousel SET status = 'pronta', images_json = :imagens, updated_at = UTC_TIMESTAMP() WHERE " +
        filtro + " AND status = 'pendente' AND script_json IS NOT NULL",
        { ...parametros(ref), imagens: JSON.stringify(imagensSchema.parse(imagens)) }
      );
      return result.affectedRows === 1;
    });
  }

  confirmarEnvio(context: TenantContext, ref: Referencia, vinculo: number, passo: 1 | 2) {
    return inTenantTransaction(this.pool, context, async db => {
      const [result] = await db.execute<ResultSetHeader>(
        "UPDATE tb_idea_carousel SET delivery_json = JSON_SET(COALESCE(delivery_json, JSON_OBJECT()), :chave, :passo), " +
        "updated_at = UTC_TIMESTAMP() WHERE " + filtro + " AND status = 'pronta'",
        { ...parametros(ref), chave: '$."' + vinculo + '"', passo }
      );
      return result.affectedRows === 1;
    });
  }

  async finalizar(context: TenantContext, ref: Referencia, falhou: boolean) {
    await inTenantTransaction(this.pool, context, async db => {
      await db.execute("UPDATE tb_idea_carousel SET status = :status, updated_at = UTC_TIMESTAMP() WHERE " +
        filtro + " AND status IN ('pendente','pronta')", { ...parametros(ref), status: falhou ? 'falhou' : 'enviada' });
    });
  }

  decidir(vinculo: VínculoCanal, ref: Referencia, acao: AcaoCarrossel) {
    return inTenantTransaction(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return { mensagem: 'Só um aprovador pode decidir.', retirar: false };
      const atual = await ultimo(db, ref.id);
      if (!atual || atual.version !== ref.revisao) return { mensagem: 'Esta versão foi substituída.', retirar: true };
      if (!['pronta','enviada'].includes(atual.status)) {
        return { mensagem: 'Esta versão está ' + atual.status + '.', retirar: !['pendente','falhou'].includes(atual.status) };
      }
      if (!(progressoSchema.parse(atual.delivery_json) ?? {})[vinculo.id]) {
        return { mensagem: 'A arte ainda não foi entregue a este chat.', retirar: false };
      }
      const ideia = await fonte(db, ref.id);
      if (!ideia || hashFonte(ideia) !== atual.source_hash) return { mensagem: 'A ideia mudou desde a geração.', retirar: true };
      const status = { aprovar: 'aprovada', ajustar: 'ajustando', descartar: 'descartada' }[acao];
      await db.execute("UPDATE tb_idea_carousel SET status = :status, decided_by = :autor, decided_at = UTC_TIMESTAMP(), " +
        "updated_at = UTC_TIMESTAMP() WHERE " + filtro, { ...parametros(ref), status, autor: vinculo.id });
      await gravarDecisao(db, { job: acao + '_carrossel', entidade: 'ideia', entidade_id: ref.id,
        dados: { versao: ref.revisao, source_hash: atual.source_hash, vinculo_id: vinculo.id } });
      const mensagem = { aprovar: 'Arte aprovada.', ajustar: 'Ajuste solicitado.', descartar: 'Arte descartada.' }[acao];
      return { mensagem, retirar: true, pedirAjuste: acao === 'ajustar' };
    });
  }

  ajustar(vinculo: VínculoCanal, ref: Referencia, texto: string) {
    return inTenantTransaction(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode ajustar a arte.';
      const ajuste = z.string().trim().min(1).max(1000).safeParse(texto);
      if (!ajuste.success) return 'Descreva o ajuste em até 1.000 caracteres.';
      const atual = await ultimo(db, ref.id);
      if (!atual || atual.version !== ref.revisao || atual.status !== 'ajustando' || atual.decided_by !== vinculo.id) {
        return 'Não há ajuste pendente desta versão para este chat.';
      }
      const ideia = await fonte(db, ref.id);
      if (!ideia || hashFonte(ideia) !== atual.source_hash) return 'A ideia mudou desde a geração.';
      await db.execute("UPDATE tb_idea_carousel SET status = 'substituida', updated_at = UTC_TIMESTAMP() WHERE " +
        filtro, parametros(ref));
      await db.execute(
        "INSERT INTO tb_idea_carousel (tb_tenant_id, idea_id, version, status, source_hash, adjustment) " +
        "VALUES (:tb_tenant_id, :id, :versao, 'pendente', :hash, :ajuste)",
        { id: ref.id, versao: ref.revisao + 1, hash: atual.source_hash, ajuste: ajuste.data }
      );
      return 'Ajuste recebido. Vou gerar a versão ' + (ref.revisao + 1) + '.';
    });
  }
}
