import { ignoreEditorKey } from '../lib/shortcutSettings';
import { navigateChoices } from '../lib/editorKeys';
import { useState, useCallback } from 'react';
import type { VectorToolId } from './VectorCanvas';
import type { Rgba } from '@glyphstudio/domain';

// ── Tool definitions ──

const VECTOR_TOOLS: { id: VectorToolId; label: string; name: string; key: string; title: string }[] = [
  { id: 'v-select', label: 'V', key: 'V', name: 'Select / Move', title: 'Select / Move (V) — click path points to edit' },
  { id: 'v-rect', label: 'R', key: 'R', name: 'Rectangle', title: 'Rectangle (R)' },
  { id: 'v-ellipse', label: 'E', key: 'E', name: 'Ellipse', title: 'Ellipse (E)' },
  { id: 'v-line', label: 'L', key: 'L', name: 'Line', title: 'Line (L)' },
  { id: 'v-polygon', label: 'P', key: 'P', name: 'Polygon', title: 'Polygon (P) — click to add points, double-click to close' },
  { id: 'v-path', label: 'Q', key: 'Q', name: 'Path', title: 'Path (Q) — click to add points, Shift+click for curve, double-click to close, Enter for open' },
];

function rgbaToHex(c: Rgba): string {
  return '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function hexToRgba(hex: string, alpha: number): Rgba {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return [r, g, b, alpha];
}

// ── Component ──

interface VectorToolRailProps {
  activeTool: VectorToolId;
  onToolChange: (tool: VectorToolId) => void;
  fillColor: Rgba | null;
  onFillChange: (color: Rgba | null) => void;
  strokeColor: Rgba | null;
  onStrokeChange: (color: Rgba | null) => void;
  strokeWidth: number;
  onStrokeWidthChange: (width: number) => void;
}

export function VectorToolRail({
  activeTool, onToolChange,
  fillColor, onFillChange,
  strokeColor, onStrokeChange,
  strokeWidth, onStrokeWidthChange,
}: VectorToolRailProps) {
  const [fillEnabled, setFillEnabled] = useState(fillColor !== null);
  const [strokeEnabled, setStrokeEnabled] = useState(strokeColor !== null);

  // Keyboard shortcuts
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || ignoreEditorKey(e.nativeEvent)) return;
    const tool = VECTOR_TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
    if (tool) onToolChange(tool.id);
  }, [onToolChange]);

  return (
    <aside aria-label="Vector tools" className="tool-rail vector-tool-rail" onKeyDown={handleKeyDown} tabIndex={0}>
      <div className="tool-rail-section">
        {VECTOR_TOOLS.map((tool) => (
          <button aria-pressed={activeTool === tool.id} data-choice onKeyDown={navigateChoices}
            aria-label={`${tool.name} (${tool.label})`}
            key={tool.id}
            className={`tool-btn ${activeTool === tool.id ? 'active' : ''} vector-tool`}
            title={tool.title}
            onClick={() => onToolChange(tool.id)}
          >
            {tool.label}
          </button>
        ))}
      </div>

      <div className="tool-rail-divider" />

      {/* Fill controls */}
      <div className="vector-color-section">
        <label className="vector-color-label">
          <input
            type="checkbox"
            checked={fillEnabled}
            onChange={(e) => {
              setFillEnabled(e.target.checked);
              onFillChange(e.target.checked ? (fillColor ?? [100, 100, 100, 255]) : null);
            }}
          />
          Fill
        </label>
        {fillEnabled && fillColor && (
          <input aria-label="Fill color"
            type="color"
            className="vector-color-input"
            value={rgbaToHex(fillColor)}
            onChange={(e) => onFillChange(hexToRgba(e.target.value, fillColor[3]))}
            title="Fill color"
          />
        )}
      </div>

      {/* Stroke controls */}
      <div className="vector-color-section">
        <label className="vector-color-label">
          <input
            type="checkbox"
            checked={strokeEnabled}
            onChange={(e) => {
              setStrokeEnabled(e.target.checked);
              onStrokeChange(e.target.checked ? (strokeColor ?? [255, 255, 255, 255]) : null);
            }}
          />
          Stroke
        </label>
        {strokeEnabled && strokeColor && (
          <>
            <input aria-label="Stroke color"
              type="color"
              className="vector-color-input"
              value={rgbaToHex(strokeColor)}
              onChange={(e) => onStrokeChange(hexToRgba(e.target.value, strokeColor[3]))}
              title="Stroke color"
            />
            <input aria-label="Stroke width"
              type="range"
              className="vector-stroke-slider"
              min={1}
              max={20}
              value={strokeWidth}
              onChange={(e) => onStrokeWidthChange(parseInt(e.target.value, 10))}
              title={`Stroke width: ${strokeWidth}`}
            />
          </>
        )}
      </div>
    </aside>
  );
}
