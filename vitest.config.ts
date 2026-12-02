import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@setes/marketing-core': fileURLToPath(new URL('./packages/marketing-core/src/index.ts', import.meta.url))
    }
  }
});
