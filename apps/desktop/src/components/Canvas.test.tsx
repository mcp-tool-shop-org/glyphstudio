import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { Canvas } from '../components/Canvas';
import { setCharacterShortcuts } from '../lib/shortcutSettings';
import userEvent from '@testing-library/user-event';
import { BottomDock } from './BottomDock';
import { useCanvasViewStore, useSliceStore } from '@glyphstudio/state';
import { useToolStore } from '@glyphstudio/state';
import { useProjectStore } from '@glyphstudio/state';
import { useSelectionStore } from '@glyphstudio/state';
import { useTimelineStore } from '@glyphstudio/state';
import { useCanvasFrameStore } from '../lib/canvasFrameStore';
import { useSnapshotStore } from '@glyphstudio/state';
import { getMockInvoke } from '../test/helpers';
import type { ToolId } from '@glyphstudio/domain';
import { SHORTCUT_MANIFEST } from '@glyphstudio/domain';

// ── Helpers ────────────────────────────────────────────────────
function seedStores(overrides?: {
  canvasSize?: { width: number; height: number };
  zoom?: number;
  activeTool?: ToolId;
  primaryColor?: { r: number; g: number; b: number; a: number };
  hasSelection?: boolean;
  isTransforming?: boolean;
  playing?: boolean;
  onionSkinEnabled?: boolean;
  frameCount?: number;
  activeFrameIndex?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  selectionBounds?: { x: number; y: number; width: number; height: number } | null;
}) {
  const o = overrides ?? {};
  useProjectStore.setState({ canvasSize: o.canvasSize ?? { width: 32, height: 32 } });
  useCanvasViewStore.setState({ zoom: o.zoom ?? 1 });
  useToolStore.setState({ activeTool: o.activeTool ?? 'pencil', primaryColor: o.primaryColor ?? { r: 255, g: 0, b: 0, a: 255 } });
  useSelectionStore.setState({
    hasSelection: o.hasSelection ?? false,
    isTransforming: o.isTransforming ?? false,
    selectionBounds: o.selectionBounds ?? null,
  });

  const frames = Array.from({ length: o.frameCount ?? 1 }, (_, i) => ({
    id: `f${i}`,
    name: `Frame ${i}`,
    index: i,
    durationMs: null,
  }));
  useTimelineStore.setState({
    frames,
    activeFrameIndex: o.activeFrameIndex ?? 0,
    activeFrameId: frames[o.activeFrameIndex ?? 0]?.id ?? 'f0',
    playing: o.playing ?? false,
    onionSkinEnabled: o.onionSkinEnabled ?? false,
  });

  useCanvasFrameStore.setState({
    frame: {
      width: (o.canvasSize ?? { width: 32 }).width,
      height: (o.canvasSize ?? { height: 32 }).height,
      data: new Array((o.canvasSize?.width ?? 32) * (o.canvasSize?.height ?? 32) * 4).fill(0),
      layers: [{ id: 'l1', name: 'Layer 1', visible: true, locked: false, opacity: 1 }],
      activeLayerId: 'l1',
      canUndo: o.canUndo ?? false,
      canRedo: o.canRedo ?? false,
      undoDepth: 0,
      redoDepth: 0,
    },
    version: 0,
  });
}

