/**
 * Bundles `@glyphstudio/domain`, `@glyphstudio/api-contract`, and `@glyphstudio/state`
 * into `dist/index.js` and `dist/cli.js` after `tsc -p tsconfig.build.json` emits `.d.ts`
 * declarations, so `node packages/mcp-sprite-server/dist/cli.js` runs directly in Node ESM
 * without requiring `tsx` or rewriting workspace `src/index.ts` entrypoints.
 */

import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgReq = createRequire(resolve(pkgRoot, 'package.json'));
const vitestReq = createRequire(pkgReq.resolve('vitest/package.json'));
const viteReq = createRequire(vitestReq.resolve('vite/package.json'));
const esbuild = viteReq('esbuild');

await esbuild.build({
  absWorkingDir: pkgRoot,
  entryPoints: ['src/index.ts', 'src/cli.ts'],
  outdir: 'dist',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: [
    '@modelcontextprotocol/sdk',
    '@modelcontextprotocol/sdk/*',
    'fast-png',
    'zod',
    'zod/*',
    'zustand',
    'zustand/*',
    'node:*',
  ],
});
