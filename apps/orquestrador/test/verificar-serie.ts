import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import {
  AgendaService, CapturaService, CarrosselService, ConexaoService, IdeiaService, PublicacaoService, SerieService, TenantAdminService,
  TenantScopedRepository, VinculoCanalService, type ImagensCarrossel, type MarketingPool, type RoteiroCarrossel, type TenantSeed
} from '@setes/marketing-core';
import { Telegram } from '../../captura/src/telegram.js';
import { serieExemplo } from '../../../packages/marketing-core/test/serie-exemplo.js';
import { criarFila } from '../src/fila.js';
import { conteudoCarrossel } from './conteudo-carrossel.js';

// Três semanas de uma série em partes: ordem, parte sem aprovação, pausa, recusa, falha e ideia urgente.
export async function verificarSerie(pool: MarketingPool, seed: TenantSeed, redis: string) {
  const admin = new TenantAdminService(pool);
  const context = await admin.create({ ...seed.tenant, slug: 'serie' }, seed.config);
  const db = new TenantScopedRepository(pool, context);
  const vinculos = new VinculoCanalService(pool);
  for (const [chat, papel] of [['600001', 'aprovador'], ['600002', 'colaborador']] as const) {
    expect(await vinculos.vincular('telegram', chat, (await admin.linkCode(context, papel)).code)).toBe(true);
  }
  await new ConexaoService(pool, Buffer.alloc(32, 7).toString('base64')).salvar(context, { token: 'x'.repeat(30), conta: '17841400000000002' });
  let agora = new Date('2027-01-08T12:00:00Z'); // Sexta, 09:00 em São Paulo.
  const relogio = () => agora;
  const ideias = new IdeiaService(pool);
  const series = new SerieService(pool);
  const mensagens: { texto: string; botoes: string[] }[] = [];
  const cliques: string[] = [];
  const telegram = new Telegram('1:token-simulado', async (url, init) => {
    if (init?.body instanceof FormData) return Response.json({ ok: true, result: {} });
    const corpo = JSON.parse(String(init?.body));
    // O worker atende todos os clientes do banco: só contam os chats deste.
    if (String(url).endsWith('/sendMessage') && ['600001', '600002'].includes(String(corpo.chat_id))) mensagens.push({ texto: corpo.text,
      botoes: (corpo.reply_markup?.inline_keyboard ?? []).flat().map((b: { callback_data: string }) => b.callback_data) });
    if (String(url).endsWith('/answerCallbackQuery')) cliques.push(corpo.text);
    return Response.json({ ok: true, result: {} });
  });
  const captura = new CapturaService(vinculos, ideias, async () => { throw new Error('Anexo inesperado'); }, undefined,
    new CarrosselService(pool, relogio), new PublicacaoService(pool), undefined, new AgendaService(pool, relogio), series);
  const imagens = Array.from({ length: 5 }, () => ({
    caminho: context.tenantId + '/' + 'e'.repeat(64) + '.png', sha256: 'e'.repeat(64), largura: 1080, altura: 1350
  })) as ImagensCarrossel;
  const publicados: string[] = [];
  const desenhados: RoteiroCarrossel[] = [];
  const pedidos: (string | null)[] = [];
  let falhaNoInstagram = false;
  const fila = criarFila({
    pool, redis, prefixo: 'serie-teste-' + randomUUID(), canal: telegram, atrasoMs: 20, erro: () => undefined, agora: relogio,
    arte: { telegram, render: {
      async criar(_context, _id, _versao, roteiro) { desenhados.push(roteiro); return imagens; },
      async carregar() { return Array<Buffer>(5).fill(Buffer.from('x')); }, async paraJpeg() { return []; }
    } },
    publicador: { async publicar(_context, pedido) {
      if (falhaNoInstagram) throw new Error('fora do ar');
      publicados.push(pedido.legenda);
      return { midia: String(publicados.length), link: 'https://www.instagram.com/p/' + publicados.length + '/' };
    } },
    provedores: {
      async transcrever() { throw new Error(); }, async classificar() { throw new Error(); },
      async gerarCarrossel(pedido) {
        const [minhas] = await db.execute('SELECT id FROM tb_idea WHERE tb_tenant_id = :tb_tenant_id AND content = :ideia', { ideia: pedido.ideia });
        if ((minhas as unknown[]).length) pedidos.push(pedido.parte);
        return { dados: { gancho: 'Texto da IA', destaque: 'da IA', pergunta: 'Próxima parte',
          legenda: pedido.ideia + ' Mande ' + pedido.palavra + ' no direct.', ...conteudoCarrossel },
          consumo: { job: 'gerar_carrossel', provedor: 'openai', modelo: 'simulado', custo_usd: 0.0001 } };
      }
    }
  });
  let numero = 1;
  const clicar = (dados: string, chat = '600001') =>
    captura.receberClique(telegram, { chat, id: 'c' + numero, mensagemId: String(numero++), mensagemTexto: 'Prévia', dados });
  const escrever = async (texto: string, chat = '600001') => {
    await captura.receber(telegram, { chat, id: String(numero++), texto });
    return mensagens.at(-1)!.texto;
  };
  const ate = (conferir: () => void | Promise<void>) =>
    vi.waitFor(async () => { await fila.agendarPendentes(); await conferir(); }, { timeout: 9000, interval: 50 });
  const quieto = () => vi.waitFor(async () => {
    await fila.agendarPendentes();
    const { active = 0, waiting = 0, delayed = 0 } = await fila.queue.getJobCounts('active', 'waiting', 'delayed');
    expect(active + waiting + delayed).toBe(0);
  }, { timeout: 9000, interval: 60 });
  /** Dia e estado do último post de cada parte, na ordem da série. */
  const quadro = async () => {
    const [rows] = await db.execute(`SELECT e.position, (SELECT CONCAT(DATE_FORMAT(p.scheduled_at, '%d'), ' ', p.status) FROM tb_post p
        JOIN tb_post_has_idea pi ON pi.tb_tenant_id = p.tb_tenant_id AND pi.tb_post_id = p.id
        WHERE p.tb_tenant_id = e.tb_tenant_id AND pi.tb_idea_id = e.tb_idea_id AND p.status <> 'descartado' ORDER BY p.id DESC LIMIT 1) AS post
      FROM tb_idea_episode e WHERE e.tb_tenant_id = :tb_tenant_id ORDER BY e.position`);
    return (rows as { post: string | null }[]).map(({ post }) => post);
  };
  const arteDe = (id: number) => mensagens.filter(({ texto }) => texto.startsWith('Arte da ideia #' + id + ' ·')).at(-1);

  try {
    await Promise.all([fila.worker.waitUntilReady(), fila.queue.waitUntilReady()]);
    const avulsa = (await ideias.criar(context, { texto: 'Ideia solta de IA.' })).id;
    await ideias.editar(context, avulsa, { pilar: 'ia', publico: 'dev', serie: 'prompt_semana', resumo: 'Ideia solta' });

    // Carga: recusa texto fora do formato, grava em ordem e pode ser repetida.
    const exemplo = serieExemplo();
    const semConvite = structuredClone(exemplo);
    semConvite.partes[1]!.roteiro.legenda = 'Sem convite.';
    await expect(series.carregar(context, semConvite)).rejects.toThrow('VAULT no direct');
    const semDestaque = structuredClone(exemplo);
    semDestaque.partes[1]!.roteiro.destaque = 'outro texto';
    await expect(series.carregar(context, semDestaque)).rejects.toThrow('destaque');
    await expect(series.carregar(context, { ...exemplo, serie: 'prompt_semana' })).rejects.toThrow('série em partes');
    expect(await series.carregar(context, exemplo)).toEqual({ novas: 6, atualizadas: 0, mantidas: 0 });
    expect(await series.carregar(context, exemplo)).toEqual({ novas: 0, atualizadas: 6, mantidas: 0 });
    await expect(series.carregar(context, serieExemplo(5))).rejects.toThrow('menos partes');
    const p = Array.from({ length: 6 }, (_, n) => avulsa + 1 + n) as [number, number, number, number, number, number];
    // As partes não escondem as ideias de Valdo nas listas.
    expect((await ideias.listar(context)).map(({ id }) => id)).toEqual([avulsa]);
    expect(await escrever('/ideias')).not.toContain('Lição');

    // A semana recebe as três partes em ordem, com o texto pronto e sem chamar a IA. A ideia solta espera.
    await ate(() => { for (const id of p.slice(0, 3)) expect(arteDe(id)?.botoes).toHaveLength(3); });
    await quieto();
    expect(await quadro()).toEqual(['11 aguardando_aprovacao', '13 aguardando_aprovacao', '15 aguardando_aprovacao', null, null, null]);
    expect(pedidos).toEqual([]);
    // As artes da semana são desenhadas em paralelo: a ordem que vale é a do dia marcado.
    const primeira = desenhados.find(({ gancho }) => gancho === 'Parte 1 da série');
    expect(primeira).toMatchObject({ serie: 'Princípio do Vault', serie_id: 'por_dentro_do_vault', palavra: 'VAULT' });
    expect(primeira?.slides?.[1]).toMatchObject({ rotulos: ['Antes', 'Hoje'] });
    expect(await escrever('/serie')).toContain('0 de 6 partes no ar');
    // Uma parte com arte não muda mais pela carga.
    expect(await series.carregar(context, exemplo)).toEqual({ novas: 0, atualizadas: 3, mantidas: 3 });

    // Só a parte 2 foi aprovada. Sem a 1, nenhuma sai: as três andam, e a 2 segue aprovada no dia novo.
    await clicar('arte:aprovar:' + p[1] + ':1');
    expect(cliques.at(-1)).toContain('Sai quarta, 13/1');
    agora = new Date('2027-01-11T10:45:30Z');
    await ate(async () => expect((await quadro()).slice(0, 3)).toEqual(['13 aguardando_aprovacao', '15 agendado', null]));
    await quieto();
    expect(mensagens.filter(({ texto }) => texto.includes('não foi aprovada a tempo'))).toHaveLength(1);
    expect(publicados).toEqual([]);

    // Fora de ordem, nem o botão Publicar agora nem o Agendar passam na frente.
    await clicar('arte:publicar:' + p[1] + ':1');
    expect(cliques.at(-1)).toContain('Antes dela falta sair a ideia #' + p[0]);
    await escrever('/gerar ' + p[3]);
    await ate(() => expect(arteDe(p[3])).toBeDefined());
    await clicar('arte:aprovar:' + p[3] + ':1');
    expect(cliques.at(-1)).toContain('próximo dia livre da série');
    await clicar('arte:agendar:' + p[3] + ':1');
    expect(cliques.at(-1)).toContain('sozinhas, em ordem');

    // Aprovada, a 1 sai no dia novo.
    await clicar('arte:aprovar:' + p[0] + ':1');
    agora = new Date('2027-01-13T10:45:10Z');
    await ate(async () => expect((await quadro())[0]).toBe('13 publicado'));
    await quieto();
    expect(publicados).toEqual(['Texto da parte 1. Mande VAULT no direct.']);

    // Tirar uma parte para a série. O dia vai para a ideia solta, e nenhuma parte seguinte entra.
    expect(await escrever('/tirar ' + p[1])).toContain('A série espera nesta parte');
    await ate(() => expect(arteDe(avulsa)).toBeDefined());
    await quieto();
    expect(await quadro()).toEqual(['13 publicado', null, null, null, null, null]);
    expect(await escrever('/agenda')).toContain('está parada: a ideia #' + p[1]);
    expect(await escrever('/serie continuar', '600002')).toContain('Só um aprovador');
    expect(await escrever('/serie outra')).toContain('Use /serie');

    // Na sexta, retomada: a semana seguinte recebe 2, 3 e 4. A 2 e a 4 já estavam aprovadas.
    agora = new Date('2027-01-15T12:00:00Z');
    expect(await escrever('/serie continuar')).toContain('A série continua');
    expect(await escrever('/serie continuar')).toContain('Nenhuma série está parada');
    await ate(async () => expect(await quadro()).toEqual(
      ['13 publicado', '18 agendado', '20 aguardando_aprovacao', '22 agendado', null, null]));
    await quieto();

    // Descartar a arte da 3 para a série nela e solta a 4. A nova versão é da IA e sabe que é uma parte.
    await clicar('arte:descartar:' + p[2] + ':1');
    expect(cliques.at(-1)).toContain('A série espera nesta parte');
    await quieto();
    expect(await quadro()).toEqual(['13 publicado', '18 agendado', null, null, null, null]);
    expect(await escrever('/serie')).toContain('/gerar ' + p[2]);
    await escrever('/gerar ' + p[2]);
    await ate(async () => expect((await quadro()).slice(2, 4)).toEqual(['20 aguardando_aprovacao', '22 agendado']));
    await ate(() => expect(arteDe(p[2])?.texto).toContain('versão 2'));
    expect(pedidos).toEqual([null, 'Lição 1, parte 3 de 3']); // O primeiro pedido foi o da ideia solta.
    await clicar('arte:aprovar:' + p[2] + ':2');

    // O Instagram falha na 2: a 3 não passa na frente, mesmo aprovada e na hora.
    falhaNoInstagram = true;
    agora = new Date('2027-01-18T10:45:10Z');
    await ate(async () => expect((await quadro())[1]).toBe('18 falhou'));
    await quieto();
    falhaNoInstagram = false;
    agora = new Date('2027-01-20T10:45:10Z');
    await ate(async () => expect((await quadro()).slice(1)).toEqual(['18 falhou', null, null, null, null]));
    await quieto();
    expect(mensagens.filter(({ texto }) => texto.includes('a parte anterior, ideia #' + p[1]))).toHaveLength(1);
    expect(publicados).toHaveLength(1);
    expect(await escrever('/serie continuar')).toContain('#' + p[1]);
    await ate(async () => expect((await quadro()).slice(1, 3)).toEqual(['22 agendado', null]));

    // Uma ideia urgente ocupa o primeiro dia da semana seguinte. A série continua depois dela, em ordem.
    const urgente = (await ideias.criar(context, { texto: 'Novidade de hoje.' })).id;
    await ideias.editar(context, urgente, { pilar: 'ia', publico: 'dev', serie: 'prompt_semana', resumo: 'Novidade', urgente: true });
    agora = new Date('2027-01-22T12:00:00Z');
    await ate(async () => expect((await quadro()).slice(1, 5)).toEqual(['22 publicado', '27 agendado', '29 agendado', null]));
    await quieto();
    expect(publicados.at(-1)).toBe('Texto da parte 2. Mande VAULT no direct.');
    expect(mensagens.find(({ texto }) => texto.includes('Semana de 25/1 a 31/1 montada.'))?.texto).toContain('#' + urgente + ' · Novidade');
  } finally {
    await fila.worker.close();
    try { await fila.queue.obliterate({ force: true }); } finally { await fila.queue.close(); }
  }
}
