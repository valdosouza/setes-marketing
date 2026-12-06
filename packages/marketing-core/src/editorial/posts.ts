import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { lerConfigAtiva } from '../config/service.js';
import type { TenantConfig } from '../config/tenant-config.js';
import type { MarketingPool } from '../db/pool.js';
import { inTenantTransaction, TenantScopedRepository } from '../db/scoped.js';
import type { TenantContext } from '../tenant/context.js';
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
  slides: z.array(z.object({ titulo: trecho, corpo: trecho }).strict()).min(5).max(7)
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
const criacao = conteudo.extend({
  semana: z.string(),
  ideia_ids: z.array(idEditorial).max(50)
});
const edicao = conteudo.partial();

export { criacao as CriarPostSchema, edicao as EditarPostSchema };
export type CriarPost = z.input<typeof criacao>;
export type EditarPost = z.input<typeof edicao>;
type Conteudo = z.output<typeof conteudo>;
export type Post = Conteudo & { id: number; semana: string; status: PostStatus; versao: number };
export type PostCompleto = Post & { ideias: Ideia[] };

type LinhaPost = RowDataPacket & {
  id: number; week: string; day: string; format: Post['formato']; series: string; theme: string;
  script_json: Post['roteiro']; caption: string; keyword: string | null; status: PostStatus; version: number;
};

const camposPost = 'id, week, day, format, series, theme, script_json, caption, keyword, status, version';

function paraPost(row: LinhaPost): Post {
  return {
    id: row.id, semana: row.week, dia: row.day, formato: row.format, serie: row.series, tema: row.theme,
    roteiro: row.script_json, legenda: row.caption, palavra_chave: row.keyword, status: row.status, versao: row.version
  };
}

function validarConteudo(config: TenantConfig, dados: Conteudo): void {
  if (!config.semana_padrao.some(({ dia, formatos }) => dia === dados.dia && formatos.includes(dados.formato))) {
    throw new Error('Dia e formato fora da semana-padrão');
  }
  if (!config.series.some(({ id }) => id === dados.serie)) throw new Error('Série fora do plano editorial');
  if (dados.palavra_chave && !config.palavras_chave.some(({ palavra }) => palavra === dados.palavra_chave)) {
    throw new Error('Palavra-chave fora do plano editorial');
  }
  if (dados.formato === 'carrossel') roteiroCarrossel.parse(dados.roteiro);
  else roteiroReel.parse(dados.roteiro);
}

export async function listarPostsDaSemana(db: TenantScopedRepository, semana: string): Promise<Post[]> {
  const [rows] = await db.execute<LinhaPost[]>(
    `SELECT ${camposPost} FROM tb_post WHERE tb_tenant_id = :tb_tenant_id AND week = :semana
      AND deleted = 'N' AND status <> 'descartado' ORDER BY id`, { semana }
  );
  return rows.map(paraPost);
}

async function lerPost(db: TenantScopedRepository, id: number): Promise<Post> {
  const [rows] = await db.execute<LinhaPost[]>(
    `SELECT ${camposPost} FROM tb_post WHERE tb_tenant_id = :tb_tenant_id AND id = :id AND deleted = 'N'`,
    { id: idEditorial.parse(id) }
  );
  if (!rows[0]) throw new Error('Post não encontrado');
  return paraPost(rows[0]);
}

async function ideiasDoPost(db: TenantScopedRepository, id: number): Promise<Ideia[]> {
  const [rows] = await db.execute<(RowDataPacket & { idea_id: number })[]>(
    `SELECT idea_id FROM tb_post_has_idea
      WHERE tb_tenant_id = :tb_tenant_id AND post_id = :id AND deleted = 'N' ORDER BY idea_id`, { id }
  );
  return Promise.all(rows.map(({ idea_id }) => lerIdeia(db, idea_id)));
}

async function reabrirSemana(db: TenantScopedRepository, semana: string) {
  await db.execute(
    `UPDATE tb_week SET status = 'aberta', updated_at = UTC_TIMESTAMP()
      WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND status = 'pronta' AND deleted = 'N'`, { semana }
  );
}

function parametros(dados: Conteudo) {
  return {
    dia: dados.dia, formato: dados.formato, serie: dados.serie, tema: dados.tema,
    roteiro: JSON.stringify(dados.roteiro), legenda: dados.legenda, palavra: dados.palavra_chave
  };
}

export class PostService {
  constructor(private readonly pool: MarketingPool) {}

  criarRascunho(context: TenantContext, input: CriarPost, auditoria?: AuditoriaMcp): Promise<Post> {
    const dados = criacao.parse(input);
    inicioSemanaIso(dados.semana);
    if (new Set(dados.ideia_ids).size !== dados.ideia_ids.length) throw new Error('IDs de ideias repetidos');
    return inTenantTransaction(this.pool, context, async (db) => {
      const ativa = await lerConfigAtiva(db);
      validarConteudo(ativa.config, dados);
      await conferirLimitePosts(db, ativa, dados.semana);
      const [semanas] = await db.execute<RowDataPacket[]>(
        "SELECT status FROM tb_week WHERE tb_tenant_id = :tb_tenant_id AND week = :semana AND deleted = 'N'",
        { semana: dados.semana }
      );
      if (semanas[0] && semanas[0].status !== 'aberta') throw new Error('Semana precisa estar aberta');
      const existentes = await listarPostsDaSemana(db, dados.semana);
      if (!postsCabemNaSemana([...existentes, dados], ativa.config.semana_padrao)) {
        throw new Error('Dia e formato sem vaga na semana-padrão');
      }
      const ideias = await Promise.all(dados.ideia_ids.map((id) => lerIdeia(db, id)));
      for (const ideia of ideias) {
        if (await temPostAtivo(db, ideia.id)) throw new Error('Ideia vinculada a um post ativo');
      }
      const id = await db.nextId('tb_post');
      await db.execute(
        `INSERT INTO tb_post
          (tb_tenant_id, id, week, day, format, series, theme, script_json, caption, keyword, created_at, updated_at)
          VALUES (:tb_tenant_id, :id, :semana, :dia, :formato, :serie, :tema, :roteiro, :legenda, :palavra,
                  UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        { id, semana: dados.semana, ...parametros(dados) }
      );
      for (const ideia of ideias) {
        await mudarIdeia(db, ideia, 'em_pauta');
        await db.execute(
          `INSERT INTO tb_post_has_idea (tb_tenant_id, post_id, idea_id, created_at, updated_at)
            VALUES (:tb_tenant_id, :id, :ideia, UTC_TIMESTAMP(), UTC_TIMESTAMP())`, { id, ideia: ideia.id }
        );
      }
      await auditarMcp(db, auditoria, {
        job: 'posts_create_draft', entidade: 'post', entidade_id: id,
        dados: { semana: dados.semana, dia: dados.dia, formato: dados.formato, ideia_ids: dados.ideia_ids }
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
      const dados: Conteudo = {
        dia: mudanca.dia ?? post.dia, formato: mudanca.formato ?? post.formato, serie: mudanca.serie ?? post.serie,
        tema: mudanca.tema ?? post.tema, roteiro: mudanca.roteiro ?? post.roteiro,
        legenda: mudanca.legenda ?? post.legenda,
        palavra_chave: mudanca.palavra_chave === undefined ? post.palavra_chave : mudanca.palavra_chave
      };
      const { config } = await lerConfigAtiva(db);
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
          caption = :legenda, keyword = :palavra, status = :estado, version = :versao, scheduled_at = NULL,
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
