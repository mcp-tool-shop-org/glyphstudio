/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Newer Node releases enable the experimental Web Storage API on
    // globalThis by default, which shadows happy-dom's localStorage
    // implementation and makes it throw/return undefined without a
    // --localstorage-file. Disable it in the test worker so happy-dom's
    // localStorage (used throughout these tests) works everywhere.
    execArgv: ['--no-experimental-webstorage'],
  },
});
