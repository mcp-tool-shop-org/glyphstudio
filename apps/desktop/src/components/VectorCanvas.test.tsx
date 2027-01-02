import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useVectorMasterStore } from '@glyphstudio/state';
import { VectorCanvas } from './VectorCanvas';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const editor = useVectorMasterStore.getState;

function setup(activeTool: 'v-rect' | 'v-path') {
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  editor().createDocument('Viewport');
  const { container } = render(
    <VectorCanvas activeTool={activeTool} fillColor={null} strokeColor={null} strokeWidth={1} />,
  );
  return { canvas: container.querySelector('canvas')!, user: userEvent.setup() };
}

it('pans without editing the document and keeps drawing aligned at 80% zoom', async () => {
  const { canvas, user } = setup('v-rect');
  const doc = editor().document;
  const right = screen.getByRole('button', { name: 'Pan vector viewport right 32 pixels' });
  await user.click(right);
  expect(right).toHaveFocus();
  await user.click(screen.getByRole('button', { name: '32 px — use one-pixel steps for vector viewport' }));
  screen.getByRole('button', { name: 'Pan vector viewport down one pixel' }).focus();
  await user.keyboard('{Enter}');
  expect(editor().document).toBe(doc);

  fireEvent.pointerDown(canvas, { button: 0, clientX: 8, clientY: 7 });
  fireEvent.pointerMove(canvas, { clientX: 16, clientY: 15 });
  fireEvent.pointerUp(canvas);
  expect(editor().document?.shapes[0].geometry).toMatchObject({
    kind: 'rect', x: 50, y: 10, w: 10, h: 10,
  });
});

it('reserves Enter for the focused button and still completes a path from the canvas', async () => {
  const { canvas, user } = setup('v-path');
  for (const coord of [8, 16]) {
    await user.pointer({ target: canvas, coords: { x: coord, y: coord }, keys: '[MouseLeft]' });
  }
  expect(editor().document?.shapes).toHaveLength(0);
  const right = screen.getByRole('button', { name: 'Pan vector viewport right 32 pixels' });
  right.focus();
  await user.keyboard('{Enter}');
  expect(right).toHaveFocus();
  expect(editor().document?.shapes).toHaveLength(0);
  await user.pointer({ target: canvas, coords: { x: 24, y: 24 }, keys: '[MouseLeft]' });
  await user.keyboard('{Enter}');
  expect(editor().document?.shapes).toHaveLength(1);
  expect(editor().document?.shapes[0].geometry).toMatchObject({
    kind: 'path', closed: false, points: [{ x: 10, y: 10 }, { x: 20, y: 20 }, { x: 70, y: 30 }],
  });
});

it.each([
  { button: 1, altKey: false },
  { button: 0, altKey: true },
])('reverses a drag at 88% zoom without disturbing selection (button $button)', async ({ button, altKey }) => {
  const { canvas, user } = setup('v-rect');
  fireEvent.pointerDown(canvas, { button: 0, clientX: 8, clientY: 8 });
  fireEvent.pointerMove(canvas, { clientX: 16, clientY: 16 });
  fireEvent.pointerUp(canvas);
  const doc = editor().document!;
  const id = doc.shapes[0].id;
  act(() => editor().selectShape(id));
  fireEvent.wheel(canvas, { deltaY: -1 });
  expect(screen.getByText('88%')).toBeInTheDocument();
  fireEvent.pointerDown(canvas, { button, altKey });
  const move = new PointerEvent('pointermove', { bubbles: true });
  Object.defineProperties(move, { movementX: { value: -32 }, movementY: { value: -32 } });
  fireEvent(canvas, move);
  fireEvent.pointerUp(canvas, { button });
  await user.click(screen.getByRole('button', { name: 'Pan vector viewport left 32 pixels' }));
  screen.getByRole('button', { name: 'Pan vector viewport up 32 pixels' }).focus();
  await user.keyboard(' ');
  expect(editor().document).toBe(doc);
  expect(editor().selectedShapeIds).toEqual([id]);
  fireEvent.pointerDown(canvas, { button: 0, clientX: 44, clientY: 44 });
  fireEvent.pointerMove(canvas, { clientX: 88, clientY: 88 });
  fireEvent.pointerUp(canvas);
  expect(editor().document?.shapes[1].geometry).toMatchObject({
    kind: 'rect', x: expect.closeTo(50), y: expect.closeTo(50),
  });
});
