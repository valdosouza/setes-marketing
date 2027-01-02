import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import {
  AgendaService, CapturaService, CarrosselService, ConexaoService, IdeiaService, PostService, PublicacaoService, TenantAdminService,
  TenantScopedRepository, VinculoCanalService, type ImagensCarrossel, type MarketingPool, type TenantSeed
} from '@setes/marketing-core';
import { armazenamentoLocal, leitorDeArte } from '../../captura/src/midia.js';
import { Telegram } from '../../captura/src/telegram.js';
import { criarFila } from '../src/fila.js';
import { conteudoCarrossel } from './conteudo-carrossel.js';

// /revisar: reenvio sem mudar o estado, versão nova de arte aprovada e as recusas que evitam post errado ou repetido.
export async function verificarRevisar(pool: MarketingPool, seed: TenantSeed, redis: string) {
  const raiz = await mkdtemp(join(tmpdir(), 'revisar-test-'));
  const admin = new TenantAdminService(pool);
  const context = await admin.create({ ...seed.tenant, slug: 'revisar' }, seed.config);
  const db = new TenantScopedRepository(pool, context);
  const vinculos = new VinculoCanalService(pool);
  const vincular = async (chat: string, papel: 'aprovador' | 'colaborador') =>
    expect(await vinculos.vincular('telegram', chat, (await admin.linkCode(context, papel)).code)).toBe(true);
  await vincular('700001', 'aprovador');
  await vincular('700002', 'colaborador');
  await new ConexaoService(pool, Buffer.alloc(32, 7).toString('base64')).salvar(context, { token: 'x'.repeat(30), conta: '17841400000000003' });
  let agora = new Date('2027-01-08T12:00:00Z'); // Sexta, 09:00 em São Paulo: a semana é montada.
  const relogio = () => agora;
  const ideias = new IdeiaService(pool);
  const mensagens: { chat: string; texto: string; botoes: string[] }[] = [];
  const cliques: string[] = [];
  let albuns = 0;
  let albumFalha = false;
  const telegram = new Telegram('1:token-simulado', async (url, init) => {
    if (init?.body instanceof FormData) {
      if (!String(init.body.get('chat_id')).startsWith('70000')) return Response.json({ ok: true, result: {} });
      if (albumFalha) return new Response(null, { status: 502 });
      const slide = init.body.get('slide4') as Blob;
      expect(await slide.text()).toMatch(/^slide 4 da ideia/);
      albuns++;
      return Response.json({ ok: true, result: {} });
    }
    const corpo = JSON.parse(String(init?.body));
    // O worker atende todos os clientes do banco: só contam os chats deste.
    if (String(url).endsWith('/sendMessage') && String(corpo.chat_id).startsWith('70000')) mensagens.push({ chat: corpo.chat_id, texto: corpo.text,
      botoes: (corpo.reply_markup?.inline_keyboard ?? []).flat().map((b: { callback_data: string }) => b.callback_data) });
    if (String(url).endsWith('/answerCallbackQuery')) cliques.push(corpo.text);
    return Response.json({ ok: true, result: {} });
  });
  const captura = new CapturaService(vinculos, ideias, async () => { throw new Error('Anexo inesperado'); }, undefined,
    new CarrosselService(pool, relogio), new PublicacaoService(pool), undefined, new AgendaService(pool, relogio), undefined, leitorDeArte(raiz));
  const gravar = armazenamentoLocal(raiz);
  const publicados: string[] = [];
  const ajustes: string[] = [];
  const fila = criarFila({
    pool, redis, prefixo: 'revisar-teste-' + randomUUID(), canal: telegram, atrasoMs: 20, erro: () => undefined, agora: relogio,
    arte: { telegram, render: {
      async criar(ctx, id, versao) {
        return await Promise.all([0, 1, 2, 3, 4].map(async (n) => {
          const bytes = Buffer.from('slide ' + n + ' da ideia ' + id + ' versão ' + versao);
          return { caminho: await gravar(ctx, 'arte:' + id + ':' + versao + ':' + n, { extensao: 'png', bytes }),
            sha256: createHash('sha256').update(bytes).digest('hex'), largura: 1080, altura: 1350 };
        })) as ImagensCarrossel;
      },
      carregar: leitorDeArte(raiz), async paraJpeg() { return []; }
    } },
    publicador: { async publicar(_context, pedido) {
      publicados.push(pedido.legenda);
      return { midia: String(publicados.length), link: 'https://www.instagram.com/p/' + publicados.length + '/' };
    } },
    provedores: {
      async transcrever() { throw new Error(); }, async classificar() { throw new Error(); },
      async gerarCarrossel(pedido) {
        if (pedido.ajuste) {
          ajustes.push(pedido.ajuste);
          expect(pedido.anterior).not.toBeNull();
        }
        return { dados: { gancho: 'Nota sem susto', destaque: 'sem susto', pergunta: 'Quer ver?',
          legenda: (pedido.ajuste ?? pedido.ideia) + ' Mande ' + pedido.palavra + ' no direct.', ...conteudoCarrossel },
          consumo: { job: 'gerar_carrossel', provedor: 'openai', modelo: 'simulado', custo_usd: 0.0001 } };
      }
    }
  });
  let numero = 1;
  const clicar = (dados: string, chat = '700001') =>
    captura.receberClique(telegram, { chat, id: 'c' + numero, mensagemId: String(numero++), mensagemTexto: 'Prévia', dados });
  const escrever = async (texto: string, chat = '700001') => {
    await captura.receber(telegram, { chat, id: String(numero++), texto });
    return mensagens.at(-1)!;
  };
  const ate = (conferir: () => void | Promise<void>) =>
    vi.waitFor(async () => { await fila.agendarPendentes(); await conferir(); }, { timeout: 9000, interval: 50 });
  const quieto = () => vi.waitFor(async () => {
    await fila.agendarPendentes();
    const { active = 0, waiting = 0, delayed = 0 } = await fila.queue.getJobCounts('active', 'waiting', 'delayed');
    expect(active + waiting + delayed).toBe(0);
  }, { timeout: 9000, interval: 60 });
  const nova = async (texto: string, pilar = 'ia', serie = 'prompt_semana') => {
    const { id } = await ideias.criar(context, { texto });
    await ideias.editar(context, id, { pilar, publico: 'software_house', serie, resumo: texto });
    return id;
  };
  const chegou = (id: number, versao: number) => ate(() => expect(mensagens.some(({ texto, botoes }) =>
    texto.startsWith('Arte da ideia #' + id + ' · versão ' + versao) && botoes.length === 3)).toBe(true));
  const postDe = async (ideia: number) => {
    const [rows] = await db.execute(`SELECT p.status, p.scheduled_at, p.tb_idea_carousel_version AS versao FROM tb_post p JOIN tb_post_has_idea pi
      ON pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id WHERE p.tb_tenant_id = :tb_tenant_id AND pi.tb_idea_id = :ideia
      ORDER BY p.id DESC LIMIT 1`, { ideia });
    return (rows as { status: string; scheduled_at: Date; versao: number | null }[])[0];
  };
  const estado = async (id: number, versao: number) => {
    const [rows] = await db.execute(
      'SELECT status FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND version = :versao', { id, versao });
    return (rows as { status: string }[])[0]?.status;
  };

  try {
    await Promise.all([fila.worker.waitUntilReady(), fila.queue.waitUntilReady()]);
    const um = await nova('Lição um.');
    const dois = await nova('Lição dois.');
    const solta = await nova('Nota avulsa.', 'fiscal', 'nota_sem_susto');
    expect((await escrever('/revisar ' + um)).texto).toContain('ainda não tem arte. Mande /gerar ' + um);
    expect((await escrever('/revisar 99999')).texto).toContain('Não encontrei a ideia #99999');
    for (const errado of ['/revisar', '/revisar abc']) expect((await escrever(errado)).texto).toContain('Use /revisar ID');
    for (const id of [um, dois, solta]) await chegou(id, 1);
    await quieto();

    // Sem texto: as cinco imagens e os botões de novo, só para quem pediu, sem mudar nada.
    const antes = albuns;
    const reenvio = await escrever('/revisar #' + um);
    expect(reenvio).toMatchObject({ chat: '700001', texto: expect.stringContaining('Se você aprovar, sai segunda, 11/1, às 07:45.') });
    expect(reenvio.texto).toContain('Lição um. Mande PROMPT no direct.');
    expect(reenvio.botoes).toHaveLength(3);
    expect(albuns).toBe(antes + 1);
    expect(await estado(um, 1)).toBe('enviada');
    expect((await escrever('/revisar ' + um, '700002')).texto).toBe('Só um aprovador pode revisar a arte.');
    expect((await escrever('/revisar ' + um + ' Mude', '700002')).texto).toBe('Só um aprovador pode revisar a arte.');
    expect(albuns).toBe(antes + 1);

    // Falha no envio vira resposta, para o Telegram não repetir o pedido.
    albumFalha = true;
    expect((await escrever('/revisar ' + um)).texto).toContain('Não consegui mandar a arte');
    albumFalha = false;

    // Tocou em Ajustar e não escreveu: a arte volta com a pergunta. A resposta gera a versão 2.
    await clicar('arte:ajustar:' + um + ':1');
    expect((await escrever('/revisar ' + um)).texto).toContain('Ajuste da arte ' + um + '-1');
    expect(mensagens.at(-2)).toMatchObject({ botoes: [], texto: expect.stringContaining('Espera você dizer o que mudar.') });
    expect((await escrever('/revisar ' + um + '\nPrimeira mudança.')).texto).toContain('Vou gerar a versão 2');
    expect((await escrever('/revisar ' + um + ' Outra')).texto).toContain('está em preparo');
    expect((await escrever('/revisar ' + um)).texto).toContain('está em preparo');
    await chegou(um, 2);
    await quieto();
    await clicar('arte:aprovar:' + um + ':2');
    expect((await postDe(um))).toMatchObject({ status: 'agendado', versao: 2 });
    expect(await escrever('/revisar ' + um)).toMatchObject({ botoes: [], texto: expect.stringContaining('Aprovada. Sai segunda, 11/1, às 07:45.') });

    // Mudar a aprovada guarda o dia, mas a aprovação deixa de valer. Os botões antigos não publicam.
    expect((await escrever('/revisar ' + um + ' Segunda mudança.')).texto).toContain('aprove a nova para ela sair segunda, 11/1, às 07:45');
    expect(await postDe(um)).toMatchObject({ status: 'aguardando_aprovacao', versao: null, scheduled_at: new Date('2027-01-11T10:45:00Z') });
    expect(await estado(um, 2)).toBe('substituida');
    await clicar('arte:aprovar:' + um + ':2');
    expect(cliques.at(-1)).toBe('Esta versão foi substituída.');
    await clicar('arte:publicar:' + um + ':2');
    expect(cliques.at(-1)).toBe('Esta versão não está aprovada.');
    await chegou(um, 3);
    await quieto();
    await clicar('arte:aprovar:' + um + ':3');

    // Um aprovador que entrou depois da entrega recebe a arte e pode decidir.
    await vincular('700003', 'aprovador');
    await clicar('arte:aprovar:' + dois + ':1', '700003');
    expect(cliques.at(-1)).toContain('ainda não foi entregue');
    await escrever('/revisar ' + dois, '700003');
    await clicar('arte:aprovar:' + dois + ':1', '700003');
    expect(cliques.at(-1)).toContain('Arte aprovada.');
    await escrever('/revisar ' + dois + ' Mudança sem aprovação.');
    await chegou(dois, 2);
    await quieto();

    // Na hora, sai só a versão aprovada por último. Depois de publicada, não muda mais.
    agora = new Date('2027-01-11T10:45:10Z');
    await ate(async () => expect((await postDe(um))?.status).toBe('publicado'));
    await quieto();
    expect(publicados).toEqual(['Segunda mudança. Mande PROMPT no direct.']);
    expect((await escrever('/revisar ' + um + ' Tarde demais')).texto).toContain('já foi usada');
    expect(await escrever('/revisar ' + um)).toMatchObject({ botoes: [], texto: expect.stringContaining('Já está no Instagram.') });
    agora = new Date('2027-01-13T10:45:10Z');
    await ate(async () => expect((await postDe(dois))?.status).toBe('descartado'));
    await quieto();
    expect(publicados).toHaveLength(1);

    // A descartada volta com mudança. Um envio em dúvida e um post montado à mão impedem a troca.
    await clicar('arte:descartar:' + dois + ':2');
    expect((await escrever('/revisar ' + dois)).texto).toContain('Você descartou.');
    await escrever('/revisar ' + dois + ' Depois do descarte.');
    await chegou(dois, 3);
    await quieto();
    await clicar('arte:aprovar:' + dois + ':3');
    await db.execute(`INSERT INTO tb_idea_carousel_publication (tb_tenant_id, tb_idea_carousel_idea_id, tb_idea_carousel_version, attempt, status,
        failure, container_id, tb_channel_link_requester_id, created_at, updated_at)
      SELECT :tb_tenant_id, :id, 3, 1, 'falhou', 'instagram', '123', l.id, UTC_TIMESTAMP(), UTC_TIMESTAMP() FROM tb_channel_link l
      WHERE l.tb_tenant_id = :tb_tenant_id AND l.chat_id = '700001'`, { id: dois });
    expect((await escrever('/revisar ' + dois + ' Em dúvida')).texto).toContain('Mande /publicar ' + dois);
    expect(await estado(dois, 3)).toBe('aprovada');
    await escrever('/tirar ' + solta);
    await clicar('arte:aprovar:' + solta + ':1');
    const post = await new PostService(pool).criarRascunho(context, { semana: '2027-W10', dia: 'quinta', formato: 'carrossel', tema: 'Nota',
      ideia_ids: [solta], arte_ideia_id: solta });
    expect((await escrever('/revisar ' + solta + ' Post manual')).texto).toContain('O post #' + post.id + ', montado à mão');
    expect(ajustes).toEqual(['Primeira mudança.', 'Segunda mudança.', 'Mudança sem aprovação.', 'Depois do descarte.']);
  } finally {
    await fila.worker.close();
    try { await fila.queue.obliterate({ force: true }); } finally { await fila.queue.close(); }
    await rm(raiz, { recursive: true, force: true });
  }
}
