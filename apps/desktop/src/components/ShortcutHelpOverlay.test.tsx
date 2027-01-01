import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShortcutHelpOverlay } from './ShortcutHelpOverlay';
import { useState } from 'react';

afterEach(cleanup);

describe('ShortcutHelpOverlay', () => {
  it.each(['Escape', 'close button', 'backdrop'])('contains keyboard focus and restores it after %s', async method => {
    function Host() {
      const [open, setOpen] = useState(false);
      return <>
        <button onClick={() => setOpen(true)}>Help</button>
        <ShortcutHelpOverlay isOpen={open} onClose={() => setOpen(false)} />
        <button>Editor</button>
      </>;
    }
    const user = userEvent.setup();
    render(<Host />);
    const opener = screen.getByRole('button', { name: 'Help' });
    await user.click(opener);
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    const close = screen.getByRole('button', { name: 'Close shortcuts' });
    expect(close).toHaveFocus();
    await user.tab();
    const toggle = screen.getByRole('checkbox', { name: 'Enable single-character shortcuts' });
    expect(toggle).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(toggle).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    const editorKey = vi.fn();
    window.addEventListener('keydown', editorKey);
    try {
      await user.keyboard('b');
      if (method === 'Escape') await user.keyboard('{Escape}');
      else if (method === 'close button') await user.click(close);
      else await user.click(screen.getByTestId('shortcut-overlay-backdrop'));
      expect(editorKey).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', editorKey);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  describe('visibility', () => {
    it('renders nothing when isOpen=false', () => {
      render(<ShortcutHelpOverlay isOpen={false} onClose={vi.fn()} />);
      expect(screen.queryByTestId('shortcut-overlay')).toBeNull();
    });

    it('renders overlay when isOpen=true', () => {
      render(<ShortcutHelpOverlay isOpen={true} onClose={vi.fn()} />);
      expect(screen.getByTestId('shortcut-overlay')).toBeInTheDocument();
    });

    it('shows "Keyboard Shortcuts" heading', () => {
      render(<ShortcutHelpOverlay isOpen={true} onClose={vi.fn()} />);
      expect(screen.getByText('Keyboard Shortcuts')).toBeInTheDocument();
    });
  });

  describe('content', () => {
    it('shows section headings', () => {
      render(<ShortcutHelpOverlay isOpen={true} onClose={vi.fn()} />);
      expect(screen.getByText('Tools')).toBeInTheDocument();
      expect(screen.getByText('History')).toBeInTheDocument();
      expect(screen.getByText('File')).toBeInTheDocument();
      expect(screen.getByText('Canvas')).toBeInTheDocument();
    });

    it('shows tool shortcuts', () => {
      render(<ShortcutHelpOverlay isOpen={true} onClose={vi.fn()} />);
      expect(screen.getByText('B')).toBeInTheDocument();
      expect(screen.getByText('Pencil')).toBeInTheDocument();
      expect(screen.getByText('E')).toBeInTheDocument();
      expect(screen.getByText('Eraser')).toBeInTheDocument();
    });

    it('shows Ctrl+S shortcut', () => {
      render(<ShortcutHelpOverlay isOpen={true} onClose={vi.fn()} />);
      expect(screen.getByText('Ctrl+S')).toBeInTheDocument();
    });
  });

  describe('closing', () => {
    it('close button calls onClose', async () => {
      const onClose = vi.fn();
      render(<ShortcutHelpOverlay isOpen={true} onClose={onClose} />);
      await act(async () => { await userEvent.click(screen.getByTestId('shortcut-overlay-close')); });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('clicking backdrop calls onClose', async () => {
      const onClose = vi.fn();
      render(<ShortcutHelpOverlay isOpen={true} onClose={onClose} />);
      await act(async () => { await userEvent.click(screen.getByTestId('shortcut-overlay-backdrop')); });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('clicking inside overlay does not call onClose', async () => {
      const onClose = vi.fn();
      render(<ShortcutHelpOverlay isOpen={true} onClose={onClose} />);
      await act(async () => { await userEvent.click(screen.getByTestId('shortcut-overlay')); });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('Escape key calls onClose', async () => {
      const onClose = vi.fn();
      render(<ShortcutHelpOverlay isOpen={true} onClose={onClose} />);
      await act(async () => { await userEvent.keyboard('{Escape}'); });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('Escape does not fire when isOpen=false', async () => {
      const onClose = vi.fn();
      render(<ShortcutHelpOverlay isOpen={false} onClose={onClose} />);
      await act(async () => { await userEvent.keyboard('{Escape}'); });
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
