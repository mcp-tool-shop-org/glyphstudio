import { expect, it } from 'vitest';
import { decodePlayback, PlaybackCache } from './playbackFrame';

function packet(pixels: number[]) {
  const header = new TextEncoder().encode(JSON.stringify({
    activeFrameId: '星', frame: { data: [], width: 1, height: 1 },
  }));
  const bytes = new Uint8Array(4 + header.length + pixels.length);
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  bytes.set(pixels, 4 + header.length);
  return bytes.buffer;
}

it('reads byte lengths, preserves binary pixels and validates cache hits', () => {
  const pixels = [0, 128, 254, 255];
  const result = decodePlayback(packet(pixels));
  expect(result.activeFrameId).toBe('星');
  expect(result.frame.data).toEqual(pixels);
  expect(decodePlayback(packet([]), pixels).frame.data).toBe(pixels);
  expect(() => decodePlayback(packet([]))).toThrow();
  expect(() => decodePlayback(packet(pixels), pixels)).toThrow();
  expect(() => decodePlayback(packet([]).slice(0, 6))).toThrow();
});

it('bounds playback storage and discards prior pixels on an external edit', () => {
  const cache = new PlaybackCache(4);
  const pixels = [255, 0, 0, 255];
  cache.record('a', pixels, 1);
  cache.record('b', pixels.slice(), 2);
  expect(cache.lookup('a', 2)).toBe(pixels);
  expect(cache.lookup('b', 2)).toBeUndefined();
  expect(cache.lookup('a', 3)).toBeUndefined();
  cache.record('b', pixels, 4);
  expect(cache.lookup('b', 4)).toBe(pixels);
});
