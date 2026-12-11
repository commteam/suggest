import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@nlp': resolve(__dirname, 'src/nlp'),
      '@tts': resolve(__dirname, 'src/tts'),
    },
  },
  test: { include: ['src/**/*.test.ts'] },
});
