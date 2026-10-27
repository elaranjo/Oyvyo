import { defineConfig } from 'vitest/config';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    alias: {
      robotjs: resolve(projectRoot, 'src/tests/__mocks__/robotjs.ts'),
    },
  },
});
