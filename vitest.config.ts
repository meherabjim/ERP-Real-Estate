import { defineConfig } from 'vitest/config';

// Each test file starts its own Postgres, so allow more time than the default. Running every file at once can
// use more memory than the computer has free while the websites are running, so at most 4 run together.
export default defineConfig({ test: { testTimeout: 30000, hookTimeout: 60000, maxWorkers: 4, include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'] } });
