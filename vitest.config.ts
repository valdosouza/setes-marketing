import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@setes-marketing/core': fileURLToPath(new URL('./packages/marketing-core/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'mcps/*/test/**/*.test.ts'],
    // Os testes de integração compartilham um banco descartável: rodar arquivos em série.
    fileParallelism: false,
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/*/src/**/*.ts'],
      exclude: ['**/cli/**', '**/index.ts'],
    },
  },
});
