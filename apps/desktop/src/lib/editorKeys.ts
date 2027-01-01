import type { KeyboardEvent } from 'react';

/** Only navigate enabled choices in the same group. Skip adjacent actions. */
export function navigateChoices(event: KeyboardEvent<HTMLButtonElement>) {
  const current = event.currentTarget;
  const group = current.parentElement;
  if (!group || event.altKey || event.ctrlKey || event.metaKey) return;
  const buttons = Array.from(group.children).filter((item): item is HTMLButtonElement =>
    item instanceof HTMLButtonElement && item.hasAttribute('data-choice') && !item.disabled && !item.hidden,
  );
  const from = buttons.indexOf(current);
  if (from < 0 || buttons.length < 2) return;
  let next: number;
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowUp': next = (from + buttons.length - 1) % buttons.length; break;
    case 'ArrowRight':
    case 'ArrowDown': next = (from + 1) % buttons.length; break;
    case 'Home': next = 0; break;
    case 'End': next = buttons.length - 1; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  buttons[next].focus();
  if (from !== next) buttons[next].click();
}

/** Run the same inline rename path used by a pointer double click. */
export function renameKey(event: KeyboardEvent<HTMLSpanElement>) {
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'F2') return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
}
