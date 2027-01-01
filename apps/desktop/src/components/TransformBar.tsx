/**
 * TransformBar — context-sensitive toolbar for selection transforms.
 *
 * Appears when `isTransforming` is true. Provides nudge, flip and rotate buttons
 * and commit/cancel actions. All transforms call existing Tauri
 * commands — no duplicate logic.
 */

import { useCallback, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useSelectionStore } from '@glyphstudio/state';
import { useCanvasFrameStore } from '../lib/canvasFrameStore';
import type { CanvasFrameData } from '../lib/canvasFrameStore';
import { syncLayersFromFrame } from '../lib/syncLayers';
import { useProjectStore } from '@glyphstudio/state';

interface TransformResult {
  sourceX: number;
  sourceY: number;
  payloadWidth: number;
  payloadHeight: number;
  offsetX: number;
  offsetY: number;
  payloadData: number[];
  frame: CanvasFrameData;
}

const NUDGES = [
  { direction: 'left', symbol: '←', dx: -1, dy: 0 },
  { direction: 'up', symbol: '↑', dx: 0, dy: -1 },
  { direction: 'down', symbol: '↓', dx: 0, dy: 1 },
  { direction: 'right', symbol: '→', dx: 1, dy: 0 },
] as const;

export function TransformBar() {
  const isTransforming = useSelectionStore((s) => s.isTransforming);
  const transformPreview = useSelectionStore((s) => s.transformPreview);
  const setTransform = useSelectionStore((s) => s.setTransform);
  const clearTransform = useSelectionStore((s) => s.clearTransform);
  const setLastTransformCommand = useSelectionStore((s) => s.setLastTransformCommand);
  const setFrame = useCanvasFrameStore((s) => s.setFrame);
  const markDirty = useProjectStore((s) => s.markDirty);
  const [error, setError] = useState('');

  const [applying, setApplying] = useState(false);
  const applyTransform = useCallback(async (command: string, delta?: { dx: number; dy: number }) => {
    if (applying) return;
    const preview = useSelectionStore.getState().transformPreview;
    setApplying(true);
    setError('');
    try {
      const result = delta
        ? await invoke<TransformResult>(command, delta)
        : await invoke<TransformResult>(command);
      // A drag, keyboard action or cancellation may have replaced this preview.
      if (useSelectionStore.getState().transformPreview !== preview) return;
      setTransform({
        sourceX: result.sourceX,
        sourceY: result.sourceY,
        payloadWidth: result.payloadWidth,
        payloadHeight: result.payloadHeight,
        offsetX: result.offsetX,
        offsetY: result.offsetY,
        payloadData: result.payloadData,
      });
      // Repeat-last-transform only supports commands without arguments.
      if (!delta) setLastTransformCommand(command);
    } catch (err) {
      if (useSelectionStore.getState().transformPreview === preview) setError(String(err));
    } finally {
      setApplying(false);
    }
  }, [applying, setTransform, setLastTransformCommand]);

  const handleCommit = useCallback(async () => {
    setError('');
    try {
      const f = await invoke<CanvasFrameData>('commit_selection_transform');
      setFrame(f);
      syncLayersFromFrame(f);
      clearTransform();
      markDirty();
      invoke('mark_dirty').catch(() => {});
    } catch (err) {
      setError(String(err));
    }
  }, [setFrame, clearTransform, markDirty]);

  const handleCancel = useCallback(async () => {
    setError('');
    try {
      const f = await invoke<CanvasFrameData>('cancel_selection_transform');
      setFrame(f);
      syncLayersFromFrame(f);
      clearTransform();
    } catch (err) {
      setError(String(err));
    }
  }, [setFrame, clearTransform]);

  if (!isTransforming) return null;

  return (
    <div className="transform-bar">
      <span className="transform-bar-label">Transform</span>
      {transformPreview && (
        <div className="transform-bar-hud" data-testid="transform-bar-hud">
          <span className="transform-bar-hud-field" data-testid="hud-x">
            x:{transformPreview.sourceX + transformPreview.offsetX}
          </span>
          <span className="transform-bar-hud-field" data-testid="hud-y">
            y:{transformPreview.sourceY + transformPreview.offsetY}
          </span>
          <span className="transform-bar-hud-field" data-testid="hud-size">
            {transformPreview.payloadWidth}×{transformPreview.payloadHeight}
          </span>
        </div>
      )}
      <div className="transform-bar-actions" role="group" aria-label="Move selection">
        {NUDGES.map(({ direction, symbol, dx, dy }) => (
          <button
            key={direction}
            type="button"
            className="transform-bar-btn transform-bar-nudge"
            aria-label={`Move selection ${direction} one pixel`}
            aria-disabled={applying}
            title={`Move ${direction} 1 px`}
            onKeyDown={(event) => {
              // Keep native button activation out of Canvas's global shortcuts.
              if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
            }}
            onClick={() => applyTransform('nudge_selection', { dx, dy })}
          >
            {symbol}
          </button>
        ))}
      </div>
      <div className="transform-bar-actions">
        <button
          className="transform-bar-btn"
          aria-disabled={applying}
          onClick={() => applyTransform('flip_selection_horizontal')}
          title="Flip horizontal (H)"
        >
          Flip H
        </button>
        <button
          className="transform-bar-btn"
          aria-disabled={applying}
          onClick={() => applyTransform('flip_selection_vertical')}
          title="Flip vertical (V)"
        >
          Flip V
        </button>
        <span className="transform-bar-sep" />
        <button
          className="transform-bar-btn"
          aria-disabled={applying}
          onClick={() => applyTransform('rotate_selection_90_cw')}
          title="Rotate 90\u00b0 CW (R)"
        >
          Rot CW
        </button>
        <button
          className="transform-bar-btn"
          aria-disabled={applying}
          onClick={() => applyTransform('rotate_selection_90_ccw')}
          title="Rotate 90\u00b0 CCW (Shift+R)"
        >
          Rot CCW
        </button>
      </div>
      <div className="transform-bar-commit">
        <button
          className="transform-bar-btn transform-bar-commit-btn"
          onClick={handleCommit}
          title="Commit transform (Enter)"
        >
          Commit
        </button>
        <button
          className="transform-bar-btn transform-bar-cancel-btn"
          onClick={handleCancel}
          title="Cancel transform (Esc)"
        >
          Cancel
        </button>
      </div>
      {error && <span role="alert" className="transform-bar-error">{error}</span>}
    </div>
  );
}
