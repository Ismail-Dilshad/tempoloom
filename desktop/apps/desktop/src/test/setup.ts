import '@testing-library/jest-dom/vitest';
import {afterEach} from 'vitest';
import {cleanup} from '@testing-library/react';
import {resetEditor} from '@/app/store';
import {useChats} from '@/features/assistant/chats';

// each test starts from an empty page (automatic only when Vitest globals are on)
afterEach(cleanup);
// and from a new window's view state (the editor's store outlives a render)
afterEach(resetEditor);
// and with no Ask AI chats
afterEach(() => {
  useChats.setState({project: null, chats: [], active: null, draft: '', refs: []});
  Object.keys(localStorage).filter(k => k.startsWith('cutecut.ai.')).forEach(k => localStorage.removeItem(k));
});

// jsdom has no canvas: drawing code gets no context and skips, without jsdom's "not implemented" noise.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

// jsdom does not implement the dialog top layer. Expose the native open state to DOM tests.
HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
HTMLDialogElement.prototype.close ??= function () { this.open = false; };
