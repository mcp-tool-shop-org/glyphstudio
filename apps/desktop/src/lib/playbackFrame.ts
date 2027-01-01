import type { CanvasFrameData } from './canvasFrameStore';

export interface TimelineResult {
  frames: Array<{ id: string; name: string; index: number; durationMs: number | null }>;
  activeFrameIndex: number;
  activeFrameId: string;
  frame: CanvasFrameData;
}

export function decodePlayback(bytes: ArrayBuffer, cached?: number[]): TimelineResult {
  const size = new DataView(bytes).getUint32(0, true);
  if (size > bytes.byteLength - 4) throw new Error('Truncated playback header');
  const json = new TextDecoder().decode(new Uint8Array(bytes, 4, size));
  const timeline: TimelineResult = JSON.parse(json);
  const { width, height } = timeline.frame;
  const pixels = new Uint8Array(bytes, 4 + size);
  if ((cached && pixels.length) || (cached ?? pixels).length !== width * height * 4) {
    throw new Error('Invalid playback pixel count');
  }
  timeline.frame.data = cached ?? Array.from(pixels);
  return timeline;
}

/** Only reuse pixels during uninterrupted playback. Any external frame update
 * invalidates the entire cache, as do pausing and timeline length changes. */
export class PlaybackCache {
  private version = -1;
  private entries = new Map<string, number[]>();
  private samples = 0;

  constructor(private readonly limit = 4 * 1024 * 1024) {}

  lookup(id: string, version: number) {
    if (version !== this.version) {
      this.entries.clear();
      this.samples = 0;
    }
    return this.entries.get(id);
  }

  record(id: string, pixels: number[], version: number) {
    this.version = version;
    if (this.entries.has(id) || pixels.length + this.samples > this.limit) return;
    this.entries.set(id, pixels);
    this.samples += pixels.length;
  }
}
