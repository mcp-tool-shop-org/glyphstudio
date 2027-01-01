import { create } from 'zustand';

interface CanvasFrameData {
  width: number;
  height: number;
  data: number[];
  layers: Array<{
    id: string;
    name: string;
    visible: boolean;
    locked: boolean;
    opacity: number;
  }>;
  activeLayerId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoDepth: number;
  redoDepth: number;
}

interface CanvasFrameStore {
  frame: CanvasFrameData | null;
  /** Monotonically increasing version counter to trigger re-renders */
  version: number;
  committedVersion: number;
  /** Timeline-wide overlays survive playback selection, but not edits or frame replacement. */
  contentVersion: number;
  setPlaybackFrame: (frame: CanvasFrameData) => void;
  previewStroke: (bytes: ArrayBuffer, expectedVersion: number) => void;
  setFrame: (frame: CanvasFrameData) => void;
}

export const useCanvasFrameStore = create<CanvasFrameStore>((set) => ({
  frame: null,
  version: 0,
  committedVersion: 0,
  contentVersion: 0,
  // Still invalidate in-flight stroke previews and redraw even on a playback cache hit.
  setPlaybackFrame: (frame) => set((s) => ({
    frame, version: s.version + 1, committedVersion: s.committedVersion + 1,
  })),
  setFrame: (frame) => set((s) => ({
    frame, version: s.version + 1, committedVersion: s.committedVersion + 1,
    contentVersion: s.contentVersion + 1,
  })),
  previewStroke: (bytes, expectedVersion) => set((s) => {
    if (!s.frame || !bytes.byteLength || s.committedVersion !== expectedVersion) return s;
    if (bytes.byteLength % 8 !== 0) throw new Error('Incomplete stroke preview');
    const view = new DataView(bytes);
    const data = s.frame.data.slice();
    for (let i = 0; i < view.byteLength; i += 8) {
      const offset = view.getUint32(i, true) * 4;
      if (offset + 4 > data.length) throw new Error('Stroke preview outside canvas');
      for (let channel = 0; channel < 4; channel++) data[offset + channel] = view.getUint8(i + 4 + channel);
    }
    return { frame: { ...s.frame, data }, version: s.version + 1 };
  }),
}));

export type { CanvasFrameData };
