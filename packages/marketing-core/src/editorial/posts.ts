import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { lerConfigAtiva } from '../config/service.js';
import type { TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
import { lerArteAprovada, lerRoteiroDaArte } from './carrossel.js';
import { inicioSemanaIso, postsCabemNaSemana } from './calendario.js';
import { transicaoPost, type PostStatus } from './estados.js';
import { idEditorial, lerIdeia, mudarIdeia, temPostAtivo, type Ideia } from './ideias.js';
import { auditarMcp, conferirLimitePosts, type AuditoriaMcp } from './uso.js';

const formatos = z.enum(['reel', 'carrossel', 'story', 'trial_reel']);
const trecho = z.string().trim().min(1).max(2_000);
const roteiroReel = z.object({
  gancho: trecho, texto_tela: z.array(trecho).max(50), falas: z.array(trecho).max(50)
}).strict();
const roteiroCarrossel = z.object({
  slides: z.array(z.object({ titulo: trecho, corpo: trecho }).strict()).min(2).max(7)
}).strict();
const roteiro = z.union([roteiroReel, roteiroCarrossel]);
const conteudo = z.object({
  dia: z.string().trim().min(1).max(10),
  formato: formatos,
  serie: z.string().trim().min(1).max(60),
  tema: z.string().trim().min(1).max(200),
  roteiro,
  legenda: z.string().trim().min(1).max(16_000),
  palavra_chave: z.string().trim().min(1).max(20).nullable().default(null)
}).strict();
const arteIdeia = idEditorial.optional()
  .describe('ID da ideia com arte aprovada. Série, roteiro, legenda e palavra-chave são lidos dessa arte');
const criacao = conteudo.partial({ serie: true, roteiro: true, legenda: true }).extend({
  arte_ideia_id: arteIdeia,
  semana: z.string(),
  ideia_ids: z.array(idEditorial).max(50)
});
const edicao = conteudo.partial().extend({ arte_ideia_id: arteIdeia });

export { criacao as CriarPostSchema, edicao as EditarPostSchema };
export type CriarPost = z.input<typeof criacao>;
export type EditarPost = z.input<typeof edicao>;
type Conteudo = z.output<typeof conteudo>;
type Informado = { [K in keyof Conteudo]?: Conteudo[K] | undefined };
type RoteiroDaArte = ReturnType<typeof lerRoteiroDaArte>['roteiro'];
type ArteDoPost = { ideia_id: number; versao: number };
export type Post = Omit<Conteudo, 'roteiro' | 'legenda'> & {
  /** Vazio enquanto o post da agenda espera a aprovação da arte. */
  roteiro: Conteudo['roteiro'] | RoteiroDaArte | null; legenda: string | null; arte: ArteDoPost | null;
  id: number; semana: string; status: PostStatus; versao: number;
};
// Com arte vinculada, o post grava só a referência. O conteúdo aprovado mora em tb_idea_carousel.
type Gravacao = Omit<Conteudo, 'roteiro' | 'legenda'> & {
  roteiro: Post['roteiro'] | null; legenda: string | null; arte: ArteDoPost | null;
};
export type PostCompleto = Post & { ideias: Ideia[] };

type LinhaPost = RowDataPacket & {
  id: number; week: string; day: string; format: Post['formato']; series: string; theme: string;
  script_json: Conteudo['roteiro'] | null; caption: string | null; keyword: string | null; status: PostStatus; version: number;
  tb_idea_carousel_idea_id: number | null; tb_idea_carousel_version: number | null; art_json: unknown;
};

const consultaPost = `SELECT p.id, p.week, p.day, p.format, p.series, p.theme, p.script_json, p.caption, p.keyword, p.status,
    p.version, p.tb_idea_carousel_idea_id, p.tb_idea_carousel_version, c.script_json AS art_json
  FROM tb_post p LEFT JOIN tb_idea_carousel c ON c.tb_tenant_id = p.tb_tenant_id
    AND c.tb_idea_id = p.tb_idea_carousel_idea_id AND c.version = p.tb_idea_carousel_version
  WHERE p.tb_tenant_id = :tb_tenant_id AND p.deleted = 'N'`;

function paraPost(row: LinhaPost): Post {
  const { tb_idea_carousel_idea_id: ideia, tb_idea_carousel_version: versaoArte } = row;
  const arte = ideia !== null && versaoArte !== null ? { ideia_id: ideia, versao: versaoArte } : null;
  return {
    id: row.id, semana: row.week, dia: row.day, formato: row.format, serie: row.series, tema: row.theme,
    roteiro: row.script_json, legenda: row.caption, palavra_chave: row.keyword, status: row.status, versao: row.version, arte,
    ...(arte ? lerRoteiroDaArte(row.art_json) : {})
  };
}

// Reúne o que será gravado: conteúdo escrito à mão ou a referência à versão exata da arte aprovada.
async function montarGravacao(
  db: TenantScopedRepository, config: TenantConfig,
  dados: Informado & Pick<Conteudo, 'dia' | 'formato' | 'tema'>, arteIdeiaId?: number
): Promise<Gravacao> {
  const { dia, formato, tema, serie, roteiro, legenda, palavra_chave = null } = dados;
  if (arteIdeiaId === undefined) {
    if (!serie || !roteiro || !legenda) throw new Error('Informe série, roteiro e legenda ou uma arte aprovada');
    return { dia, formato, tema, serie, roteiro, legenda, palavra_chave, arte: null };
  }
  recusarConteudoComArte(dados);
  const arte = await lerArteAprovada(db, arteIdeiaId, config);
  return { dia, formato, tema, serie: arte.serie, roteiro: null, legenda: null, palavra_chave: null,
    arte: { ideia_id: arte.ideia_id, versao: arte.versao } };
}

function recusarConteudoComArte({ serie, roteiro, legenda, palavra_chave }: Informado): void {
  if (serie || roteiro || legenda || palavra_chave) {
    throw new Error('Série, roteiro, legenda e palavra-chave vêm da arte aprovada');
  }
}

function validarConteudo(config: TenantConfig, dados: Gravacao): void {
  if (!config.semana_padrao.some(({ dia, formatos }) => dia === dados.dia && formatos.includes(dados.formato))) {
    throw new Error('Dia e formato fora da semana-padrão');
  }
  if (!config.series.some(({ id }) => id === dados.serie)) throw new Error('Série fora do plano editorial');
  if (dados.arte) {
    if (dados.formato !== 'carrossel') throw new Error('A arte aprovada exige o formato carrossel');
    return;
  }
  if (dados.palavra_chave && !config.palavras_chave.some(({ palavra }) => palavra === dados.palavra_chave)) {
    throw new Error('Palavra-chave fora do plano editorial');
  }
  if (dados.formato === 'carrossel') roteiroCarrossel.parse(dados.roteiro);
  else roteiroReel.parse(dados.roteiro);
}

export async function listarPostsDaSemana(db: TenantScopedRepository, semana: string): Promise<Post[]> {
  const [rows] = await db.execute<LinhaPost[]>(
    `${consultaPost} AND p.week = :semana AND p.status <> 'descartado' ORDER BY p.id`, { semana }
  );
  return rows.map(paraPost);
}

async function lerPost(db: TenantScopedRepository, id: number): Promise<Post> {
  const [rows] = await db.execute<LinhaPost[]>(
    `${consultaPost} AND p.id = :id`, { id: idEditorial.parse(id) }
  );
  if (!rows[0]) throw new Error('Post não encontrado');
  return paraPost(rows[0]);
}

async function ideiasDoPost(db: TenantScopedRepository, id: number): Promise<Ideia[]> {
  const [rows] = await db.execute<(RowDataPacket & { tb_idea_id: number })[]>(
    `SELECT tb_idea_id FROM tb_post_has_idea
      WHERE tb_tenant_id = :tb_tenant_id AND tb_post_id = :id AND deleted = 'N' ORDER BY tb_idea_id`, { id }
  );
  return Promise.all(rows.map(({ tb_idea_id }) => lerIdeia(db, tb_idea_id)));
}

async function reabrirSemana(db: TenantScopedRepository, semana: string) {
  await db.execute(
    `UPDATE tb_week SET status = 'aberta', updated_at = UTC_TIMESTAMP()
      WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND status = 'pronta' AND deleted = 'N'`, { semana }
  );
}

function parametros(dados: Gravacao) {
  return {
    dia: dados.dia, formato: dados.formato, serie: dados.serie, tema: dados.tema,
    roteiro: dados.arte ? null : JSON.stringify(dados.roteiro), legenda: dados.arte ? null : dados.legenda,
    palavra: dados.arte ? null : dados.palavra_chave, arteIdeia: dados.arte?.ideia_id ?? null, arteVersao: dados.arte?.versao ?? null
  };
}

export class PostService {
  constructor(private readonly pool: MarketingPool) {}

  criarRascunho(context: TenantContext, input: CriarPost, auditoria?: AuditoriaMcp): Promise<Post> {
    const { semana, ideia_ids, arte_ideia_id, ...informado } = criacao.parse(input);
    inicioSemanaIso(semana);
    if (new Set(ideia_ids).size !== ideia_ids.length) throw new Error('IDs de ideias repetidos');
    const vinculadas = [...new Set([...ideia_ids, ...(arte_ideia_id === undefined ? [] : [arte_ideia_id])])];
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      const dados = await montarGravacao(db, ativa.config, informado, arte_ideia_id);
      validarConteudo(ativa.config, dados);
      await conferirLimitePosts(db, ativa, semana);
      const [semanas] = await db.execute<RowDataPacket[]>(
        "SELECT status FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'",
        { semana }
      );
      if (semanas[0] && semanas[0].status !== 'aberta') throw new Error('Semana precisa estar aberta');
      const existentes = await listarPostsDaSemana(db, semana);
      if (!postsCabemNaSemana([...existentes, dados], ativa.config.semana_padrao)) {
        throw new Error('Dia e formato sem vaga na semana-padrão');
      }
      const ideias = await Promise.all(vinculadas.map((id) => lerIdeia(db, id)));
      for (const ideia of ideias) {
        if (await temPostAtivo(db, ideia.id)) throw new Error('Ideia vinculada a um post ativo');
      }
      const id = await db.nextId('tb_post');
      await db.execute(
        `INSERT INTO tb_post
          (tb_tenant_id, id, week, day, format, series, theme, script_json, caption, keyword,
           tb_idea_carousel_idea_id, tb_idea_carousel_version, created_at, updated_at)
          VALUES (:tb_tenant_id, :id, :semana, :dia, :formato, :serie, :tema, :roteiro, :legenda, :palavra,
                  :arteIdeia, :arteVersao, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        { id, semana, ...parametros(dados) }
      );
      for (const ideia of ideias) {
        await mudarIdeia(db, ideia, 'em_pauta');
        await db.execute(
          `INSERT INTO tb_post_has_idea (tb_tenant_id, tb_post_id, tb_idea_id, created_at, updated_at)
            VALUES (:tb_tenant_id, :id, :ideia, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, { id, ideia: ideia.id }
        );
      }
      await auditarMcp(db, auditoria, {
        job: 'posts_create_draft', entidade: 'post', entidade_id: id,
        dados: { semana, dia: dados.dia, formato: dados.formato, ideia_ids: vinculadas, arte: dados.arte }
      });
      return lerPost(db, id);
    });
  }

  obter(context: TenantContext, id: number): Promise<PostCompleto> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const post = await lerPost(db, id);
      return { ...post, ideias: await ideiasDoPost(db, post.id) };
    });
  }

  editar(context: TenantContext, id: number, input: EditarPost, auditoria?: AuditoriaMcp): Promise<Post> {
    const mudanca = edicao.parse(input);
    if (Object.values(mudanca).every((valor) => valor === undefined)) throw new Error('Informe um campo para editar');
    return inTenantTransaction(this.pool, context, async (db) => {
      const post = await lerPost(db, id);
      const jaRascunho = post.status === 'rascunho';
      const estado = jaRascunho ? 'rascunho' : transicaoPost(post.status, 'rascunho');
      if (!post.roteiro && mudanca.arte_ideia_id === undefined) throw new Error('O post da agenda espera a aprovação da arte');
      const { config } = await lerConfigAtiva(db);
      const { arte_ideia_id, ...editado } = mudanca;
      const base = {
        dia: mudanca.dia ?? post.dia, formato: mudanca.formato ?? post.formato, tema: mudanca.tema ?? post.tema
      };
      let dados: Gravacao;
      if (arte_ideia_id !== undefined) {
        if (!(await ideiasDoPost(db, post.id)).some((ideia) => ideia.id === arte_ideia_id)) {
          throw new Error('A ideia da arte precisa estar vinculada ao post');
        }
        dados = await montarGravacao(db, config, { ...editado, ...base }, arte_ideia_id);
      } else {
        if (post.arte) recusarConteudoComArte(mudanca);
        dados = {
          ...base, serie: mudanca.serie ?? post.serie, roteiro: mudanca.roteiro ?? post.roteiro,
          legenda: mudanca.legenda ?? post.legenda, arte: post.arte,
          palavra_chave: mudanca.palavra_chave === undefined ? post.palavra_chave : mudanca.palavra_chave
        };
      }
      validarConteudo(config, dados);
      const mudouPosicao = dados.dia !== post.dia || dados.formato !== post.formato;
      if (mudouPosicao) {
        const outros = (await listarPostsDaSemana(db, post.semana)).filter(({ id }) => id !== post.id);
        if (!postsCabemNaSemana([...outros, dados], config.semana_padrao)) {
          throw new Error('Dia e formato sem vaga na semana-padrão');
        }
      }
      await db.execute(
        `UPDATE tb_post SET day = :dia, format = :formato, series = :serie, theme = :tema, script_json = :roteiro,
          caption = :legenda, keyword = :palavra, tb_idea_carousel_idea_id = :arteIdeia,
          tb_idea_carousel_version = :arteVersao, status = :estado, version = :versao, scheduled_at = NULL,
          updated_at = UTC_TIMESTAMP() WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
        { id, ...parametros(dados), estado, versao: post.versao + (jaRascunho ? 0 : 1) }
      );
      if (!jaRascunho || mudouPosicao || dados.serie !== post.serie || dados.tema !== post.tema) {
        await reabrirSemana(db, post.semana);
      }
      const atualizado = await lerPost(db, id);
      await auditarMcp(db, auditoria, {
        job: 'posts_update', entidade: 'post', entidade_id: id,
        dados: { semana: post.semana, versao: atualizado.versao, campos: Object.keys(mudanca) }
      });
      return atualizado;
    });
  }

  descartar(context: TenantContext, id: number, auditoria?: AuditoriaMcp): Promise<Post> {
    return inTenantTransaction(this.pool, context, async (db) => {
      const post = await lerPost(db, id);
      if (post.status === 'descartado') return post;
      const estado = transicaoPost(post.status, 'descartado');
      const ideias = await ideiasDoPost(db, post.id);
      await db.execute(
        `UPDATE tb_post SET status = :estado, updated_at = UTC_TIMESTAMP()
          WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`, { id, estado }
      );
      for (const ideia of ideias) {
        if (ideia.status === 'em_pauta' && !(await temPostAtivo(db, ideia.id))) {
          await mudarIdeia(db, ideia, 'classificada');
        }
      }
      await reabrirSemana(db, post.semana);
      await auditarMcp(db, auditoria, {
        job: 'posts_discard', entidade: 'post', entidade_id: id, dados: { semana: post.semana, status: estado }
      });
      return lerPost(db, id);
    });
  }
}
