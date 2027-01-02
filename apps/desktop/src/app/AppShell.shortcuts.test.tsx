import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppShell } from './AppShell';

vi.mock('../lib/seedSampleContent', () => ({ seedSampleContentIfNeeded: vi.fn() }));
vi.mock('../components/ProjectHome', () => ({
  ProjectHome: ({ onEnterWorkspace }: { onEnterWorkspace: (mode: string) => void }) =>
    <button onClick={() => onEnterWorkspace('vector')}>Open vector</button>,
}));
vi.mock('../components/VectorCanvas', () => ({ VectorCanvas: () => null }));
vi.mock('../components/VectorLivePreview', () => ({ VectorLivePreview: () => null }));
vi.mock('../components/RightDock', () => ({ RightDock: () => null }));
vi.mock('../components/BottomDock', () => ({ BottomDock: () => null }));

afterEach(cleanup);

it('persists the Help opt-out across remounts and re-enables both global and focused vector shortcuts', async () => {
  const user = userEvent.setup();
  const open = async () => {
    const app = render(<AppShell />);
    await user.click(screen.getByText('Open vector'));
    return app;
  };
  const first = await open();
  const toggle = () => screen.getByRole('checkbox', { name: 'Enable single-character shortcuts' });
  const help = () => screen.getByRole('button', { name: 'Show keyboard shortcuts' });
  const select = () => screen.getByRole('button', { name: 'Select / Move (V)' });
  const rect = () => screen.getByRole('button', { name: 'Rectangle (R)' });
  fireEvent.keyDown(window, { key: '?', shiftKey: true });
  expect(toggle()).toBeChecked();
  await user.click(toggle());
  await user.keyboard('{Escape}');
  first.unmount();
  await open();
  fireEvent.keyDown(window, { key: '?', shiftKey: true });
  expect(screen.queryByRole('dialog')).toBeNull();
  select().focus();
  await user.keyboard('r');
  expect(select()).toHaveAttribute('aria-pressed', 'true');
  await user.keyboard('{ArrowRight}');
  expect(rect()).toHaveAttribute('aria-pressed', 'true');
  help().focus();
  await user.keyboard(' ');
  expect(toggle()).not.toBeChecked();
  await user.click(toggle());
  await user.keyboard('{Escape}');
  expect(help()).toHaveFocus();
  fireEvent.keyDown(window, { key: 'v', ctrlKey: true });
  fireEvent.keyDown(window, { key: 'v', isComposing: true });
  expect(rect()).toHaveAttribute('aria-pressed', 'true');
  await user.keyboard('v');
  expect(select()).toHaveAttribute('aria-pressed', 'true');
});

it('leaves composing and editable keystrokes alone', async () => {
  const user = userEvent.setup();
  render(<><AppShell /><div contentEditable suppressContentEditableWarning><span>Draft</span></div></>);
  await user.click(screen.getByText('Open vector'));
  fireEvent.keyDown(window, { key: '?', isComposing: true });
  fireEvent.keyDown(screen.getByText('Draft'), { key: '?' });
  fireEvent.keyDown(screen.getByText('Draft'), { key: 'r' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Select / Move (V)' })).toHaveAttribute('aria-pressed', 'true');
});
