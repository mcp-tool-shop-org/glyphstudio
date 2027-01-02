import { useCallback, useMemo, useState } from 'react';
import { useSpriteEditorStore, generateBundlePlan, executeBundleExport } from '@glyphstudio/state';
import type { BundleScope, BundlePlan, BundleExportEntry } from '@glyphstudio/state';

type BundleFormat = 'sheet' | 'gif';

interface BundlePanelProps {
  onExport?: (entries: BundleExportEntry[]) => void;
}

function triggerDownload(blob: Blob, filename: string) {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  if (typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

function downloadBundleEntries(entries: BundleExportEntry[]) {
  for (const entry of entries) {
    if (entry.format === 'gif') {
      const bytes = new Uint8Array(entry.gif);
      triggerDownload(new Blob([bytes], { type: 'image/gif' }), `${entry.filename}.gif`);
    } else {
      triggerDownload(
        new Blob([JSON.stringify(entry.meta, null, 2)], { type: 'application/json' }),
        `${entry.filename}.json`,
      );
      if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = entry.sheet.width;
        canvas.height = entry.sheet.height;
        const ctx = canvas.getContext('2d');
        if (ctx && typeof ImageData !== 'undefined') {
          const imageData = new ImageData(
            new Uint8ClampedArray(entry.sheet.data),
            entry.sheet.width,
            entry.sheet.height,
          );
          ctx.putImageData(imageData, 0, 0);
          canvas.toBlob?.((blob) => {
            if (blob) triggerDownload(blob, `${entry.filename}.png`);
          }, 'image/png');
        }
      }
    }
  }
}

export function BundlePanel({ onExport }: BundlePanelProps = {}) {
  const doc = useSpriteEditorStore((s) => s.document);
  const pixelBuffers = useSpriteEditorStore((s) => s.pixelBuffers);

  const [selectedDocVariants, setSelectedDocVariants] = useState<Set<string | null>>(new Set([null]));
  const [selectedPaletteSets, setSelectedPaletteSets] = useState<Set<string>>(new Set());
  const [format, setFormat] = useState<BundleFormat>('sheet');
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const variants = doc?.variants ?? [];
  const paletteSets = doc?.paletteSets ?? [];

  const scope: BundleScope = useMemo(() => ({
    documentVariants: Array.from(selectedDocVariants),
    paletteSets: Array.from(selectedPaletteSets),
    format,
  }), [selectedDocVariants, selectedPaletteSets, format]);

  const plan: BundlePlan | null = useMemo(() => {
    if (!doc) return null;
    if (selectedDocVariants.size === 0) return null;
    return generateBundlePlan(doc, scope);
  }, [doc, scope, selectedDocVariants.size]);

  const toggleDocVariant = useCallback((id: string | null) => {
    setSelectedDocVariants((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const togglePaletteSet = useCallback((id: string) => {
    setSelectedPaletteSets((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const selectAllDocVariants = useCallback(() => {
    const all = new Set<string | null>([null, ...variants.map((v) => v.id)]);
    setSelectedDocVariants(all);
  }, [variants]);

  const selectAllPaletteSets = useCallback(() => {
    setSelectedPaletteSets(new Set(paletteSets.map((ps) => ps.id)));
  }, [paletteSets]);

  const handleExport = useCallback(() => {
    if (!doc || !plan || plan.totalFiles === 0) return;
    const result = executeBundleExport(doc, pixelBuffers, plan);
    if ('error' in result) {
      setExportError(result.error);
      setExportStatus(null);
      return;
    }
    setExportError(null);
    if (onExport) {
      onExport(result);
    } else {
      downloadBundleEntries(result);
    }
    setExportStatus(
      `Exported ${result.length} ${format === 'gif' ? 'GIF' : 'sheet'} file${result.length !== 1 ? 's' : ''}`,
    );
  }, [doc, pixelBuffers, plan, onExport, format]);

  if (!doc) {
    return (
      <div className="bundle-panel">
        <div className="bundle-empty">No document open</div>
      </div>
    );
  }

  return (
    <div className="bundle-panel" data-testid="bundle-panel">
      {/* Document variants */}
      <div className="bundle-section">
        <div className="bundle-section-header">
          <span className="bundle-section-title">Sequences</span>
          {variants.length > 0 && (
            <button
              className="bundle-select-all-btn"
              onClick={selectAllDocVariants}
              data-testid="bundle-select-all-doc"
            >
              All
            </button>
          )}
        </div>
        <label className="bundle-checkbox" data-testid="bundle-doc-base">
          <input
            type="checkbox"
            checked={selectedDocVariants.has(null)}
            onChange={() => toggleDocVariant(null)}
          />
          Base
        </label>
        {variants.map((v) => (
          <label key={v.id} className="bundle-checkbox" data-testid={`bundle-doc-${v.id}`}>
            <input
              type="checkbox"
              checked={selectedDocVariants.has(v.id)}
              onChange={() => toggleDocVariant(v.id)}
            />
            {v.name}
          </label>
        ))}
      </div>

      {/* Palette sets */}
      {paletteSets.length > 0 && (
        <div className="bundle-section">
          <div className="bundle-section-header">
            <span className="bundle-section-title">Palettes</span>
            <button
              className="bundle-select-all-btn"
              onClick={selectAllPaletteSets}
              data-testid="bundle-select-all-pal"
            >
              All
            </button>
          </div>
          {paletteSets.map((ps) => (
            <label key={ps.id} className="bundle-checkbox" data-testid={`bundle-pal-${ps.id}`}>
              <input
                type="checkbox"
                checked={selectedPaletteSets.has(ps.id)}
                onChange={() => togglePaletteSet(ps.id)}
              />
              {ps.name}
            </label>
          ))}
        </div>
      )}

      {/* Format */}
      <div className="bundle-section">
        <span className="bundle-section-title">Format</span>
        <div className="bundle-format-row">
          <label className="bundle-radio">
            <input
              type="radio"
              name="bundle-format"
              value="sheet"
              checked={format === 'sheet'}
              onChange={() => setFormat('sheet')}
            />
            Sheet
          </label>
          <label className="bundle-radio">
            <input
              type="radio"
              name="bundle-format"
              value="gif"
              checked={format === 'gif'}
              onChange={() => setFormat('gif')}
            />
            GIF
          </label>
        </div>
      </div>

      {/* Plan preview */}
      {plan && plan.totalFiles > 0 && (
        <div className="bundle-plan" data-testid="bundle-plan">
          <div className="bundle-plan-header">
            <span className="bundle-plan-title">Output Plan</span>
            <span className="bundle-plan-count" data-testid="bundle-plan-count">
              {plan.totalFiles} file{plan.totalFiles !== 1 ? 's' : ''}
            </span>
          </div>
          <div className="bundle-plan-list">
            {plan.entries.map((entry, i) => (
              <div key={i} className="bundle-plan-entry" data-testid={`bundle-plan-entry-${i}`}>
                <span className="bundle-plan-filename">{entry.filename}</span>
                <span className="bundle-plan-meta">
                  {entry.documentVariantName}
                  {entry.paletteSetId !== null ? ` + ${entry.paletteSetName}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Export button */}
      <div className="bundle-actions">
        <button
          className="bundle-export-btn"
          disabled={!plan || plan.totalFiles === 0}
          onClick={handleExport}
          data-testid="bundle-export"
        >
          Export {plan?.totalFiles ?? 0} File{(plan?.totalFiles ?? 0) !== 1 ? 's' : ''}
        </button>
        {exportStatus && (
          <div className="bundle-export-status" role="status" data-testid="bundle-export-status">
            {exportStatus}
          </div>
        )}
        {exportError && (
          <div className="bundle-export-error" role="alert" data-testid="bundle-export-error">
            {exportError}
          </div>
        )}
      </div>
    </div>
  );
}
