import { createHash } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { VínculoCanal } from '../captura/canal.js';
import { lerConfigAtiva } from '../config/service.js';
import { palavraDirect, type TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { gravarDecisao, gravarUso, type Consumo } from './uso.js';
import { motivoDaRecusa } from './recusa.js';
import { lerEpisodio, soltarEmOrdem, type Episodio } from './episodio.js';
import { descreverQuando, marcarSaida, postMarcadoDaIdeia, reabrirPost } from './vaga.js';

const textoSlide = z.string().trim().min(1).max(100)
  .refine(texto => texto.split(/\s+/u).length <= 8 && !/[\p{Extended_Pictographic}\r\n]/u.test(texto));
const semEmoji = (texto: string) => !/\p{Extended_Pictographic}/u.test(texto);
const texto = (caracteres: number, palavras: number) => z.string().trim().min(1).max(caracteres)
  .refine(valor => semEmoji(valor) && valor.split(/\s+/u).length <= palavras);
const titulo = texto(60, 8);
const slideSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('texto'), titulo, corpo: texto(220, 35) }).strict(),
  z.object({ tipo: z.literal('lista'), titulo, itens: z.array(texto(44, 7)).min(3).max(4) }).strict(),
  z.object({ tipo: z.literal('comparacao'), titulo, antes: texto(90, 14), depois: texto(90, 14),
    // Ex.: "Antes" e "Hoje", para contar um fato. Sem rótulos, a comparação é um conselho.
    rotulos: z.tuple([texto(16, 3), texto(16, 3)]).optional() }).strict(),
  z.object({ tipo: z.literal('prompt'), titulo, prompt: texto(260, 45) }).strict()
]);
export const figurasCapa = [
  'nota', 'calendario', 'conversa', 'codigo', 'celular', 'estoque', 'grafico', 'migracao', 'contrato',
  'doces', 'pizza', 'oficina', 'mercado', 'caminhao', 'maquininha', 'nuvem', 'grafo'
] as const;
const conteudo = { figura: z.enum(figurasCapa), slides: z.array(slideSchema).length(3) };
const conteudoSchema = z.object(conteudo);
const campos = {
  gancho: textoSlide, destaque: textoSlide, pergunta: textoSlide, legenda: z.string().trim().min(1).max(1500)
};
export function conferirDestaque(roteiro: { gancho: string; destaque: string }) {
  return roteiro.gancho.includes(roteiro.destaque);
}
/** A legenda termina no convite do direct, com a palavra da série. */
export function legendaConvida(legenda: string, palavra: string) {
  return new RegExp('\\b' + palavra + '\\b', 'iu').test(legenda) && /\bdirect\b/iu.test(legenda) && !/\bcomente\b/iu.test(legenda);
}
// A IA às vezes escreve o destaque diferente do gancho. O fim do gancho vira o destaque, sem perder a geração.
export const textoCarrosselSchema = z.object({ ...campos, ...conteudo }).strict().transform(texto =>
  conferirDestaque(texto) ? texto : { ...texto, destaque: texto.gancho.match(/\S+(?:\s+\S+)?$/u)?.[0] ?? texto.gancho });
const roteiroSchema = z.object({
  ...campos, pilar: z.string().min(1).max(30), serie: z.string().min(1).max(70), serie_id: z.string().min(1).max(60).optional(),
  palavra: palavraDirect,
  // As artes anteriores aos cinco slides não têm estes dois campos.
  figura: conteudo.figura.optional(), slides: conteudo.slides.optional()
}).strict().refine(conferirDestaque);

const imagemSchema = z.object({
  caminho: z.string().regex(/^\d+\/[a-f0-9]{64}\.png$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), largura: z.literal(1080), altura: z.literal(1350)
});
// Duas imagens nas artes antigas, cinco nas atuais. O Instagram e o Telegram aceitam até dez.
const imagensSchema = z.array(imagemSchema).min(2).max(10);
const progressoSchema = z.record(z.union([z.literal(1), z.literal(2)])).nullable();

