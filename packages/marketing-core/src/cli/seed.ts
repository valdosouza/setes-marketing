#!/usr/bin/env node
/**
 * pnpm seed [arquivo]   (padrão: db/seeds/tenant-setes.json)
 */
import { resolve } from 'node:path';
import { createPoolFromEnv } from '../db/pool.js';
import { DbEnvSchema, loadDotEnv, loadEnv } from '../env.js';
import { SEEDS_DIR } from '../paths.js';
import { seedTenant } from '../seed.js';

async function main(): Promise<void> {
  loadDotEnv();
  const file = process.argv[2] ? resolve(process.argv[2]) : resolve(SEEDS_DIR, 'tenant-setes.json');
  const pool = createPoolFromEnv(loadEnv(DbEnvSchema));
  try {
    const { created, tenant } = await seedTenant(pool, file);
    console.log(
      created
        ? `Tenant criado: #${tenant.id} ${tenant.nome} (${tenant.slug})`
        : `Tenant já existia: #${tenant.id} ${tenant.nome} (${tenant.slug}) — nada alterado`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
