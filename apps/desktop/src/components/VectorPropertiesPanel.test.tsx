import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VectorPropertiesPanel } from '../components/VectorPropertiesPanel';
import { useVectorMasterStore } from '@glyphstudio/state';
import { DEFAULT_VECTOR_TRANSFORM, DEFAULT_REDUCTION_META } from '@glyphstudio/domain';
import type { PathPoint, PathSegment } from '@glyphstudio/domain';

function seedPathShape() {
  const store = useVectorMasterStore.getState();
  store.createDocument('Test Vector');
  const pts: PathPoint[] = [
    { x: 0, y: 0, pointType: 'corner' },
    { x: 100, y: 0, pointType: 'smooth' },
    { x: 100, y: 100, pointType: 'corner' },
  ];
  const segs: PathSegment[] = [
    { kind: 'line' },
    { kind: 'quadratic', cpX: 150, cpY: 50 },
  ];
  const id = store.addShape({
    name: 'test-path',
    groupId: null,
    geometry: { kind: 'path', points: pts, segments: segs, closed: false },
    fill: [100, 100, 100, 255],
    stroke: null,
    transform: { ...DEFAULT_VECTOR_TRANSFORM },
    reduction: { ...DEFAULT_REDUCTION_META },
    visible: true,
    locked: false,
  });
  store.selectShape(id);
  return id;
}

