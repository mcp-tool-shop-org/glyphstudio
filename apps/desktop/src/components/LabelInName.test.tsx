import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { PanControls } from './PanControls';
import { VectorToolRail } from './VectorToolRail';
import { ToolRail } from './ToolRail';

function assertLabelInName(button: HTMLElement) {
  const ariaLabel = button.getAttribute('aria-label');
  if (!ariaLabel) return;
  const visible = Array.from(button.childNodes)
    .filter((node) => !(node instanceof HTMLElement && node.getAttribute('aria-hidden') === 'true'))
    .map((node) => node.textContent ?? '')
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[A-Za-z0-9]/.test(visible)) return;
  expect(ariaLabel.toLowerCase()).toContain(visible.toLowerCase());
}

describe('WCAG 2.5.3 Label in Name', () => {
  afterEach(() => {
    cleanup();
  });

  it('PanControls step button includes visible distance label in accessible name', () => {
    render(<PanControls view="sprite viewport" onPan={() => {}} />);
    const stepBtn = screen.getByRole('button', { name: /32 px/i });
    assertLabelInName(stepBtn);

    fireEvent.click(stepBtn);
    const fineBtn = screen.getByRole('button', { name: /1 px/i });
    assertLabelInName(fineBtn);
  });

  it('VectorToolRail buttons include visible shortcut letters in accessible names', () => {
    render(
      <VectorToolRail
        activeTool="v-select"
        onToolChange={() => {}}
        fillColor={null}
        onFillChange={() => {}}
        strokeColor={null}
        onStrokeChange={() => {}}
        strokeWidth={1}
        onStrokeWidthChange={() => {}}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThanOrEqual(6);
    for (const btn of buttons) {
      assertLabelInName(btn);
    }
    expect(screen.getByRole('button', { name: 'Path (Q)' })).toBeInTheDocument();
  });

  it('ToolRail mirror toggle buttons include visible H and V labels in accessible names', () => {
    render(<ToolRail />);
    const hBtn = screen.getByTestId('mirror-h-btn');
    const vBtn = screen.getByTestId('mirror-v-btn');
    assertLabelInName(hBtn);
    assertLabelInName(vBtn);
  });
});
