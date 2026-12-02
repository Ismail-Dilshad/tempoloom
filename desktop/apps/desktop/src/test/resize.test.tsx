// Panel sizes: dragging the workspace's edges (and the Media layout's preview edge), a double-click to put one
// back, sizes remembered; the Ask AI drawer's edge by pointer and keyboard, within its limits.
import {afterEach, describe, expect, it} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';
import {AI_WIDTH, AiResizer, WorkspaceResizers, aiMax, aiWidth, dragged} from '@/features/layout/Resizers';

afterEach(() => localStorage.clear());

describe('panel sizes', () => {
  it('grow toward the edge that moves, and the side panels by their scale', () => {
    expect(dragged('c1', 400, 60)).toBe(460); // the library's right edge moves right
    expect(dragged('c2', 300, 60)).toBe(240); // the details' left edge moves right: narrower
    expect(dragged('tl', 250, -50)).toBe(300); // the timeline's top moves up: taller
    expect(dragged('cv', 500, -40)).toBe(540);
    expect(dragged('c1', 390, 0, 0.78)).toBe(500); // Ask AI open: sizes are kept as if it were closed
    expect(dragged('tl', 300, 0, 0.78)).toBe(300);
  });

  it('keeps Ask AI between 320 px and 720 px, within 55% of the editor, and leaves the editor 880 px', () => {
    expect(aiWidth(100, 1600)).toBe(AI_WIDTH.min);
    expect(aiWidth(900, 1600)).toBe(720);
    expect(aiMax(2000)).toBe(720);
    expect(aiMax(1400)).toBe(520);
    expect(aiWidth(600, 1280)).toBe(400);
    expect(aiMax(1100)).toBe(320);
    expect(aiMax(400)).toBe(320);
  });
});

const workspace = (layout = 'default') =>
  render(
    <div className="ed-workspace" data-layout={layout} data-testid="ws">
      <section className="ed-lib" />
      <section className="ed-view" />
      <section className="ed-props" />
      <section className="ed-tl" />
      <WorkspaceResizers layout={layout} aiOpen={false} />
    </div>,
  );
const sized = (el: Element, w: number, h = 0) => {
  Object.defineProperty(el, 'offsetWidth', {configurable: true, value: w});
  Object.defineProperty(el, 'offsetHeight', {configurable: true, value: h});
};

describe('the workspace edges', () => {
  it('drag a panel wider, remember it, and a double-click puts it back', () => {
    const {container} = workspace();
    const ws = screen.getByTestId('ws');
    const lib = container.querySelector('.ed-lib')!;
    sized(lib, 400);
    const edge = container.querySelector('[data-rz=c1]')!;
    fireEvent.pointerDown(edge, {button: 0, clientX: 400});
    fireEvent.pointerMove(window, {clientX: 460});
    expect(ws.style.getPropertyValue('--ed-c1')).toBe('460px');
    expect(edge).toHaveClass('on');
    sized(lib, 455); // the stylesheet kept it a little narrower
    fireEvent.pointerUp(window);
    expect(ws.style.getPropertyValue('--ed-c1')).toBe('455px');
    expect(JSON.parse(localStorage.getItem('editor-workspace-layout')!)).toEqual({c1: 455});
    expect(edge).not.toHaveClass('on');

    // the timeline's top edge: up makes it taller
    const tl = container.querySelector('.ed-tl')!;
    sized(tl, 0, 250);
    fireEvent.pointerDown(container.querySelector('[data-rz=tl]')!, {button: 0, clientY: 500});
    fireEvent.pointerMove(window, {clientY: 450});
    expect(ws.style.getPropertyValue('--ed-tl')).toBe('300px');
    fireEvent.pointerUp(window);

    fireEvent.doubleClick(edge);
    expect(ws.style.getPropertyValue('--ed-c1')).toBe('');
    expect(JSON.parse(localStorage.getItem('editor-workspace-layout')!)).toEqual({tl: 250});
  });

  it('size the preview from the details edge in the Media layout, and come back as they were left', () => {
    localStorage.setItem('editor-workspace-layout', JSON.stringify({c2: 280, junk: 'x'}));
    const {container} = workspace('media');
    const ws = screen.getByTestId('ws');
    expect(ws.style.getPropertyValue('--ed-c2')).toBe('280px');
    sized(container.querySelector('.ed-view')!, 500);
    fireEvent.pointerDown(container.querySelector('[data-rz=c2]')!, {button: 0, clientX: 900});
    fireEvent.pointerMove(window, {clientX: 860});
    expect(ws.style.getPropertyValue('--ed-cv')).toBe('540px');
    fireEvent.pointerUp(window);
    expect(ws.style.getPropertyValue('--ed-c2')).toBe('280px');
    // the library's edge sizes the Media layout's own library width (the details take what is left)
    sized(container.querySelector('.ed-lib')!, 600);
    fireEvent.pointerDown(container.querySelector('[data-rz=c1]')!, {button: 0, clientX: 600});
    fireEvent.pointerMove(window, {clientX: 640});
    expect(ws.style.getPropertyValue('--ed-cm')).toBe('640px');
    expect(ws.style.getPropertyValue('--ed-c1')).toBe('');
    fireEvent.pointerUp(window);
  });
});

