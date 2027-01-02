import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useSpriteEditorStore } from '@glyphstudio/state';
import type { BundleExportEntry } from '@glyphstudio/state';
import { BundlePanel } from './BundlePanel';

function resetStore() {
  useSpriteEditorStore.getState().closeDocument();
}

function openTestDoc() {
  useSpriteEditorStore.getState().newDocument('hero', 16, 16);
}

describe('BundlePanel', () => {
  beforeEach(() => resetStore());

  it('shows empty state when no document', () => {
    render(<BundlePanel />);
    expect(screen.getByText('No document open')).toBeTruthy();
  });

  it('shows base checkbox when document is open', () => {
    openTestDoc();
    render(<BundlePanel />);
    expect(screen.getByTestId('bundle-doc-base')).toBeTruthy();
  });

  it('shows variant checkboxes when variants exist', () => {
    openTestDoc();
    const id = useSpriteEditorStore.getState().createVariant('Walk Left')!;
    render(<BundlePanel />);
    expect(screen.getByTestId(`bundle-doc-${id}`)).toBeTruthy();
  });

  it('shows palette checkboxes when palette sets exist', () => {
    openTestDoc();
    const psId = useSpriteEditorStore.getState().createPaletteSet('Warm')!;
    render(<BundlePanel />);
    expect(screen.getByTestId(`bundle-pal-${psId}`)).toBeTruthy();
  });

  it('shows plan with file count when base is selected', () => {
    openTestDoc();
    render(<BundlePanel />);
    // Base is selected by default
    expect(screen.getByTestId('bundle-plan-count')).toBeTruthy();
    expect(screen.getByTestId('bundle-plan-count').textContent).toContain('1 file');
  });

  it('plan updates when selecting additional variants', () => {
    openTestDoc();
    useSpriteEditorStore.getState().createVariant('Left');
    const { rerender } = render(<BundlePanel />);

    const doc = useSpriteEditorStore.getState().document!;
    const varCheckbox = screen.getByTestId(`bundle-doc-${doc.variants![0].id}`);
    fireEvent.click(varCheckbox.querySelector('input')!);

    // Re-render to pick up state change
    rerender(<BundlePanel />);
    expect(screen.getByTestId('bundle-plan-count').textContent).toContain('2 file');
  });

  it('export button shows file count', () => {
    openTestDoc();
    render(<BundlePanel />);
    expect(screen.getByTestId('bundle-export').textContent).toContain('Export 1 File');
  });

  it('export button disabled when no variants selected', () => {
    openTestDoc();
    render(<BundlePanel />);

    // Uncheck base
    const baseCheckbox = screen.getByTestId('bundle-doc-base');
    fireEvent.click(baseCheckbox.querySelector('input')!);

    const btn = screen.getByTestId('bundle-export') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it('shows format radio buttons', () => {
    openTestDoc();
    render(<BundlePanel />);
    expect(screen.getByText('Sheet')).toBeTruthy();
    expect(screen.getByText('GIF')).toBeTruthy();
  });

  it('executes sheet export when Export button is clicked', () => {
    openTestDoc();
    const onExport = vi.fn<(entries: BundleExportEntry[]) => void>();
    render(<BundlePanel onExport={onExport} />);

    fireEvent.click(screen.getByTestId('bundle-export'));

    expect(onExport).toHaveBeenCalledTimes(1);
    const entries = onExport.mock.calls[0][0];
    expect(entries).toHaveLength(1);
    expect(entries[0].format).toBe('sheet');
    expect(entries[0].filename).toBe('hero');
    expect(screen.getByTestId('bundle-export-status').textContent).toContain('Exported 1 sheet file');
  });

  it('executes animated GIF export when GIF format is selected', () => {
    openTestDoc();
    const onExport = vi.fn<(entries: BundleExportEntry[]) => void>();
    render(<BundlePanel onExport={onExport} />);

    fireEvent.click(screen.getByLabelText('GIF'));
    fireEvent.click(screen.getByTestId('bundle-export'));

    expect(onExport).toHaveBeenCalledTimes(1);
    const entries = onExport.mock.calls[0][0];
    expect(entries).toHaveLength(1);
    expect(entries[0].format).toBe('gif');
    if (entries[0].format === 'gif') {
      expect(entries[0].gif).toBeInstanceOf(Uint8Array);
      expect(String.fromCharCode(...entries[0].gif.slice(0, 6))).toBe('GIF89a');
    }
    expect(screen.getByTestId('bundle-export-status').textContent).toContain('Exported 1 GIF file');
  });

  it('disambiguates colliding variant filenames in the preview plan', () => {
    openTestDoc();
    const v1 = useSpriteEditorStore.getState().createVariant('Walk Left')!;
    const v2 = useSpriteEditorStore.getState().createVariant('Walk-Left')!;
    render(<BundlePanel />);

    fireEvent.click(screen.getByTestId(`bundle-doc-${v1}`).querySelector('input')!);
    fireEvent.click(screen.getByTestId(`bundle-doc-${v2}`).querySelector('input')!);

    const filenames = Array.from(document.querySelectorAll('.bundle-plan-filename')).map((el) => el.textContent);
    expect(filenames).toEqual(['hero-base', 'hero-walk-left', 'hero-walk-left-2']);
  });
});
