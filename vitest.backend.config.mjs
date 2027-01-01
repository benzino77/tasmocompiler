import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['server/**/*.test.js'],
    setupFiles: [path.resolve(rootDir, 'server/__test__/setupEnv.js')],
    fileParallelism: false,
    reporters: ['verbose'],
    coverage: {
      provider: 'v8',
      enabled: true,
      include: ['server/**/*.js'],
      exclude: [
        'server/**/__test__/**',
        'server/**/__mocks__/**',
        'server/tests/**',
        'server/app.js',
      ],
      reporter: ['text', 'text-summary'],
    },
  },
});
