import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import {
  AgendaService, CapturaService, CarrosselService, ConexaoService, IdeiaService, PostService, PublicacaoService, TenantAdminService,
  TenantScopedRepository, VinculoCanalService, type ImagensCarrossel, type MarketingPool, type TenantSeed
} from '@setes/marketing-core';
import { Telegram } from '../../captura/src/telegram.js';
import { criarFila } from '../src/fila.js';
import { conteudoCarrossel } from './conteudo-carrossel.js';

type Mensagem = { chat: string; texto: string; botoes: string[] };

// Percorre duas semanas com o relógio na mão: montagem, aprovação, saída na hora, atraso e recusa.
export async function verificarAgenda(pool: MarketingPool, seed: TenantSeed, redis: string) {
  const admin = new TenantAdminService(pool);
  const context = await admin.create({ ...seed.tenant, slug: 'agenda' }, seed.config);
  const db = new TenantScopedRepository(pool, context);
  const vinculos = new VinculoCanalService(pool);
  for (const [chat, papel] of [['500001', 'aprovador'], ['500002', 'colaborador']] as const) {
    expect(await vinculos.vincular('telegram', chat, (await admin.linkCode(context, papel)).code)).toBe(true);
  }
  await new ConexaoService(pool, Buffer.alloc(32, 7).toString('base64')).salvar(context, { token: 'x'.repeat(30), conta: '17841400000000001' });
  // Sexta, 8/1/2027, 08:00 em São Paulo. A montagem é às 09:00.
  let agora = new Date('2027-01-08T11:00:00Z');
  const relogio = () => agora;
  const ideias = new IdeiaService(pool);
  const posts = new PostService(pool);
  const agenda = new AgendaService(pool, relogio);
  const mensagens: Mensagem[] = [];
  const cliques: string[] = [];
  const telegram = new Telegram('1:token-simulado', async (url, init) => {
    if (init?.body instanceof FormData) return Response.json({ ok: true, result: {} });
    const corpo = JSON.parse(String(init?.body));
    // O worker atende todos os clientes do banco: só contam os chats deste.
    if (String(url).endsWith('/sendMessage') && ['500001', '500002'].includes(String(corpo.chat_id))) mensagens.push({ chat: corpo.chat_id, texto: corpo.text,
      botoes: (corpo.reply_markup?.inline_keyboard ?? []).flat().map((b: { callback_data: string }) => b.callback_data) });
    if (String(url).endsWith('/answerCallbackQuery')) cliques.push(corpo.text);
    return Response.json({ ok: true, result: {} });
  });
  const captura = new CapturaService(vinculos, ideias, async () => { throw new Error('Anexo inesperado'); }, undefined,
    new CarrosselService(pool, relogio), new PublicacaoService(pool), undefined, agenda);
  const imagens = Array.from({ length: 5 }, () => ({
    caminho: context.tenantId + '/' + 'd'.repeat(64) + '.png', sha256: 'd'.repeat(64), largura: 1080, altura: 1350
  })) as ImagensCarrossel;
  const publicados: string[] = [];
  let publicacaoFalha = false;
  const fila = criarFila({
    pool, redis, prefixo: 'agenda-teste-' + randomUUID(), canal: telegram, atrasoMs: 20, erro: () => undefined, agora: relogio,
    arte: { telegram, render: { async criar() { return imagens; }, async carregar() { return Array<Buffer>(5).fill(Buffer.from('x')); },
      async paraJpeg() { return []; } } },
    publicador: { async publicar(_context, pedido) {
      if (publicacaoFalha) throw new Error('fora do ar');
      publicados.push(pedido.legenda);
      return { midia: String(publicados.length), link: 'https://www.instagram.com/p/' + publicados.length + '/' };
    } },
    provedores: {
      async transcrever() { throw new Error(); }, async classificar() { throw new Error(); },
      async gerarCarrossel(pedido) {
        return { dados: { gancho: 'Nota sem susto', destaque: 'sem susto', pergunta: 'Quer ver?',
          legenda: pedido.ideia + ' Mande ' + pedido.palavra + ' no direct.', ...conteudoCarrossel },
          consumo: { job: 'gerar_carrossel', provedor: 'openai', modelo: 'simulado', custo_usd: 0.0001 } };
      }
    }
  });
  let numero = 1;
  const clicar = (dados: string, chat = '500001') =>
    captura.receberClique(telegram, { chat, id: 'c' + numero, mensagemId: String(numero++), mensagemTexto: 'Prévia', dados });
  const escrever = async (texto: string, chat = '500001') => {
    await captura.receber(telegram, { chat, id: String(numero++), texto });
    return mensagens.at(-1)!.texto;
  };
  async function nova(texto: string, pilar: 'ia' | 'fiscal' | 'produto' | 'bastidores') {
    const serie = { ia: 'prompt_semana', fiscal: 'nota_sem_susto', produto: 'funciona_assim', bastidores: 'legado_ia' }[pilar];
    const { id } = await ideias.criar(context, { texto });
    await ideias.editar(context, id, { pilar, publico: 'software_house', serie, resumo: texto });
    return id;
  }
  const rodada = () => fila.agendarPendentes();
  /** Repete a rodada, como o serviço faz a cada dois segundos, até a condição valer. */
  const ate = (conferir: () => void | Promise<void>) =>
    vi.waitFor(async () => { await rodada(); await conferir(); }, { timeout: 9000, interval: 50 });
  const quieto = () => vi.waitFor(async () => {
    const { active = 0, waiting = 0, delayed = 0 } = await fila.queue.getJobCounts('active', 'waiting', 'delayed');
    expect(active + waiting + delayed).toBe(0);
  }, { timeout: 9000, interval: 30 });
  const arteDe = (id: number) => mensagens.filter(({ texto }) => texto.startsWith('Arte da ideia #' + id + ' ·')).at(-1);
  const postDe = async (ideia: number) => {
    const [rows] = await db.execute(`SELECT p.id, p.week, p.day, p.status, p.scheduled_at FROM tb_post p JOIN tb_post_has_idea pi
      ON pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id WHERE p.tb_tenant_id = :tb_tenant_id AND pi.tb_idea_id = :ideia
      ORDER BY p.id DESC LIMIT 1`, { ideia });
    return (rows as { id: number; week: string; day: string; status: string; scheduled_at: Date }[])[0];
  };

  try {
    await Promise.all([fila.worker.waitUntilReady(), fila.queue.waitUntilReady()]);
    const ia1 = await nova('Lição um.', 'ia');
    const ia2 = await nova('Lição dois.', 'ia');
    const projeto = await nova('Um sistema antigo por dentro.', 'bastidores');
    const fiscal = await nova('O que muda na nota.', 'fiscal');
    const urgente = await nova('Lição urgente.', 'ia');
    await ideias.editar(context, urgente, { urgente: true });

    // Antes da hora de montar, nada da semana seguinte é marcado.
    expect(await escrever('/agenda')).toContain('Vou montar na sexta, 8/1, às 09:00.');
    await rodada();
    await quieto();
    expect(await postDe(ia1)).toBeUndefined();
    expect(mensagens.filter(({ texto }) => texto.includes('montada'))).toHaveLength(0);

    // Na hora, cada dia recebe o seu assunto. A urgente passa na frente, e projeto entra no lugar do produto que falta.
    agora = new Date('2027-01-08T12:00:00Z');
    await ate(() => { for (const id of [ia1, ia2, projeto, fiscal, urgente]) expect(arteDe(id)?.botoes).toHaveLength(3); });
    await quieto();
    const dias = await Promise.all([urgente, projeto, ia1, fiscal, ia2].map(async (id) => (await postDe(id))?.day));
    expect(dias).toEqual(['segunda', 'terça', 'quarta', 'quinta', 'sexta']);
    expect((await postDe(urgente))?.scheduled_at).toEqual(new Date('2027-01-11T10:45:00Z'));
    expect((await postDe(projeto))?.scheduled_at).toEqual(new Date('2027-01-12T15:15:00Z'));
    const avisos = mensagens.filter(({ texto }) => texto.includes('montada'));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ chat: '500001', texto: expect.stringContaining('Semana de 11/1 a 17/1 montada.') });
    expect(arteDe(urgente)?.texto).toContain('Se você aprovar, sai segunda, 11/1, às 07:45.');
    expect(mensagens.every(({ chat, texto }) => chat === '500001' || !texto.startsWith('Arte'))).toBe(true);
    await expect(posts.editar(context, (await postDe(ia1))!.id, { tema: 'Outro' })).rejects.toThrow('espera a aprovação da arte');

    // Só o aprovador marca a saída. Aprovar não publica antes da hora nem oferece um segundo botão.
    await clicar('arte:aprovar:' + urgente + ':1', '500002');
    expect((await postDe(urgente))?.status).toBe('aguardando_aprovacao');
    const antes = mensagens.length;
    await clicar('arte:aprovar:' + urgente + ':1');
    expect(cliques.at(-1)).toContain('Sai segunda, 11/1, às 07:45.');
    expect(mensagens).toHaveLength(antes);
    await clicar('arte:aprovar:' + projeto + ':1');
    await clicar('arte:aprovar:' + fiscal + ':1');
    expect((await postDe(urgente))?.status).toBe('agendado');
    await rodada();
    await quieto();
    expect(publicados).toEqual([]);

    // Descartar libera o dia. A próxima ideia do assunto entra sozinha, e a ideia descartada não volta.
    const ia3 = await nova('Lição três.', 'ia');
    await clicar('arte:descartar:' + ia1 + ':1');
    expect(cliques.at(-1)).toContain('O dia ficou livre');
    await ate(async () => expect((await postDe(ia3))?.day).toBe('quarta'));
    expect((await postDe(ia1))?.status).toBe('descartado');

    // Na hora, sai uma vez só, mesmo com várias rodadas.
    agora = new Date('2027-01-11T10:45:00Z');
    await ate(async () => expect((await postDe(urgente))?.status).toBe('publicado'));
    await rodada();
    await rodada();
    await quieto();
    expect(publicados).toEqual(['Lição urgente. Mande PROMPT no direct.']);
    expect((await ideias.obter(context, urgente)).status).toBe('usada');

    // Com falha na hora, o bot avisa uma vez, para de insistir e deixa o botão para repetir.
    agora = new Date('2027-01-12T15:15:30Z');
    publicacaoFalha = true;
    await ate(async () => expect((await postDe(projeto))?.status).toBe('falhou'));
    await rodada();
    await quieto();
    expect(mensagens.filter(({ texto }) => texto.startsWith('Não publiquei a arte da ideia #' + projeto))).toHaveLength(1);
    expect(mensagens.at(-1)?.botoes).toEqual(['arte:publicar:' + projeto + ':1']);
    publicacaoFalha = false;
    await clicar('arte:publicar:' + projeto + ':1');
    await ate(async () => expect((await postDe(projeto))?.status).toBe('publicado'));
    expect(publicados).toHaveLength(2);

    // Sem aprovação, a hora passa e nada sai. A arte continua podendo ser aprovada, agora com a escolha do dia.
    agora = new Date('2027-01-13T10:46:00Z');
    await ate(async () => expect((await postDe(ia3))?.status).toBe('descartado'));
    await quieto();
    expect(mensagens.filter(({ texto }) => texto.includes('não foi aprovada a tempo'))).toHaveLength(1);
    expect(publicados).toHaveLength(2);
    await clicar('arte:aprovar:' + ia3 + ':1');
    expect(mensagens.at(-1)?.botoes).toEqual(['arte:publicar:' + ia3 + ':1', 'arte:agendar:' + ia3 + ':1']);
    await clicar('arte:agendar:' + ia3 + ':1', '500002');
    expect(cliques.at(-1)).toBe('Só um aprovador pode agendar.');
    await clicar('arte:agendar:' + ia3 + ':1');
    expect(cliques.at(-1)).toBe('Agendado. Sai segunda, 18/1, às 07:45.');
    await clicar('arte:agendar:' + ia3 + ':1');
    expect(cliques.at(-1)).toBe('Já está na agenda: segunda, 18/1, às 07:45.');

    // Serviço fora do ar por muito tempo: não publica atrasado sem perguntar.
    agora = new Date('2027-01-14T16:00:00Z');
    await ate(async () => expect((await postDe(fiscal))?.status).toBe('falhou'));
    await quieto();
    const atraso = mensagens.filter(({ texto }) => texto.includes('estava fora do ar'));
    expect(atraso).toHaveLength(1);
    expect(atraso[0]?.botoes).toEqual(['arte:publicar:' + fiscal + ':1']);
    expect(publicados).toHaveLength(2);

    // Tirar da agenda devolve a ideia, sem recolocá-la sozinha no mesmo dia.
    expect(await escrever('/tirar ' + ia3, '500002')).toBe('Só um aprovador pode mudar a agenda.');
    expect(await escrever('/tirar ' + ia3)).toContain('Tirei a ideia #' + ia3);
    expect(await escrever('/tirar ' + ia3)).toContain('não está na agenda');
    expect(await escrever('/tirar')).toContain('Use /tirar ID');
    expect((await ideias.obter(context, ia3)).status).toBe('classificada');
    agora = new Date('2027-01-15T12:00:00Z');
    await ate(() => expect(mensagens.filter(({ texto }) => texto.includes('Semana de 18/1 a 24/1 montada.'))).toHaveLength(1));
    await quieto();
    expect((await postDe(ia3))?.status).toBe('descartado');
    expect(mensagens.find(({ texto }) => texto.includes('Semana de 18/1'))?.texto).toContain('Sem ideia de IA no mundo real.');
    await rodada();
    await quieto();
    expect(mensagens.filter(({ texto }) => texto.includes('montada'))).toHaveLength(2);

    // Cliente sem agenda na configuração continua sem nada automático.
    const semAgenda = structuredClone(seed.config);
    delete semAgenda.agenda;
    const outro = await admin.create({ ...seed.tenant, slug: 'sem-agenda' }, semAgenda);
    await ideias.criar(outro, { texto: 'Ideia solta' });
    expect(await agenda.rodar(outro)).toEqual([]);
    expect(await agenda.mostrar(outro)).toContain('não está ligada');
  } finally {
    await fila.worker.close();
    try { await fila.queue.obliterate({ force: true }); } finally { await fila.queue.close(); }
  }
}
