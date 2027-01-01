import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCanvasPointerHandlers } from './useCanvasPointerHandlers';
import { useCanvasViewStore, useSelectionStore, useToolStore } from '@glyphstudio/state';
import { invoke } from '@tauri-apps/api/core';
import { useCanvasFrameStore } from './canvasFrameStore';

// Tauri invoke is mocked globally in setup
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn().mockResolvedValue({ width: 16, height: 16, data: [], canUndo: false, canRedo: false }),
}));

function makeCanvasRef() {
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
  canvas.setPointerCapture = vi.fn();
  return { current: canvas } as React.RefObject<HTMLCanvasElement>;
}

function makeRenderRef() {
  const fn = vi.fn();
  return { current: fn } as React.RefObject<() => void>;
}

describe('useCanvasPointerHandlers', () => {
  beforeEach(() => {
    useSelectionStore.setState({
      hasSelection: false,
      selectionBounds: null,
      isTransforming: false,
      transformPreview: null,
      selectionMode: 'replace',
      isFloating: false,
    });
  });

  it.each([true, false])('only drags while held when release before native reply is %s', async (quickTap) => {
    const canvasRef = makeCanvasRef();
    const renderRef = makeRenderRef();
    const frame = {
      width: 16, height: 16, data: [], layers: [], activeLayerId: null,
      canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0,
    };
    useCanvasFrameStore.setState({ frame });
    useCanvasViewStore.setState({ zoom: 1, panX: 0, panY: 0 });
    useToolStore.setState({ activeTool: 'move' });
    useSelectionStore.getState().setSelection({ x: 6, y: 6, width: 4, height: 4 });
    const { result } = renderHook(() => useCanvasPointerHandlers({ canvasRef, renderRef }));
    const event = (clientX: number) => ({
      button: 0, pointerId: 7, clientX, clientY: 100,
    } as React.PointerEvent);
    const mocked = vi.mocked(invoke);
    mocked.mockClear();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    mocked.mockImplementationOnce(async () => {
      await pending;
      return { sourceX: 6, sourceY: 6, payloadWidth: 4, payloadHeight: 4,
        offsetX: 0, offsetY: 0, payloadData: [], frame };
    });

    await act(async () => {
      const start = result.current.handlePointerDown(event(100));
      expect(canvasRef.current.setPointerCapture).toHaveBeenCalledWith(7);
      if (quickTap) await result.current.handlePointerUp();
      finish();
      await start;
    });
    expect(useSelectionStore.getState().isTransforming).toBe(true);
    act(() => { result.current.handlePointerMove(event(103)); });
    if (quickTap) {
      expect(mocked).not.toHaveBeenCalledWith('set_selection_offset', expect.anything());
      expect(useSelectionStore.getState().transformPreview?.offsetX).toBe(0);
    } else {
      expect(mocked).toHaveBeenCalledWith('set_selection_offset', { offsetX: 3, offsetY: 0 });
      expect(useSelectionStore.getState().transformPreview?.offsetX).toBe(3);
      await act(async () => { await result.current.handlePointerUp(); });
    }
  });

  it('mounts and returns expected shape', () => {
    const { result } = renderHook(() =>
      useCanvasPointerHandlers({ canvasRef: makeCanvasRef(), renderRef: makeRenderRef() }),
    );
    expect(typeof result.current.handlePointerDown).toBe('function');
    expect(typeof result.current.handlePointerMove).toBe('function');
    expect(typeof result.current.handlePointerUp).toBe('function');
    expect(result.current.dragSelection).toBeNull();
    expect(Array.isArray(result.current.sliceRegions)).toBe(true);
    expect(result.current.hoveredPixel).toBeNull();
    expect(typeof result.current.clearHoveredPixel).toBe('function');
    expect(typeof result.current.loadSliceRegions).toBe('function');
  });

  it('clearHoveredPixel sets hoveredPixel to null', async () => {
    const { result } = renderHook(() =>
      useCanvasPointerHandlers({ canvasRef: makeCanvasRef(), renderRef: makeRenderRef() }),
    );
    // hoveredPixel starts null; clearHoveredPixel should not throw
    act(() => { result.current.clearHoveredPixel(); });
    expect(result.current.hoveredPixel).toBeNull();
  });

  it('exposes drag refs used by the render callback', () => {
    const { result } = renderHook(() =>
      useCanvasPointerHandlers({ canvasRef: makeCanvasRef(), renderRef: makeRenderRef() }),
    );
    expect(result.current.isShapeDraggingRef).toBeDefined();
    expect(result.current.shapeStartRef).toBeDefined();
    expect(result.current.shapeEndRef).toBeDefined();
    expect(result.current.isLassoDraggingRef).toBeDefined();
    expect(result.current.lassoPointsRef).toBeDefined();
    expect(result.current.isSliceDraggingRef).toBeDefined();
    expect(result.current.sliceStartRef).toBeDefined();
    expect(result.current.sliceEndRef).toBeDefined();
    expect(result.current.measureStartRef).toBeDefined();
    expect(result.current.measureEndRef).toBeDefined();
  });

  it('exposes isPanningRef and isDrawingRef for keyboard handler', () => {
    const { result } = renderHook(() =>
      useCanvasPointerHandlers({ canvasRef: makeCanvasRef(), renderRef: makeRenderRef() }),
    );
    expect(result.current.isPanningRef).toBeDefined();
    expect(result.current.isDrawingRef).toBeDefined();
    expect(result.current.isPanningRef.current).toBe(false);
    expect(result.current.isDrawingRef.current).toBe(false);
  });
});
