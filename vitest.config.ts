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
        lines: 60,
        functions: 60,
        branches: 50,
      },
    },
    testTimeout: 15000,
  },
});
