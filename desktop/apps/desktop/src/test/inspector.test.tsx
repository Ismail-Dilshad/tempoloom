// The details panel's text styling (alignment, capitals, outline, shadow, a box behind) and the geometry
// behind crop and Align (a cropped picture's box, an edge for a turned box).
import {describe, expect, it, vi} from 'vitest';
import {fireEvent, render, screen, within} from '@testing-library/react';
import {Inspector, type ProjectDetails} from '@/features/inspector/Inspector';
import {alignTo, boxOf} from '@/features/player/stage';
import {Playback} from '@/features/player/playback';
import type {Clip, Project} from '@/types/project';

const text: Clip = {id: 'tx', track: 't1', start: 0, dur: 3, text: 'Hello', size: 64};
function project(clip: Clip = text): Project {
  return {
    version: 1,
    id: 'p',
    name: 'Test',
    width: 1280,
    height: 720,
    fps: 30,
    tracks: [
      {id: 't1', kind: 'text'},
      {id: 'v1', kind: 'video'},
    ],
    media: [],
    clips: [clip],
  };
}
const details: ProjectDetails = {name: 'Test', media: 0, clips: 1, tracks: 2, ratio: '16:9', width: 1280, height: 720, fps: 30, duration: '00:00:03:00'};

function setup(clip?: Clip) {
  const on = {onPreview: vi.fn(), onChange: vi.fn(), onFormat: vi.fn(), onBackground: vi.fn(), onSelectionAction: vi.fn()};
  render(<Inspector project={details} saved={project(clip)} playback={new Playback()} selection={['tx']} {...on} />);
  return {on, props: screen.getByRole('region', {name: 'Details and clip properties'}), last: () => on.onChange.mock.lastCall![0] as Clip};
}

describe('text styling', () => {
  it('lines up, capitalises, outlines, drops the shadow and puts a box behind', () => {
    const {on, props, last} = setup();
    fireEvent.click(within(props).getByRole('button', {name: 'Align right'}));
    expect(last()).toMatchObject({align: 'right'});
    fireEvent.click(within(props).getByRole('switch', {name: 'Capitals'}));
    expect(last()).toMatchObject({upper: true});
    const outline = within(props).getByRole('spinbutton', {name: 'Outline'});
    fireEvent.change(outline, {target: {value: '4'}});
    fireEvent.keyDown(outline, {key: 'Enter'});
    expect(last()).toMatchObject({stroke: 4});
    fireEvent.click(within(props).getByRole('switch', {name: 'Shadow'}));
    expect(last()).toMatchObject({shadow: false});
    expect(within(props).queryByLabelText('Box colour')).toBeNull();
    fireEvent.click(within(props).getByRole('switch', {name: 'Background'}));
    expect(last()).toMatchObject({text_box: true});
    expect(within(props).getByLabelText('Box colour')).toBeInTheDocument();
    // the reset of the section takes all of it back (the text keeps its alignment and capitals)
    fireEvent.click(within(props).getByRole('button', {name: 'Reset Outline and shadow'}));
    expect(last()).toEqual({...text, align: 'right', upper: true});
    expect(on.onChange).toHaveBeenCalledTimes(6);
  });

  it('centre is the default, so choosing it again stores nothing', () => {
    const {props, last} = setup({...text, align: 'left'});
    fireEvent.click(within(props).getByRole('button', {name: 'Align center'}));
    expect(last()).not.toHaveProperty('align');
  });
});

describe('crop and align', () => {
  const clip: Clip = {id: 'v', track: 'v1', start: 0, dur: 1, media: 'm', scale: 0.5};
  it('boxes only what is left of a cropped picture, mirrored with it', () => {
    const cropped = {...clip, crop: {left: 0.2, bottom: 0.5}};
    expect(boxOf(cropped, [1920, 1080], 1280, 720)).toMatchObject({cx: 64, cy: -90, w: 512, h: 180});
    expect(boxOf({...cropped, flip_h: true, flip_v: true}, [1920, 1080], 1280, 720)).toMatchObject({cx: -64, cy: 90});
  });

  it('puts the outline of the box against an edge, turned boxes included', () => {
    const b = boxOf(clip, [1920, 1080], 1280, 720); // 640 × 360
    expect(alignTo(clip, b, 'left', 1280, 720)).toEqual({x: -320, y: 0});
    expect(alignTo(clip, b, 'bottom', 1280, 720)).toEqual({x: 0, y: 180});
    const turned = {...clip, rotation: 90};
    expect(alignTo(turned, boxOf(turned, [1920, 1080], 1280, 720), 'left', 1280, 720)).toEqual({x: -460, y: 0}); // 360 wide now
    const moved = {...clip, x: 50, y: 70};
    expect(alignTo(moved, boxOf(moved, [1920, 1080], 1280, 720), 'hcenter', 1280, 720)).toEqual({x: 0, y: 70});
  });
});
