import { z } from 'zod';
import type { MotivoFalha } from '@setes/marketing-core';

// Login do Facebook: quem publica é o token da Página ligada à conta do Instagram.
const api = 'https://graph.facebook.com/v27.0/';
// Os identificadores passam do limite seguro de um número em JavaScript e por isso só são aceitos como texto.
const identificador = z.string().regex(/^\d{1,40}$/);
const criado = z.object({ id: identificador });
const situacao = z.object({ status_code: z.enum(['EXPIRED', 'ERROR', 'FINISHED', 'IN_PROGRESS', 'PUBLISHED']) });
const paginas = z.object({ data: z.array(z.object({
  access_token: z.string().min(1).optional(),
  instagram_business_account: z.object({ id: identificador, username: z.string().min(1).max(64) }).optional()
})) });
const pagina = z.object({ instagram_business_account: z.object({ id: identificador }).optional() });
const validade = z.object({ data: z.object({ expires_at: z.number().int().nonnegative().default(0) }) });
const post = z.object({ id: identificador, caption: z.string().optional(), permalink: z.string().optional() });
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

  /** Com o token da pessoa: contas do Instagram ligadas às Páginas dela, cada uma com o token da sua Página. */
  async contas(): Promise<{ conta: string; usuario: string; token: string }[]> {
    const { data } = await this.chamar('me/accounts?fields=access_token,instagram_business_account{id,username}&limit=100', paginas);
    return data.flatMap(({ access_token: token, instagram_business_account: conta }) =>
      token && conta ? [{ conta: conta.id, usuario: conta.username, token }] : []);
  }

  /** Com o token da Página: a conta do Instagram que continua ligada a ela. */
  async contaDaPagina(): Promise<string | undefined> {
    return (await this.chamar('me?fields=instagram_business_account{id}', pagina)).instagram_business_account?.id;
  }

  /** A Meta responde zero quando o token não tem prazo. */
  async semPrazo(token: string): Promise<boolean> {
    return (await this.chamar('debug_token?input_token=' + encodeURIComponent(token), validade)).data.expires_at === 0;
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

  private async chamar<S extends z.ZodTypeAny>(caminho: string, formato: S, corpo?: Record<string, unknown>): Promise<z.output<S>> {
    const resposta = await this.requisitar(api + caminho, {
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
