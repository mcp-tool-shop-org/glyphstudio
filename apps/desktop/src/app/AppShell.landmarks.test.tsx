import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getMockInvoke } from '../test/helpers';
import { AppShell } from './AppShell';

vi.mock('../lib/seedSampleContent', () => ({ seedSampleContentIfNeeded: vi.fn() }));
vi.mock('../components/ProjectHome', () => ({
  ProjectHome: ({ onEnterWorkspace }: { onEnterWorkspace: (mode: string) => void }) =>
    <button onClick={() => onEnterWorkspace('edit')}>Open editor</button>,
}));
vi.mock('../components/BottomDock', () => ({ BottomDock: () => null }));
vi.mock('../components/VectorLivePreview', () => ({ VectorLivePreview: () => null }));

afterEach(() => {
  cleanup();
  getMockInvoke().reset();
  vi.unstubAllGlobals();
});

it.each(['Edit', 'Animate', 'Palette', 'AI Assist', 'Locomotion', 'Validate', 'Export', 'Scene', 'Vector'])(
  'skips repeated controls and enters the %s workspace',
  async mode => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    const mock = getMockInvoke();
    mock.on('init_canvas', () => ({
      width: 8, height: 8, data: Array(256).fill(0), layers: [], activeLayerId: null,
    }));
    mock.on('list_slice_regions', () => []);
    mock.on('get_scene_info', () => null);
    mock.on('get_scene_instances', () => []);
    mock.on('list_assets', () => []);
    mock.on('check_recovery', () => []);
    const user = userEvent.setup();
    render(<AppShell />);
    await user.click(screen.getByText('Open editor'));
    const nav = screen.getByRole('navigation', { name: 'Workspace modes' });
    await user.click(screen.getByRole('button', { name: mode }));
    expect(screen.getByRole('banner')).toContainElement(nav);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(mode + ' workspace');
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: mode === 'Vector' ? 'Vector tools' : 'Sprite tools' })).toBeTruthy();
    const main = screen.getByRole('main');
    expect(main).toHaveAccessibleName((['Vector', 'Scene'].includes(mode) ? mode : 'Sprite') + ' canvas');
    const skip = screen.getByRole('link', { name: 'Skip to workspace' });
    expect(skip.getAttribute('href')).toBe('#' + main.id);
    skip.focus();
    await user.keyboard('{Enter}');
    expect(main).toHaveFocus();
    await waitFor(() => expect(main.querySelector('button')).toBeTruthy());
    await user.tab();
    expect(main).toContainElement(document.activeElement as HTMLElement);
    expect(main).not.toHaveFocus();
  },
);
