import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';

const globals = readFileSync(new URL('./globals.css', import.meta.url), 'utf8');
const layout = readFileSync(new URL('./layout.css', import.meta.url), 'utf8');

const tokens = new Map([...globals.matchAll(/--([\w-]+):\s*(#[\da-f]{6});/gi)].map(([, name, hex]) => [name, hex]));

function rgb(value) {
  const ref = value?.match(/^var\(--([\w-]+)(?:,\s*(.+))?\)$/);
  if (ref) return rgb(tokens.get(ref[1]) ?? ref[2]);
  if (tokens.has(value)) return rgb(tokens.get(value));
  if (value === 'white') return [255, 255, 255];
  assert.match(value ?? '', /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i, 'Missing or unsupported color ' + value);
  const hex = value.length === 4 ? value.slice(1).replace(/./g, '$&$&') : value.slice(1);
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function blend(fg, bg, opacity) {
  return fg.map((channel, i) => channel * opacity + bg[i] * (1 - opacity));
}

function lightness(color) {
  const [r, g, b] = (Array.isArray(color) ? color : rgb(color)).map(channel => {
    const c = channel / 255;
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

// Include compact one-line rules and var() declarations with fallback values.
const rules = new Map();
for (const [, selectors, body] of layout.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const declarations = Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)]
    .map(([, name, value]) => [name, value.replace(/\s*!important$/, '').trim()]));
  for (const selector of selectors.split(/,\s*(?=\.)/)) {
    const name = selector.trim();
    rules.set(name, { ...rules.get(name), ...declarations });
  }
}

it('checks all filled accent labels, including fallback and semantic colors', t => {
  const failures = [];
  const checked = new Set();
  let minimum = Infinity;
  for (const [selector, rule] of rules) {
    const fill = rule['background-color'] ?? rule.background;
    if (!/^var\(--accent(?:-(?:primary|secondary|hover|success|warning|error))?\s*[,)]/.test(fill)) continue;
    if (selector === '.cam-lane-marker::after') continue; // decorative tick, no text
    checked.add(selector);
    const text = rule.color ?? rules.get(selector.split(':hover')[0])?.color;
    try {
      const bg = rgb(fill);
      const fg = blend(rgb(text), bg, Number(rule.opacity ?? 1));
      const ratio = contrast(fg, bg);
      minimum = Math.min(minimum, ratio);
      if (!(ratio >= 4.5)) failures.push(selector + ' ' + ratio.toFixed(2));
    } catch {
      failures.push(selector + ' unresolved ' + text + ' on ' + fill);
    }
  }
  for (const selector of ['.motion-commit-btn', '.sandbox-open-btn', '.export-bundle-btn',
    '.scene-create-btn', '.wf-status-completed', '.validation-severity-error', '.template-mode-btn.active']) {
    assert.ok(checked.has(selector), 'Missing filled control ' + selector);
  }
  t.diagnostic(checked.size + ' filled labels, minimum ' + minimum.toFixed(2) + ':1');
  assert.deepEqual(failures, []);
});

it('checks sketch shortcut pixels after opacity and hover background compositing', t => {
  const rail = rgb(rules.get('.tool-rail').background);
  const shortcut = rules.get('.tool-shortcut');
  const sketch = rules.get('.tool-btn.sketch-tool');
  const hover = rules.get('.tool-btn.sketch-tool:hover:not(.active)');
  const active = rules.get('.tool-btn.sketch-tool.active');
  const failures = [];
  for (const [state, rule] of [['rest', {}], ['hover', hover], ['active', active]]) {
    const fill = rule.background ?? sketch.background;
    const rgba = fill?.match(/^rgba\(([^)]+)\)$/)?.[1].split(',').map(Number);
    const bg = rgba ? blend(rgba.slice(0, 3), rail, rgba[3]) : fill ? rgb(fill) : rail;
    const fg = rgb(shortcut.color ?? rule.color ?? sketch.color);
    const glyph = blend(fg, bg, Number(shortcut.opacity ?? 1));
    const opacity = Number(rule.opacity ?? sketch.opacity ?? rules.get('.tool-btn').opacity ?? 1);
    const ratio = contrast(blend(glyph, rail, opacity), blend(bg, rail, opacity));
    t.diagnostic(state + ' ' + ratio.toFixed(2) + ':1');
    if (!(ratio >= 4.5)) failures.push(state);
  }
  assert.deepEqual(failures, []);
});

it('preserves keyboard focus', () => {
  assert.doesNotMatch(layout, /outline:\s*none/);
  assert.ok(globals.includes(':focus-visible'));
  assert.ok(globals.includes('outline-color: Highlight'));
});

it('lets shell controls wrap and scroll without removing frame-strip panning', () => {
  for (const selector of ['.project-home', '.app-shell', '.bottom-dock']) {
    assert.equal(rules.get(selector)['overflow-y'], 'auto', selector);
  }
  for (const selector of ['.topbar', '.topbar-modes', '.dock-tabs', '.timeline-actions', '.timeline-controls']) {
    assert.equal(rules.get(selector)['flex-wrap'], 'wrap', selector);
  }
  assert.equal(rules.get('.timeline-frames')['overflow-x'], 'auto');
  assert.equal(rules.get('.canvas-container').overflow, 'hidden');
});

// Guard the sizing rules that prevent flex shrink. Real spacing and hit areas
// still need browser verification with a populated, scrollable rail.
it('keeps compact desktop actions at least 24 CSS pixels across the constrained axes', () => {
  function floor(selector, property) {
    const value = rules.get(selector)?.[property];
    assert.match(value ?? '', /^\d+(\.\d+)?px$/, selector + ' ' + property);
    assert.ok(parseFloat(value) >= 24, selector + ' ' + property);
  }
  for (const selector of ['.tool-btn', '.sketch-setting-row', '.sketch-reset-btn', '.asset-catalog-package-btn']) {
    floor(selector, 'min-height');
  }
  for (const selector of [
    '.tool-rail .color-swap-btn', '.tool-rail .color-replace-btn', '.tool-rail .qps-swatch',
    '.tool-rail .qps-swatch-remove', '.tool-rail .brush-preset-btn', '.tool-rail .dither-pattern-btn',
    '.path-point-row .path-point-type-btn', '.path-point-row .shape-action-btn',
    '.path-point-row .prop-action-btn-sm', '.asset-browser-refresh',
  ]) {
    floor(selector, 'min-width');
    floor(selector, 'min-height');
  }
  floor('.color-swatch', 'width');
  floor('.color-swatch', 'height');
  assert.equal(rules.get('.color-swatch')['flex-shrink'], '0');
});

it('keeps non-disabled text rules at >= 4.5:1 contrast on panel and surface backgrounds', () => {
  const bgPanel = rgb('bg-panel');
  const bgSurface = rgb('bg-surface');
  const failures = [];
  for (const [selector, rule] of rules) {
    if (!rule.color || /:disabled|\.disabled/.test(selector)) continue;
    let fg;
    try {
      fg = rgb(rule.color);
    } catch {
      continue;
    }
    const bgDecl = rule['background-color'] ?? rule.background;
    let explicitBg = null;
    if (bgDecl) {
      try {
        explicitBg = rgb(bgDecl);
      } catch {
        explicitBg = null;
      }
    }
    const minRatio = explicitBg
      ? contrast(fg, explicitBg)
      : Math.min(contrast(fg, bgPanel), contrast(fg, bgSurface));
    if (minRatio < 4.5) {
      failures.push(`${selector} (${rule.color}) ${minRatio.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(failures, []);
});

it('keeps form input and select borders at >= 3:1 contrast on panel background', () => {
  const bgPanel = rgb('bg-panel');
  const failures = [];
  for (const [selector, rule] of rules) {
    if (!/(?:input|select|textarea|field|search|num|edit|rename)/i.test(selector)) continue;
    for (const prop of ['border', 'border-color']) {
      const val = rule[prop];
      if (!val) continue;
      const match = val.match(/(var\(--[^)]+\)|#[0-9a-f]{3,6})/i);
      if (!match) continue;
      let borderColor;
      try {
        borderColor = rgb(match[1]);
      } catch {
        continue;
      }
      const ratio = contrast(borderColor, bgPanel);
      if (ratio < 3) {
        failures.push(`${selector} (${match[1]}) ${ratio.toFixed(2)}:1`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

it('keeps camera timeline hover cards pointer-hoverable with a hover bridge', () => {
  assert.equal(rules.get('.cam-hover-card')?.['pointer-events'], 'auto');
  assert.ok(rules.has('.cam-hover-card::after'), 'Missing .cam-hover-card::after hover bridge');
});

it('uses relative rem typography so 200% browser text resize scales UI text', () => {
  const rootBlock = globals.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  assert.doesNotMatch(rootBlock, /font-size\s*:\s*[^;]*px\b/i, ':root must not lock font-size in px');
  assert.match(globals, /body\s*\{[^}]*font-size\s*:\s*[\d.]+rem/i, 'body should declare base font-size in rem');

  const combined = `${globals}\n${layout}`;
  const pxFontDecls = combined.match(/font-size\s*:\s*[^;]*px\b/gi) ?? [];
  assert.deepEqual(pxFontDecls, [], 'Found hardcoded px font-size rules: ' + pxFontDecls.slice(0, 5).join(', '));

  const remFontDecls = combined.match(/font-size\s*:\s*[\d.]+rem\b/gi) ?? [];
  assert.ok(remFontDecls.length >= 700, `Expected >= 700 rem font-size rules, got ${remFontDecls.length}`);
});
