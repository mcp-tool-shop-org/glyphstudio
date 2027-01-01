import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';

const globals = readFileSync(new URL('./globals.css', import.meta.url), 'utf8');
const layout = readFileSync(new URL('./layout.css', import.meta.url), 'utf8');

function lightness(token) {
  const hex = globals.match(new RegExp('--' + token + ': #([0-9a-f]{6});', 'i'))?.[1];
  if (!hex) throw new Error('Missing color ' + token);
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const x = lightness(a), y = lightness(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

for (const bg of ['bg-canvas', 'bg-panel', 'bg-panel-raised', 'bg-surface', 'bg-workspace']) {
  it('keeps text, edges and focus visible on ' + bg, () => {
    for (const fg of ['text-primary', 'text-secondary', 'text-muted', 'accent-primary',
      'accent-hover', 'accent-error', 'accent-success', 'accent-warning']) {
      assert.ok(contrast(fg, bg) >= 4.5, fg);
    }
    for (const fg of ['border-panel', 'border-subtle', 'focus-ring']) {
      assert.ok(contrast(fg, bg) >= 3, fg);
    }
  });
}

it('uses dark text on filled accent controls and preserves keyboard focus', () => {
  for (const bg of ['accent-primary', 'accent-hover']) {
    assert.ok(contrast('on-accent', bg) >= 4.5);
  }
  for (const block of layout.split('}').filter(s => s.includes('background: var(--accent-primary);'))) {
    assert.ok(block.includes('color: var(--on-accent)'));
  }
  assert.doesNotMatch(layout, /outline:\s*none/);
  assert.ok(globals.includes(':focus-visible'));
  assert.ok(globals.includes('outline-color: Highlight'));
});