export type RoteiroCarrossel = z.infer<typeof roteiroSchema>;
export type FiguraCapa = (typeof figurasCapa)[number];
export type SlideConteudo = z.infer<typeof slideSchema>;
export type ImagensCarrossel = z.infer<typeof imagensSchema>;
export type TarefaCarrossel = { tipo: 'gerar_carrossel'; tenant_id: number; id: number; revisao: number };
export type ResultadoDecisao = {
  mensagem: string; retirar: boolean; pedirAjuste?: boolean; aprovada?: boolean;
  /** A aprovação já marcou o dia e a hora de sair. */
  agendada?: boolean;
};
/** O que `/revisar ID` manda de novo. Sem `arte`, só a mensagem. */
export type Reenvio = {
  mensagem: string;
  arte?: { versao: number; imagens: ImagensCarrossel; legenda: string; pede?: 'decisao' | 'ajuste' };
};
export type AcaoCarrossel = 'aprovar' | 'ajustar' | 'descartar';
export type PedidoCarrossel = {
  ideia: string; voz: string; pilar: string; serie: string; palavra: string; ajuste: string | null; anterior: RoteiroCarrossel | null;
  /** Lugar na série, ex.: "princípio 3 de 8". Não aparece na arte. Nada quando o post é avulso. */
  parte: string | null;
  /** Texto já aprovado na proposta. A geração só acrescenta a figura e os slides do meio. */
  aprovado: Pick<RoteiroCarrossel, 'gancho' | 'pergunta' | 'legenda'> | null;
};

type Estado = 'pendente' | 'pronta' | 'enviada' | 'ajustando' | 'aprovada' | 'descartada' | 'substituida' | 'falhou';
type Linha = RowDataPacket & {
  version: number; status: Estado; source_hash: string; script_json: unknown; images_json: unknown;
  delivery_json: unknown; adjustment: string | null; tb_channel_link_decider_id: number | null;
};
type Fonte = RowDataPacket & {
  content: string | null; transcription: string | null; summary: string | null; pillar: string | null;
  suggested_series: string | null;
};
type Referencia = Pick<TarefaCarrossel, 'id' | 'revisao'>;

export async function fonte(db: TenantScopedRepository, id: number): Promise<Fonte | undefined> {
  const [rows] = await db.execute<Fonte[]>(
    "SELECT content, transcription, summary, pillar, suggested_series FROM tb_idea " +
    // A ideia que já entrou na semana continua podendo receber e aprovar a arte.
    "WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND status IN ('classificada','em_pauta') AND deleted = 'N'", { id }
  );
  return rows[0];
}
export function hashFonte(item: Fonte) {
  return createHash('sha256').update(JSON.stringify([item.content, item.transcription, item.summary, item.pillar, item.suggested_series])).digest('hex');
}
/** Série, pilar e palavra de direct da arte. Nada quando o assunto não tem série de carrossel. */
export function serieDaArte(config: TenantConfig, item: Pick<Fonte, 'pillar' | 'suggested_series'>) {
  const series = config.series.filter(s => s.pilar_id === item.pillar && s.formato === 'carrossel');
  const serie = series.find(s => s.id === item.suggested_series) ?? series.find(s => !s.em_partes);
  const palavra = config.arte?.palavras.find(p => p.serie === serie?.id)?.palavra;
  if (!serie || !palavra || !config.palavras_chave.some(p => p.palavra === palavra)) return undefined;
  return { pilar: serie.pilar_id, serie: serie.nome, serie_id: serie.id, palavra };
}
function roteiroPronto(base: NonNullable<ReturnType<typeof serieDaArte>>, episodio: Episodio | undefined): RoteiroCarrossel | null {
  return episodio?.roteiro ? roteiroSchema.parse({ ...base, ...textoCarrosselSchema.parse(episodio.roteiro) }) : null;
}
async function ultimo(db: TenantScopedRepository, id: number) {
  const [rows] = await db.execute<Linha[]>(
    "SELECT * FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND deleted = 'N' ORDER BY version DESC LIMIT 1", { id }
  );
  return rows[0];
}

