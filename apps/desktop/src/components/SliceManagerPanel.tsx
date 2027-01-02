import { useCallback, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useSliceStore, useCanvasViewStore } from '@glyphstudio/state';
import { useSelectionStore } from '@glyphstudio/state';
import { useCanvasFrameStore } from '../lib/canvasFrameStore';
import { toast } from '../lib/toast';
import { useProjectStore } from '@glyphstudio/state';

interface ExportResult {
  files: Array<{ path: string; width: number; height: number }>;
  frameCount: number;
}

export function SliceManagerPanel() {
  const sliceRegions = useSliceStore((s) => s.sliceRegions);
  const selectedSliceId = useSliceStore((s) => s.selectedSliceId);
  const setSelectedSliceId = useSliceStore((s) => s.setSelectedSliceId);
  const setHoveredSliceId = useSliceStore((s) => s.setHoveredSliceId);
  const setSliceRegions = useSliceStore((s) => s.setSliceRegions);
  const selectionBounds = useSelectionStore((s) => s.selectionBounds);
  const markDirty = useProjectStore((s) => s.markDirty);
  const setPan = useCanvasViewStore((s) => s.setPan);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualX, setManualX] = useState('0');
  const [manualY, setManualY] = useState('0');
  const [manualW, setManualW] = useState('16');
  const [manualH, setManualH] = useState('16');

  /** Pan canvas so the given slice region is centered in the viewport. */
  const focusSlice = useCallback((region: typeof sliceRegions[number]) => {
    const { frame } = useCanvasFrameStore.getState();
    const { zoom } = useCanvasViewStore.getState();
    if (!frame) return;
    const sliceCenterX = region.x + region.width / 2;
    const sliceCenterY = region.y + region.height / 2;
    // pan = zoom * (frameCenter - sliceCenter)
    const newPanX = zoom * (frame.width / 2 - sliceCenterX);
    const newPanY = zoom * (frame.height / 2 - sliceCenterY);
    setPan(newPanX, newPanY);
  }, [setPan]);

  const reload = useCallback(() => {
    invoke<typeof sliceRegions>('list_slice_regions')
      .then(setSliceRegions)
      .catch(err => toast.error(String(err)));
  }, [setSliceRegions]);

  const handleCreateFromSelection = useCallback(async () => {
    if (!selectionBounds) return;
    const { x, y, width, height } = selectionBounds;
    const count = sliceRegions.length + 1;
    try {
      await invoke<typeof sliceRegions[number]>('create_slice_region', {
        name: `slice_${count}`,
        x, y, width, height,
      });
      markDirty();
      reload();
    } catch (err) {
      toast.error(String(err));
    }
  }, [selectionBounds, sliceRegions.length, markDirty, reload]);

  const handleCreateManual = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const x = Math.max(0, Math.floor(Number(manualX) || 0));
    const y = Math.max(0, Math.floor(Number(manualY) || 0));
    const width = Math.max(1, Math.floor(Number(manualW) || 1));
    const height = Math.max(1, Math.floor(Number(manualH) || 1));
    const name = manualName.trim() || `slice_${sliceRegions.length + 1}`;
    try {
      await invoke<typeof sliceRegions[number]>('create_slice_region', {
        name,
        x,
        y,
        width,
        height,
      });
      markDirty();
      setManualName('');
      setShowManualForm(false);
      reload();
    } catch (err) {
      toast.error(String(err));
    }
  }, [manualName, manualX, manualY, manualW, manualH, sliceRegions.length, markDirty, reload]);

  const handleDelete = useCallback(async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await invoke<void>('delete_slice_region', { regionId: id });
      markDirty();
      if (selectedSliceId === id) setSelectedSliceId(null);
      reload();
    } catch (err) {
      toast.error(String(err));
    }
  }, [selectedSliceId, setSelectedSliceId, markDirty, reload]);

  const handleClearAll = useCallback(async () => {
    try {
      await invoke<void>('clear_slice_regions');
      markDirty();
      setSelectedSliceId(null);
      setSliceRegions([]);
    } catch (err) {
      toast.error(String(err));
    }
  }, [markDirty, setSelectedSliceId, setSliceRegions]);

  const handleExport = useCallback(async (ids: string[]) => {
    setExportMsg('');
    setExporting(true);
    try {
      const dirPath = await open({ directory: true, multiple: false, title: 'Export Slice PNGs — Choose output folder' });
      if (!dirPath) return;
      const result = await invoke<ExportResult>('export_slice_regions', { sliceIds: ids, dirPath });
      setExportMsg(`Exported ${result.frameCount} PNG${result.frameCount !== 1 ? 's' : ''}`);
    } catch (err) {
      setExportMsg(`Error: ${String(err)}`);
    } finally {
      setExporting(false);
    }
  }, []);

  const canExportSelected = !!selectedSliceId;

  return (
    <div className="slice-manager-panel">
      <div className="slice-manager-toolbar">
        <button
          className="slice-toolbar-btn"
          onClick={handleCreateFromSelection}
          disabled={!selectionBounds}
          title={selectionBounds ? 'Create slice from current selection' : 'Make a selection first'}
          data-testid="slice-create-from-sel-btn"
        >
          + From Sel
        </button>
        <button
          type="button"
          className="slice-toolbar-btn"
          aria-expanded={showManualForm}
          onClick={() => setShowManualForm((prev) => !prev)}
          title="Create a slice by entering numeric coordinates without dragging"
          data-testid="slice-create-manual-toggle"
        >
          + Manual
        </button>
        {sliceRegions.length > 0 && (
          <button
            className="slice-toolbar-btn slice-toolbar-btn--danger"
            onClick={handleClearAll}
            title="Delete all slices"
            data-testid="slice-clear-all-btn"
          >
            Clear All
          </button>
        )}
      </div>

      {showManualForm && (
        <form
          className="slice-manual-form"
          onSubmit={handleCreateManual}
          aria-label="Create slice by coordinates"
          data-testid="slice-manual-form"
        >
          <label htmlFor="slice-manual-name">Name</label>
          <input
            id="slice-manual-name"
            type="text"
            placeholder={`slice_${sliceRegions.length + 1}`}
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            data-testid="slice-manual-name"
          />
          <label htmlFor="slice-manual-x">X</label>
          <input
            id="slice-manual-x"
            type="number"
            min={0}
            value={manualX}
            onChange={(e) => setManualX(e.target.value)}
            data-testid="slice-manual-x"
          />
          <label htmlFor="slice-manual-y">Y</label>
          <input
            id="slice-manual-y"
            type="number"
            min={0}
            value={manualY}
            onChange={(e) => setManualY(e.target.value)}
            data-testid="slice-manual-y"
          />
          <label htmlFor="slice-manual-w">W</label>
          <input
            id="slice-manual-w"
            type="number"
            min={1}
            value={manualW}
            onChange={(e) => setManualW(e.target.value)}
            data-testid="slice-manual-w"
          />
          <label htmlFor="slice-manual-h">H</label>
          <input
            id="slice-manual-h"
            type="number"
            min={1}
            value={manualH}
            onChange={(e) => setManualH(e.target.value)}
            data-testid="slice-manual-h"
          />
          <button
            type="submit"
            className="slice-toolbar-btn"
            data-testid="slice-manual-submit"
          >
            Add Slice
          </button>
        </form>
      )}

      {sliceRegions.length > 0 && (
        <div className="slice-export-toolbar">
          <button
            className="slice-toolbar-btn"
            onClick={() => handleExport(selectedSliceId ? [selectedSliceId] : [])}
            disabled={exporting || !canExportSelected}
            title={canExportSelected ? 'Export selected slice as PNG' : 'Select a slice first'}
            data-testid="slice-export-selected-btn"
          >
            {exporting ? '…' : 'Exp Sel'}
          </button>
          <button
            className="slice-toolbar-btn"
            onClick={() => handleExport([])}
            disabled={exporting}
            title="Export all slices as individual PNGs"
            data-testid="slice-export-all-btn"
          >
            {exporting ? '…' : 'Exp All'}
          </button>
        </div>
      )}
      {exportMsg && (
        <div role="status" className="slice-export-msg" data-testid="slice-export-msg">{exportMsg}</div>
      )}

      {sliceRegions.length === 0 ? (
        <div className="slice-empty-state" data-testid="slice-empty-state">
          <span>No slices yet.</span>
          <span className="slice-empty-hint">Use the Slice tool or select a region and click + From Sel.</span>
        </div>
      ) : (
        <ul className="slice-list" data-testid="slice-list">
          {sliceRegions.map((s) => (
            <li
              key={s.id}
              className={`slice-list-item${selectedSliceId === s.id ? ' active' : ''}`}
              onClick={() => {
                const nextId = selectedSliceId === s.id ? null : s.id;
                setSelectedSliceId(nextId);
                if (nextId) focusSlice(s);
              }}
              onMouseEnter={() => setHoveredSliceId(s.id)}
              onMouseLeave={() => setHoveredSliceId(null)}
              data-testid={`slice-item-${s.id}`}
            >
              <button type="button" className="row-select" aria-label={'Select ' + s.name} aria-pressed={selectedSliceId === s.id} />
              <span className="slice-item-name" title={s.name}>{s.name}</span>
              <span className="slice-item-dims">{s.width}×{s.height}</span>
              <span className="slice-item-pos">({s.x},{s.y})</span>
              <button
                aria-label={`Delete slice ${s.name}`}
                className="slice-item-delete"
                onClick={(e) => handleDelete(s.id, e)}
                title={`Delete ${s.name}`}
                data-testid={`slice-delete-${s.id}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
