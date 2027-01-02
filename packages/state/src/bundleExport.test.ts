import { describe, it, expect } from 'vitest';
import { createSpriteDocument, createBlankPixelBuffer } from '@glyphstudio/domain';
import type { SpriteDocument, SpritePixelBuffer, DocumentVariant, PaletteSet } from '@glyphstudio/domain';
import { setPixel, samplePixel } from './spriteRaster';
import { generateBundlePlan, executeBundleExport } from './bundleExport';
import type { BundleScope, BundlePlan, BundleExportEntry, BundleSheetExportEntry, BundleGifExportEntry } from './bundleExport';

function makeDoc(): { doc: SpriteDocument; pixelBuffers: Record<string, SpritePixelBuffer> } {
  const doc = createSpriteDocument('hero', 4, 4);
  const layerId = doc.frames[0].layers[0].id;
  const buf = createBlankPixelBuffer(4, 4);
  setPixel(buf, 0, 0, [0, 0, 0, 255]); // Black
  return { doc, pixelBuffers: { [layerId]: buf } };
}

function addVariant(doc: SpriteDocument, pixelBuffers: Record<string, SpritePixelBuffer>, name: string, color: [number, number, number, number]): string {
  const varLayerId = `vl-${name}`;
  const varBuf = createBlankPixelBuffer(4, 4);
  setPixel(varBuf, 0, 0, color);
  pixelBuffers[varLayerId] = varBuf;

  const variant: DocumentVariant = {
    id: `var-${name}`,
    name,
    frames: [{
      id: `vf-${name}`,
      index: 0,
      durationMs: 100,
      layers: [{ id: varLayerId, name: 'Layer 1', visible: true, index: 0 }],
    }],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
  doc.variants = [...(doc.variants ?? []), variant];
  return variant.id;
}

function addPaletteSet(doc: SpriteDocument, name: string, blackTo: [number, number, number, number]): string {
  const ps: PaletteSet = {
    id: `ps-${name}`,
    name,
    colors: doc.palette.colors.map((c, i) =>
      i === 1 ? { ...c, rgba: blackTo } : { ...c },
    ),
  };
  doc.paletteSets = [...(doc.paletteSets ?? []), ps];
  return ps.id;
}

describe('bundleExport', () => {
  // ── generateBundlePlan ──

  describe('generateBundlePlan', () => {
    it('single base, no palettes → 1 entry, no suffixes', () => {
      const { doc } = makeDoc();
      const plan = generateBundlePlan(doc, { documentVariants: [null], paletteSets: [], format: 'sheet' });
      expect(plan.totalFiles).toBe(1);
      expect(plan.entries[0].filename).toBe('hero');
      expect(plan.entries[0].documentVariantId).toBeNull();
      expect(plan.entries[0].paletteSetId).toBeNull();
    });

    it('multiple doc variants, no palettes → doc variant suffixes', () => {
      const { doc, pixelBuffers } = makeDoc();
      addVariant(doc, pixelBuffers, 'Walk Left', [255, 0, 0, 255]);
      const plan = generateBundlePlan(doc, {
        documentVariants: [null, 'var-Walk Left'],
        paletteSets: [],
        format: 'sheet',
      });
      expect(plan.totalFiles).toBe(2);
      expect(plan.entries[0].filename).toBe('hero-base');
      expect(plan.entries[1].filename).toBe('hero-walk-left');
    });

    it('single doc variant + palette sets → palette suffixes', () => {
      const { doc } = makeDoc();
      addPaletteSet(doc, 'Warm', [255, 128, 0, 255]);
      const plan = generateBundlePlan(doc, {
        documentVariants: [null],
        paletteSets: ['ps-Warm'],
        format: 'sheet',
      });
      expect(plan.totalFiles).toBe(2); // base palette + Warm
      expect(plan.entries[0].filename).toBe('hero-base');
      expect(plan.entries[1].filename).toBe('hero-warm');
    });

    it('both axes → cross product with both suffixes', () => {
      const { doc, pixelBuffers } = makeDoc();
      addVariant(doc, pixelBuffers, 'Left', [255, 0, 0, 255]);
      addPaletteSet(doc, 'Cool', [0, 0, 255, 255]);
      const plan = generateBundlePlan(doc, {
        documentVariants: [null, 'var-Left'],
        paletteSets: ['ps-Cool'],
        format: 'sheet',
      });
      // 2 doc variants × 2 palettes (base + Cool) = 4
      expect(plan.totalFiles).toBe(4);
      expect(plan.entries.map((e) => e.filename)).toEqual([
        'hero-base-base',
        'hero-base-cool',
        'hero-left-base',
        'hero-left-cool',
      ]);
    });

    it('empty documentVariants defaults to base', () => {
      const { doc } = makeDoc();
      const plan = generateBundlePlan(doc, { documentVariants: [], paletteSets: [], format: 'sheet' });
      expect(plan.totalFiles).toBe(1);
      expect(plan.entries[0].documentVariantId).toBeNull();
    });

    it('preserves format in entries', () => {
      const { doc } = makeDoc();
      const plan = generateBundlePlan(doc, { documentVariants: [null], paletteSets: [], format: 'gif' });
      expect(plan.entries[0].format).toBe('gif');
    });

    it('disambiguates colliding sanitized variant names', () => {
      const { doc, pixelBuffers } = makeDoc();
      const v1 = addVariant(doc, pixelBuffers, 'Walk Left', [255, 0, 0, 255]);
      const v2 = addVariant(doc, pixelBuffers, 'Walk-Left', [0, 255, 0, 255]);
      const v3 = addVariant(doc, pixelBuffers, 'Walk?Left', [0, 0, 255, 255]);
      // Ensure third variant collides with 'walk-left' by using whitespace/punctuation
      doc.variants![2].name = '  Walk  Left  ';
      const plan = generateBundlePlan(doc, {
        documentVariants: [v1, v2, v3],
        paletteSets: [],
        format: 'sheet',
      });
      expect(plan.entries.map((e) => e.filename)).toEqual([
        'hero-walk-left',
        'hero-walk-left-2',
        'hero-walk-left-3',
      ]);
    });

    it('disambiguates colliding sanitized palette names and variant named Base', () => {
      const { doc, pixelBuffers } = makeDoc();
      const baseNamedVar = addVariant(doc, pixelBuffers, 'Base', [255, 0, 0, 255]);
      const p1 = addPaletteSet(doc, 'Warm?', [255, 128, 0, 255]);
      const p2 = addPaletteSet(doc, 'Warm*', [255, 64, 0, 255]);
      const plan = generateBundlePlan(doc, {
        documentVariants: [null, baseNamedVar],
        paletteSets: [p1, p2],
        format: 'sheet',
      });
      const names = plan.entries.map((e) => e.filename);
      expect(new Set(names).size).toBe(names.length);
      expect(names).toEqual([
        'hero-base-base',
        'hero-base-warm',
        'hero-base-warm-2',
        'hero-base-base-2',
        'hero-base-warm-3',
        'hero-base-warm-4',
      ]);
    });

    it('falls back cleanly when sanitized names are empty', () => {
      const { doc, pixelBuffers } = makeDoc();
      doc.name = '???';
      const v1 = addVariant(doc, pixelBuffers, '***', [255, 0, 0, 255]);
      const p1 = addPaletteSet(doc, '///', [255, 128, 0, 255]);
      const plan = generateBundlePlan(doc, {
        documentVariants: [null, v1],
        paletteSets: [p1],
        format: 'sheet',
      });
      expect(plan.entries.map((e) => e.filename)).toEqual([
        'sprite-base-base',
        'sprite-base-palette',
        'sprite-variant-base',
        'sprite-variant-palette',
      ]);
    });
  });

  // ── executeBundleExport ──

  describe('executeBundleExport', () => {
    it('exports base sequence with base palette', () => {
      const { doc, pixelBuffers } = makeDoc();
      const plan = generateBundlePlan(doc, { documentVariants: [null], paletteSets: [], format: 'sheet' });
      const result = executeBundleExport(doc, pixelBuffers, plan);

      expect(Array.isArray(result)).toBe(true);
      const entries = result as BundleSheetExportEntry[];
      expect(entries).toHaveLength(1);
      expect(entries[0].format).toBe('sheet');
      expect(entries[0].filename).toBe('hero');
      expect(samplePixel(entries[0].sheet, 0, 0)).toEqual([0, 0, 0, 255]);
    });

    it('exports animated GIF bytes when format is gif', () => {
      const { doc, pixelBuffers } = makeDoc();
      addPaletteSet(doc, 'Red', [255, 0, 0, 255]);
      const plan = generateBundlePlan(doc, {
        documentVariants: [null],
        paletteSets: ['ps-Red'],
        format: 'gif',
      });
      const result = executeBundleExport(doc, pixelBuffers, plan);

      expect(Array.isArray(result)).toBe(true);
      const entries = result as BundleGifExportEntry[];
      expect(entries).toHaveLength(2);
      for (const entry of entries) {
        expect(entry.format).toBe('gif');
        expect(entry.gif).toBeInstanceOf(Uint8Array);
        expect(entry.gif.length).toBeGreaterThan(6);
        // GIF89a header bytes: 'G', 'I', 'F', '8', '9', 'a'
        expect(String.fromCharCode(...entry.gif.slice(0, 6))).toBe('GIF89a');
        expect('sheet' in entry).toBe(false);
      }
      expect(entries.map((e) => e.filename)).toEqual(['hero-base', 'hero-red']);
    });

    it('exports variant with remapped palette', () => {
      const { doc, pixelBuffers } = makeDoc();
      addVariant(doc, pixelBuffers, 'Left', [0, 0, 0, 255]); // Black pixel
      addPaletteSet(doc, 'Red', [255, 0, 0, 255]); // Black → Red

      const plan = generateBundlePlan(doc, {
        documentVariants: ['var-Left'],
        paletteSets: ['ps-Red'],
        format: 'sheet',
      });
      const result = executeBundleExport(doc, pixelBuffers, plan);

      expect(Array.isArray(result)).toBe(true);
      const entries = result as BundleSheetExportEntry[];
      // 1 variant × 2 palettes (base + Red) = 2
      expect(entries).toHaveLength(2);

      // Base palette: black stays black
      expect(samplePixel(entries[0].sheet, 0, 0)).toEqual([0, 0, 0, 255]);
      // Red palette: black → red
      expect(samplePixel(entries[1].sheet, 0, 0)).toEqual([255, 0, 0, 255]);
    });

    it('returns error for unknown variant', () => {
      const { doc, pixelBuffers } = makeDoc();
      const plan: BundlePlan = {
        entries: [{
          filename: 'test',
          documentVariantId: 'bogus',
          documentVariantName: 'Bogus',
          paletteSetId: null,
          paletteSetName: 'base',
          format: 'sheet',
        }],
        totalFiles: 1,
      };
      const result = executeBundleExport(doc, pixelBuffers, plan);
      expect('error' in result).toBe(true);
    });

    it('returns error for unknown palette set', () => {
      const { doc, pixelBuffers } = makeDoc();
      const plan: BundlePlan = {
        entries: [{
          filename: 'test',
          documentVariantId: null,
          documentVariantName: 'base',
          paletteSetId: 'bogus',
          paletteSetName: 'Bogus',
          format: 'sheet',
        }],
        totalFiles: 1,
      };
      const result = executeBundleExport(doc, pixelBuffers, plan);
      expect('error' in result).toBe(true);
    });

    it('cross-product export produces correct file count', () => {
      const { doc, pixelBuffers } = makeDoc();
      addVariant(doc, pixelBuffers, 'Left', [0, 0, 0, 255]);
      addVariant(doc, pixelBuffers, 'Right', [0, 0, 0, 255]);
      addPaletteSet(doc, 'Warm', [255, 128, 0, 255]);
      addPaletteSet(doc, 'Cool', [0, 128, 255, 255]);

      const plan = generateBundlePlan(doc, {
        documentVariants: [null, 'var-Left', 'var-Right'],
        paletteSets: ['ps-Warm', 'ps-Cool'],
        format: 'sheet',
      });
      // 3 doc variants × 3 palettes (base + Warm + Cool) = 9
      expect(plan.totalFiles).toBe(9);

      const result = executeBundleExport(doc, pixelBuffers, plan);
      expect(Array.isArray(result)).toBe(true);
      expect((result as BundleExportEntry[]).length).toBe(9);
    });

    it('metadata name matches filename', () => {
      const { doc, pixelBuffers } = makeDoc();
      const plan = generateBundlePlan(doc, { documentVariants: [null], paletteSets: [], format: 'sheet' });
      const result = executeBundleExport(doc, pixelBuffers, plan);

      expect(Array.isArray(result)).toBe(true);
      const entries = result as BundleSheetExportEntry[];
      expect(entries[0].meta.name).toBe('hero');
    });
  });
});