// O conteúdo de uma versão nunca muda. Só `revisar` substitui uma versão aprovada, e recusa se um post já depende dela.
export async function lerArteAprovada(db: TenantScopedRepository, id: number, config: TenantConfig) {
  const atual = await ultimo(db, id);
  if (atual?.status !== 'aprovada') throw new Error('A ideia não tem arte aprovada');
  const roteiro = roteiroSchema.parse(atual.script_json);
  // As artes anteriores à revisão de 2026-12-31 guardam só o nome da série.
  const serie = roteiro.serie_id ??
    config.series.find(s => s.nome === roteiro.serie && s.pilar_id === roteiro.pilar && s.formato === 'carrossel')?.id;
  if (!serie) throw new Error('Série fora do plano editorial');
  return { ideia_id: id, versao: atual.version, serie };
}

/** Última versão da arte com o que vai ao ar. Só a versão aprovada tem conteúdo definitivo. */
export async function lerVersaoDaArte(db: TenantScopedRepository, id: number) {
  const atual = await ultimo(db, id);
  if (!atual) return undefined;
  const { version, source_hash } = atual;
  if (atual.status !== 'aprovada') return { version, source_hash, status: atual.status };
  return { version, source_hash, status: atual.status, decisor: atual.tb_channel_link_decider_id, imagens: imagensSchema.parse(atual.images_json),
    legenda: roteiroSchema.parse(atual.script_json).legenda };
}

export function lerRoteiroDaArte(json: unknown) {
  const { gancho, destaque, pergunta, legenda, palavra, slides } = roteiroSchema.parse(json);
  return { roteiro: { gancho, destaque, pergunta, ...(slides ? { slides } : {}) }, legenda, palavra_chave: palavra };
}

export async function ideiasComArteAprovada(db: TenantScopedRepository): Promise<Set<number>> {
  const [rows] = await db.execute<(RowDataPacket & { tb_idea_id: number })[]>(
    "SELECT c.tb_idea_id FROM tb_idea_carousel c JOIN tb_idea i ON i.tb_tenant_id = c.tb_tenant_id AND i.id = c.tb_idea_id " +
    "WHERE c.tb_tenant_id = :tb_tenant_id AND c.status = 'aprovada' AND c.deleted = 'N' AND i.status = 'classificada'"
  );
  return new Set(rows.map(row => row.tb_idea_id));
}
export async function podeDecidir(db: TenantScopedRepository, vinculo: VínculoCanal) {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM tb_channel_link WHERE tb_tenant_id = :tb_tenant_id AND id = :id " +
    "AND role = 'aprovador' AND channel = 'telegram' AND chat_id IS NOT NULL AND deleted = 'N'", { id: vinculo.id }
  );
  return rows.length === 1;
}
const filtro = "tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND version = :revisao AND deleted = 'N'";
function parametros(ref: Referencia) { return { id: ref.id, revisao: ref.revisao }; }

async function marcarEntrega(db: TenantScopedRepository, ref: Referencia, vinculo: number, passo: 1 | 2, estado: 'pronta' | 'enviada') {
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE tb_idea_carousel SET delivery_json = JSON_SET(COALESCE(delivery_json, JSON_OBJECT()), :chave, :passo), " +
    "updated_at = UTC_TIMESTAMP() WHERE " + filtro + " AND status = :estado",
    { ...parametros(ref), chave: '$."' + vinculo + '"', passo, estado }
  );
  return result.affectedRows === 1;
}
async function criarAjuste(db: TenantScopedRepository, ref: Referencia, hash: string, ajuste: string) {
  await db.execute("UPDATE tb_idea_carousel SET status = 'substituida', updated_at = UTC_TIMESTAMP() WHERE " + filtro, parametros(ref));
  await db.execute(
    "INSERT INTO tb_idea_carousel (tb_tenant_id, tb_idea_id, version, status, source_hash, adjustment, created_at, updated_at) " +
    "VALUES (:tb_tenant_id, :id, :versao, 'pendente', :hash, :ajuste, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
    { id: ref.id, versao: ref.revisao + 1, hash, ajuste }
  );
}
async function lerPublicacao(db: TenantScopedRepository, ref: Referencia) {
  const [rows] = await db.execute<(RowDataPacket & { status: 'pendente' | 'publicada' | 'falhou'; container_id: string | null })[]>(
    "SELECT status, container_id FROM tb_idea_carousel_publication WHERE tb_tenant_id = :tb_tenant_id " +
    "AND tb_idea_carousel_idea_id = :id AND tb_idea_carousel_version = :revisao AND deleted = 'N'", parametros(ref)
  );
  return rows[0];
}

