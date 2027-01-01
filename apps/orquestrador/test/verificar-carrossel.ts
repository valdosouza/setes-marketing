import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { expect } from 'vitest';
import {
  CapturaService, CarrosselService, IdeiaService, TenantAdminService,
  TenantScopedRepository, VinculoCanalService, type ImagensCarrossel, type MarketingPool, type TenantSeed
} from '@setes/marketing-core';
import { Telegram } from '../../captura/src/telegram.js';
import { criarServidor } from '../../captura/src/http.js';
import { criarFila } from '../src/fila.js';
import { conteudoCarrossel } from './conteudo-carrossel.js';

async function aguardar(condicao: () => Promise<boolean>) {
  const fim = Date.now() + 9000;
  do {
    if (await condicao()) return;
    await setTimeout(40);
  } while (Date.now() < fim);
  throw new Error('Estado do carrossel não chegou');
}

export async function verificarCarrossel(pool: MarketingPool, seed: TenantSeed, redis: string) {
  const admin = new TenantAdminService(pool);
  const context = await admin.create(seed.tenant, seed.config);
  const db = new TenantScopedRepository(pool, context);
  const vinculos = new VinculoCanalService(pool);
  for (const [chat, papel] of [['390001', 'aprovador'], ['390002', 'colaborador']] as const) {
    const { code } = await admin.linkCode(context, papel);
    expect(await vinculos.vincular('telegram', chat, code)).toBe(true);
  }
  const ideias = new IdeiaService(pool);
  const ideia = await ideias.criar(context, { texto: 'Conferir vendas e movimentos de estoque' });
  const consumo = { job: 'gerar_carrossel', provedor: 'openai' as const, modelo: 'modelo-simulado', custo_usd: 0.0001 };
  await ideias.classificar(context, ideia.id, {
    pilar: 'produto', publico: 'lojista', serie: 'funciona_assim', urgente: false, resumo: 'Controle de estoque'
  }, { ...consumo, job: 'classificar_ideia' });
  const carrosseis = new CarrosselService(pool);
  const captura = new CapturaService(vinculos, ideias, async () => { throw new Error('Anexo inesperado'); }, undefined, carrosseis);
  const aprovador = await vinculos.resolver('telegram', '390001');
  if (!aprovador) throw new Error('Vínculo de teste ausente');
  let primeiraLegenda = true;
  let albuns = 0;
  const cliques: string[] = [];
  const pedidosAjuste: string[] = [];
  const imagens: ImagensCarrossel = [1, 2, 3, 4, 5].map(() => ({
    caminho: context.tenantId + '/' + 'a'.repeat(64) + '.png', sha256: 'a'.repeat(64), largura: 1080, altura: 1350
  }));
  const telegram = new Telegram('1:token-simulado', async (url, init) => {
    const metodo = new URL(String(url)).pathname.split('/').at(-1);
    if (metodo === 'sendMediaGroup') {
      expect(init?.body).toBeInstanceOf(FormData);
      const body = init?.body as FormData;
      expect(body.get('chat_id')).toBe('390001');
      const media = JSON.parse(String(body.get('media')));
      expect(media).toEqual([0, 1, 2, 3, 4].map(n => ({ type: 'photo', media: 'attach://slide' + n })));
      for (const n of [0, 1, 2, 3, 4]) expect(body.get('slide' + n)).toBeInstanceOf(Blob);
      albuns++;
    } else {
      const body = JSON.parse(String(init?.body));
      if (metodo === 'sendMessage' && body.reply_markup?.inline_keyboard) {
        expect(body.reply_markup.inline_keyboard[0].map((b: { text: string }) => b.text))
          .toEqual(['Aprovar', 'Ajustar', 'Descartar']);
        if (primeiraLegenda) {
          primeiraLegenda = false;
          return new Response(null, { status: 502 });
        }
      }
      if (metodo === 'answerCallbackQuery') cliques.push(body.text);
      if (metodo === 'sendMessage' && body.reply_markup?.force_reply) pedidosAjuste.push(body.text);
    }
    return Response.json({ ok: true, result: {} });
  });
  const servidor = criarServidor(captura, telegram, 'segredo-sintetico');
  const fila = criarFila({
    pool, redis, prefixo: 'carrossel-teste-' + randomUUID(), canal: telegram,
    arte: { telegram, render: { async criar(_context, _id, _versao, roteiro) {
        expect(roteiro.slides).toHaveLength(3);
        return imagens;
      },
      async carregar() { return imagens.map((_, n) => Buffer.from('slide ' + n)); } } },
    somenteArteDaIdeia: ideia.id, atrasoMs: 80, erro: () => undefined,
    provedores: {
      async transcrever() { throw new Error('Áudio fora do teste'); },
      async classificar() { throw new Error('Classificação fora do teste'); },
      async gerarCarrossel(pedido) {
        if (pedido.ajuste) expect(pedido.anterior?.gancho).toBe('Estoque em dia');
        return { consumo, dados: { gancho: pedido.ajuste ? 'Veja seu estoque' : 'Estoque em dia',
          destaque: pedido.ajuste ? 'estoque' : 'em dia', pergunta: 'Quer ver o estoque?',
          legenda: 'Mande DEMO no direct.', ...conteudoCarrossel } };
      }
    }
  });
  try {
    await Promise.all([fila.worker.waitUntilReady(), fila.queue.waitUntilReady()]);
    await new Promise<void>(ok => servidor.listen(0, '127.0.0.1', ok));
    const endereco = servidor.address();
    if (!endereco || typeof endereco === 'string') throw new Error('Sem endereço de teste');
    let atualizacao = 1;
    async function mandar(dados: object) {
      const r = await fetch('http://127.0.0.1:' + (endereco as { port: number }).port + '/telegram/webhook', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'segredo-sintetico' },
        body: JSON.stringify({ update_id: atualizacao++, ...dados })
      });
      expect(r.status).toBe(200);
    }
    const chat = { id: 390001, type: 'private' };
    const clique = (acao: string, versao: number, usuario = chat.id) => mandar({ callback_query: {
      id: 'clique-' + atualizacao, from: { id: usuario }, message: { message_id: 5, chat: { ...chat, id: usuario }, text: 'Prévia' },
      data: 'arte:' + acao + ':' + ideia.id + ':' + versao
    } });
    const status = async (versao: number) => {
      const [rows] = await db.execute(
        'SELECT status FROM tb_idea_carousel WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = :id AND version = :versao',
        { id: ideia.id, versao }
      );
      return (rows as { status: string }[])[0]?.status;
    };
    await mandar({ message: { message_id: 1, chat, text: '/gerar ' + ideia.id } });
    await fila.agendarPendentes();
    await aguardar(async () => await status(1) === 'enviada');
    expect(albuns).toBe(1);
    await clique('aprovar', 1, 390002);
    expect(cliques.at(-1)).toBe('Só um aprovador pode decidir.');
    await clique('ajustar', 1);
    expect(pedidosAjuste[0]).toContain('Ajuste da arte ' + ideia.id + '-1');
    await mandar({ message: { message_id: 6, chat, text: 'Mude o título',
      reply_to_message: { from: { is_bot: true }, text: pedidosAjuste[0] } } });
    await fila.agendarPendentes();
    await aguardar(async () => await status(2) === 'enviada');
    await clique('aprovar', 1);
    expect(cliques.at(-1)).toBe('Esta versão foi substituída.');
    await clique('descartar', 2);
    expect(await status(2)).toBe('descartada');
    expect((await ideias.obter(context, ideia.id)).status).toBe('classificada');
    expect(await carrosseis.solicitar(aprovador, ideia.id)).toContain('Solicitei');
    await fila.agendarPendentes();
    await aguardar(async () => await status(3) === 'enviada');
    await Promise.all([clique('aprovar', 3), clique('aprovar', 3)]);
    expect(await status(3)).toBe('aprovada');
    const [registros] = await db.execute(
      "SELECT id FROM tb_decision_log WHERE tb_tenant_id = :tb_tenant_id AND entity_id = :id AND job = 'aprovar_carrossel'",
      { id: ideia.id }
    );
    expect(registros).toHaveLength(1);
    expect(albuns).toBe(3);
  } finally {
    servidor.closeAllConnections();
    await new Promise<void>(ok => servidor.close(() => ok()));
    await fila.worker.close();
    try { await fila.queue.obliterate({ force: true }); } finally { await fila.queue.close(); }
  }
}
