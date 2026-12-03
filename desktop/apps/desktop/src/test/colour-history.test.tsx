import {fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {ColourPicker} from '@/ui/ColourPicker';
import {gradientBackground, gradientTypes} from '@/lib/background';

const key = 'cutecut.recent-colours';
const solid = '#112233';
const choose = (name: string) => fireEvent.click(screen.getByRole('button', {name}));
const history = () => JSON.parse(localStorage.getItem(key) ?? '[]');
afterEach(() => localStorage.removeItem(key));

it.each(gradientTypes)('remembers a complete %s gradient and restores editable stops after reopening', type => {
  localStorage.setItem(key, JSON.stringify([solid]));
  const onChange = vi.fn();
  const preview = vi.fn();
  const picker = <ColourPicker id="background" label="Background" value={solid} allowGradient onChange={onChange} onPreview={preview} />;
  const first = render(picker);
  choose('Background');
  choose('Gradient');
  choose(type);
  choose('End colour');
  fireEvent.change(screen.getByLabelText('Hex colour'), {target: {value: '#abcdef'}});
  const paint = gradientBackground(type, solid, '#abcdef');
  expect(preview).toHaveBeenLastCalledWith(paint);
  choose('Use colour');
  expect(onChange).toHaveBeenLastCalledWith(paint);
  expect(history()).toEqual([paint, solid]);
  first.unmount();

  render(picker);
  choose('Background');
  const swatch = `${type} gradient, ${solid} to #abcdef`;
  choose(swatch);
  expect(screen.getByRole('button', {name: type})).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Hex colour')).toHaveValue(solid);
  choose('End colour');
  expect(screen.getByLabelText('Hex colour')).toHaveValue('#abcdef');
  choose('RGB');
  fireEvent.change(screen.getByLabelText('RGB colour'), {target: {value: '1, 2, 3'}});
  choose('Cancel');
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(preview).toHaveBeenLastCalledWith(null);
  expect(history()).toEqual([paint, solid]);

  choose('Background');
  choose(swatch);
  choose('Use colour');
  expect(history()).toEqual([paint, solid]);
});

it('keeps the eight latest valid fills and shows compatible swatches in solid-only controls', () => {
  const paint = gradientBackground('Radial', solid, '#ffffff');
  const colours = Array.from({length: 8}, (_, i) => '#00000' + i);
  localStorage.setItem(key, JSON.stringify([null, 'bad', paint, ...colours]));
  render(<ColourPicker id="outline" label="Outline" value={solid} onChange={vi.fn()} />);
  choose('Outline');
  const recents = within(screen.getByRole('group', {name: 'Recent colours'}));
  expect(recents.getAllByRole('button')).toHaveLength(7);
  expect(recents.queryByRole('button', {name: /gradient/i})).toBeNull();
  choose('Use colour');
  expect(history()).toEqual([solid, paint, ...colours.slice(0, 6)]);
});
