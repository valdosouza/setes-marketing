import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { TenantConfigSchema } from '@setes/marketing-core';
import { criarProvedores } from '../src/provedores.js';
import { configurarClassificador, configurarGerador } from '../src/classificador-config.js';
import seed from '../../../db/seeds/tenant-setes.json';

it('envia áudio ao Whisper e uma foto sem legenda ao Claude, com medição e cache', async () => {
  const raiz = await mkdtemp(join(tmpdir(), 'setes-provedores-'));
  const fonema = 'a'.repeat(64) + '.oga';
  const foto = 'b'.repeat(64) + '.jpg';
  const previsao = { pilar: 'fiscal', publico: 'lojista', serie: 'reforma_60', urgente: false, resumo: 'Fiscal' };
  const requisitar = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    const endereco = String(url);
    if (endereco === 'https://api.openai.com/v1/audio/transcriptions') {
      expect(init?.body).toBeInstanceOf(FormData);
      const form = init?.body as FormData;
      expect(form.get('language')).toBe('pt');
      expect(form.get('model')).toBe('whisper-1');
      expect(form.get('response_format')).toBe('verbose_json');
      expect((form.get('file') as File).name).toBe('audio.ogg');
      return Response.json({ text: 'Áudio de teste', duration: 30 });
    }
    expect(endereco).toMatch(/api\.anthropic\.com\/v1\/messages/);
    const payload = JSON.parse(String(init?.body));
    expect(payload.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(payload.system[0].text).toContain('reforma_60');
    expect(payload.messages[0].content[1]).toMatchObject({
      type: 'image', source: { media_type: 'image/jpeg', type: 'base64' }
    });
    return Response.json({
      content: [{ type: 'text', text: JSON.stringify(previsao) }],
      usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 500, cache_creation_input_tokens: 0 }
    });
  });
  vi.stubGlobal('fetch', requisitar);
  try {
    await mkdir(join(raiz, '1'));
    await writeFile(join(raiz, '1', fonema), 'audio fictício');
    await writeFile(join(raiz, '1', foto), 'imagem fictícia');
    const provedores = criarProvedores({
      raizMidia: raiz, openaiKey: 'teste', whisperUsdMinuto: 0.006,
      classificador: configurarClassificador({ ANTHROPIC_API_KEY: 'teste' })
    });
    await expect(provedores.transcrever(2, '1/' + fonema)).rejects.toThrow(/diretório do cliente/);
    expect(requisitar).not.toHaveBeenCalled();
    const resultado = await provedores.transcrever(1, '1/' + fonema);
    expect(resultado).toMatchObject({ texto: 'Áudio de teste', consumo: { minutos: 0.5, custo_usd: 0.003 } });
    const classificada = await provedores.classificar(TenantConfigSchema.parse(seed.config), '', false, {
      tenantId: 1, caminho: '1/' + foto
    });
    expect(classificada.dados).toEqual(previsao);
    expect(classificada.consumo.tokens_cache).toBe(500);
    expect(classificada.consumo.custo_usd).toBeCloseTo(0.00004, 8);
    const gpt = criarProvedores({
      raizMidia: raiz, openaiKey: 'teste-gpt', whisperUsdMinuto: 0.006,
      classificador: configurarClassificador({ IA_PROVEDOR: 'openai' })
    });
    requisitar.mockImplementation(async (url, init) => {
      expect(String(url)).toBe('https://api.openai.com/v1/chat/completions');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer teste-gpt');
      const pedido = JSON.parse(String(init?.body));
      expect(pedido.model).toBe('gpt-5.4-mini');
      expect(pedido.messages[0].content).toContain('reforma_60');
      const mensagem = pedido.messages[1].content;
      if (Array.isArray(mensagem)) {
        expect(mensagem[1].image_url.url).toBe('data:image/jpeg;base64,' + Buffer.from('imagem fictícia').toString('base64'));
      } else {
        expect(JSON.parse(mensagem)).toEqual({ ideia: 'Fiscal', segunda_tentativa: true });
      }
      return Response.json({
        choices: [{ message: { content: Array.isArray(mensagem) ? JSON.stringify(previsao) : 'inválida' } }],
        usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 } }
      });
    });
    const config = TenantConfigSchema.parse(seed.config);
    const resultadoGpt = await gpt.classificar(config, '', false, { tenantId: 1, caminho: '1/' + foto });
    expect(resultadoGpt.dados).toEqual(previsao);
    expect(resultadoGpt.consumo).toMatchObject({
      provedor: 'openai', modelo: 'gpt-5.4-mini', tokens_entrada: 60, tokens_cache: 40, tokens_saida: 10
    });
    expect(resultadoGpt.consumo.custo_usd).toBeCloseTo(0.000093, 8);
    expect((await gpt.classificar(config, 'Fiscal', true)).dados).toBeUndefined();
    requisitar.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(gpt.classificar(config, 'Fiscal', true)).rejects.toThrow('GPT retornou HTTP 429');
  } finally {
    vi.unstubAllGlobals();
    await rm(raiz, { recursive: true, force: true });
  }
});

