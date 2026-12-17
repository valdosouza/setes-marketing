import 'dotenv/config';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { criarRenderArte } from '@setes/captura/arte';
import { Telegram } from '@setes/captura/telegram';
import { createMarketingPool, parseMarketingEnv } from '@setes/marketing-core';
import { criarFila } from './fila.js';
import { criarProvedores, modeloOpenaiSchema } from './provedores.js';
import { configurarClassificador, configurarGerador } from './classificador-config.js';

const dinheiro = z.string().trim().min(1).pipe(z.coerce.number().finite().nonnegative().max(500));
const esquema = z.object({
  OPENAI_API_KEY: z.string().trim().min(1),
  OPENAI_MODEL: modeloOpenaiSchema,
  TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[A-Za-z0-9_-]+$/),
  WHISPER_USD_MINUTO: dinheiro,
  PROPOSTAS_COM_ARTE: z.enum(['true', 'false']).default('false'),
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
    const [migracao] = await pool.execute('SELECT version FROM tb_schema_migration WHERE version = ?', [arte ? 6 : 5]);
    if (!Array.isArray(migracao) || !migracao.length) throw new Error('Migração pendente');
    const provedores = criarProvedores({
      raizMidia: env.MARKETING_MEDIA_ROOT, openaiKey: config.OPENAI_API_KEY,
      whisperUsdMinuto: config.WHISPER_USD_MINUTO, modeloOpenai: config.OPENAI_MODEL, classificador, geradorClaude
    });
    const telegram = new Telegram(config.TELEGRAM_BOT_TOKEN);
    const ativa = criarFila({
      pool, redis: env.REDIS_URL ?? 'redis://127.0.0.1:6380',
      prefixo: 'setes-marketing-' + createHash('sha256').update(env.DB_DATABASE).digest('hex').slice(0, 16) +
        (ideiaLocal === undefined ? '' : '-arte-local-' + ideiaLocal),
      ...(ideiaLocal === undefined ? {} : { somenteArteDaIdeia: ideiaLocal }),
      provedores, canal: telegram,
      ...(arte ? { arte: { telegram, render: criarRenderArte(env.MARKETING_MEDIA_ROOT, config.ARTE_CHROMIUM_PATH) } } : {}),
      gerarAutomaticamente: config.GERAR_PROPOSTAS_AUTOMATICAMENTE === 'true'
    });
    fila = ativa;
    await Promise.all([ativa.worker.waitUntilReady(), ativa.queue.waitUntilReady()]);
    let emAndamento: Promise<void> | undefined;
    const disparar = () => {
      emAndamento ??= ativa.agendarPendentes()
        .catch(() => { console.error('Falha ao localizar tarefas pendentes'); })
        .finally(() => { emAndamento = undefined; });
    };
    const timer = setInterval(disparar, 2000);
    let fechando = false;
    const fechar = () => {
      if (fechando) return;
      fechando = true;
      clearInterval(timer);
      void Promise.resolve(emAndamento).then(() => ativa.fechar()).finally(() => pool.end())
        .catch(() => { process.exitCode = 1; });
    };
    process.once('SIGINT', fechar);
    process.once('SIGTERM', fechar);
    disparar();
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
  } else {
    console.error('Falha ao iniciar o orquestrador. Confira MySQL, migração 0005, Redis e tarifas configuradas.');
  }
  process.exitCode = 1;
});
