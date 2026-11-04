#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { createPoolFromEnv, DbEnvSchema, loadDotEnv, loadEnv, TenantAdminService } from '@setes-marketing/core';
import { runCommand } from './commands.js';

async function main(): Promise<number> {
  loadDotEnv();
  const pool = createPoolFromEnv(loadEnv(DbEnvSchema));
  try {
    return await runCommand(process.argv.slice(2), new TenantAdminService(pool), {
      out: (line) => console.log(line),
      ask: async (q) => {
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        try {
          return await rl.question(q);
        } finally {
          rl.close();
        }
      },
      now: () => new Date(),
    });
  } finally {
    await pool.end();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    // Só a mensagem: nada de stack com dados (D-M9).
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  },
);
