// The top bar's remembered layout.
import {describe, expect, it} from 'vitest';
import {savedLayout, saveLayout} from '@/features/topbar/bar';

describe('the top bar', () => {
  it('remembers the layout, and starts on Default', () => {
    localStorage.setItem('editor-layout', 'nonsense');
    expect(savedLayout()).toBe('default');
    saveLayout('media');
    expect(savedLayout()).toBe('media');
    localStorage.removeItem('editor-layout');
  });
});
