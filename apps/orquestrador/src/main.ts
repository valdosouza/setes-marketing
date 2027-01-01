import 'dotenv/config';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { criarRenderArte } from '@setes/captura/arte';
import { criarImagensPublicas } from '@setes/captura/publico';
import { Telegram } from '@setes/captura/telegram';
import {
  ConexaoService, conferirBanco, createMarketingPool, criarSaude, encerrarComFalha, MigracaoPendente, parseMarketingEnv,
  ProcessamentoService
} from '@setes/marketing-core';
import { criarFila } from './fila.js';
import { criarPublicador, conferirAutorizacoes } from './publicador.js';
import { abrirSaude } from './saude.js';
import { criarProvedores, modeloOpenaiSchema } from './provedores.js';
import { configurarClassificador, configurarGerador } from './classificador-config.js';

const dinheiro = z.string().trim().min(1).pipe(z.coerce.number().finite().nonnegative().max(500));
const esquema = z.object({
  OPENAI_API_KEY: z.string().trim().min(1),
  OPENAI_MODEL: modeloOpenaiSchema,
  TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[A-Za-z0-9_-]+$/),
  WHISPER_USD_MINUTO: dinheiro,
  PROPOSTAS_COM_ARTE: z.enum(['true', 'false']).default('false'),
  ORQUESTRADOR_PORT: z.coerce.number().int().min(1).max(65_535).default(3003),
  PUBLICACAO_URL: z.preprocess((valor) => valor === '' ? undefined : valor, z.string().url().startsWith('https://').optional()),
  ARTE_CHROMIUM_PATH: z.string().trim().min(1).optional(),
  GERAR_PROPOSTAS_AUTOMATICAMENTE: z.enum(['true', 'false']).default('false')
});

async function main() {
  const env = parseMarketingEnv(process.env);
  const config = esquema.parse(process.env);
  const args = process.argv.slice(2);
  const ideiaLocal = args.length === 0 ? undefined : z.coerce.number().int().positive().max(2_147_483_647).parse(args[1]);
  if (ideiaLocal !== undefined && (args.length !== 2 || args[0] !== '--arte-ideia' ||
      env.NODE_ENV !== 'development' || !['127.0.0.1', 'localhost'].includes(env.DB_HOST) ||
      config.PROPOSTAS_COM_ARTE !== 'true')) {
    throw new Error('Use --arte-ideia ID com a arte habilitada e o banco local de desenvolvimento');
  }
  const classificador = configurarClassificador(process.env);
  const geradorClaude = configurarGerador(process.env, classificador);
  const pool = createMarketingPool(env);
  let fila: ReturnType<typeof criarFila> | undefined;
  try {
    const arte = config.PROPOSTAS_COM_ARTE === 'true';
    await conferirBanco(pool, { aguardar: ideiaLocal === undefined });
    const provedores = criarProvedores({
      raizMidia: env.MARKETING_MEDIA_ROOT, openaiKey: config.OPENAI_API_KEY,
      whisperUsdMinuto: config.WHISPER_USD_MINUTO, modeloOpenai: config.OPENAI_MODEL, classificador, geradorClaude
    });
    const telegram = new Telegram(config.TELEGRAM_BOT_TOKEN);
    const render = arte ? criarRenderArte(env.MARKETING_MEDIA_ROOT, config.ARTE_CHROMIUM_PATH) : undefined;
    const conexoes = env.MASTER_KEY ? new ConexaoService(pool, env.MASTER_KEY) : undefined;
    const publicador = render && conexoes && config.PUBLICACAO_URL && ideiaLocal === undefined ? criarPublicador({
      conexoes, render, imagens: criarImagensPublicas(env.MARKETING_MEDIA_ROOT, config.PUBLICACAO_URL)
    }) : undefined;
    const ativa = criarFila({
      pool, redis: env.REDIS_URL ?? 'redis://127.0.0.1:6380',
      prefixo: 'setes-marketing-' + createHash('sha256').update(env.DB_DATABASE).digest('hex').slice(0, 16) +
        (ideiaLocal === undefined ? '' : '-arte-local-' + ideiaLocal),
      ...(ideiaLocal === undefined ? {} : { somenteArteDaIdeia: ideiaLocal }),
      provedores, canal: telegram,
      ...(render ? { arte: { telegram, render } } : {}),
      ...(publicador ? { publicador } : {}),
      gerarAutomaticamente: config.GERAR_PROPOSTAS_AUTOMATICAMENTE === 'true'
    });
    fila = ativa;
    await Promise.all([ativa.worker.waitUntilReady(), ativa.queue.waitUntilReady()]);
    let emAndamento: Promise<void> | undefined;
    let ultimaRodada = Date.now();
    const disparar = () => {
      emAndamento ??= ativa.agendarPendentes()
        .then(() => { ultimaRodada = Date.now(); })
        .catch(() => { console.error('Falha ao localizar tarefas pendentes'); })
        .finally(() => { emAndamento = undefined; });
    };
    const timer = setInterval(disparar, 2000);
    const conferirInstagram = () => {
      if (!conexoes || ideiaLocal !== undefined) return;
      void conferirAutorizacoes({ clientes: new ProcessamentoService(pool), conexoes, canal: telegram })
        .catch(() => { console.error('Falha ao conferir as autorizações do Instagram'); });
    };
    const timerAutorizacao = setInterval(conferirInstagram, 6 * 60 * 60 * 1000);
    const saude = ideiaLocal === undefined ? abrirSaude(config.ORQUESTRADOR_PORT, criarSaude({
      fila: () => ativa.respondendo(),
      // A rodada a cada 2 s passa pelo MySQL. Sem uma completa em 30 s, as ideias não estão sendo processadas.
      rodada: async () => Date.now() - ultimaRodada < 30_000
    }, { limiteMs: 2000, validadeMs: 1000 })) : undefined;
    let fechando = false;
    const fechar = () => {
      if (fechando) return;
      fechando = true;
      clearInterval(timer);
      clearInterval(timerAutorizacao);
      saude?.fechar();
      void Promise.resolve(emAndamento).then(() => ativa.fechar()).finally(() => pool.end())
        .catch(() => { process.exitCode = 1; });
    };
    process.once('SIGINT', fechar);
    process.once('SIGTERM', fechar);
    disparar();
    conferirInstagram();
    const modeloClassificador = classificador.provedor === 'openai' ? config.OPENAI_MODEL : classificador.modelo;
    const modeloGerador = geradorClaude?.modelo ?? config.OPENAI_MODEL;
    console.log('Orquestrador iniciado. Classificador: ' + modeloClassificador + '. Geração: ' + modeloGerador + '.');
  } catch (error) {
    try { await fila?.fechar(); } finally { await pool.end(); }
    throw error;
  }
}

main().catch((error: unknown) => {
  if (error instanceof z.ZodError) {
    console.error('Configuração inválida em ' + error.issues.map((issue) => issue.path.join('.')).join(', '));
  } else if (error instanceof MigracaoPendente) {
    console.error(error.message);
  } else {
    console.error('Falha ao iniciar o orquestrador. Confira MySQL, Redis e tarifas configuradas.');
  }
  encerrarComFalha();
});