it('envia classificação e geração ao Luna com as tarifas do modelo', async () => {
  const requisitar = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
    const pedido = JSON.parse(String(init?.body));
    expect(pedido).toMatchObject({ model: 'gpt-6-luna', reasoning_effort: 'none' });
    return Response.json({
      choices: [{ message: { content: '{"opcoes":[]}' } }],
      usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 } }
    });
  });
  vi.stubGlobal('fetch', requisitar);
  try {
    const luna = criarProvedores({
      raizMidia: '.', openaiKey: 'chave-sintetica', whisperUsdMinuto: 0.006,
      modeloOpenai: 'gpt-6-luna', classificador: configurarClassificador({ IA_PROVEDOR: 'openai' })
    });
    const config = TenantConfigSchema.parse(seed.config);
    const classificacao = await luna.classificar(config, 'Ideia de teste', false);
    const geracao = await luna.gerarOpcoes?.(config, {
      texto: 'Ideia de teste', resumo: '', pilar: null, publico: null, serie: null
    });
    expect(requisitar).toHaveBeenCalledTimes(2);
    expect(classificacao.consumo).toMatchObject({ modelo: 'gpt-6-luna', job: 'classificar_ideia' });
    expect(geracao?.consumo).toMatchObject({ modelo: 'gpt-6-luna', job: 'gerar_propostas' });
    expect(classificacao.consumo.custo_usd).toBeCloseTo(0.0000114, 10);
    expect(geracao?.consumo.custo_usd).toBeCloseTo(0.0000114, 10);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('usa o modelo Anthropic configurado quando a geração usa Claude', async () => {
  const env = {
    IA_PROVEDOR: 'openai', IA_PROVEDOR_GERACAO: 'anthropic', ANTHROPIC_API_KEY: 'teste-claude',
    ANTHROPIC_MODEL: 'claude-haiku-5-5', CLAUDE_MODEL_LEVE: 'modelo-legado'
  };
  const classificador = configurarClassificador(env);
  const geradorClaude = configurarGerador(env, classificador);
  expect(geradorClaude?.modelo).toBe('claude-haiku-5-5');
  const requisitar = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    expect(String(url)).toBe('https://api.anthropic.com/v1/messages');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer teste-claude');
    expect(JSON.parse(String(init?.body))).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 2300 });
    return Response.json({
      content: [{ type: 'text', text: '{"opcoes":[]}' }], usage: { input_tokens: 100, output_tokens: 10 }
    });
  });
  vi.stubGlobal('fetch', requisitar);
  try {
    const provedores = criarProvedores({
      raizMidia: '.', openaiKey: 'teste-gpt', whisperUsdMinuto: 0.006, classificador, geradorClaude
    });
    const resposta = await provedores.gerarOpcoes?.(TenantConfigSchema.parse(seed.config), {
      texto: 'Ideia de teste', resumo: '', pilar: null, publico: null, serie: null
    });
    expect(resposta?.consumo).toMatchObject({ provedor: 'anthropic', modelo: 'claude-haiku-5-5', job: 'gerar_propostas' });
    expect(requisitar).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('valida a seleção e exige as credenciais e tarifas específicas de Claude apenas nesse modo', () => {
  expect(configurarClassificador({ IA_PROVEDOR: 'openai', CLAUDE_USD_ENTRADA: 'inválida' }).provedor).toBe('openai');
  expect(configurarClassificador({ ANTHROPIC_API_KEY: 'teste' })).toMatchObject({
    provedor: 'anthropic', modelo: 'claude-haiku-5-5'
  });
  expect(configurarClassificador({ ANTHROPIC_API_KEY: 'teste', ANTHROPIC_MODEL: '', CLAUDE_MODEL_LEVE: 'claude-haiku-5-5' }))
    .toMatchObject({ modelo: 'claude-haiku-5-5' });
  expect(configurarGerador({}, configurarClassificador({ IA_PROVEDOR: 'openai' }))).toBeUndefined();
  expect(() => configurarClassificador({ IA_PROVEDOR: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
  expect(() => configurarClassificador({ IA_PROVEDOR: 'outro' })).toThrow(/IA_PROVEDOR/);
  expect(() => configurarClassificador({ ANTHROPIC_API_KEY: 'teste', CLAUDE_MODEL_LEVE: 'outro' })).toThrow(/tarifas/);
});

it('mantém cada post num assunto só e pede outra versão quando a técnica vaza para o lojista', async () => {
  const roteiro = { gancho: 'Abra o sistema de casa', legenda: 'Feito a partir do código antigo em Delphi. Peça e mande DEMO no direct' };
  const requisitar = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
    choices: [{ message: { content: JSON.stringify({ descartado: ['Delphi'], mensagem: 'Acesso de casa', ...roteiro }) } }],
    usage: { prompt_tokens: 100, completion_tokens: 10 }
  }));
  vi.stubGlobal('fetch', requisitar);
  try {
    const provedores = criarProvedores({
      raizMidia: '.', openaiKey: 'teste', whisperUsdMinuto: 0.006,
      classificador: configurarClassificador({ IA_PROVEDOR: 'openai' })
    });
    const pedido = {
      ideia: 'ERP na web', voz: 'direto', serie: 'Funciona assim', palavra: 'DEMO', ajuste: null, anterior: null, aprovado: null, parte: null
    };
    const gerar = async (pilar: string, corrigir: boolean) =>
      (await provedores.gerarCarrossel?.({ ...pedido, pilar }, corrigir))?.dados;
    expect(await gerar('produto', false)).toBeUndefined();
    expect(await gerar('fiscal', false)).toBeUndefined();
    expect(await gerar('produto', true)).toEqual(roteiro);
    expect(await gerar('bastidores', false)).toEqual(roteiro);
    const instrucoes = requisitar.mock.calls.map(([, init]) =>
      String(JSON.parse(String(init?.body)).messages[0].content));
    expect(instrucoes[0]).toContain('dono ou gerente de loja');
    expect(instrucoes[0]).not.toContain('desenvolvedor para desenvolvedor');
    expect(instrucoes[3]).toContain('software houses e desenvolvedores');
    expect(instrucoes[3]).not.toContain('série numerada');
    await provedores.gerarCarrossel?.({ ...pedido, pilar: 'ia', parte: 'Lição 1, parte 2 de 3' }, false);
    expect(String(requisitar.mock.calls.at(-1)?.[1]?.body)).toContain('série em ordem: Lição 1, parte 2 de 3');
  } finally {
    vi.unstubAllGlobals();
  }
});
