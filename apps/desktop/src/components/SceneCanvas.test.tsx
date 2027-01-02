import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SceneCanvas } from '../components/SceneCanvas';
import { useScenePlaybackStore, useProjectStore, useSceneEditorStore } from '@glyphstudio/state';
import { getMockInvoke } from '../test/helpers';

const MOCK_SCENE_INFO = {
  sceneId: 'scene-1',
  name: 'Test Scene',
  canvasWidth: 320,
  canvasHeight: 240,
  instanceCount: 2,
  cameraX: 0,
  cameraY: 0,
  cameraZoom: 1.0,
  dirty: false,
};

const MOCK_INSTANCES = [
  {
    instanceId: 'inst-1',
    name: 'Hero',
    sourcePath: '/sprites/hero.pxs',
    clipId: 'walk',
    x: 50,
    y: 100,
    zOrder: 0,
    visible: true,
    opacity: 1.0,
    parallax: 0.0,
    layer: 0,
  },
  {
    instanceId: 'inst-2',
    name: 'Tree',
    sourcePath: '/sprites/tree.pxs',
    clipId: null,
    x: 200,
    y: 50,
    zOrder: 1,
    visible: true,
    opacity: 0.8,
    parallax: 0.5,
    layer: 0,
  },
];

describe('SceneCanvas', () => {
  const mock = getMockInvoke();

  beforeEach(() => {
    mock.reset();
    mock.on('get_scene_info', () => null); // No scene by default
    mock.on('list_scene_camera_keyframes', () => []);
    mock.on('get_scene_instances', () => []);
    mock.on('list_assets', () => []);
    useScenePlaybackStore.setState({
      currentTick: 0,
      playbackState: null,
      cameraX: 0,
      cameraY: 0,
      cameraZoom: 1.0,
    });
  });
  afterEach(cleanup);

  describe('empty state', () => {
    it('shows "No scene open" when no scene loaded', async () => {
      mock.on('get_scene_info', () => { throw new Error('no scene'); });
      render(<SceneCanvas />);
      // Initially sceneInfo is null
      expect(screen.getByText('No scene open')).toBeInTheDocument();
      expect(screen.getByRole('main')).toHaveAccessibleName('Scene canvas');
    });

    it('shows "New Scene" button', () => {
      render(<SceneCanvas />);
      expect(screen.getByText('New Scene')).toBeInTheDocument();
    });

    it('clicking "New Scene" invokes new_scene', async () => {
      mock.on('new_scene', () => {});
      render(<SceneCanvas />);
      await act(async () => {
        await userEvent.click(screen.getByText('New Scene'));
      });
      await waitFor(() => {
        expect(mock.fn).toHaveBeenCalledWith('new_scene', {
          name: 'Untitled Scene', width: 320, height: 240,
        });
      });
    });
  });

  describe('scene loaded', () => {
    beforeEach(() => {
      mock.on('get_scene_info', () => MOCK_SCENE_INFO);
      mock.on('get_scene_instances', () => MOCK_INSTANCES);
    });

    it('shows scene name', async () => {
      render(<SceneCanvas />);
      await waitFor(() => {
        expect(screen.getByText('Test Scene')).toBeInTheDocument();
        expect(screen.getByRole('main')).toHaveAccessibleName('Scene canvas');
      });
    });

    it('shows scene dimensions', async () => {
      render(<SceneCanvas />);
      await waitFor(() => {
        expect(screen.getByText('320 x 240')).toBeInTheDocument();
      });
    });

    it('shows instance count', async () => {
      render(<SceneCanvas />);
      await waitFor(() => {
        expect(screen.getByText('2 instances')).toBeInTheDocument();
      });
    });

    it('shows dirty indicator when scene is dirty', async () => {
      mock.on('get_scene_info', () => ({ ...MOCK_SCENE_INFO, dirty: true }));
      render(<SceneCanvas />);
      await waitFor(() => {
        expect(screen.getByText('Test Scene \u2022')).toBeInTheDocument();
      });
    });

    it('singular "instance" for count of 1', async () => {
      mock.on('get_scene_info', () => ({ ...MOCK_SCENE_INFO, instanceCount: 1 }));
      render(<SceneCanvas />);
      await waitFor(() => {
        expect(screen.getByText('1 instance')).toBeInTheDocument();
      });
    });
  });

  describe('instance movement', () => {
    const editor = useSceneEditorStore.getState;
    const button = (name: string) => screen.getByRole('button', { name });
    const selectHero = async () => {
      await act(async () => { render(<SceneCanvas />); });
      const hero = button('Select instance Hero');
      await userEvent.click(hero);
      expect(hero).toHaveAttribute('aria-pressed', 'true');
      return hero;
    };

    beforeEach(() => {
      editor().resetHistory();
      useProjectStore.setState({ isDirty: false });
      mock.on('get_scene_info', () => ({ ...MOCK_SCENE_INFO, cameraZoom: 2 }));
      mock.on('get_scene_instances', () => MOCK_INSTANCES);
      mock.on('get_source_asset_frames', () => ({ frames: [], width: 1, height: 1, frameCount: 0 }));
      mock.on('move_scene_instance', args => ({ ...MOCK_INSTANCES[0], ...(args as object) }));
    });

    it('moves only the selected instance one scene pixel, retains focus and supports undo and redo', async () => {
      const hero = await selectHero();
      const right = button('Move Hero right one pixel');
      await userEvent.click(right);
      expect(mock.fn).toHaveBeenCalledWith('move_scene_instance', { instanceId: 'inst-1', x: 51, y: 100 });
      expect(editor().instances[0].x).toBe(51);
      expect(editor().instances[1]).toEqual(MOCK_INSTANCES[1]);
      expect(editor().provenance).toHaveLength(1);
      expect(useProjectStore.getState().isDirty).toBe(true);
      expect(right).toHaveFocus();
      expect(hero).toHaveAttribute('aria-pressed', 'true');
      await userEvent.click(button('Undo scene change'));
      expect(editor().instances[0].x).toBe(50);
      expect(mock.fn).toHaveBeenCalledWith('restore_scene_instances', { instances: MOCK_INSTANCES });
      await act(async () => { fireEvent.keyDown(window, { key: 'y', ctrlKey: true }); });
      expect(editor().instances[0].x).toBe(51);
      expect(hero).toHaveAttribute('aria-pressed', 'true');
    });

    it('supports keyboard selection and activation, and clears selection on background tap', async () => {
      await act(async () => { render(<SceneCanvas />); });
      button('Select instance Hero').focus();
      await userEvent.keyboard('{Enter}');
      const up = button('Move Hero up one pixel');
      up.focus();
      await userEvent.keyboard(' ');
      expect(editor().instances[0].y).toBe(99);
      expect(up).toHaveFocus();
      fireEvent.click(document.querySelector('.scene-stage')!);
      expect(screen.queryByRole('button', { name: 'Move Hero up one pixel' })).toBeNull();
    });

    it('discards a cancelled drag and records a completed zoom-adjusted drag once', async () => {
      const hero = await selectHero();
      const drag = () => {
        fireEvent.mouseDown(hero, { clientX: 10, clientY: 10 });
        fireEvent.mouseMove(hero, { clientX: 16, clientY: 8 });
      };
      drag();
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.mouseUp(hero);
      expect(editor().instances[0].x).toBe(50);
      expect(editor().canUndo).toBe(false);
      expect(mock.fn.mock.calls.some(([cmd]) => cmd === 'move_scene_instance')).toBe(false);
      drag();
      await act(async () => { fireEvent.mouseUp(hero); });
      expect(editor().instances[0]).toMatchObject({ x: 53, y: 99 });
      expect(editor().provenance).toHaveLength(1);
      await act(async () => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); });
      expect(editor().instances[0]).toMatchObject({ x: 50, y: 100 });
      await userEvent.click(button('Redo scene change'));
      expect(editor().instances[0].x).toBe(53);
    });

    it('abandons the preview on pointer cancellation without changing selection', async () => {
      const hero = await selectHero();
      fireEvent.mouseDown(hero, { clientX: 10, clientY: 10 });
      fireEvent.mouseMove(hero, { clientX: 16, clientY: 8 });
      expect(hero.style.left).toBe('53px');
      fireEvent.pointerCancel(hero);
      fireEvent.mouseUp(hero);
      expect(hero.style.left).toBe('50px');
      expect(hero).toHaveAttribute('aria-pressed', 'true');
      expect(editor().canUndo).toBe(false);
      expect(mock.fn.mock.calls.some(([cmd]) => cmd === 'move_scene_instance')).toBe(false);
    });

    it('ignores a duplicate tap and a late reply after the target disappears', async () => {
      let finish!: () => void;
      const pending = new Promise<void>(resolve => { finish = resolve; });
      mock.on('move_scene_instance', async () => {
        await pending;
        return { ...MOCK_INSTANCES[0], y: 101 };
      });
      await selectHero();
      const down = button('Move Hero down one pixel');
      fireEvent.click(down);
      fireEvent.click(down);
      expect(mock.fn.mock.calls.filter(([cmd]) => cmd === 'move_scene_instance')).toHaveLength(1);
      act(() => { editor().loadInstances([]); });
      await act(async () => { finish(); });
      expect(editor().instances).toEqual([]);
      expect(editor().canUndo).toBe(false);
      expect(useProjectStore.getState().isDirty).toBe(false);
    });

    it('does not dirty the scene or record history when persistence fails', async () => {
      mock.on('move_scene_instance', () => { throw new Error('Move failed'); });
      await selectHero();
      await userEvent.click(button('Move Hero left one pixel'));
      expect(screen.getByRole('alert')).toHaveTextContent('Move failed');
      expect(editor().instances).toEqual(MOCK_INSTANCES);
      expect(editor().canUndo).toBe(false);
      expect(useProjectStore.getState().isDirty).toBe(false);
    });
  });

  describe('camera panning', () => {
    const camera = useScenePlaybackStore.getState;
    const editor = useSceneEditorStore.getState;
    const button = (name: string) => screen.getByRole('button', { name });

    beforeEach(async () => {
      editor().resetHistory();
      useProjectStore.setState({ isDirty: false });
      mock.on('get_scene_info', () => ({ ...MOCK_SCENE_INFO, cameraZoom: 2 }));
      mock.on('set_scene_camera_position', args => ({ ...(args as object), zoom: 2 }));
      await act(async () => { render(<SceneCanvas />); });
    });

    it('pans at the current zoom, with fine steps, history and keyboard activation', async () => {
      const left = button('Pan scene camera left 32 pixels');
      await userEvent.click(left);
      expect(left).toHaveFocus();
      expect(camera().cameraX).toBe(-16);
      expect(mock.fn).toHaveBeenCalledWith('set_scene_camera_position', { x: -16, y: 0 });
      expect(editor().provenance).toHaveLength(1);
      await userEvent.click(button('Undo scene change'));
      expect(camera().cameraX).toBe(0);
      await userEvent.click(button('Redo scene change'));
      expect(camera().cameraX).toBe(-16);
      await userEvent.click(button('32 px — use one-pixel steps for scene camera'));
      button('Pan scene camera down one pixel').focus();
      await userEvent.keyboard('{Enter}');
      expect(camera().cameraY).toBe(0.5);
      expect(camera().baseCameraY).toBe(0.5);
    });

    it.each(['drag', 'button'])('replays persisted camera values after a %s at an interpolated pose', async (mode) => {
      const saved = { x: 12, y: -6, zoom: 2 };
      act(() => {
        editor().loadCamera(saved);
        camera().setCamera(saved.x, saved.y, saved.zoom);
        camera().setCameraPosition(-20, 14);
        camera().setCameraZoom(4);
      });
      const target = { x: -12, y: mode === 'drag' ? 12 : 14 };
      mock.fn.mockClear();
      if (mode === 'drag') {
        const viewport = document.querySelector('.scene-viewport')!;
        fireEvent.mouseDown(viewport, { button: 1, clientX: 32, clientY: 0 });
        fireEvent.mouseMove(viewport, { clientX: 0, clientY: 8 });
        await act(async () => { fireEvent.mouseUp(viewport); });
      } else {
        await userEvent.click(button('Pan scene camera right 32 pixels'));
      }
      expect(mock.fn).toHaveBeenCalledWith('set_scene_camera_position', target);
      expect(mock.fn.mock.calls.some(([cmd]) => cmd === 'set_scene_camera_zoom')).toBe(false);
      expect(editor().provenance).toHaveLength(1);
      expect(editor().camera).toEqual({ ...target, zoom: 2 });
      expect(camera()).toMatchObject({
        baseCameraX: target.x, baseCameraY: target.y, baseCameraZoom: 2, cameraZoom: 4,
      });
      expect(useProjectStore.getState().isDirty).toBe(true);

      for (const [action, expected] of [['Undo', saved], ['Redo', target]] as const) {
        mock.fn.mockClear();
        if (mode === 'drag') {
          await userEvent.click(button(`${action} scene change`));
        } else {
          await act(async () => {
            fireEvent.keyDown(window, { key: action === 'Undo' ? 'z' : 'y', ctrlKey: true });
          });
        }
        expect(mock.fn.mock.calls.filter(([cmd]) => cmd === 'set_scene_camera_position')).toEqual([
          ['set_scene_camera_position', { x: expected.x, y: expected.y }],
        ]);
        expect(mock.fn.mock.calls.filter(([cmd]) => cmd === 'set_scene_camera_zoom')).toEqual([
          ['set_scene_camera_zoom', { zoom: 2 }],
        ]);
        expect(editor().camera).toEqual({ x: expected.x, y: expected.y, zoom: 2 });
        expect(camera()).toMatchObject({
          baseCameraX: expected.x, baseCameraY: expected.y, baseCameraZoom: 2,
          cameraX: expected.x, cameraY: expected.y, cameraZoom: 2,
        });
      }
    });

    it('uses the native zoom for pan history even after a separate zoom edit', async () => {
      await userEvent.click(button('Zoom in on scene'));
      mock.on('set_scene_camera_position', args => ({ ...(args as object), zoom: 2.5 }));
      act(() => { camera().setCameraZoom(4); });
      await userEvent.click(button('Pan scene camera right 32 pixels'));
      expect(editor().camera).toEqual({ x: 8, y: 0, zoom: 2.5 });
      mock.fn.mockClear();
      await userEvent.click(button('Undo scene change'));
      expect(mock.fn).toHaveBeenCalledWith('set_scene_camera_zoom', { zoom: 2.5 });
      expect(camera().baseCameraZoom).toBe(2.5);
    });

    it('ignores a late camera reply after leaving the scene', async () => {
      let finish!: () => void;
      mock.on('set_scene_camera_position', () => new Promise<void>(resolve => { finish = resolve; }));
      const right = button('Pan scene camera right 32 pixels');
      fireEvent.click(right);
      fireEvent.click(right);
      expect(mock.fn.mock.calls.filter(([cmd]) => cmd === 'set_scene_camera_position')).toHaveLength(1);
      cleanup();
      await act(async () => { finish(); });
      expect(camera().cameraX).toBe(0);
      expect(editor().canUndo).toBe(false);
      expect(useProjectStore.getState().isDirty).toBe(false);
    });

    it('cancels a middle drag and restores a failed pan without a history entry', async () => {
      const viewport = document.querySelector('.scene-viewport')!;
      fireEvent.mouseDown(viewport, { button: 1, clientX: 0, clientY: 0 });
      fireEvent.mouseMove(viewport, { clientX: 32, clientY: 0 });
      expect(camera().cameraX).toBe(-16);
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.mouseUp(viewport);
      expect(camera().cameraX).toBe(0);
      expect(mock.fn.mock.calls.some(([cmd]) => cmd === 'set_scene_camera_position')).toBe(false);
      mock.on('set_scene_camera_position', () => { throw new Error('Pan failed'); });
      await userEvent.click(button('Pan scene camera left 32 pixels'));
      expect(screen.getByRole('alert')).toHaveTextContent('Pan failed');
      expect(camera().cameraX).toBe(0);
      expect(editor().canUndo).toBe(false);
      expect(useProjectStore.getState().isDirty).toBe(false);
    });
  });

  describe('pure functions', () => {
    it('frameCacheKey formats correctly', () => {
      // Testing the same logic as the component's internal function
      function frameCacheKey(sourcePath: string, clipId: string | null | undefined): string {
        return `${sourcePath}::${clipId ?? 'static'}`;
      }
      expect(frameCacheKey('/sprites/hero.pxs', 'walk')).toBe('/sprites/hero.pxs::walk');
      expect(frameCacheKey('/sprites/hero.pxs', null)).toBe('/sprites/hero.pxs::static');
      expect(frameCacheKey('/sprites/hero.pxs', undefined)).toBe('/sprites/hero.pxs::static');
    });

    it('parallax offset computation', () => {
      // offsetX = cameraX * (1 - parallax)
      expect(100 * (1 - 0.0)).toBe(100);    // full camera follow
      expect(100 * (1 - 0.5)).toBe(50);     // half parallax
      expect(100 * (1 - 1.0)).toBe(0);      // fully static
    });

    it('frame index computation for looping clip', () => {
      const tick = 7, frameCount = 4;
      const frameIdx = tick % frameCount;
      expect(frameIdx).toBe(3);
    });

    it('frame index computation for non-looping clip', () => {
      const tick = 7, frameCount = 4;
      const frameIdx = Math.min(tick, frameCount - 1);
      expect(frameIdx).toBe(3);
    });

    it('frame index for non-looping clip before end', () => {
      const tick = 2, frameCount = 4;
      const frameIdx = Math.min(tick, frameCount - 1);
      expect(frameIdx).toBe(2);
    });

    it('camera zoom clamping', () => {
      const clamp = (v: number) => Math.max(0.1, Math.min(10.0, v));
      expect(clamp(0.05)).toBeCloseTo(0.1);
      expect(clamp(15.0)).toBeCloseTo(10.0);
      expect(clamp(1.0)).toBeCloseTo(1.0);
    });
  });
});
