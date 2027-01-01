import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useVectorMasterStore } from '@glyphstudio/state';
import { VectorCanvas } from './VectorCanvas';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('pans without editing the document and keeps drawing aligned at 80% zoom', async () => {
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  const editor = useVectorMasterStore.getState;
  editor().createDocument('Viewport');
  const doc = editor().document;
  const { container } = render(
    <VectorCanvas activeTool="v-rect" fillColor={null} strokeColor={null} strokeWidth={1} />,
  );
  const user = userEvent.setup();
  const right = screen.getByRole('button', { name: 'Pan vector viewport right 32 pixels' });
  await user.click(right);
  expect(right).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Use one-pixel steps for vector viewport' }));
  screen.getByRole('button', { name: 'Pan vector viewport down one pixel' }).focus();
  await user.keyboard('{Enter}');
  expect(editor().document).toBe(doc);

  const canvas = container.querySelector('canvas')!;
  fireEvent.pointerDown(canvas, { button: 0, clientX: 8, clientY: 7 });
  fireEvent.pointerMove(canvas, { clientX: 16, clientY: 15 });
  fireEvent.pointerUp(canvas);
  expect(editor().document?.shapes[0].geometry).toMatchObject({
    kind: 'rect', x: 50, y: 10, w: 10, h: 10,
  });
});
