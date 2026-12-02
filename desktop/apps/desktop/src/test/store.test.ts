// The editor's store: a new window's state, clips and cuts selected one or the other, setters that take a
// change of the value there, and the layout remembered.
import {describe, expect, it} from 'vitest';
import {useEditor} from '@/app/store';
import {savedLayout} from '@/features/topbar/bar';

describe('the editor store', () => {
  it('starts with Ask AI closed, nothing selected and the magnet and snap on', () => {
    expect(useEditor.getState()).toMatchObject({aiOpen: false, selection: [], cutId: null, magnet: true, snap: true, exporting: null});
  });

  it('selects clips or a cut, never both', () => {
    const s = () => useEditor.getState();
    s().setSelection(['a', 'b']);
    s().selectCut('c');
    expect(s()).toMatchObject({selection: [], cutId: 'c'});
    s().setSelection(['a']);
    expect(s()).toMatchObject({selection: ['a'], cutId: null});
    // leaving a cut keeps nothing selected
    s().selectCut(null);
    expect(s()).toMatchObject({selection: ['a'], cutId: null});
  });

  it('takes a change of the value there, and remembers the layout', () => {
    const s = () => useEditor.getState();
    s().setAiOpen(o => !o);
    expect(s().aiOpen).toBe(true);
    s().setExporting(0.2);
    s().setExporting(e => (e === null ? e : 0.5));
    expect(s().exporting).toBe(0.5);
    s().setLayout('media');
    expect(s().layout).toBe('media');
    expect(savedLayout()).toBe('media');
    s().setLayout('default');
  });

  it('is back to a new window after each test', () => {
    expect(useEditor.getState()).toMatchObject({aiOpen: false, exporting: null});
  });
});
