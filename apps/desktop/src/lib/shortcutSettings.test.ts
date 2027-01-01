import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('loads the saved preference after a fresh module load, including re-enabling', async () => {
  const initial = await import('./shortcutSettings');
  expect(initial.characterShortcutsEnabled()).toBe(true);
  expect(initial.setCharacterShortcuts(false)).toBe(true);
  vi.resetModules();
  const restored = await import('./shortcutSettings');
  expect(restored.characterShortcutsEnabled()).toBe(false);
  expect(restored.setCharacterShortcuts(true)).toBe(true);
  vi.resetModules();
  expect((await import('./shortcutSettings')).characterShortcutsEnabled()).toBe(true);
});

it('keeps an opt-out for this session when storage fails', async () => {
  vi.stubGlobal('localStorage', undefined);
  const settings = await import('./shortcutSettings');
  expect(settings.characterShortcutsEnabled()).toBe(true);
  expect(settings.setCharacterShortcuts(false)).toBe(false);
  expect(settings.characterShortcutsEnabled()).toBe(false);
  expect(settings.ignoreEditorKey(new KeyboardEvent('keydown', { key: '}', shiftKey: true }))).toBe(true);
  for (const key of ['ArrowLeft', 'Escape', 'Enter', 'Tab']) {
    expect(settings.ignoreEditorKey(new KeyboardEvent('keydown', { key }))).toBe(false);
  }
});
