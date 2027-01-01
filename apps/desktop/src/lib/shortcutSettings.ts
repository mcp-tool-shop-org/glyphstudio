const STORAGE_KEY = 'glyphstudio_character_shortcuts';
let sessionOverride: boolean | undefined;

export function characterShortcutsEnabled(): boolean {
  if (sessionOverride !== undefined) return sessionOverride;
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setCharacterShortcuts(enabled: boolean): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, String(enabled));
    sessionOverride = undefined;
    return true;
  } catch {
    sessionOverride = enabled;
    return false;
  }
}

/** Shift can produce a printable character, including ? and braces. */
export function ignoreEditorKey(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return true;
  if (event.ctrlKey || event.metaKey) return false;
  const target = event.target;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable || target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return true;
    if (target.closest('button, summary, a[href], [role="button"]') &&
        (event.code === 'Space' || event.code === 'Enter' || event.key === ' ' || event.key === 'Enter')) return true;
  }
  if (event.altKey) return false;
  // Canvas uses physical codes even when the keyboard layout supplies a dead key.
  const character = event.key?.length === 1 ||
    /^(Key[A-Z]|Digit[0-9]|BracketLeft|BracketRight|Comma|Period|Backquote|Space)$/.test(event.code);
  return character && !characterShortcutsEnabled();
}
