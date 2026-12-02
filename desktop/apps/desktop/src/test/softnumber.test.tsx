// The number field of the details panel and the settings popups: empty on click to type at once, the value back
// when left empty or on Escape, and a typed number saved on Enter or when left.
import {describe, expect, it, vi} from 'vitest';
import {fireEvent, render, screen} from '@testing-library/react';
import {SoftNumber} from '@/ui/SoftNumber';

function setup() {
  const onCommit = vi.fn();
  const onInput = vi.fn();
  render(<SoftNumber id="n" label="Scale" value={100} min={0} max={400} step={1} onCommit={onCommit} onInput={onInput} />);
  return {box: screen.getByRole('spinbutton', {name: 'Scale'}) as HTMLInputElement, onCommit, onInput};
}

describe('the soft number field', () => {
  it('empties when clicked, showing the value faintly, and puts it back when left untouched', () => {
    const {box, onCommit} = setup();
    expect(box.value).toBe('100');
    fireEvent.focus(box);
    expect(box.value).toBe('');
    expect(box).toHaveAttribute('placeholder', '100');
    fireEvent.blur(box);
    expect(box.value).toBe('100');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('saves a typed number on Enter, or when left', () => {
    const {box, onCommit, onInput} = setup();
    fireEvent.focus(box);
    fireEvent.change(box, {target: {value: '250'}});
    expect(onInput).toHaveBeenLastCalledWith(250);
    fireEvent.keyDown(box, {key: 'Enter'});
    expect(onCommit).toHaveBeenLastCalledWith(250);
    fireEvent.focus(box);
    fireEvent.change(box, {target: {value: '30'}});
    fireEvent.blur(box);
    expect(onCommit).toHaveBeenLastCalledWith(30);
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('Escape puts the value back without saving', () => {
    const {box, onCommit} = setup();
    fireEvent.focus(box);
    fireEvent.change(box, {target: {value: '7'}});
    fireEvent.keyDown(box, {key: 'Escape'});
    fireEvent.blur(box);
    expect(box.value).toBe('100');
    expect(onCommit).not.toHaveBeenCalled();
  });
});
