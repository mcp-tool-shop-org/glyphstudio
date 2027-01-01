import { expect, it } from 'vitest';
import { strokeQueue } from './strokeQueue';
import { useCanvasFrameStore as store } from './canvasFrameStore';

it('coalesces moves during a native request and drains before commit', async () => {
  let release!: () => void;
  const first = new Promise<void>(resolve => { release = resolve; });
  const calls: number[][][] = [];
  const queue = strokeQueue(async batch => {
    calls.push(batch);
    if (calls.length === 1) await first;
  });
  queue.enqueue([[1, 2]]);
  queue.enqueue([[2, 3]]);
  queue.enqueue([[3, 4]]);
  expect(calls).toHaveLength(1);
  release();
  await queue.flush();
  expect(calls).toEqual([[[1, 2]], [[2, 3], [3, 4]]]);
});

it('repaints previews without invalidating overlays or accepting a stale reply', () => {
  const frame = {
    width: 2, height: 1, data: Array(8).fill(0), layers: [], activeLayerId: null,
    canUndo: false, canRedo: false, undoDepth: 0, redoDepth: 0,
  };
  const { setFrame, previewStroke } = store.getState();
  setFrame(frame);
  const { version, committedVersion } = store.getState();
  const bytes = new Uint8Array([1, 0, 0, 0, 11, 22, 33, 255]).buffer;
  previewStroke(bytes, committedVersion);
  expect(store.getState().frame?.data).toEqual([0, 0, 0, 0, 11, 22, 33, 255]);
  expect(store.getState().version).toBe(version + 1);
  expect(store.getState().committedVersion).toBe(committedVersion);
  setFrame(frame);
  previewStroke(bytes, committedVersion);
  expect(store.getState().frame).toBe(frame);
  expect(store.getState().committedVersion).toBe(committedVersion + 1);
});
