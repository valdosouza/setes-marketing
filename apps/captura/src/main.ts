import 'dotenv/config';
import { z } from 'zod';
import {
  AgendaService, CapturaService, CarrosselService, conferirBanco, createMarketingPool, criarSaude, encerrarComFalha, IdeiaService, SerieService,
  MigracaoPendente, parseMarketingEnv, PropostaService, PublicacaoService, SemanaService, VinculoCanalService
} from '@setes/marketing-core';
import { criarServidor } from './http.js';
import { armazenamentoLocal, leitorDeArte } from './midia.js';
import { lerImagemPublica } from './publico.js';
import { Telegram } from './telegram.js';

async function main(): Promise<void> {
  const env = parseMarketingEnv(process.env);
  const config = z.object({
    CAPTURA_HOST: z.string().trim().min(1).default('127.0.0.1'),
    CAPTURA_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    ORQUESTRADOR_PORT: z.coerce.number().int().min(1).max(65_535).default(3003),
    PROPOSTAS_COM_ARTE: z.enum(['true', 'false']).default('false'),
    TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[A-Za-z0-9_-]+$/),
    TELEGRAM_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/)
  }).parse(process.env);
  const pool = createMarketingPool(env);
  try {
    const arte = config.PROPOSTAS_COM_ARTE === 'true';
    await conferirBanco(pool, { aguardar: true });
    const captura = new CapturaService(new VinculoCanalService(pool), new IdeiaService(pool),
      armazenamentoLocal(env.MARKETING_MEDIA_ROOT), new PropostaService(pool), arte ? new CarrosselService(pool) : undefined,
      arte ? new PublicacaoService(pool) : undefined, new SemanaService(pool), arte ? new AgendaService(pool) : undefined,
      arte ? new SerieService(pool) : undefined, arte ? leitorDeArte(env.MARKETING_MEDIA_ROOT) : undefined);
    const saude = criarSaude({
      banco: async () => { await pool.query('SELECT 1'); return true; },
      orquestrador: async () => (await fetch('http://127.0.0.1:' + config.ORQUESTRADOR_PORT + '/health', {
        signal: AbortSignal.timeout(4000)
      })).ok
    }, { limiteMs: 4000, validadeMs: 5000 });
    const server = criarServidor(captura, new Telegram(config.TELEGRAM_BOT_TOKEN), config.TELEGRAM_WEBHOOK_SECRET, saude,
      arte ? (nome) => lerImagemPublica(env.MARKETING_MEDIA_ROOT, nome) : undefined);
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
  } else if (error instanceof MigracaoPendente) {
    console.error(error.message);
  } else {
    console.error('Falha ao iniciar a captura. Confira o MySQL e a porta do servidor.');
  }
  encerrarComFalha();
});
