import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { expect } from 'vitest';
import {
  CapturaService, IdeiaService, PostService, ProcessamentoService, PropostaService, SemanaService, TenantAdminService, TenantScopedRepository,
  VinculoCanalService, type MarketingPool, type TenantSeed
} from '@setes/marketing-core';
import { criarFila } from '../src/fila.js';

async function ate(condition: () => Promise<boolean> | boolean): Promise<void> {
  const limite = Date.now() + 12_000;
  do {
    if (await condition()) return;
    await setTimeout(40);
  } while (Date.now() < limite);
  throw new Error('O processamento esperado não chegou ao estado final');
}

export async function verificarFluxo(pool: MarketingPool, seed: TenantSeed, redis: string) {
  const admin = new TenantAdminService(pool);
  const ideias = new IdeiaService(pool);
  const vinculos = new VinculoCanalService(pool);
  const posts = new PostService(pool);
  const semanas = new SemanaService(pool);
  const configA = {
    ...seed.config, semana_padrao: seed.config.semana_padrao.slice(0, 1),
    limites: { ideias_mes: 1, posts_semana: null }
  };
  const a = await admin.create({ ...seed.tenant, slug: 'worker-a' }, configA);
  const b = await admin.create({ ...seed.tenant, slug: 'worker-b' }, seed.config);
  const s = await admin.create({ ...seed.tenant, slug: 'worker-suspenso' }, seed.config);
  const limitado = await admin.create({ ...seed.tenant, slug: 'worker-limite' }, seed.config);
  const dbA = new TenantScopedRepository(pool, a);
  const dbB = new TenantScopedRepository(pool, b);
  const msgs: { chat: string; texto: string }[] = [];
  const enviados = async (chat: string, texto: string) => { msgs.push({ chat, texto }); };

  for (const [chat, context, aprovador] of [
    ['91001', a, true], ['91002', a, false], ['92001', b, true], ['92002', b, false]
  ] as const) {
    const { code } = await admin.linkCode(context, aprovador ? 'aprovador' : 'colaborador');
    expect(await vinculos.vincular('telegram', chat, code)).toBe(true);
  }

  const captura = new CapturaService(
    vinculos, ideias, async (ctx) => ctx.tenantId + '/' + 'a'.repeat(64) + '.oga', new PropostaService(pool)
  );
  const canal = {
    nome: 'telegram', enviar: enviados, baixar: async () => ({ bytes: new Uint8Array([1, 2]), extensao: 'oga' })
  };
  await captura.receber(canal, { chat: '91001', id: '99', anexo: { id: 'voz', tipo: 'audio' } });
  await captura.receber({
    nome: 'telegram', enviar: enviados, baixar: async () => ({ bytes: new Uint8Array([1, 2]), extensao: 'jpg' })
  }, { chat: '92001', id: '100', anexo: { id: 'foto', tipo: 'imagem' } });
  const invalida = await ideias.criar(b, { texto: 'Resposta fora do catálogo' });
  const repetir = await ideias.criar(b, { texto: 'Falha transitória' });
  const parada = await ideias.criar(s, { texto: 'Ideia suspensa' });
  await admin.suspend(s);
  await ideias.criar(limitado, { texto: 'Limite bloqueado 1' });
  await ideias.criar(limitado, { texto: 'Limite bloqueado 2' });
  await admin.setConfig(limitado, { ...seed.config, limites: { ideias_mes: 1, posts_semana: null } });

  const invocacoes: { texto: string; corrigir: boolean }[] = [];
  const transcritas: string[] = [];
  const imagens: number[] = [];
  const erros: string[] = [];
  let bloquearSegundoChat = true;
  let geracoes = 0;
  let falharPrimeiroEnvioProposta = true;
  let ativosB = 0;
  let picoB = 0;
  const fila = criarFila({
    pool, redis, prefixo: 'setes-teste-' + randomUUID(), atrasoMs: 75, erro: (msg) => erros.push(msg),
    gerarAutomaticamente: true,
    canal: { async enviar(chat, texto) {
      if (falharPrimeiroEnvioProposta && texto.startsWith('Duas opções de post')) {
        falharPrimeiroEnvioProposta = false;
        throw new Error('Falha simulada no envio das propostas');
      }
      if (bloquearSegundoChat && chat === '91002' && texto.startsWith('Resumo da semana')) {
        throw new Error('Falha simulada no segundo destinatário');
      }
      await enviados(chat, texto);
    } },
    provedores: {
      async gerarOpcoes(config, ideia) {
        if (ideia.texto !== 'Discutir emissão fiscal em dezembro') {
          throw new Error('Ideia criada por outro cenário da suíte');
        }
        expect(config.pilares.some(({ id }) => id === ideia.pilar)).toBe(true);
        geracoes++;
        return {
          dados: [
            { gancho: 'Nota sem susto', texto: 'Confira a nota antes de emitir.', legenda: 'O que você confere primeiro?' },
            { gancho: 'Erros que atrasam a emissão', texto: 'Separe os dados fiscais antes de começar.', legenda: 'Como você se prepara?' }
          ],
          consumo: { job: 'gerar_propostas', provedor: 'openai', modelo: 'gpt-5.4-mini', custo_usd: 0.00001 }
        };
      },
      async transcrever(id, caminho) {
        expect(caminho.startsWith(String(id) + '/')).toBe(true);
        transcritas.push(caminho);
        return {
          texto: 'Discutir emissão fiscal em dezembro',
          consumo: { job: 'transcrever', provedor: 'openai', modelo: 'whisper-1', minutos: 0.5, custo_usd: 0.003 }
        };
      },
      async classificar(config, texto, corrigir, imagem) {
        if (imagem) {
          expect(texto).toBe('');
          imagens.push(imagem.tenantId);
        }
        invocacoes.push({ texto, corrigir });
        if (texto.startsWith('Resposta') || texto.startsWith('Falha')) {
          picoB = Math.max(picoB, ++ativosB);
          await setTimeout(25);
          ativosB--;
        }
        if (texto === 'Falha transitória' && invocacoes.filter((i) => i.texto === texto).length === 1) {
          throw new Error('Falha transitória simulada');
        }
        const pilar = texto.startsWith('Resposta') ? 'inexistente' : 'fiscal';
        expect(config.pilares.some((item) => item.id === 'fiscal')).toBe(true);
        return {
          dados: { pilar, publico: 'lojista', serie: 'reforma_60', urgente: false, resumo: 'Emissão fiscal' },
          consumo: { job: 'classificar_ideia', provedor: 'anthropic', modelo: 'claude-haiku-5-5',
            tokens_entrada: 16, tokens_saida: 10, tokens_cache: 80, custo_usd: 0.00001 }
        };
      }
    }
  });
  try {
    await Promise.all([fila.worker.waitUntilReady(), fila.queue.waitUntilReady()]);
    await fila.queue.add('classificar_ideia', {
      tipo: 'classificar_ideia', tenant_id: s.tenantId, id: parada.id, revisao: 1
    });
    await fila.agendarPendentes();
    await fila.agendarPendentes();
    await ate(async () => (await ideias.obter(a, 1)).status === 'classificada' &&
      (await ideias.obter(b, repetir.id)).status === 'classificada' &&
      (await ideias.obter(b, 1)).status === 'classificada' &&
      msgs.some(({ chat, texto }) => chat === '92001' && texto.includes('Falha no processamento')));
    const [consumos] = await dbA.execute(
      'SELECT job, provider FROM tb_usage WHERE tb_tenant_id = :tb_tenant_id ORDER BY id'
    );
    expect(consumos).toEqual([
      { job: 'transcrever', provider: 'openai' }, { job: 'classificar_ideia', provider: 'anthropic' }
    ]);
    const [decisoes] = await dbB.execute(
      'SELECT reason FROM tb_decision_log WHERE tb_tenant_id = :tb_tenant_id ORDER BY id'
    );
    expect(decisoes).toHaveLength(4);
    expect(imagens).toEqual([b.tenantId]);
    expect(transcritas.filter((path) => path.startsWith(a.tenantId + '/'))).toHaveLength(1);
    expect(invocacoes.filter(({ texto }) => texto.startsWith('Resposta')).map(({ corrigir }) => corrigir))
      .toEqual([false, true]);
    expect(invocacoes.filter(({ texto }) => texto === 'Falha transitória')).toHaveLength(2);
    expect(invocacoes.some(({ texto }) => /Ideia suspensa|Limite bloqueado/.test(texto))).toBe(false);
    expect(picoB).toBe(1);
    const processamento = new ProcessamentoService(pool);
    await expect(processamento.registrarClassificacao(s, {
      tipo: 'classificar_ideia', tenant_id: s.tenantId, id: parada.id, revisao: 1
    }, { pilar: 'fiscal', publico: 'lojista', serie: 'reforma_60', urgente: false, resumo: 'Nota' }, {
      job: 'classificar_ideia', provedor: 'anthropic', modelo: 'claude-haiku-5-5', custo_usd: 0.00001
    }, seed.config)).resolves.toBe('encerrada');
    expect((await ideias.obter(s, parada.id)).status).toBe('capturada');
    const dbS = new TenantScopedRepository(pool, s);
    const [usoSuspenso] = await dbS.execute(
      'SELECT job FROM tb_usage WHERE tb_tenant_id = :tb_tenant_id'
    );
    expect(usoSuspenso).toEqual([{ job: 'classificar_ideia' }]);
    expect((await ideias.obter(b, invalida.id)).status).toBe('capturada');
    expect(msgs.some(({ chat }) => chat === '92002')).toBe(false);
    expect(erros.length).toBeGreaterThan(0);

    await fila.agendarPendentes();
    await ate(async () => {
      const [rows] = await dbA.execute(
        "SELECT tb_idea_id FROM tb_idea_proposal WHERE tb_tenant_id = :tb_tenant_id AND status = 'enviada'"
      );
      return Array.isArray(rows) && rows.length === 1;
    });
    expect(msgs.filter(({ texto }) => texto.startsWith('Duas opções de post')).map(({ chat }) => chat)).toEqual(['91001']);
    expect(geracoes).toBe(1);
    await captura.receber(canal, { chat: '91002', id: '101', texto: '/aprovar 1-1 A' });
    expect(msgs.at(-1)?.texto).toMatch(/Só um aprovador/);
    await captura.receber(canal, { chat: '92001', id: '102', texto: '/aprovar 1-1 A' });
    expect(msgs.at(-1)?.texto).toMatch(/Proposta indisponível/);
    await Promise.all([
      captura.receber(canal, { chat: '91001', id: '103', texto: '/aprovar 1-1 A' }),
      captura.receber(canal, { chat: '91001', id: '104', texto: '/aprovar 1-1 B' })
    ]);
    const [escolhida] = await dbA.execute(
      'SELECT status, chosen_option FROM tb_idea_proposal WHERE tb_tenant_id = :tb_tenant_id AND tb_idea_id = 1'
    );
    expect(escolhida).toEqual([{ status: 'aprovada', chosen_option: expect.stringMatching(/^[AB]$/) }]);
    expect(msgs.filter(({ texto }) => /^Opção [AB] aprovada/.test(texto))).toHaveLength(1);
    expect(msgs.filter(({ texto }) => texto.includes('já foi aprovada'))).toHaveLength(1);

    const semana = '2026-W44';
    await posts.criarRascunho(a, {
      semana, dia: 'segunda', formato: 'reel', serie: 'reforma_60', tema: 'Tema da semana',
      roteiro: { gancho: 'Gancho', texto_tela: [], falas: [] }, legenda: 'Legenda', ideia_ids: [1]
    });
    await semanas.marcarPronta(a, semana);
    await fila.agendarPendentes();
    await ate(async () => (await semanas.obter(a, semana)).resumo_status === 'falhou' &&
      msgs.some(({ chat, texto }) => chat === '91001' && texto.includes('Falha no processamento de ' + semana)));
    expect(msgs.filter(({ texto }) => texto.includes('Tema da semana')).map(({ chat }) => chat)).toEqual(['91001']);
    bloquearSegundoChat = false;
    await semanas.marcarPronta(a, semana, undefined, true);
    await fila.agendarPendentes();
    await ate(async () => (await semanas.obter(a, semana)).resumo_status === 'enviado');
    expect(msgs.filter(({ texto }) => texto.includes('Tema da semana')).map(({ chat }) => chat)).toEqual(['91001', '91002']);
  } finally {
    await fila.worker.close();
    try { await fila.queue.obliterate({ force: true }); } finally { await fila.queue.close(); }
  }
}
