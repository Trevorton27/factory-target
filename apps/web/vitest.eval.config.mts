// Live-model evals for the AI routes. Run with `pnpm eval`; never part of `pnpm test` or CI,
// because every run makes real, billed model calls through AI Gateway.
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./app', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['evals/**/*.eval.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    globalSetup: ['./evals/lib/global-setup.ts'],
  },
});
