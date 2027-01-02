import 'dotenv/config';
import { resolve } from 'node:path';
import {
  ConexaoService,
  createMarketingPool,
  loadTenantSeed,
  migrateDown,
  migrateUp,
  parseMarketingEnv,
  seedTenant,
  SerieService,
  TenantAdminService
} from '@setes/marketing-core';
import { adminHelp, runAdmin } from './admin.js';

const command = process.argv[2];
const subcommand = process.argv[3];
const repositoryRoot = process.cwd();
const migrationsDirectory = resolve(repositoryRoot, 'db', 'migrations');

function usage(): never {
  throw new Error('Uso: pnpm migrate up|down [--all] ou pnpm seed [arquivo]');
}

async function main(): Promise<void> {
  if (command === 'admin' && (!subcommand || subcommand === 'help' || subcommand === '--help')) {
    console.log(adminHelp);
    return;
  }
  const env = parseMarketingEnv(process.env);
  const pool = createMarketingPool(env);
  try {
    if (command === 'migrate' && subcommand === 'up') {
      const count = await migrateUp(pool, migrationsDirectory);
      console.log(`Migrações aplicadas: ${count}`);
      return;
    }

    if (command === 'migrate' && subcommand === 'down') {
      const count = await migrateDown(pool, migrationsDirectory, process.argv.includes('--all'));
      console.log(`Migrações revertidas: ${count}`);
      return;
    }

    if (command === 'seed') {
      const seedPath = resolve(repositoryRoot, process.argv[3] ?? 'db/seeds/tenant-setes.json');
      await seedTenant(pool, await loadTenantSeed(seedPath));
      console.log('Seed aplicado');
      return;
    }

    if (command === 'admin') {
      await runAdmin(new TenantAdminService(pool), subcommand, process.argv.slice(4), env.MARKETING_MEDIA_ROOT,
        env.MASTER_KEY ? new ConexaoService(pool, env.MASTER_KEY) : undefined, new SerieService(pool));
      return;
    }

    usage();
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  if (error instanceof Error && 'sqlMessage' in error) {
    console.error('Falha no MySQL (' + ('code' in error ? String(error.code) : 'erro SQL') + ')');
  } else if (error instanceof Error && error.name === 'ZodError' && 'issues' in error &&
             Array.isArray(error.issues)) {
    console.error('Configuração inválida em: ' + error.issues.map((issue: { path: string[] }) => issue.path.join('.')).join(', '));
  } else {
    console.error(error instanceof Error ? error.message : 'Falha inesperada');
  }
  process.exitCode = 1;
});
