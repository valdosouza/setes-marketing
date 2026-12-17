import 'dotenv/config';
import { z } from 'zod';
import {
  CapturaService, CarrosselService, createMarketingPool, IdeiaService, parseMarketingEnv, PropostaService, VinculoCanalService
} from '@setes/marketing-core';
import { criarServidor } from './http.js';
import { armazenamentoLocal } from './midia.js';
import { Telegram } from './telegram.js';

async function main(): Promise<void> {
  const env = parseMarketingEnv(process.env);
  const config = z.object({
    CAPTURA_HOST: z.string().trim().min(1).default('127.0.0.1'),
    CAPTURA_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    PROPOSTAS_COM_ARTE: z.enum(['true', 'false']).default('false'),
    TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[A-Za-z0-9_-]+$/),
    TELEGRAM_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/)
  }).parse(process.env);
  const pool = createMarketingPool(env);
  try {
    const arte = config.PROPOSTAS_COM_ARTE === 'true';
    const [mig] = await pool.execute('SELECT version FROM tb_schema_migration WHERE version = ?', [arte ? 6 : 5]);
    if (!Array.isArray(mig) || mig.length !== 1) throw new Error('Migração pendente');
    const captura = new CapturaService(new VinculoCanalService(pool), new IdeiaService(pool),
      armazenamentoLocal(env.MARKETING_MEDIA_ROOT), new PropostaService(pool), arte ? new CarrosselService(pool) : undefined);
    const server = criarServidor(captura, new Telegram(config.TELEGRAM_BOT_TOKEN), config.TELEGRAM_WEBHOOK_SECRET);
    await new Promise<void>((ok, erro) => {
      server.once('error', erro);
      server.listen(config.CAPTURA_PORT, config.CAPTURA_HOST, ok);
    });
    const encerrar = () => {
      server.close(() => { void pool.end().catch(() => { process.exitCode = 1; }); });
    };
    process.once('SIGINT', encerrar);
    process.once('SIGTERM', encerrar);
    console.log('Captura do Telegram escutando em ' + config.CAPTURA_HOST + ':' + config.CAPTURA_PORT);
  } catch (error) {
    await pool.end();
    throw error;
  }
}

main().catch((error: unknown) => {
  if (error instanceof z.ZodError) {
    console.error('Configuração inválida em: ' + error.issues.map((issue) => issue.path.join('.')).join(', '));
  } else {
    console.error('Falha ao iniciar a captura. Confira o MySQL, a migração 0005 e a porta do servidor.');
  }
  process.exitCode = 1;
});
