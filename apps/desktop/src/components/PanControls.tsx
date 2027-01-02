import { useState } from 'react';
import { DirectionButtons } from './DirectionButtons';

interface PanControlsProps {
  view: string;
  busy?: boolean;
  onPan: (dx: number, dy: number) => void;
}

/** Direction is the viewport's travel, in screen pixels at any zoom. */
export function PanControls({ view, busy, onPan }: PanControlsProps) {
  const [fine, setFine] = useState(false);
  const distance = fine ? 1 : 32;
  return (
    <div className="pan-controls" onKeyDown={event => {
      // Enter and Space activate these buttons, even with a canvas shortcut active.
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    }}>
      <span>Pan</span>
      <DirectionButtons action={`Pan ${view}`} busy={busy}
        step={fine ? 'one pixel' : '32 pixels'}
        onStep={(dx, dy) => onPan(dx * distance, dy * distance)}
      />
      <button type="button" className="pan-step" aria-pressed={fine}
        aria-label={`${distance} px — use one-pixel steps for ${view}`}
        title="Toggle between 1 and 32 pixels" onClick={() => setFine(value => !value)}>
        {distance} px
      </button>
    </div>
  );
}