describe('the Ask AI edge', () => {
  it('drags and steps with the keys within its limits, and is remembered', () => {
    const {container} = render(
      <div className="ed-editor-body">
        <aside id="panel">
          <AiResizer />
        </aside>
      </div>,
    );
    const host = container.querySelector<HTMLElement>('.ed-editor-body')!;
    const edge = screen.getByRole('separator', {name: 'Resize Ask AI'});
    const width = () => host.style.getPropertyValue('--ed-ai-w');
    expect(width()).toBe('400px');
    fireEvent.keyDown(edge, {key: 'ArrowLeft'});
    expect(width()).toBe('416px');
    fireEvent.keyDown(edge, {key: 'ArrowRight', shiftKey: true});
    expect(width()).toBe('352px');
    fireEvent.keyDown(edge, {key: 'Home'});
    expect(width()).toBe('320px');
    fireEvent.keyDown(edge, {key: 'End'});
    expect(width()).toBe('720px');
    expect(edge).toHaveAttribute('aria-valuenow', '720');
    fireEvent.keyDown(edge, {key: 'Enter'});
    expect(width()).toBe('400px');
    // a drag toward the editor widens it
    fireEvent.pointerDown(edge, {button: 0, clientX: 1000});
    fireEvent.pointerMove(window, {clientX: 900});
    expect(width()).toBe('500px');
    fireEvent.pointerUp(window);
    expect(localStorage.getItem('ed-ai-width')).toBe('500');
    fireEvent.doubleClick(edge);
    expect(width()).toBe('400px');
    expect(localStorage.getItem('ed-ai-width')).toBe('400');
  });

  it('gives back width when the panels beside it would no longer fit', () => {
    const {container} = render(
      <div className="ed-editor-body">
        <div className="ed-workspace" />
        <aside id="panel">
          <AiResizer />
        </aside>
      </div>,
    );
    const host = container.querySelector<HTMLElement>('.ed-editor-body')!;
    const ws = container.querySelector<HTMLElement>('.ed-workspace')!;
    // the workspace's panels need 40 px more than it has whenever the drawer is wider than 400 px
    Object.defineProperty(ws, 'clientWidth', {configurable: true, get: () => 1000});
    Object.defineProperty(ws, 'scrollWidth', {configurable: true, get: () => 1000 + Math.max(0, parseFloat(host.style.getPropertyValue('--ed-ai-w')) - 400)});
    fireEvent.keyDown(screen.getByRole('separator', {name: 'Resize Ask AI'}), {key: 'End'});
    expect(host.style.getPropertyValue('--ed-ai-w')).toBe('400px');
  });
});
