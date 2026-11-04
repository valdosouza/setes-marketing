import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPoolFromUrl, dbEnvFromUrl, Migrator, MIGRATIONS_DIR, SEEDS_DIR, type DbEnv } from '../src/index.js';

/** Banco descartável para os testes de integração (os testes apagam tudo nele). */
export const TEST_DB_URL = process.env.MARKETING_TEST_DB_URL ?? '';
export const hasDb = TEST_DB_URL.length > 0;

export const SEED_FILE = resolve(SEEDS_DIR, 'tenant-setes.json');

export function seedConfig(): Record<string, unknown> {
  return (JSON.parse(readFileSync(SEED_FILE, 'utf8')) as { config: Record<string, unknown> }).config;
}

export function testEnv(): DbEnv {
  return dbEnvFromUrl(TEST_DB_URL);
}

export function testPool() {
  return createPoolFromUrl(TEST_DB_URL, { connectionLimit: 4 });
}

/** Zera o schema: reverte tudo e aplica de novo. */
export async function resetSchema(): Promise<Migrator> {
  const m = new Migrator(testEnv(), MIGRATIONS_DIR);
  await m.ensureDatabase();
  await m.down(Number.POSITIVE_INFINITY);
  await m.up();
  return m;
}

export const MASTER_KEY_TEST = Buffer.alloc(32, 7).toString('base64');
