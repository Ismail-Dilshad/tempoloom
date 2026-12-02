// The window buttons: the window opens full screen; the middle button switches it to its one fixed window size
// and back, and only out of full screen does the top bar move the window.
import {describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen} from '@testing-library/react';

const win = vi.hoisted(() => ({full: true}));
vi.mock('@/lib/ipc', async original => {
  const real = await original<typeof import('@/lib/ipc')>();
  return {
    ...real,
    nativeWindowButtons: false,
    windowControls: {
      minimize: vi.fn(),
      close: vi.fn(),
      setTitle: vi.fn(async () => {}),
      isFullscreen: async () => win.full,
      setFullscreen: vi.fn(async (on: boolean) => {
        win.full = on;
      }),
    },
  };
});

const ipc = await import('@/lib/ipc');
const {WindowControls, useFullScreen} = await import('@/features/topbar/WindowControls');

function Bar() {
  const state = useFullScreen();
  return (
    <header data-tauri-drag-region={state.full ? undefined : ''}>
      <WindowControls {...state} />
    </header>
  );
}

describe('the window buttons', () => {
  it('switch between full screen and the fixed window size', async () => {
    const {container} = render(<Bar />);
    await act(async () => undefined);
    expect(container.querySelector('[data-tauri-drag-region]')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', {name: 'Restore down'})));
    expect(ipc.windowControls.setFullscreen).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[data-tauri-drag-region]')).not.toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', {name: 'Full screen'})));
    expect(ipc.windowControls.setFullscreen).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', {name: 'Restore down'})).toBeInTheDocument();
  });
});
