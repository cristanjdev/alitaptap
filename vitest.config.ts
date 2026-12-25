import { defineConfig } from 'vitest/config';

// Kept apart from vite.config.ts so tests don't start the Workers runtime.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    // The database tests boot Postgres in WebAssembly (PGlite) once per file.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
