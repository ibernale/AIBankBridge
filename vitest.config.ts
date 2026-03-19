import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['packages/**/src/**/*.test.ts', 'tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/cli.ts', '**/index.ts', '**/*.test.ts', '**/types.ts', '**/evaluation/**'],
      thresholds: {
        lines: 40,
        functions: 40,
        branches: 30,
      },
    },
    testTimeout: 15000,
  },
});
