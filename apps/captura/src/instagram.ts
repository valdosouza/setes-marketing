import { z } from 'zod';
import type { MotivoFalha } from '@setes/marketing-core';

const raiz = 'https://graph.instagram.com';
const api = raiz + '/v27.0/';
// Os identificadores passam do limite seguro de um número em JavaScript e por isso só são aceitos como texto.
const identificador = z.string().regex(/^\d{1,40}$/);
const criado = z.object({ id: identificador });
const situacao = z.object({ status_code: z.enum(['EXPIRED', 'ERROR', 'FINISHED', 'IN_PROGRESS', 'PUBLISHED']) });
const perfil = z.object({ user_id: identificador, username: z.string().min(1).max(64) });
const perfilEmLista = z.object({ data: z.tuple([perfil]).rest(z.unknown()) }).transform(({ data }) => data[0]);
const post = z.object({ id: identificador, caption: z.string().optional(), permalink: z.string().optional() });
const renovacao = z.object({ access_token: z.string().min(20).max(2000), expires_in: z.number().int().positive() });
const erroDaMeta = z.object({ error: z.object({ code: z.number(), error_subcode: z.number().optional() }) });
const linkDoPost = z.string().max(255).regex(/^https:\/\/www\.instagram\.com\/[\w./-]+$/);

export type SituacaoContainer = z.infer<typeof situacao>['status_code'];

/** Nunca leva a resposta nem a URL, que podem conter o token. */
export class FalhaInstagram extends Error {
  constructor(readonly motivo: MotivoFalha, readonly codigo?: number) {
    super('Falha no Instagram: ' + motivo + (codigo === undefined ? '' : ' (' + codigo + ')'));
  }

  /** Repetir agora não resolve. */
  get permanente() { return this.motivo !== 'instagram' && this.motivo !== 'imagem'; }
}

function motivoDoErro(codigo: number): MotivoFalha {
  if (codigo === 190 || codigo === 10 || (codigo >= 200 && codigo < 300)) return 'autorizacao';
  if (codigo === 9 || codigo === 4) return 'limite';
  return codigo === 9004 ? 'imagem' : 'instagram';
}

export class Instagram {
  constructor(private readonly token: string, private readonly requisitar: typeof fetch = fetch) {}

  async perfil(): Promise<{ conta: string; usuario: string }> {
    const dados = await this.chamar('me?fields=user_id,username', z.union([perfil, perfilEmLista]));
    return { conta: dados.user_id, usuario: dados.username };
  }

  async criarImagem(conta: string, url: string): Promise<string> {
    return (await this.chamar(conta + '/media', criado, { image_url: url, is_carousel_item: true })).id;
  }

  async criarCarrossel(conta: string, itens: string[], legenda: string): Promise<string> {
    return (await this.chamar(conta + '/media', criado, { media_type: 'CAROUSEL', children: itens.join(','), caption: legenda })).id;
  }

  async situacao(container: string): Promise<SituacaoContainer> {
    return (await this.chamar(container + '?fields=status_code', situacao)).status_code;
  }

  async publicar(conta: string, container: string): Promise<string> {
    return (await this.chamar(conta + '/media_publish', criado, { creation_id: container })).id;
  }

  async link(midia: string): Promise<string | null> {
    const dados = await this.chamar(midia + '?fields=id,permalink', post);
    return linkDoPost.safeParse(dados.permalink).data ?? null;
  }

  /** Acha entre os posts recentes o que tem exatamente esta legenda. */
  async localizar(conta: string, legenda: string): Promise<{ midia: string; link: string | null } | undefined> {
    const { data } = await this.chamar(conta + '/media?fields=id,caption,permalink&limit=10', z.object({ data: z.array(post) }));
    const achado = data.find((item) => item.caption?.trim() === legenda.trim());
    return achado && { midia: achado.id, link: linkDoPost.safeParse(achado.permalink).data ?? null };
  }

  /** A Meta só renova token com mais de 24 horas que ainda não venceu. */
  async renovar(agora = new Date()): Promise<{ token: string; expiraEm: Date }> {
    const dados = await this.chamar(
      raiz + '/refresh_access_token?grant_type=ig_refresh_token&access_token=' + encodeURIComponent(this.token), renovacao
    );
    return { token: dados.access_token, expiraEm: new Date(agora.getTime() + dados.expires_in * 1000) };
  }

  private async chamar<S extends z.ZodTypeAny>(caminho: string, formato: S, corpo?: Record<string, unknown>): Promise<z.output<S>> {
    const resposta = await this.requisitar(caminho.startsWith('https:') ? caminho : api + caminho, {
      method: corpo ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + this.token, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      ...(corpo ? { body: JSON.stringify(corpo) } : {})
    }).catch(() => { throw new FalhaInstagram('instagram'); });
    const json: unknown = await resposta.json().catch(() => undefined);
    const erro = erroDaMeta.safeParse(json);
    if (erro.success) throw new FalhaInstagram(motivoDoErro(erro.data.error.code), erro.data.error.code);
    const dados = formato.safeParse(json);
    if (!resposta.ok || !dados.success) throw new FalhaInstagram('instagram');
    return dados.data as z.output<S>;
  }
}