// ── Test suite ─────────────────────────────────────────────────
describe('playback overlay refresh', () => {
  const mock = getMockInvoke();
  const calls = (command: string) => mock.fn.mock.calls.filter(([cmd]) => cmd === command);
  const counts = () => ['compute_motion_trail', 'compare_frames', 'snapshot_frame_range',
    'get_onion_skin_frames', 'list_slice_regions'].map(cmd => calls(cmd).length);

  beforeEach(() => {
    mock.reset();
    seedStores({ frameCount: 3, onionSkinEnabled: true });
    useTimelineStore.setState({ loopSeamMode: true, playbackMode: 'loop', loop: true, fps: 10 });
    useCanvasViewStore.setState({ showMotionTrail: true });
    mock.on('init_canvas', () => useCanvasFrameStore.getState().frame);
    mock.on('list_slice_regions', () => []);
    mock.on('get_onion_skin_frames', () => null);
    mock.on('compare_frames', () => ({ changedPercent: 2, changedPixelCount: 2, identical: false }));
    mock.on('compute_motion_trail', () => ({ centroids: [] }));
    mock.on('snapshot_frame_range', () => []);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useTimelineStore.setState({ loopSeamMode: false, playing: false, onionSkinEnabled: false });
    useCanvasViewStore.setState({ showMotionTrail: false, motionTrailData: null });
    useProjectStore.setState({ projectId: null });
    useSliceStore.getState().setSliceRegions([]);
    useTimelineStore.getState().setOnionSkinData(null);
  });

  it('only refreshes frame-specific overlays on cached and uncached playback', async () => {
    let tick: FrameRequestCallback;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { tick = cb; return 1; });
    mock.on('list_clips', () => []);
    const { frames } = useTimelineStore.getState();
    const frame = useCanvasFrameStore.getState().frame!;
    mock.on('get_timeline', () => ({ frames, activeFrameIndex: 0, activeFrameId: 'f0' }));
    mock.on('playback_frame', args => {
      const { frameId, cached } = args as { frameId: string; cached: boolean };
      const header = new TextEncoder().encode(JSON.stringify({
        frames, activeFrameId: frameId, activeFrameIndex: frames.findIndex(f => f.id === frameId),
        frame: { ...frame, data: [] },
      }));
      const bytes = new Uint8Array(4 + header.length + (cached ? 0 : frame.data.length));
      new DataView(bytes.buffer).setUint32(0, header.length, true);
      bytes.set(header, 4);
      return bytes.buffer;
    });
    await act(async () => { render(<><Canvas /><BottomDock activeMode="edit" /></>); });
    expect(counts()).toEqual([1, 1, 1, 1, 1]);
    const initial = useCanvasFrameStore.getState().committedVersion;
    act(() => useTimelineStore.setState({ playing: true }));
    for (const time of [1, 101, 201, 301, 401, 501]) {
      await act(async () => { tick(time); });
    }
    expect(calls('playback_frame').at(-1)?.[1]).toEqual({ frameId: 'f2', cached: true });
    expect(useCanvasFrameStore.getState().committedVersion).toBe(initial + 5);
    expect(counts()).toEqual([1, 1, 4, 6, 6]);
    expect(calls('snapshot_frame_range').map(([, args]) => args.frameIndices)).toEqual([[2], [0], [2], [0]]);
    const store = useCanvasFrameStore.getState();
    store.previewStroke(new ArrayBuffer(8), initial);
    expect(useCanvasFrameStore.getState().version).toBe(store.version);
  });

  it('invalidates on edits, undo, redo and a same-length reorder', async () => {
    await act(async () => { render(<Canvas />); });
    const { frame, setFrame } = useCanvasFrameStore.getState();
    mock.on('undo', () => frame);
    mock.on('redo', () => frame);
    await act(async () => { setFrame({ ...frame!, canUndo: true }); });
    expect(counts()).toEqual([2, 2, 2, 2, 2]);
    for (const code of ['KeyZ', 'KeyY']) {
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code, ctrlKey: true, bubbles: true }));
      });
    }
    expect(calls('undo')).toHaveLength(1);
    expect(calls('redo')).toHaveLength(1);
    expect(counts().slice(0, 4)).toEqual([4, 4, 4, 4]);
    expect(calls('list_slice_regions').length).toBeGreaterThanOrEqual(4);
    const { frames, setFrames } = useTimelineStore.getState();
    await act(async () => { setFrames([frames[0], frames[2], frames[1]], 'f0', 0); });
    expect(counts().slice(0, 4)).toEqual([5, 5, 5, 5]);
  });

  it('ignores late overlay successes and errors across projects with identical frame IDs', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    mock.on('compute_motion_trail', async () => { await pending; return { centroids: [] }; });
    mock.on('list_slice_regions', async () => { await pending; throw new Error('old project'); });
    mock.on('get_onion_skin_frames', async () => { await pending; return null; });
    mock.on('compare_frames', async () => { await pending; throw new Error('old project'); });
    await act(async () => { render(<Canvas />); });

    const centroids = [{ frameIndex: 0, cx: 1, cy: 1, empty: false }];
    const slices = [{ id: 'new', name: 'new', x: 0, y: 0, width: 2, height: 2 }];
    const onion = { width: 32, height: 32, prevData: null, nextData: null };
    mock.on('compute_motion_trail', () => ({ centroids }));
    mock.on('list_slice_regions', () => slices);
    mock.on('get_onion_skin_frames', () => onion);
    mock.on('compare_frames', () => ({ changedPercent: 1, changedPixelCount: 1, identical: false }));
    await act(async () => { useProjectStore.setState({ projectId: 'new' }); });
    expect(counts()).toEqual([2, 2, 2, 2, 2]);
    await act(async () => { finish(); });
    expect(useCanvasViewStore.getState().motionTrailData).toEqual(centroids);
    expect(useSliceStore.getState().sliceRegions).toEqual(slices);
    expect(useTimelineStore.getState().onionSkinData).toEqual(onion);
    expect(screen.getByText('seam 1.0%')).toBeInTheDocument();
  });

  it('does not revive disabled overlays when their requests finish late', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    mock.on('compute_motion_trail', async () => { await pending; return { centroids: [] }; });
    mock.on('get_onion_skin_frames', async () => {
      await pending;
      return { width: 32, height: 32, prevData: null, nextData: null };
    });
    await act(async () => { render(<Canvas />); });
    act(() => {
      useCanvasViewStore.setState({ showMotionTrail: false });
      useTimelineStore.setState({ onionSkinEnabled: false });
    });
    await act(async () => { finish(); });
    expect(useCanvasViewStore.getState().motionTrailData).toBeNull();
    expect(useTimelineStore.getState().onionSkinData).toBeNull();
  });
});

