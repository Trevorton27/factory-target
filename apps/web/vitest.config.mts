import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    // mirror tsconfig "paths": @/* -> ./app/*
    alias: { '@': fileURLToPath(new URL('./app', import.meta.url)) },
  },
  test: {
    environment: 'node',           // route.ts builds its own JSDOM; no global DOM needed
    include: ['app/**/*.test.ts'],
    testTimeout: 10_000,           // route waits 100ms per run for scripts to execute
  },
});
