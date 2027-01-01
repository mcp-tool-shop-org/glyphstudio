/// <reference types="vite/client" />
import { expect, it } from 'vitest';
import globals from './globals.css?raw';
import layout from './layout.css?raw';

function lightness(token: string) {
  const hex = globals.match(new RegExp('--' + token + ': #([0-9a-f]{6});', 'i'))?.[1];
  if (!hex) throw new Error('Missing color ' + token);
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const x = lightness(a), y = lightness(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

it.each(['bg-canvas', 'bg-panel', 'bg-panel-raised', 'bg-surface', 'bg-workspace'])(
  'keeps text, edges and focus visible on %s', bg => {
    for (const fg of ['text-primary', 'text-secondary', 'text-muted', 'accent-primary',
      'accent-hover', 'accent-error', 'accent-success', 'accent-warning']) {
      expect(contrast(fg, bg), fg).toBeGreaterThanOrEqual(4.5);
    }
    for (const fg of ['border-panel', 'border-subtle', 'focus-ring']) {
      expect(contrast(fg, bg), fg).toBeGreaterThanOrEqual(3);
    }
  },
);

it('uses dark text on filled accent controls and preserves keyboard focus', () => {
  for (const bg of ['accent-primary', 'accent-hover']) {
    expect(contrast('on-accent', bg)).toBeGreaterThanOrEqual(4.5);
  }
  for (const block of layout.split('}').filter(s => s.includes('background: var(--accent-primary);'))) {
    expect(block).toContain('color: var(--on-accent)');
  }
  expect(layout).not.toMatch(/outline:\s*none/);
  expect(globals).toContain(':focus-visible');
  expect(globals).toContain('outline-color: Highlight');
});
