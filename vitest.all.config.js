import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,integration,sandbox}/**/*.test.ts'],
    fileParallelism: false,
    coverage: { include: ['src/**/*.ts'], thresholds: { lines: 90, branches: 85 } },
  },
});
