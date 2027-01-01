import config from '../../src-tauri/tauri.conf.json';
import { expect, it } from 'vitest';

const { csp, devCsp } = config.app.security;

it('restricts packaged scripts to application code and keeps Vite development-only', () => {
  expect(csp['default-src']).toBe("'self'");
  expect(csp['script-src']).toBe("'self'");
  expect(csp['object-src']).toBe("'none'");
  expect(csp['base-uri']).toBe("'none'");
  expect(csp['connect-src'].split(' ')).toEqual([
    "'self'", 'ipc:', 'http://ipc.localhost', 'https://ipc.localhost',
  ]);
  expect(devCsp).toContain('ws://localhost:1420');
  expect(devCsp).toContain('ws://localhost:1421');
});

it('allows local thumbnails and requires explicit dotfile matching', () => {
  expect(csp['img-src'].split(' ')).toEqual(expect.arrayContaining([
    'asset:', 'http://asset.localhost', 'blob:', 'data:',
  ]));
  expect(config.plugins.fs.requireLiteralLeadingDot).toBe(true);
});
