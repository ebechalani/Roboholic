import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Unit tests for the Arduino Lab engine (transpiler, runtime, circuit, uploader)
// and smoke tests that render the part drawings to static markup.
// The Next.js app itself is not tested here.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  // tsconfig says `jsx: preserve` for Next.js; tests need the JSX compiled.
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