describe('VectorPropertiesPanel — path controls', () => {
  beforeEach(() => {
    useVectorMasterStore.setState({
      document: null,
      selectedShapeIds: [],
      selectedGroupId: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows path info for selected path shape', () => {
    seedPathShape();
    render(<VectorPropertiesPanel />);
    expect(screen.getByText(/3 pts, 2 segs, open/)).toBeTruthy();
  });

  it('shows Open/Close path button', () => {
    seedPathShape();
    render(<VectorPropertiesPanel />);
    expect(screen.getByText('Close Path')).toBeTruthy();
  });

  it('shows point list with types', () => {
    seedPathShape();
    render(<VectorPropertiesPanel />);
    // Should show 3 point rows
    const rows = screen.getAllByText(/\d+,\d+/);
    expect(rows.length).toBe(3);
  });

  it('shows segment list with conversion buttons', () => {
    seedPathShape();
    render(<VectorPropertiesPanel />);
    expect(screen.getByText('line')).toBeTruthy();
    expect(screen.getByText('quadratic')).toBeTruthy();
  });

  it('clicking Close Path toggles path to closed', async () => {
    const user = userEvent.setup();
    const id = seedPathShape();
    render(<VectorPropertiesPanel />);
    await user.click(screen.getByText('Close Path'));
    const doc = useVectorMasterStore.getState().document;
    const shape = doc!.shapes.find((s) => s.id === id);
    expect(shape).toBeTruthy();
    if (shape?.geometry.kind === 'path') {
      expect(shape.geometry.closed).toBe(true);
    }
  });

  it('clicking segment conversion button converts line to curve', async () => {
    const user = userEvent.setup();
    const id = seedPathShape();
    render(<VectorPropertiesPanel />);
    // Click the first "→ Curve" button (converts line segment to quadratic)
    const curveBtn = screen.getAllByText(/Curve/)[0];
    await user.click(curveBtn);
    const doc = useVectorMasterStore.getState().document;
    const shape = doc!.shapes.find((s) => s.id === id);
    if (shape?.geometry.kind === 'path') {
      expect(shape.geometry.segments[0].kind).toBe('quadratic');
    }
  });

  it('shows no panel when no shape selected', () => {
    useVectorMasterStore.getState().createDocument('Empty');
    render(<VectorPropertiesPanel />);
    expect(screen.getByText('No shape selected')).toBeTruthy();
  });

  it('shows geometry type as path', () => {
    seedPathShape();
    render(<VectorPropertiesPanel />);
    expect(screen.getByText('path')).toBeTruthy();
  });

  it('nudges a single vertex without moving its neighbors or curve handles', async () => {
    const user = userEvent.setup();
    const id = seedPathShape();
    const editor = useVectorMasterStore.getState;
    const before = editor().document!.shapes[0].geometry;
    if (before.kind !== 'path') throw new Error('Expected path');
    render(<VectorPropertiesPanel />);
    await user.click(screen.getByLabelText('Move point 0', { selector: 'summary' }));
    const left = screen.getByRole('button', { name: 'Move point 0 left one unit' });
    await user.click(left);
    expect(left).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(left).toHaveFocus();
    const up = screen.getByRole('button', { name: 'Move point 0 up one unit' });
    await user.tab();
    expect(up).toHaveFocus();
    await user.keyboard(' ');
    expect(up).toHaveFocus();
    expect(screen.getByText('-2,-1')).toBeTruthy();
    const after = editor().document!.shapes[0].geometry;
    if (after.kind !== 'path') throw new Error('Expected path');
    expect(after.points[0]).toEqual({ ...before.points[0], x: -2, y: -1 });
    expect(after.points.slice(1)).toEqual(before.points.slice(1));
    expect(after.segments).toEqual(before.segments);
    expect(editor().selectedShapeIds).toEqual([id]);
  });

  it('moves a smooth interior point independently of both endpoints', async () => {
    const user = userEvent.setup();
    seedPathShape();
    const editor = useVectorMasterStore.getState;
    const before = editor().document!.shapes[0].geometry;
    if (before.kind !== 'path') throw new Error('Expected path');
    render(<VectorPropertiesPanel />);
    await user.click(screen.getByLabelText('Move point 1', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'Move point 1 right one unit' }));
    await user.click(screen.getByRole('button', { name: 'Move point 1 down one unit' }));
    expect(editor().document!.shapes[0].geometry).toEqual({
      ...before,
      points: [before.points[0], { x: 101, y: 1, pointType: 'smooth' }, before.points[2]],
    });
  });

  it.each(['shape', 'group'])('removes movement controls when the %s is locked', async (target) => {
    const user = userEvent.setup();
    const id = seedPathShape();
    const editor = useVectorMasterStore.getState();
    const groupId = editor.addGroup('Outline');
    editor.setShapeGroup(id, groupId);
    render(<VectorPropertiesPanel />);
    await user.click(screen.getByLabelText('Move point 0', { selector: 'summary' }));
    expect(screen.getByRole('button', { name: 'Move point 0 left one unit' })).toBeTruthy();
    await user.click(screen.getByLabelText('Move curve handle 1', { selector: 'summary' }));
    expect(screen.getByRole('button', { name: 'Move curve handle 1 up one unit' })).toBeTruthy();
    act(() => {
      if (target === 'shape') editor.setShapeLocked(id, true);
      else editor.setGroupLocked(groupId, true);
    });
    expect(screen.queryByLabelText(/^Move point /, { selector: 'summary' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move point / })).toBeNull();
    expect(screen.queryByLabelText(/^Move curve handle /, { selector: 'summary' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move curve handle / })).toBeNull();
    expect(useVectorMasterStore.getState().selectedShapeIds).toEqual([id]);
  });

  it('nudges a curve by click and keyboard, then removes movement after conversion to a line', async () => {
    const user = userEvent.setup();
    const id = seedPathShape();
    const editor = useVectorMasterStore.getState;
    const before = editor().document!.shapes[0].geometry;
    if (before.kind !== 'path') throw new Error('Expected path');
    render(<VectorPropertiesPanel />);
    expect(screen.queryByLabelText('Move curve handle 0', { selector: 'summary' })).toBeNull();
    await user.click(screen.getByLabelText('Move curve handle 1', { selector: 'summary' }));
    const down = screen.getByRole('button', { name: 'Move curve handle 1 down one unit' });
    await user.click(down);
    expect(down).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(down).toHaveFocus();
    await user.tab();
    const right = screen.getByRole('button', { name: 'Move curve handle 1 right one unit' });
    expect(right).toHaveFocus();
    await user.keyboard(' ');
    expect(right).toHaveFocus();
    expect(editor().document!.shapes[0].geometry).toEqual({
      ...before, segments: [before.segments[0], { kind: 'quadratic', cpX: 151, cpY: 52 }],
    });
    expect(editor().selectedShapeIds).toEqual([id]);
    await user.click(screen.getByRole('button', { name: /Line/ }));
    expect(screen.queryByLabelText('Move curve handle 1', { selector: 'summary' })).toBeNull();
  });

  it('moves the closing handle through zero without changing endpoints or adjacent curves', async () => {
    const user = userEvent.setup();
    const id = seedPathShape();
    const editor = useVectorMasterStore.getState;
    const geo = editor().document!.shapes[0].geometry;
    if (geo.kind !== 'path') throw new Error('Expected path');
    const segments: PathSegment[] = [
      { kind: 'quadratic', cpX: 12, cpY: 30 },
      geo.segments[1],
      { kind: 'quadratic', cpX: 0, cpY: 0 },
    ];
    editor().setShapeGeometry(id, { ...geo, closed: true, segments });
    render(<VectorPropertiesPanel />);
    await user.click(screen.getByLabelText('Move curve handle 2', { selector: 'summary' }));
    await user.click(screen.getByRole('button', { name: 'Move curve handle 2 left one unit' }));
    await user.click(screen.getByRole('button', { name: 'Move curve handle 2 up one unit' }));
    expect(editor().document!.shapes[0].geometry).toEqual({
      ...geo, closed: true,
      segments: [segments[0], segments[1], { kind: 'quadratic', cpX: -1, cpY: -1 }],
    });
  });

  it('can delete a point from path', async () => {
    const user = userEvent.setup();
    const id = seedPathShape();
    render(<VectorPropertiesPanel />);
    expect(screen.getAllByRole('button', { name: /^Delete point \d+$/ })).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Delete point 1' }));
    const doc = useVectorMasterStore.getState().document;
    const shape = doc!.shapes.find((s) => s.id === id);
    if (shape?.geometry.kind === 'path') {
      expect(shape.geometry.points.length).toBe(2);
    }
  });
});
