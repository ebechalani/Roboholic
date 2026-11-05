import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Unit tests for the Arduino Lab engine (transpiler, runtime, circuit, uploader).
// The Next.js app itself is not tested here.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