export async function enfileirarCarrossel(db: TenantScopedRepository, id: number, config: TenantConfig) {
  const ideia = await fonte(db, id);
  const base = ideia && serieDaArte(config, ideia);
  if (!base || await ultimo(db, id)) return;
  const roteiro = roteiroPronto(base, await lerEpisodio(db, id));
  await db.execute(
    "INSERT INTO tb_idea_carousel (tb_tenant_id, tb_idea_id, version, status, source_hash, script_json, created_at, updated_at) " +
    "VALUES (:tb_tenant_id, :id, 1, 'pendente', :hash, :roteiro, UTC_TIMESTAMP(), UTC_TIMESTAMP())",
    { id, hash: hashFonte(ideia), roteiro: roteiro && JSON.stringify(roteiro) }
  );
}

export class CarrosselService {
  constructor(private readonly pool: MarketingPool, private readonly relogio: () => Date = () => new Date()) {}

  solicitar(vinculo: VínculoCanal, id: number, daPropostaAprovada = false, perguntaDaArte?: string) {
    return inTenantTransaction(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode solicitar a arte.';
      const ideia = await fonte(db, id);
      if (!ideia) return motivoDaRecusa(db, id);
      const { config } = await lerConfigAtiva(db);
      if (!config.arte) return 'O modelo de arte não está habilitado para este cliente.';
      const base = serieDaArte(config, ideia);
      if (!base) return 'Ainda não há uma série de carrossel e palavra de direct para esta ideia.';
      const atual = await ultimo(db, id);
      if (atual && atual.status !== 'falhou' && atual.status !== 'descartada') {
        return 'A arte da ideia #' + id + ' já existe (versão ' + atual.version + ', ' + atual.status + '). Para receber de novo, mande /revisar ' + id + '.';
      }
      let roteiro: RoteiroCarrossel | null = null;
      if (daPropostaAprovada) {
        const [rows] = await db.execute<RowDataPacket[]>(
          "SELECT chosen_option, options_json FROM tb_idea_proposal WHERE tb_tenant_id = :tb_tenant_id " +
          "AND tb_idea_id = :id AND status = 'aprovada' AND deleted = 'N'", { id }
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
      // Uma parte da série volta ao texto escrito para ela, menos quando Valdo recusou ou mandou ajustar esse texto.
      if (!roteiro && (!atual || (atual.status === 'falhou' && !atual.adjustment))) roteiro = roteiroPronto(base, await lerEpisodio(db, id));
      await db.execute(
        "INSERT INTO tb_idea_carousel (tb_tenant_id, tb_idea_id, version, status, source_hash, script_json, adjustment, " +
        "created_at, updated_at) VALUES (:tb_tenant_id, :id, :versao, 'pendente', :hash, :roteiro, :ajuste, " +
        "UTC_TIMESTAMP(), UTC_TIMESTAMP())",
        // A nova tentativa depois de uma falha mantém o ajuste pedido pelo aprovador.
        { id, versao: (atual?.version ?? 0) + 1, hash: hashFonte(ideia), roteiro: roteiro && JSON.stringify(roteiro),
          ajuste: !roteiro && atual?.status === 'falhou' ? atual.adjustment : null }
      );
      return 'Solicitei o carrossel da ideia #' + id + '.';
    });
  }

  async pendentes(context: TenantContext, ideiaId: number | null = null): Promise<TarefaCarrossel[]> {
    const db = new TenantScopedRepository(this.pool, context);
    const [rows] = await db.execute<(RowDataPacket & { tb_idea_id: number; version: number })[]>(
      "SELECT tb_idea_id, version FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id " +
      "AND (:ideia IS NULL OR tb_idea_id = :ideia) AND status IN ('pendente','pronta') AND deleted = 'N' ORDER BY tb_idea_id LIMIT 50",
      { ideia: ideiaId }
    );
    return rows.map(row => ({ tipo: 'gerar_carrossel', tenant_id: context.tenantId, id: row.tb_idea_id, revisao: row.version }));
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
        const marcado = await postMarcadoDaIdeia(db, ref.id);
        const quando = marcado && descreverQuando(marcado.quando, (await lerConfigAtiva(db)).fuso);
        return { etapa: 'entregar', quando, roteiro, imagens: imagensSchema.parse(atual.images_json),
          destinos: destinos.map(d => ({ id: d.id, chat: d.chat_id, progresso: progresso[d.id] ?? 0 })) } as const;
      }
      if (roteiro?.slides) return { etapa: 'renderizar', roteiro } as const;
      const { config } = await lerConfigAtiva(db);
      const base = serieDaArte(config, ideia);
      if (!base) return { etapa: 'obsoleta' } as const;
      const episodio = await lerEpisodio(db, ref.id);
      const [anteriores] = await db.execute<RowDataPacket[]>(
        "SELECT script_json FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id " +
        "AND version < :revisao AND script_json IS NOT NULL AND deleted = 'N' ORDER BY version DESC LIMIT 1",
        parametros(ref)
      );
      const pedido: PedidoCarrossel = {
        ideia: ideia.transcription ?? ideia.content ?? ideia.summary ?? '', voz: config.voz.perfil_markdown,
        pilar: base.pilar, serie: base.serie, palavra: base.palavra, ajuste: atual.adjustment,
        anterior: anteriores[0] ? roteiroSchema.parse(anteriores[0].script_json) : null,
        parte: episodio?.rotulo ?? null,
        aprovado: roteiro && { gancho: roteiro.gancho, pergunta: roteiro.pergunta, legenda: roteiro.legenda }
      };
      return { etapa: 'gerar', base, pedido } as const;
    });
  }

  registrarRoteiro(context: TenantContext, ref: Referencia, base: Pick<RoteiroCarrossel, 'pilar' | 'serie' | 'serie_id' | 'palavra'>,
    dados: unknown, consumo: Consumo) {
    return inTenantTransaction(this.pool, context, async db => {
      await gravarUso(db, consumo);
      const atual = await ultimo(db, ref.id);
      if (!atual || atual.version !== ref.revisao || atual.status !== 'pendente') return false;
      let roteiro: RoteiroCarrossel;
      if (atual.script_json !== null) {
        // O texto aprovado na proposta fica como está. Da geração só entram a figura e os slides do meio.
        const aprovado = roteiroSchema.parse(atual.script_json);
        const parse = conteudoSchema.safeParse(dados);
        if (aprovado.slides || !parse.success) return false;
        roteiro = { ...aprovado, ...parse.data };
      } else {
        const parse = textoCarrosselSchema.safeParse(dados);
        if (!parse.success || !legendaConvida(parse.data.legenda, base.palavra)) return false;
        roteiro = { ...base, ...parse.data };
      }
      const [mudou] = await db.execute<ResultSetHeader>(
        "UPDATE tb_idea_carousel SET script_json = :roteiro, updated_at = UTC_TIMESTAMP() WHERE " + filtro +
        " AND status = 'pendente'",
        { ...parametros(ref), roteiro: JSON.stringify(roteiroSchema.parse(roteiro)) }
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
      return marcarEntrega(db, ref, vinculo, passo, 'pronta');
    });
  }

  async finalizar(context: TenantContext, ref: Referencia, falhou: boolean) {
    await inTenantTransaction(this.pool, context, async db => {
      await db.execute("UPDATE tb_idea_carousel SET status = :status, updated_at = UTC_TIMESTAMP() WHERE " +
        filtro + " AND status IN ('pendente','pronta')", { ...parametros(ref), status: falhou ? 'falhou' : 'enviada' });
    });
  }

  decidir(vinculo: VínculoCanal, ref: Referencia, acao: AcaoCarrossel): Promise<ResultadoDecisao> {
    return inTenantTransaction<ResultadoDecisao>(this.pool, vinculo.context, async db => {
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
      await db.execute("UPDATE tb_idea_carousel SET status = :status, tb_channel_link_decider_id = :autor, decided_at = UTC_TIMESTAMP(), " +
        "updated_at = UTC_TIMESTAMP() WHERE " + filtro, { ...parametros(ref), status, autor: vinculo.id });
      await gravarDecisao(db, { job: acao + '_carrossel', entidade: 'ideia', entidade_id: ref.id,
        dados: { versao: ref.revisao, source_hash: atual.source_hash, vinculo_id: vinculo.id } });
      const mensagem = { aprovar: 'Arte aprovada.', ajustar: 'Ajuste solicitado.', descartar: 'Arte descartada.' }[acao];
      const resposta = { mensagem, retirar: true, pedirAjuste: acao === 'ajustar', aprovada: acao === 'aprovar', agendada: false };
      const marcado = acao === 'ajustar' ? undefined : await postMarcadoDaIdeia(db, ref.id);
      // A parte aprovada fora da agenda não pede escolha de dia: a série a recoloca na ordem.
      const naSerie = acao === 'aprovar' && await lerEpisodio(db, ref.id)
        ? { ...resposta, agendada: true, mensagem: mensagem + ' Ela entra no próximo dia livre da série. Veja em /serie.' } : undefined;
      if (!marcado) return naSerie ?? resposta;
      if (acao === 'descartar') {
        const seguintes = await soltarEmOrdem(db, marcado);
        return { ...resposta, mensagem: mensagem + ' O dia ficou livre na agenda.' + (seguintes ? ' A série espera nesta parte.' : '') };
      }
      if (marcado.quando <= this.relogio()) {
        await soltarEmOrdem(db, marcado);
        return naSerie ?? { ...resposta, mensagem: mensagem + ' A hora marcada já tinha passado.' };
      }
      // Na agenda, a aprovação autoriza a saída no dia. A mensagem da arte avisa isso antes do toque.
      await marcarSaida(db, marcado, ref.revisao);
      const quando = descreverQuando(marcado.quando, (await lerConfigAtiva(db)).fuso);
      return { ...resposta, agendada: true, mensagem: mensagem + ' Sai ' + quando + '. Para tirar, mande /tirar ' + ref.id + '.' };
    });
  }

  ajustar(vinculo: VínculoCanal, ref: Referencia, texto: string) {
    return inTenantTransaction(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode ajustar a arte.';
      const ajuste = z.string().trim().min(1).max(1000).safeParse(texto);
      if (!ajuste.success) return 'Descreva o ajuste em até 1.000 caracteres.';
      const atual = await ultimo(db, ref.id);
      if (!atual || atual.version !== ref.revisao || atual.status !== 'ajustando' || atual.tb_channel_link_decider_id !== vinculo.id) {
        return 'Não há ajuste pendente desta versão para este chat. Para mudar assim mesmo, mande /revisar ' + ref.id + ' e a mudança.';
      }
      const ideia = await fonte(db, ref.id);
      if (!ideia || hashFonte(ideia) !== atual.source_hash) return 'A ideia mudou desde a geração.';
      await criarAjuste(db, ref, atual.source_hash, ajuste.data);
      return 'Ajuste recebido. Vou gerar a versão ' + (ref.revisao + 1) + '.';
    });
  }

  /** A última versão, para mandar de novo a quem pediu. Não muda o estado da arte. */
  reenviar(vinculo: VínculoCanal, id: number): Promise<Reenvio> {
    return inTenantTransaction<Reenvio>(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return { mensagem: 'Só um aprovador pode revisar a arte.' };
      const atual = await ultimo(db, id);
      if (!atual) {
        return { mensagem: await fonte(db, id) ? 'A ideia #' + id + ' ainda não tem arte. Mande /gerar ' + id + '.' : await motivoDaRecusa(db, id) };
      }
      const nome = 'Arte da ideia #' + id + ' · versão ' + atual.version;
      if (atual.status === 'pendente' || atual.status === 'pronta') return { mensagem: nome + ' está em preparo. Ela chega aqui sozinha.' };
      if (atual.status === 'falhou') return { mensagem: nome + ' falhou. Mande /gerar ' + id + ' para tentar de novo.' };
      const arte = { versao: atual.version, imagens: imagensSchema.parse(atual.images_json), legenda: roteiroSchema.parse(atual.script_json).legenda };
      const mudar = ' Para mudar, mande /revisar ' + id + ' e a mudança.';
      const marcado = await postMarcadoDaIdeia(db, id);
      const quando = marcado && descreverQuando(marcado.quando, (await lerConfigAtiva(db)).fuso);
      if (atual.status === 'enviada') {
        // Quem entrou depois da entrega também passa a poder decidir, porque a arte chega a ele agora.
        await marcarEntrega(db, { id, revisao: atual.version }, vinculo.id, 2, 'enviada');
        return { mensagem: nome + (quando ? '\nSe você aprovar, sai ' + quando + '.' : ''), arte: { ...arte, pede: 'decisao' } };
      }
      if (atual.status === 'ajustando') {
        const meu = atual.tb_channel_link_decider_id === vinculo.id;
        return { mensagem: nome + (meu ? '\nEspera você dizer o que mudar.' : '\nOutro aprovador está ajustando.'),
          arte: meu ? { ...arte, pede: 'ajuste' } : arte };
      }
      if (atual.status === 'descartada') return { mensagem: nome + '\nVocê descartou.' + mudar, arte };
      const publicacao = await lerPublicacao(db, { id, revisao: atual.version });
      const situacao = publicacao?.status === 'publicada' ? 'Já está no Instagram.'
        : publicacao?.status === 'pendente' ? 'A publicação está em andamento.'
          : 'Aprovada' + (quando ? '. Sai ' + quando : '') + '.' + mudar;
      return { mensagem: nome + '\n' + situacao, arte };
    });
  }

  /** Cria outra versão com a mudança pedida, mesmo de uma arte aprovada. A nova precisa de aprovação para sair. */
  revisar(vinculo: VínculoCanal, id: number, texto: string): Promise<string> {
    return inTenantTransaction(this.pool, vinculo.context, async db => {
      if (!(await podeDecidir(db, vinculo))) return 'Só um aprovador pode revisar a arte.';
      const ajuste = z.string().trim().min(1).max(1000).safeParse(texto);
      if (!ajuste.success) return 'Descreva a mudança em até 1.000 caracteres.';
      const ideia = await fonte(db, id);
      if (!ideia) return motivoDaRecusa(db, id);
      const atual = await ultimo(db, id);
      if (!atual) return 'A ideia #' + id + ' ainda não tem arte. Mande /gerar ' + id + '.';
      if (atual.status === 'pendente' || atual.status === 'pronta') {
        return 'A versão ' + atual.version + ' está em preparo. Espere ela chegar para pedir a mudança.';
      }
      const ref = { id, revisao: atual.version };
      const publicacao = await lerPublicacao(db, ref);
      if (publicacao && publicacao.status !== 'falhou') return 'A publicação desta arte já começou. Não dá mais para mudar.';
      // Com um envio em dúvida, outra versão poderia repetir um post que já saiu.
      if (publicacao?.container_id) return 'Não sei se esta arte já saiu. Mande /publicar ' + id + ' para eu conferir antes de mudar.';
      const marcado = await postMarcadoDaIdeia(db, id);
      const [dependentes] = await db.execute<(RowDataPacket & { id: number })[]>(
        "SELECT id FROM tb_post WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :id AND tb_idea_carousel_version = :revisao " +
        "AND scheduled_at IS NULL AND status NOT IN ('publicado','descartado') AND deleted = 'N' LIMIT 1", parametros(ref)
      );
      if (dependentes[0]) return 'O post #' + dependentes[0].id + ', montado à mão, usa esta arte. Troque a arte dele antes de mudar.';
      if (marcado?.status === 'agendado') await reabrirPost(db, marcado);
      await criarAjuste(db, ref, hashFonte(ideia), ajuste.data);
      await gravarDecisao(db, { job: 'revisar_carrossel', entidade: 'ideia', entidade_id: id,
        dados: { versao: ref.revisao, estado: atual.status, vinculo_id: vinculo.id } });
      const quando = marcado && descreverQuando(marcado.quando, (await lerConfigAtiva(db)).fuso);
      return 'Mudança recebida. Vou gerar a versão ' + (ref.revisao + 1) + ' da ideia #' + id + '.' +
        (atual.status === 'aprovada' ? ' A versão aprovada não vale mais: aprove a nova para ela sair' + (quando ? ' ' + quando : '') + '.' : '');
    });
  }
}
