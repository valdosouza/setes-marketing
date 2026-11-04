#!/usr/bin/env node
/**
 * pnpm migrate [up|down|status] [--steps N] [--all] [--create-db]
 */
import { parseArgs } from 'node:util';
import { DbEnvSchema, loadDotEnv, loadEnv } from '../env.js';
import { Migrator } from '../db/migrator.js';
import { MIGRATIONS_DIR } from '../paths.js';

async function main(): Promise<void> {
  loadDotEnv();
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      steps: { type: 'string' },
      all: { type: 'boolean', default: false },
      'create-db': { type: 'boolean', default: false },
    },
  });
  const cmd = positionals[0] ?? 'up';
  const env = loadEnv(DbEnvSchema);
  const migrator = new Migrator(env, MIGRATIONS_DIR, (m) => console.log(m));

  if (values['create-db']) await migrator.ensureDatabase();

  switch (cmd) {
    case 'up': {
      const done = await migrator.up();
      console.log(done.length ? `${done.length} migração(ões) aplicada(s).` : 'Nada a aplicar.');
      break;
    }
    case 'down': {
      const steps = values.all ? Number.POSITIVE_INFINITY : Number(values.steps ?? 1);
      const done = await migrator.down(steps);
      console.log(`${done.length} migração(ões) revertida(s).`);
      break;
    }
    case 'status': {
      for (const s of await migrator.status()) {
        const flag = s.changed ? 'ALTERADA' : s.applied ? 'aplicada' : 'pendente';
        console.log(`${String(s.migration.version).padStart(4, '0')}_${s.migration.name}  ${flag}`);
      }
      break;
    }
    default:
      throw new Error(`Comando desconhecido: ${cmd} (use up, down ou status)`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
