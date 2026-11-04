import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raiz do repositório, a partir de packages/marketing-core/{src,dist}/. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? resolve(REPO_ROOT, 'db/migrations');
export const SEEDS_DIR = process.env.SEEDS_DIR ?? resolve(REPO_ROOT, 'db/seeds');
