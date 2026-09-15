import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    alias: {
      robotjs: resolve(__dirname, 'src/tests/__mocks__/robotjs.ts'),
    },
  },
});