describe('Canvas component', () => {
  const mock = getMockInvoke();

  beforeEach(() => {
    mock.reset();
    mock.on('init_canvas', () => ({
      width: 32, height: 32,
      data: new Array(32 * 32 * 4).fill(0),
      layers: [{ id: 'l1', name: 'Layer 1', visible: true, locked: false, opacity: 1 }],
      activeLayerId: 'l1',
      canUndo: false, canRedo: false,
    }));
    mock.on('list_slice_regions', () => []);
  });
  afterEach(cleanup);

  it.each([
    { zoom: 1, playing: true, isTransforming: false },
    { zoom: 8, playing: false, isTransforming: true },
  ])('pans in screen pixels at $zoom× without editing or toggling playback', async ({ zoom, playing, isTransforming }) => {
    const selectionBounds = { x: 3, y: 5, width: 6, height: 8 };
    seedStores({ zoom, playing, isTransforming, hasSelection: true, selectionBounds, frameCount: 3, activeFrameIndex: 1 });
    const view = useCanvasViewStore.getState;
    view().setPan(0, 0);
    await act(async () => { render(<Canvas />); });
    const { frame, committedVersion, version } = useCanvasFrameStore.getState();
    const user = userEvent.setup();
    const button = (name: string) => screen.getByRole('button', { name });
    mock.fn.mockClear();
    const right = button('Pan sprite viewport right 32 pixels');
    await user.click(right);
    expect(right).toHaveFocus();
    expect(view().panX).toBe(-32);
    await user.click(button('Pan sprite viewport down 32 pixels'));
    expect(view().panY).toBe(-32);
    const fine = button('32 px — use one-pixel steps for sprite viewport');
    await user.click(fine);
    expect(fine).toHaveAttribute('aria-pressed', 'true');
    button('Pan sprite viewport up one pixel').focus();
    await user.keyboard(' ');
    button('Pan sprite viewport left one pixel').focus();
    await user.keyboard('{Enter}');
    expect(view()).toMatchObject({ panX: -31, panY: -31, zoom });
    expect(useSelectionStore.getState()).toMatchObject({ hasSelection: true, selectionBounds, isTransforming });
    expect(useTimelineStore.getState()).toMatchObject({ playing, activeFrameIndex: 1, activeFrameId: 'f1' });
    expect(useCanvasFrameStore.getState().frame).toBe(frame);
    expect(useCanvasFrameStore.getState()).toMatchObject({ committedVersion, version });
    expect(mock.fn).not.toHaveBeenCalled();
    act(() => { view().setPan(0, 0); });
  });

  describe('status bar rendering', () => {
    it('shows canvas dimensions', () => {
      seedStores({ canvasSize: { width: 64, height: 48 } });
      render(<Canvas />);
      expect(screen.getByText('64\u00d748')).toBeInTheDocument();
    });

    it('shows zoom percentage', () => {
      seedStores({ zoom: 2 });
      render(<Canvas />);
      expect(screen.getByText('200%')).toBeInTheDocument();
    });

    it('shows active tool name', () => {
      seedStores({ activeTool: 'eraser' });
      render(<Canvas />);
      expect(screen.getByText('eraser')).toBeInTheDocument();
    });

    it('shows primary color hex', () => {
      seedStores({ primaryColor: { r: 0, g: 255, b: 0, a: 255 } });
      render(<Canvas />);
      expect(screen.getByText('#00ff00')).toBeInTheDocument();
    });

    it('shows selection dimensions when selection exists', () => {
      seedStores({
        hasSelection: true,
        selectionBounds: { x: 0, y: 0, width: 10, height: 5 },
      });
      render(<Canvas />);
      expect(screen.getByTitle('Selection')).toHaveTextContent('10\u00d75');
    });

    it('hides selection info when no selection', () => {
      seedStores({ hasSelection: false });
      render(<Canvas />);
      expect(screen.queryByTitle('Selection')).not.toBeInTheDocument();
    });

    it('shows transform indicator when transforming', () => {
      seedStores({ isTransforming: true });
      render(<Canvas />);
      expect(screen.getByTitle('Enter to commit, Esc to cancel')).toHaveTextContent('transform');
    });

    it('hides transform indicator when not transforming', () => {
      seedStores({ isTransforming: false });
      render(<Canvas />);
      expect(screen.queryByTitle('Enter to commit, Esc to cancel')).not.toBeInTheDocument();
    });

    it('shows frame counter when multiple frames', () => {
      seedStores({ frameCount: 4, activeFrameIndex: 2 });
      render(<Canvas />);
      expect(screen.getByTitle(', / . to step · Ctrl+D to duplicate · O for onion skin')).toHaveTextContent('3/4 Frame 2');
    });

    it('hides frame counter with single frame', () => {
      seedStores({ frameCount: 1 });
      render(<Canvas />);
      expect(screen.queryByTitle(', / . to switch')).not.toBeInTheDocument();
    });

    it('shows playing indicator when playing', () => {
      seedStores({ playing: true, frameCount: 2 });
      render(<Canvas />);
      expect(screen.getByTitle('Space to pause')).toHaveTextContent('playing');
    });

    it('shows onion skin indicator when enabled with multiple frames', () => {
      seedStores({ onionSkinEnabled: true, frameCount: 3 });
      render(<Canvas />);
      expect(screen.getByTitle('O to toggle onion skin')).toHaveTextContent('onion');
    });

    it('hides onion skin indicator with single frame', () => {
      seedStores({ onionSkinEnabled: true, frameCount: 1 });
      render(<Canvas />);
      expect(screen.queryByTitle('O to toggle')).not.toBeInTheDocument();
    });

    it('shows undo badge when canUndo', () => {
      seedStores({ canUndo: true });
      render(<Canvas />);
      expect(screen.getByTitle('Ctrl+Z')).toHaveTextContent('undo');
    });

    it('shows redo badge when canRedo', () => {
      seedStores({ canRedo: true });
      render(<Canvas />);
      expect(screen.getByTitle('Ctrl+Shift+Z')).toHaveTextContent('redo');
    });

    it('hides undo/redo badges when both false', () => {
      seedStores({ canUndo: false, canRedo: false });
      render(<Canvas />);
      expect(screen.queryByTitle('Ctrl+Z')).not.toBeInTheDocument();
      expect(screen.queryByTitle('Ctrl+Shift+Z')).not.toBeInTheDocument();
    });

    it('shows compare indicator when compareSnapshotId is set', () => {
      seedStores();
      useSnapshotStore.getState().createSnapshot('Test', 32, 32, new Array(32 * 32 * 4).fill(0));
      const snapId = useSnapshotStore.getState().snapshots[0].id;
      useCanvasViewStore.setState({ compareSnapshotId: snapId });
      render(<Canvas />);
      expect(screen.getByTestId('compare-indicator')).toBeInTheDocument();
      expect(screen.getByTestId('canvas-compare-banner')).toBeInTheDocument();
    });

    it('hides compare indicator when compareSnapshotId is null', () => {
      seedStores();
      useCanvasViewStore.setState({ compareSnapshotId: null });
      render(<Canvas />);
      expect(screen.queryByTestId('compare-indicator')).not.toBeInTheDocument();
      expect(screen.queryByTestId('canvas-compare-banner')).not.toBeInTheDocument();
    });
  });

  describe('cursor style', () => {
    it('uses move cursor when transforming', () => {
      seedStores({ isTransforming: true });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('move');
    });

    it('uses crosshair for pencil', () => {
      seedStores({ activeTool: 'pencil' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for eraser', () => {
      seedStores({ activeTool: 'eraser' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for marquee', () => {
      seedStores({ activeTool: 'marquee' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses move cursor for move tool', () => {
      seedStores({ activeTool: 'move' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('move');
    });

    it('uses crosshair for line tool', () => {
      seedStores({ activeTool: 'line' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for rectangle tool', () => {
      seedStores({ activeTool: 'rectangle' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for ellipse tool', () => {
      seedStores({ activeTool: 'ellipse' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for fill tool', () => {
      seedStores({ activeTool: 'fill' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses copy cursor for color-select (eyedropper)', () => {
      seedStores({ activeTool: 'color-select' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('copy');
    });

    it('uses move cursor for transform tool', () => {
      seedStores({ activeTool: 'transform' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('move');
    });

    it('uses crosshair for measure tool', () => {
      seedStores({ activeTool: 'measure' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for lasso tool', () => {
      seedStores({ activeTool: 'lasso' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses crosshair for magic-select tool', () => {
      seedStores({ activeTool: 'magic-select' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });

    it('uses cell cursor for socket tool', () => {
      seedStores({ activeTool: 'socket' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('cell');
    });

    it('uses crosshair for slice tool', () => {
      seedStores({ activeTool: 'slice' });
      render(<Canvas />);
      const canvas = document.querySelector('.pixel-canvas') as HTMLElement;
      expect(canvas.style.cursor).toBe('crosshair');
    });
  });

  describe('keyboard dispatch', () => {
    it('applies the preference live to tools and shifted punctuation while keeping command undo', async () => {
      seedStores();
      useToolStore.setState({ activeTool: 'pencil', primaryColor: { r: 100, g: 100, b: 100, a: 255 } });
      render(<Canvas />);
      const press = (code: string, options: KeyboardEventInit = {}) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, ...options }));
      setCharacterShortcuts(false);
      await act(async () => {
        press('KeyE');
        press('BracketLeft', { key: '{', shiftKey: true });
        press('KeyZ', { metaKey: true });
      });
      expect(mock.fn).toHaveBeenCalledWith('undo');
      expect(useToolStore.getState().activeTool).toBe('pencil');
      expect(useToolStore.getState().primaryColor.r).toBe(100);
      setCharacterShortcuts(true);
      act(() => { press('KeyE', { isComposing: true }); });
      expect(useToolStore.getState().activeTool).toBe('pencil');
      act(() => { press('KeyE'); });
      expect(useToolStore.getState().activeTool).toBe('eraser');
    });

    it('Ctrl+Z invokes undo', async () => {
      seedStores();
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true }));
      });
      // Wait for async invoke
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('undo');
      });
    });

    it('Ctrl+Shift+Z invokes redo', async () => {
      seedStores();
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('redo');
      });
    });

    it('Delete invokes delete_selection when selection exists', async () => {
      seedStores({ hasSelection: true });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('delete_selection');
      });
    });

    it('Delete does nothing without selection', async () => {
      seedStores({ hasSelection: false });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', bubbles: true }));
      });
      // Small wait then assert no delete_selection call
      await new Promise((r) => setTimeout(r, 50));
      expect(mock.fn).not.toHaveBeenCalledWith('delete_selection');
    });

    it('Escape during transform invokes cancel_selection_transform', async () => {
      seedStores({ isTransforming: true });
      mock.on('cancel_selection_transform', () => ({
        width: 32, height: 32, data: new Array(32 * 32 * 4).fill(0),
        layers: [{ id: 'l1', name: 'L1', visible: true, locked: false, opacity: 1 }],
        activeLayerId: 'l1', canUndo: false, canRedo: false,
      }));
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('cancel_selection_transform');
      });
    });

    it('Escape without transform invokes clear_selection', async () => {
      seedStores({ isTransforming: false });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('clear_selection');
      });
    });

    it('O toggles onion skin', async () => {
      seedStores();
      const before = useTimelineStore.getState().onionSkinEnabled;
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', bubbles: true }));
      });
      expect(useTimelineStore.getState().onionSkinEnabled).toBe(!before);
    });

    it('Arrow keys during transform invoke nudge_selection', async () => {
      seedStores({ isTransforming: true });
      mock.on('nudge_selection', () => ({
        sourceX: 0, sourceY: 0, payloadWidth: 10, payloadHeight: 10,
        offsetX: 1, offsetY: 0, payloadData: [],
        frame: {
          width: 32, height: 32, data: new Array(32 * 32 * 4).fill(0),
          layers: [{ id: 'l1', name: 'L1', visible: true, locked: false, opacity: 1 }],
          activeLayerId: 'l1', canUndo: false, canRedo: false,
        },
      }));
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('nudge_selection', { dx: 1, dy: 0 });
      });
    });

    it('Arrow keys without transform do not invoke nudge_selection', async () => {
      seedStores({ isTransforming: false });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      });
      await new Promise((r) => setTimeout(r, 50));
      expect(mock.fn).not.toHaveBeenCalledWith('nudge_selection', expect.anything());
    });

    it('Comma navigates to prev frame', async () => {
      seedStores({ frameCount: 3, activeFrameIndex: 1 });
      mock.on('select_frame', () => ({
        frames: [
          { id: 'f0', name: 'Frame 0', index: 0, durationMs: null },
          { id: 'f1', name: 'Frame 1', index: 1, durationMs: null },
          { id: 'f2', name: 'Frame 2', index: 2, durationMs: null },
        ],
        activeFrameIndex: 0,
        activeFrameId: 'f0',
        frame: {
          width: 32, height: 32, data: new Array(32 * 32 * 4).fill(0),
          layers: [{ id: 'l1', name: 'L1', visible: true, locked: false, opacity: 1 }],
          activeLayerId: 'l1', canUndo: false, canRedo: false,
        },
      }));
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Comma', bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('select_frame', { frameId: 'f0' });
      });
    });

    it('Space toggles playback with multiple frames', async () => {
      seedStores({ frameCount: 3, playing: false });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
      });
      expect(useTimelineStore.getState().playing).toBe(true);
    });

    it('Space does not start playback when transform active', async () => {
      seedStores({ frameCount: 3, playing: false, isTransforming: true });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
      });
      expect(useTimelineStore.getState().playing).toBe(false);
    });

    it('Ctrl+Shift+T repeats last transform command when transforming', async () => {
      seedStores({ isTransforming: true });
      useSelectionStore.setState({ lastTransformCommand: 'flip_selection_horizontal' });
      mock.on('flip_selection_horizontal', () => ({
        sourceX: 0, sourceY: 0, payloadWidth: 10, payloadHeight: 10,
        offsetX: 0, offsetY: 0, payloadData: [],
        frame: {
          width: 32, height: 32, data: new Array(32 * 32 * 4).fill(0),
          layers: [{ id: 'l1', name: 'L1', visible: true, locked: false, opacity: 1 }],
          activeLayerId: 'l1', canUndo: false, canRedo: false,
        },
      }));
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('flip_selection_horizontal');
      });
    });

    it('Ctrl+Shift+T does nothing when not transforming', async () => {
      seedStores({ isTransforming: false });
      useSelectionStore.setState({ lastTransformCommand: 'flip_selection_horizontal' });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      await new Promise((r) => setTimeout(r, 50));
      expect(mock.fn).not.toHaveBeenCalledWith('flip_selection_horizontal');
    });

    it('[ darkens primary color by 15', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 100, g: 100, b: 100, a: 255 } });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', bubbles: true }));
      });
      const pc = useToolStore.getState().primaryColor;
      expect(pc.r).toBe(85);
      expect(pc.g).toBe(85);
      expect(pc.b).toBe(85);
    });

    it('] lightens primary color by 15', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 100, g: 100, b: 100, a: 255 } });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketRight', bubbles: true }));
      });
      const pc = useToolStore.getState().primaryColor;
      expect(pc.r).toBe(115);
      expect(pc.g).toBe(115);
      expect(pc.b).toBe(115);
    });

    it('[ clamps at 0 — does not go negative', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 5, g: 5, b: 5, a: 255 } });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', bubbles: true }));
      });
      const pc = useToolStore.getState().primaryColor;
      expect(pc.r).toBe(0);
    });

    it('] clamps at 255 — does not exceed max', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 250, g: 250, b: 250, a: 255 } });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketRight', bubbles: true }));
      });
      const pc = useToolStore.getState().primaryColor;
      expect(pc.r).toBe(255);
    });

    it('Shift+[ uses larger step (30)', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 100, g: 100, b: 100, a: 255 } });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', shiftKey: true, bubbles: true }));
      });
      const pc = useToolStore.getState().primaryColor;
      expect(pc.r).toBe(70);
    });

    it('[ does not change alpha', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 100, g: 100, b: 100, a: 200 } });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', bubbles: true }));
      });
      expect(useToolStore.getState().primaryColor.a).toBe(200);
    });

    it('[ pushes new color to recentColors', async () => {
      seedStores();
      useToolStore.setState({ primaryColor: { r: 100, g: 100, b: 100, a: 255 }, recentColors: [] });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', bubbles: true }));
      });
      expect(useToolStore.getState().recentColors).toHaveLength(1);
    });

    it('Ctrl+Shift+T does nothing when no lastTransformCommand', async () => {
      seedStores({ isTransforming: true });
      useSelectionStore.setState({ lastTransformCommand: null });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      await new Promise((r) => setTimeout(r, 50));
      // No transform command should have been invoked
      const transformCalls = mock.fn.mock.calls.filter((c: unknown[]) =>
        typeof c[0] === 'string' && c[0].startsWith('flip_') || (typeof c[0] === 'string' && c[0].startsWith('rotate_'))
      );
      expect(transformCalls.length).toBe(0);
    });

    it('Ctrl+Shift+D invokes duplicate_layer', async () => {
      seedStores();
      mock.on('duplicate_layer', () => ({
        width: 32, height: 32, data: new Array(32 * 32 * 4).fill(0),
        layers: [
          { id: 'l1', name: 'Layer 1', visible: true, locked: false, opacity: 1 },
          { id: 'l2', name: 'Layer 1 Copy', visible: true, locked: false, opacity: 1 },
        ],
        activeLayerId: 'l2', canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0,
      }));
      mock.on('mark_dirty', () => null);
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('duplicate_layer');
      });
    });

    it('Ctrl+Shift+S captures a snapshot', async () => {
      seedStores();
      useSnapshotStore.setState({ snapshots: [] });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', ctrlKey: true, shiftKey: true, bubbles: true }));
      });
      expect(useSnapshotStore.getState().snapshots).toHaveLength(1);
      expect(useSnapshotStore.getState().snapshots[0].name).toBe('Snapshot 1');
    });

    it('Backquote toggles compare to most recent snapshot', async () => {
      seedStores();
      useSnapshotStore.setState({ snapshots: [] });
      useCanvasViewStore.setState({ compareSnapshotId: null });
      useSnapshotStore.getState().createSnapshot('Snap1', 32, 32, new Array(32 * 32 * 4).fill(128));
      const snapId = useSnapshotStore.getState().snapshots[0].id;
      render(<Canvas />);
      // Toggle on
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote', bubbles: true }));
      });
      expect(useCanvasViewStore.getState().compareSnapshotId).toBe(snapId);
      // Toggle off
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote', bubbles: true }));
      });
      expect(useCanvasViewStore.getState().compareSnapshotId).toBeNull();
    });

    it('Backquote does nothing with no snapshots', async () => {
      seedStores();
      useSnapshotStore.setState({ snapshots: [] });
      useCanvasViewStore.setState({ compareSnapshotId: null });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote', bubbles: true }));
      });
      expect(useCanvasViewStore.getState().compareSnapshotId).toBeNull();
    });
  });

  describe('focus guard', () => {
    it('blocks canvas shortcuts when an input is focused', async () => {
      seedStores();
      render(<Canvas />);
      // Create and focus an input element to simulate typing
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();
      const before = useTimelineStore.getState().onionSkinEnabled;
      await act(async () => {
        // Dispatch O (onion skin toggle) from the focused input
        input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', bubbles: true }));
      });
      // O should NOT have toggled onion skin
      expect(useTimelineStore.getState().onionSkinEnabled).toBe(before);
      document.body.removeChild(input);
    });

    it('blocks canvas shortcuts when a textarea is focused', async () => {
      seedStores();
      render(<Canvas />);
      const textarea = document.createElement('textarea');
      document.body.appendChild(textarea);
      textarea.focus();
      await act(async () => {
        textarea.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', bubbles: true }));
      });
      // N should NOT have switched to sketch-brush
      expect(useToolStore.getState().activeTool).toBe('pencil');
      document.body.removeChild(textarea);
    });

    it('allows Ctrl+Z undo even when input is focused', async () => {
      seedStores();
      render(<Canvas />);
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('undo');
      });
      document.body.removeChild(input);
    });

    it('shortcuts fire normally when no input is focused', async () => {
      seedStores();
      const before = useTimelineStore.getState().onionSkinEnabled;
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', bubbles: true }));
      });
      expect(useTimelineStore.getState().onionSkinEnabled).toBe(!before);
    });
  });

  describe('manifest-driven tool shortcuts', () => {
    // Generate a test for every live, unmodified tool shortcut in the manifest
    const toolBindings = SHORTCUT_MANIFEST.filter(
      (b) => b.status === 'live' && b.toolId !== undefined && b.scope === 'canvas' &&
        !b.modifiers.ctrl && !b.modifiers.alt
    );

    for (const binding of toolBindings) {
      it(`${binding.label} activates ${binding.toolId}`, async () => {
        seedStores({ activeTool: 'pencil' });
        render(<Canvas />);
        await act(async () => {
          window.dispatchEvent(new KeyboardEvent('keydown', {
            code: binding.code,
            shiftKey: binding.modifiers.shift ?? false,
            bubbles: true,
          }));
        });
        expect(useToolStore.getState().activeTool).toBe(binding.toolId);
      });
    }

    it('X swaps colors', async () => {
      seedStores();
      useToolStore.setState({
        primaryColor: { r: 255, g: 0, b: 0, a: 255 },
        secondaryColor: { r: 0, g: 0, b: 255, a: 255 },
      });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', bubbles: true }));
      });
      expect(useToolStore.getState().primaryColor).toEqual({ r: 0, g: 0, b: 255, a: 255 });
      expect(useToolStore.getState().secondaryColor).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    });

    it('tool shortcuts do not fire during active transform', async () => {
      seedStores({ activeTool: 'pencil', isTransforming: true });
      render(<Canvas />);
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB', bubbles: true }));
      });
      // Should remain pencil, not switch to pencil via B shortcut
      // (transform mode intercepts H/V/R, and tool dispatch is skipped)
      expect(useToolStore.getState().activeTool).toBe('pencil');
    });
  });

  describe('slice regions (P0-C: Rust-authoritative)', () => {
    function invokeCalls(cmd: string) {
      return mock.fn.mock.calls.filter((c: unknown[]) => c[0] === cmd);
    }

    it('calls list_slice_regions on mount', async () => {
      seedStores();
      await act(async () => { render(<Canvas />); });
      expect(invokeCalls('list_slice_regions').length).toBeGreaterThanOrEqual(1);
    });

    it('loads slice regions from Rust and renders them', async () => {
      mock.on('list_slice_regions', () => [
        { id: 'sr1', name: 'slice_1', x: 0, y: 0, width: 8, height: 8 },
      ]);
      seedStores();
      await act(async () => { render(<Canvas />); });
      // The regions are loaded from Rust — verify the command was called
      expect(invokeCalls('list_slice_regions').length).toBeGreaterThanOrEqual(1);
    });

    it('calls list_slice_regions after undo to sync slice state', async () => {
      mock.on('undo', () => ({
        width: 32, height: 32,
        data: new Array(32 * 32 * 4).fill(0),
        layers: [{ id: 'l1', name: 'Layer 1', visible: true, locked: false, opacity: 1 }],
        activeLayerId: 'l1',
        canUndo: false, canRedo: true,
      }));
      mock.on('mark_dirty', () => null);
      seedStores({ canUndo: true });
      await act(async () => { render(<Canvas />); });
      mock.fn.mockClear();
      mock.on('list_slice_regions', () => []);
      mock.on('undo', () => ({
        width: 32, height: 32,
        data: new Array(32 * 32 * 4).fill(0),
        layers: [{ id: 'l1', name: 'Layer 1', visible: true, locked: false, opacity: 1 }],
        activeLayerId: 'l1',
        canUndo: false, canRedo: true,
      }));
      mock.on('mark_dirty', () => null);

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true }));
      });

      expect(invokeCalls('list_slice_regions').length).toBeGreaterThanOrEqual(1);
    });
  });
});
