import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react';
import { getMockInvoke } from '../test/helpers';
import { useCanvasFrameStore } from '../lib/canvasFrameStore';
import { TransformBar } from '../components/TransformBar';
import { useProjectStore, useSelectionStore } from '@glyphstudio/state';

function seedTransform(overrides?: Partial<{
  isTransforming: boolean;
  sourceX: number; sourceY: number;
  payloadWidth: number; payloadHeight: number;
  offsetX: number; offsetY: number;
}>) {
  const o = overrides ?? {};
  const isTransforming = o.isTransforming ?? true;
  useSelectionStore.setState({
    isTransforming,
    transformPreview: isTransforming ? {
      sourceX: o.sourceX ?? 4,
      sourceY: o.sourceY ?? 8,
      payloadWidth: o.payloadWidth ?? 16,
      payloadHeight: o.payloadHeight ?? 10,
      offsetX: o.offsetX ?? 2,
      offsetY: o.offsetY ?? 3,
      payloadData: [],
    } : null,
  });
}

describe('TransformBar', () => {
  afterEach(cleanup);

  it('renders nothing when not transforming', () => {
    seedTransform({ isTransforming: false });
    const { container } = render(<TransformBar />);
    expect(container.firstChild).toBeNull();
  });

  it('shows bar when transforming', () => {
    seedTransform();
    render(<TransformBar />);
    expect(screen.getByText('Transform')).toBeInTheDocument();
  });

  describe('numeric HUD', () => {
    it('shows HUD when transformPreview exists', () => {
      seedTransform();
      render(<TransformBar />);
      expect(screen.getByTestId('transform-bar-hud')).toBeInTheDocument();
    });

    it('no HUD when not transforming', () => {
      seedTransform({ isTransforming: false });
      render(<TransformBar />);
      expect(screen.queryByTestId('transform-bar-hud')).toBeNull();
    });

    it('HUD x shows sourceX + offsetX', () => {
      seedTransform({ sourceX: 10, offsetX: 5 });
      render(<TransformBar />);
      expect(screen.getByTestId('hud-x').textContent).toContain('15');
    });

    it('HUD y shows sourceY + offsetY', () => {
      seedTransform({ sourceY: 3, offsetY: 7 });
      render(<TransformBar />);
      expect(screen.getByTestId('hud-y').textContent).toContain('10');
    });

    it('HUD size shows payloadWidth × payloadHeight', () => {
      seedTransform({ payloadWidth: 24, payloadHeight: 12 });
      render(<TransformBar />);
      expect(screen.getByTestId('hud-size').textContent).toContain('24');
      expect(screen.getByTestId('hud-size').textContent).toContain('12');
    });

    it('HUD reflects zero offset as sourceX/Y directly', () => {
      seedTransform({ sourceX: 8, sourceY: 4, offsetX: 0, offsetY: 0 });
      render(<TransformBar />);
      expect(screen.getByTestId('hud-x').textContent).toContain('8');
      expect(screen.getByTestId('hud-y').textContent).toContain('4');
    });
  });

  describe('click-only movement', () => {
    const mock = getMockInvoke();
    const click = async (name: string) => {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
    };
    const frame = {
      width: 1, height: 1, data: [10, 20, 30, 255], layers: [], activeLayerId: null,
      canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0,
    };

    beforeEach(() => {
      mock.reset();
      seedTransform();
      useProjectStore.setState({ isDirty: false });
      useSelectionStore.setState({ lastTransformCommand: 'flip_selection_horizontal' });
      useCanvasFrameStore.setState({ frame });
      mock.on('nudge_selection', args => {
        const { dx, dy } = args as { dx: number; dy: number };
        const preview = useSelectionStore.getState().transformPreview!;
        return { ...preview, offsetX: preview.offsetX + dx, offsetY: preview.offsetY + dy, frame };
      });
    });

    it('moves in all four directions and commits exactly once', async () => {
      const committed = { ...frame, canUndo: true, undoDepth: 1 };
      mock.on('commit_selection_transform', () => committed);
      render(<TransformBar />);
      for (const direction of ['left', 'up', 'right', 'down', 'right']) {
        await click(`Move selection ${direction} one pixel`);
      }
      expect(mock.fn.mock.calls.filter(([cmd]) => cmd === 'nudge_selection').map(([, args]) => args))
        .toEqual([{ dx: -1, dy: 0 }, { dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 1, dy: 0 }]);
      expect(screen.getByTestId('hud-x')).toHaveTextContent('x:7');
      expect(screen.getByTestId('hud-y')).toHaveTextContent('y:11');
      expect(useSelectionStore.getState().lastTransformCommand).toBe('flip_selection_horizontal');
      expect(useProjectStore.getState().isDirty).toBe(false);
      await click('Commit');
      expect(mock.fn.mock.calls.map(([cmd]) => cmd).slice(5)).toEqual(['commit_selection_transform', 'mark_dirty']);
      expect(useCanvasFrameStore.getState().frame).toBe(committed);
      expect(useProjectStore.getState().isDirty).toBe(true);
      expect(useSelectionStore.getState().transformPreview).toBeNull();
    });

    it('cancels a moved preview without writing an edit', async () => {
      const restored = { ...frame };
      mock.on('cancel_selection_transform', () => restored);
      render(<TransformBar />);
      await click('Move selection up one pixel');
      expect(screen.getByTestId('hud-y')).toHaveTextContent('y:10');
      await click('Cancel');
      expect(mock.fn.mock.calls.map(([cmd]) => cmd)).toEqual(['nudge_selection', 'cancel_selection_transform']);
      expect(useCanvasFrameStore.getState().frame).toBe(restored);
      expect(useProjectStore.getState().isDirty).toBe(false);
      expect(screen.queryByTestId('transform-bar-hud')).toBeNull();
    });

    it('ignores a late nudge after cancellation', async () => {
      const previous = useSelectionStore.getState().transformPreview!;
      let finish!: () => void;
      const pending = new Promise<void>(resolve => { finish = resolve; });
      mock.on('nudge_selection', async () => { await pending; return { ...previous, offsetX: 3, frame }; });
      mock.on('cancel_selection_transform', () => frame);
      render(<TransformBar />);
      await click('Move selection right one pixel');
      await click('Cancel');
      await act(async () => { finish(); });
      expect(useSelectionStore.getState().isTransforming).toBe(false);
      expect(useProjectStore.getState().isDirty).toBe(false);
    });

    it('keeps the last valid preview and reports a failed nudge', async () => {
      mock.on('nudge_selection', () => { throw new Error('Move failed'); });
      render(<TransformBar />);
      await click('Move selection left one pixel');
      expect(screen.getByRole('alert')).toHaveTextContent('Move failed');
      expect(screen.getByTestId('hud-x')).toHaveTextContent('x:6');
      expect(useProjectStore.getState().isDirty).toBe(false);
    });
  });

  describe('action buttons', () => {
    it('renders all 4 transform buttons', () => {
      seedTransform();
      render(<TransformBar />);
      expect(screen.getByText('Flip H')).toBeInTheDocument();
      expect(screen.getByText('Flip V')).toBeInTheDocument();
      expect(screen.getByText('Rot CW')).toBeInTheDocument();
      expect(screen.getByText('Rot CCW')).toBeInTheDocument();
    });

    it('renders Commit and Cancel buttons', () => {
      seedTransform();
      render(<TransformBar />);
      expect(screen.getByText('Commit')).toBeInTheDocument();
      expect(screen.getByText('Cancel')).toBeInTheDocument();
    });
  });
});
