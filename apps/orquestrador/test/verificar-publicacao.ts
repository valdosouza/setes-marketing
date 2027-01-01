import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import {
  CapturaService, CarrosselService, ConexaoService, IdeiaService, PostService, ProcessamentoService, PublicacaoService,
  TenantAdminService, TenantScopedRepository, VinculoCanalService, type ImagensCarrossel, type MarketingPool, type TenantSeed
} from '@setes/marketing-core';
import { criarServidor } from '../../captura/src/http.js';
import { criarImagensPublicas, lerImagemPublica } from '../../captura/src/publico.js';
import { Telegram } from '../../captura/src/telegram.js';
import { criarFila } from '../src/fila.js';
import { criarPublicador, renovarAutorizacoes } from '../src/publicador.js';

const conta = '17841400000000001';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
type Container = { situacao: string; legenda?: string };

/** Imita a Meta: busca as imagens no endereço público e guarda o que foi publicado. */
function instagramSimulado(buscar: (caminho: string) => Promise<Response>) {
  const containers = new Map<string, Container>();
  const posts: { id: string; caption: string; permalink: string }[] = [];
  const estado = { erro: 0, perderResposta: false, fora: false, tokens: new Set<string>(), renovacoes: 0, buscadas: [] as string[] };
  let proximo = 18_000_000_000_000_001n;
  const requisitar: typeof fetch = async (entrada, init) => {
    const url = new URL(String(entrada));
    expect(url.origin).toBe('https://graph.instagram.com');
    estado.tokens.add(new Headers(init?.headers).get('authorization') ?? '');
    if (estado.erro) return Response.json({ error: { code: estado.erro, message: 'segredo na resposta' } }, { status: 400 });
    if (url.pathname === '/refresh_access_token') {
      estado.renovacoes += 1;
      return Response.json({ access_token: 'token-renovado-' + 'r'.repeat(20), expires_in: 5_184_000 });
    }
    expect(url.search).not.toContain('token');
    const [, versao, alvo, acao] = url.pathname.split('/');
    expect(versao).toBe('v27.0');
    const corpo = init?.body ? JSON.parse(String(init.body)) : undefined;
    const id = String(proximo++);
    if (corpo && acao === 'media') {
      if (corpo.image_url) {
        estado.buscadas.push(corpo.image_url);
        const imagem = await buscar(new URL(corpo.image_url).pathname);
        expect([imagem.status, imagem.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
        expect(Buffer.from(await imagem.arrayBuffer())).toEqual(jpeg);
      } else expect(corpo.children.split(',')).toHaveLength(2);
      containers.set(id, { situacao: 'IN_PROGRESS', legenda: corpo.caption });
      return Response.json({ id });
    }
    if (acao === 'media_publish') {
      const container = containers.get(corpo.creation_id)!;
      expect(container.situacao).toBe('FINISHED');
      container.situacao = 'PUBLISHED';
      posts.unshift({ id, caption: container.legenda!, permalink: 'https://www.instagram.com/p/post' + id + '/' });
      if (estado.perderResposta) {
        estado.fora = true;
        throw new Error('conexão perdida');
      }
      return Response.json({ id });
    }
    if (estado.fora) throw new Error('Instagram fora do ar');
    if (acao === 'media') return Response.json({ data: posts });
    const container = containers.get(alvo!);
    if (container) {
      const { situacao } = container;
      if (situacao === 'IN_PROGRESS') container.situacao = 'FINISHED';
      return Response.json({ status_code: situacao, id: alvo });
    }
    return Response.json(posts.find((post) => post.id === alvo));
  };
  return { requisitar, containers, posts, estado };
}

export async function verificarPublicacao(pool: MarketingPool, seed: TenantSeed, redis: string) {
  const raiz = await mkdtemp(join(tmpdir(), 'publicacao-'));
  const admin = new TenantAdminService(pool);
  const context = await admin.create({ ...seed.tenant, slug: 'publicacao' }, seed.config);
  const db = new TenantScopedRepository(pool, context);
  const vinculos = new VinculoCanalService(pool);
  for (const [chat, papel] of [['490001', 'aprovador'], ['490002', 'colaborador']] as const) {
    expect(await vinculos.vincular('telegram', chat, (await admin.linkCode(context, papel)).code)).toBe(true);
  }
  const aprovador = (await vinculos.resolver('telegram', '490001'))!;
  const ideias = new IdeiaService(pool);
  const artes = new CarrosselService(pool);
  const conexoes = new ConexaoService(pool, randomBytes(32).toString('base64'));
  const publicacoes = new PublicacaoService(pool);
  const imagens = [1, 2].map(() => ({
    caminho: context.tenantId + '/' + 'c'.repeat(64) + '.png', sha256: 'c'.repeat(64), largura: 1080, altura: 1350
  })) as ImagensCarrossel;
  const mensagens: { texto: string; botao?: string }[] = [];
  const cliques: string[] = [];
  const telegram = new Telegram('1:token-simulado', async (url, init) => {
    const corpo = JSON.parse(String(init?.body));
    if (String(url).endsWith('/sendMessage')) {
      expect(corpo.chat_id).toBe('490001');
      mensagens.push({ texto: corpo.text, botao: corpo.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data });
    }
    if (String(url).endsWith('/answerCallbackQuery')) cliques.push(corpo.text);
    return Response.json({ ok: true, result: {} });
  });
  const captura = new CapturaService(vinculos, ideias, async () => { throw new Error('Anexo inesperado'); }, undefined, artes, publicacoes);
  const servidor = criarServidor(captura, telegram, 'segredo-sintetico', undefined, (nome) => lerImagemPublica(raiz, nome));
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  const local = 'http://127.0.0.1:' + (servidor.address() as { port: number }).port;
  const meta = instagramSimulado((caminho) => fetch(local + caminho));
  const fila = criarFila({
    pool, redis, prefixo: 'publicacao-teste-' + randomUUID(), canal: telegram, atrasoMs: 30, erro: () => undefined,
    arte: { telegram, render: { async criar() { return imagens; }, async carregar() { return [jpeg, jpeg]; },
      async paraJpeg() { return [jpeg, jpeg]; } } },
    publicador: criarPublicador({ conexoes, requisitar: meta.requisitar, intervaloMs: 5,
      imagens: criarImagensPublicas(raiz, 'https://exemplo.test'),
      render: { async carregar() { return [jpeg, jpeg]; }, async paraJpeg() { return [jpeg, jpeg]; } } }),
    provedores: { async transcrever() { throw new Error(); }, async classificar() { throw new Error(); } }
  });
  let atualizacao = 1;
  async function mandar(dados: object) {
    const resposta = await fetch(local + '/telegram/webhook', { method: 'POST', body: JSON.stringify({ update_id: atualizacao++, ...dados }),
      headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'segredo-sintetico' } });
    expect(resposta.status).toBe(200);
  }
  const clicar = (data: string, usuario = 490001) => mandar({ callback_query: { id: 'c' + atualizacao, data, from: { id: usuario },
    message: { message_id: 5, chat: { id: usuario, type: 'private' }, text: 'Prévia' } } });
  const escrever = (text: string) => mandar({ message: { message_id: atualizacao, chat: { id: 490001, type: 'private' }, text } });
  async function arteEntregue(legenda: string) {
    const { id } = await ideias.criar(context, { texto: 'Nota fiscal: ' + legenda });
    await ideias.editar(context, id, { pilar: 'fiscal', publico: 'lojista', serie: 'nota_sem_susto' });
    await artes.solicitar(aprovador, id);
    const ref = { id, revisao: 1 };
    const item = await artes.preparar(context, ref);
    if (item?.etapa !== 'gerar') throw new Error('Esperava gerar a arte');
    expect(await artes.registrarRoteiro(context, ref, item.base,
      { gancho: 'Nota sem susto', destaque: 'sem susto', pergunta: 'Quer ver?', legenda: legenda + ' Mande NOTA no direct.' },
      { job: 'gerar_carrossel', provedor: 'openai', modelo: 'simulado', custo_usd: 0.0001 })).toBe(true);
    await artes.registrarImagens(context, ref, imagens);
    await artes.confirmarEnvio(context, ref, aprovador.id, 2);
    await artes.finalizar(context, ref, false);
    return id;
  }
  const linha = async (id: number) => {
    const [rows] = await db.execute(
      'SELECT * FROM tb_idea_carousel_publication WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_carousel_idea_id = :id', { id });
    return (rows as { status: string; attempt: number; failure: string | null; container_id: string | null; notified_at: Date | null }[])[0];
  };
  const chegar = async (id: number, status: string, tentativa = 1) => {
    await fila.agendarPendentes();
    await vi.waitFor(async () => {
      const atual = await linha(id);
      expect([atual?.status, atual?.attempt]).toEqual([status, tentativa]);
      if (status === 'publicada') expect(atual?.notified_at).not.toBeNull();
    }, { timeout: 9000, interval: 40 });
  };
  const botao = (id: number) => 'arte:publicar:' + id + ':1';

  try {
    await Promise.all([fila.worker.waitUntilReady(), fila.queue.waitUntilReady()]);

    // Sem Instagram ligado, aprovar continua como antes e nada é oferecido.
    const primeira = await arteEntregue('Primeira.');
    await escrever('/publicar ' + primeira);
    expect(mensagens.at(-1)?.texto).toBe('A ideia #' + primeira + ' não tem arte aprovada.');
    await clicar(botao(primeira));
    expect(cliques.at(-1)).toBe('Esta versão não está aprovada.');
    await clicar('arte:aprovar:' + primeira + ':1');
    expect(mensagens.some((m) => m.botao)).toBe(false);
    await escrever('/publicar ' + primeira);
    expect(mensagens.at(-1)).toEqual({ texto: 'O Instagram ainda não está ligado a este cliente.', botao: undefined });

    // A autorização fica cifrada no banco e presa ao cliente.
    const token = 'token-original-' + 'x'.repeat(20);
    await conexoes.salvar(context, { token, conta, expiraEm: new Date(Date.now() + 50 * 86_400_000) });
    const [cifrada] = await db.execute('SELECT credential_enc FROM tb_connection WHERE tb_tenant_id = :tb_tenant_id');
    expect((cifrada as { credential_enc: Buffer }[])[0]!.credential_enc.includes(token)).toBe(false);
    expect(await conexoes.obter(context)).toMatchObject({ token, conta });

    // Aprovar não publica. Só o aprovador publica, e dois toques geram um post.
    const posts = new PostService(pool);
    const post = await posts.criarRascunho(context, { semana: '2026-W44', dia: 'sexta', formato: 'carrossel', tema: 'Nota',
      arte_ideia_id: primeira, ideia_ids: [primeira] });
    const segunda = await arteEntregue('Segunda.');
    await clicar('arte:aprovar:' + segunda + ':1');
    expect(mensagens.at(-1)?.botao).toBe(botao(segunda));
    await escrever('/publicar ' + primeira);
    expect(mensagens.at(-1)?.botao).toBe(botao(primeira));
    await fila.agendarPendentes();
    expect(meta.containers.size).toBe(0);
    await clicar(botao(primeira), 490002);
    expect(cliques.at(-1)).toBe('Só um aprovador pode publicar.');
    await Promise.all([clicar(botao(primeira)), clicar(botao(primeira))]);
    expect(cliques.slice(-2).sort()).toEqual(['A publicação já está em andamento.', 'Publicação solicitada. Aviso aqui quando terminar.']);
    await chegar(primeira, 'publicada');
    expect(meta.posts).toHaveLength(1);
    expect(meta.posts[0]?.caption).toBe('Primeira. Mande NOTA no direct.');
    expect(mensagens.at(-1)?.texto).toBe('A arte da ideia #' + primeira + ' está no Instagram.\n' + meta.posts[0]?.permalink);
    expect((await ideias.obter(context, primeira)).status).toBe('usada');
    expect((await posts.obter(context, post.id)).status).toBe('publicado');
    await clicar(botao(primeira));
    expect(cliques.at(-1)).toContain('já foi publicada');

    // As imagens só ficam no ar enquanto a Meta busca.
    expect(meta.estado.buscadas).toHaveLength(2);
    for (const url of meta.estado.buscadas) expect((await fetch(local + new URL(url).pathname)).status).toBe(404);
    expect(await readdir(join(raiz, 'publico'))).toEqual([]);

    // O post sai, a resposta se perde e o Instagram some: a nova tentativa descobre o post e não publica outro.
    meta.estado.perderResposta = true;
    await clicar(botao(segunda));
    await chegar(segunda, 'falhou');
    expect(meta.posts).toHaveLength(2);
    await vi.waitFor(() => expect(mensagens.at(-1)?.botao).toBe(botao(segunda)), { timeout: 5000 });
    expect(mensagens.at(-1)?.texto).toContain('confiro primeiro se o post já saiu');
    expect((await ideias.obter(context, segunda)).status).toBe('classificada');
    meta.estado.perderResposta = false;
    meta.estado.fora = false;
    const preparados = meta.containers.size;
    await clicar(botao(segunda));
    await chegar(segunda, 'publicada', 2);
    expect(meta.posts).toHaveLength(2);
    expect(meta.containers.size).toBe(preparados);
    expect(mensagens.at(-1)?.texto).toContain(meta.posts[0]!.permalink);

    // Envio vencido é refeito. Ideia descartada depois do pedido não vai ao ar.
    const terceira = await arteEntregue('Terceira.');
    await clicar('arte:aprovar:' + terceira + ':1');
    await clicar(botao(terceira));
    meta.containers.set('555', { situacao: 'EXPIRED' });
    await publicacoes.guardarContainer(context, { id: terceira, revisao: 1, tentativa: 1 }, '555');
    await chegar(terceira, 'publicada');
    expect(meta.posts).toHaveLength(3);
    const quarta = await arteEntregue('Quarta.');
    await clicar('arte:aprovar:' + quarta + ':1');
    await clicar(botao(quarta));
    await ideias.editar(context, quarta, { status: 'descartada' });
    await chegar(quarta, 'falhou');
    expect((await linha(quarta))?.failure).toBe('ideia');
    expect(meta.posts).toHaveLength(3);

    // A renovação troca o token perto do vencimento. Token recusado desliga a conexão e avisa uma vez.
    const clientes = { clientesAtivos: async () => [context], chats: () => new ProcessamentoService(pool).chats(context, true) };
    const renovar = () => renovarAutorizacoes({ clientes, conexoes, canal: telegram, requisitar: meta.requisitar });
    await renovar();
    expect(meta.estado.renovacoes).toBe(0);
    await db.execute('UPDATE tb_connection SET expires_at = UTC_TIMESTAMP() + INTERVAL 20 DAY, ' +
      'updated_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE tb_tenant_id = :tb_tenant_id');
    await renovar();
    expect(meta.estado.renovacoes).toBe(1);
    expect((await conexoes.obter(context))?.token).toContain('token-renovado-');
    const quinta = await arteEntregue('Quinta.');
    await clicar('arte:aprovar:' + quinta + ':1');
    meta.estado.erro = 190;
    await clicar(botao(quinta));
    await chegar(quinta, 'falhou');
    expect((await linha(quinta))?.failure).toBe('autorizacao');
    await vi.waitFor(() => expect(mensagens.at(-1)?.texto).toContain('precisa ser refeita'), { timeout: 5000 });
    expect(await conexoes.obter(context)).toBeUndefined();
    await conexoes.salvar(context, { token, conta, expiraEm: new Date(Date.now() + 86_400_000) });
    await db.execute('UPDATE tb_connection SET updated_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE tb_tenant_id = :tb_tenant_id');
    const antes = mensagens.length;
    await renovar();
    await renovar();
    expect(mensagens.slice(antes).map(({ texto }) => texto)).toEqual([expect.stringContaining('venceu')]);
    expect(mensagens.some(({ texto }) => texto.includes('segredo'))).toBe(false);
  } finally {
    servidor.closeAllConnections();
    await new Promise<void>((ok) => servidor.close(() => ok()));
    await fila.worker.close();
    try { await fila.queue.obliterate({ force: true }); } finally { await fila.queue.close(); }
    await rm(raiz, { recursive: true, force: true });
  }
}
