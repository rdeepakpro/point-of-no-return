import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,integration}/**/*.test.ts'],
    fileParallelism: false,
    coverage: { include: ['src/**/*.ts'] },
  },
});
