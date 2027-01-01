import { beforeEach, expect, it } from 'vitest';
import { createBlankPixelBuffer } from '@glyphstudio/domain';
import { useSpriteEditorStore as store } from './spriteEditorStore';
import { samplePixel, setPixel } from './spriteRaster';

const read = store.getState;

beforeEach(() => {
  read().closeDocument();
  read().newDocument('isolation', 4, 4);
  const buf = createBlankPixelBuffer(4, 4);
  setPixel(buf, 0, 0, [0, 0, 0, 255]);
  read().commitPixels(buf);
  read().switchToVariant(read().createVariant('night')!);
});

it('edits, plays, exports and reopens only the selected sequence', async () => {
  const base = read().document!.frames;
  const layer = read().activeLayerId!;
  read().renameLayer(layer, 'glow');
  read().duplicateFrame();
  read().setFrameDuration(read().getActiveFrames()[1].id, 310);
  read().setActiveFrame(0);
  expect(read().activeLayerId).toBe(layer);
  read().addLayer();
  read().removeLayer(read().activeLayerId!);
  read().play();
  expect(read().isPlaying).toBe(true);
  read().advancePreview();
  read().stop();
  expect(read().activeLayerId).toBe(read().getActiveFrames()[1].layers[0].id);
  read().stepPreviewBackward();
  expect(read().activeLayerId).toBe(layer);
  const result = read().exportSheetWithMeta();
  if (typeof result === 'string') throw new Error(result);
  expect(result.meta.frameCount).toBe(2);
  expect(result.meta.frames[1].durationMs).toBe(310);
  expect(result.sheet.width).toBe(8);
  expect(read().document!.frames).toBe(base);
  let saved = '';
  await read().saveDocument('test', async (_, json) => { saved = json; });
  read().closeDocument();
  expect(read().loadDocument(saved, 'test')).toBeNull();
  expect(read().activeLayerId).toBe(layer);
  expect(read().getActiveFrames()[0].layers[0].name).toBe('glow');
  read().removeFrame(read().getActiveFrames()[1].id);
  read().switchToVariant(null);
  expect(read().getActiveFrames()).toEqual(base);
});

it('remaps and imports without discarding base or sibling pixels', () => {
  const sibling = read().createVariant('dawn')!;
  const original = read().activeLayerId!;
  const id = read().createPaletteSet('tint')!;
  const doc = read().document!;
  const paletteSets = doc.paletteSets!.map(p => ({
    ...p, colors: p.colors.map((c, i) =>
      i === 1 ? { ...c, rgba: [255, 0, 0, 255] as [number, number, number, number] } : c),
  }));
  store.setState({ document: { ...doc, paletteSets } });
  read().applyPaletteSetToAll(id);
  expect(samplePixel(read().exportCurrentFrame()!, 0, 0)).toEqual([255, 0, 0, 255]);
  const pixels = new Uint8ClampedArray(64).fill(255);
  expect(read().importSpriteSheet(pixels, 4, 4)).toBeNull();
  expect(read().pixelBuffers[original]).toBeUndefined();
  expect(samplePixel(read().exportCurrentFrame()!, 0, 0)).toEqual([255, 255, 255, 255]);
  for (const target of [null, sibling]) {
    read().switchToVariant(target);
    expect(samplePixel(read().exportCurrentFrame()!, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(read().importSpriteSheet(pixels, 4, 4)).toBeNull();
  }
});
