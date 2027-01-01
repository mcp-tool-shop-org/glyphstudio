const directions = [
  ['left', '←', -1, 0], ['up', '↑', 0, -1],
  ['down', '↓', 0, 1], ['right', '→', 1, 0],
] as const;

interface DirectionButtonsProps {
  action: string;
  step?: string;
  busy?: boolean;
  onStep: (dx: number, dy: number) => void;
}

export function DirectionButtons({ action, step = 'one pixel', busy, onStep }: DirectionButtonsProps) {
  return (
    <div className="direction-buttons" role="group" aria-label={action}>
      {directions.map(([direction, arrow, dx, dy]) => {
        const name = `${action} ${direction} ${step}`;
        return (
          <button type="button" key={direction} aria-label={name} title={name}
            aria-disabled={busy}
            onClick={() => { if (!busy) onStep(dx, dy); }}
          >
            {arrow}
          </button>
        );
      })}
    </div>
  );
}
