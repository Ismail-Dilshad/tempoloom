import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {App} from '@/app/App';
import {APP_NAME} from '@/app/brand';

describe('the editor window', () => {
  it('shows every area of the web editor, with the CuteCut name and logo', () => {
    const {container} = render(<App />);
    for (const area of ['Media library', 'Player', 'Details and clip properties', 'Timeline']) {
      expect(screen.getByRole('region', {name: area})).toBeInTheDocument();
    }
    // Ask AI stays closed until asked for
    expect(screen.queryByRole('complementary', {name: 'Ask AI'})).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Ask AI'})).toHaveAttribute('aria-expanded', 'false');
    expect(APP_NAME).toBe('CuteCut');
    expect(container.querySelector('.ed-top-brand')).toHaveTextContent('CuteCut');
    expect(container.querySelector('.ed-top-brand img.ed-top-logo')).toHaveAttribute('src', '/brand/mark.svg');
    // the top bar is the window's title bar: full screen, it holds still, and it ends with the window buttons
    expect(container.querySelector('[data-tauri-drag-region]')).toBeNull();
    const win = screen.getByRole('group', {name: 'Window'});
    expect(within(win).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Minimize', 'Restore down', 'Close']);
  });

  it('switches library tabs and shows each tab’s categories', () => {
    render(<App />);
    const library = screen.getByRole('region', {name: 'Media library'});
    expect(within(library).getByRole('tab', {name: 'Media'})).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(within(library).getByRole('tab', {name: 'Text'}));
    expect(within(library).getByRole('tab', {name: 'Text'})).toHaveAttribute('aria-selected', 'true');
    expect(within(library).getByRole('heading', {level: 2})).toHaveTextContent('Text');
    const categories = within(library).getByRole('navigation', {name: 'Library categories'});
    expect(within(categories).getByRole('button', {name: 'Add text'})).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(categories).getByRole('button', {name: 'Text styles'}));
    expect(within(categories).getByRole('button', {name: 'Text styles'})).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens and closes Ask AI, and an idea fills the prompt', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', {name: 'Ask AI'}));
    expect(screen.getByRole('button', {name: 'Ask AI'})).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', {name: 'How can I make my opening hook stronger?'}));
    expect(screen.getByRole('textbox', {name: 'Tell the AI what to do'})).toHaveValue('How can I make my opening hook stronger?');
    fireEvent.click(screen.getByRole('button', {name: 'Close the panel'}));
    expect(screen.queryByRole('complementary', {name: 'Ask AI'})).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Ask AI'})).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', {name: 'Ask AI'}));
    expect(screen.getByRole('complementary', {name: 'Ask AI'})).toBeInTheDocument();
  });

  it('adds references to a message from the + menu, takes them off, and keeps them on the sent message', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', {name: 'Ask AI'}));
    const panel = () => screen.getByRole('complementary', {name: 'Ask AI'});
    const add = within(panel()).getByRole('button', {name: 'Add a reference'});
    fireEvent.click(add);
    const menu = screen.getByRole('menu', {name: 'Add a reference'});
    // nothing chosen on the timeline: no clips to add
    expect(within(menu).getByRole('menuitem', {name: 'Selected clip'})).toBeDisabled();
    fireEvent.click(within(menu).getByRole('menuitem', {name: 'Playhead at 00:00:00:00'}));
    expect(screen.queryByRole('menu', {name: 'Add a reference'})).not.toBeInTheDocument();
    const refs = within(panel()).getByRole('list', {name: 'References'});
    expect(refs).toHaveTextContent('00:00:00:00');
    // the same thing is not added twice, and a chip comes off with its x
    fireEvent.click(add);
    fireEvent.click(within(screen.getByRole('menu', {name: 'Add a reference'})).getByRole('menuitem', {name: 'Playhead at 00:00:00:00'}));
    expect(within(refs).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(within(refs).getByRole('button', {name: 'Remove 00:00:00:00'}));
    expect(within(panel()).queryByRole('list', {name: 'References'})).not.toBeInTheDocument();
    // sent with the message
    fireEvent.click(add);
    fireEvent.click(within(screen.getByRole('menu', {name: 'Add a reference'})).getByRole('menuitem', {name: 'Playhead at 00:00:00:00'}));
    const box = within(panel()).getByRole('textbox', {name: 'Tell the AI what to do'});
    fireEvent.change(box, {target: {value: 'Put a title here'}});
    fireEvent.keyDown(box, {key: 'Enter'});
    expect(within(panel()).queryByRole('list', {name: 'References'})).not.toBeInTheDocument();
    const sent = within(within(panel()).getByRole('list', {name: 'Messages'})).getByRole('listitem');
    expect(sent).toHaveTextContent('00:00:00:00');
    expect(sent).toHaveTextContent('Put a title here');
  });

  it('sends to a chat, starts new chats, switches and deletes them, and keeps them when the panel closes', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', {name: 'Ask AI'}));
    const panel = () => screen.getByRole('complementary', {name: 'Ask AI'});
    const box = () => within(panel()).getByRole('textbox', {name: 'Tell the AI what to do'});
    const send = within(panel()).getByRole('button', {name: 'Send'});
    // nothing to send, no chats yet, and a new chat is already on screen
    expect(send).toBeDisabled();
    expect(within(panel()).getByRole('button', {name: 'Chats'})).toBeDisabled();
    expect(within(panel()).getByRole('button', {name: 'New chat'})).toBeDisabled();
    // Enter sends; Shift+Enter does not
    fireEvent.change(box(), {target: {value: 'Make a summer recap'}});
    fireEvent.keyDown(box(), {key: 'Enter', shiftKey: true});
    expect(within(panel()).queryByRole('list', {name: 'Messages'})).not.toBeInTheDocument();
    fireEvent.keyDown(box(), {key: 'Enter'});
    expect(box()).toHaveValue('');
    expect(within(panel()).getByRole('list', {name: 'Messages'})).toHaveTextContent('Make a summer recap');
    await waitFor(() => expect(panel()).toHaveTextContent('The AI can’t answer yet'));
    fireEvent.change(box(), {target: {value: 'With calm guitar'}});
    fireEvent.submit(box().closest('form')!);
    expect(within(within(panel()).getByRole('list', {name: 'Messages'})).getAllByRole('listitem')).toHaveLength(2);
    // a new chat starts empty, and the first one is still in the list
    fireEvent.click(within(panel()).getByRole('button', {name: 'New chat'}));
    expect(within(panel()).getByRole('heading', {name: 'What are you working on?'})).toBeInTheDocument();
    fireEvent.change(box(), {target: {value: 'Cut the pauses'}});
    fireEvent.keyDown(box(), {key: 'Enter'});
    // closing and opening the panel keeps the chats
    fireEvent.click(within(panel()).getByRole('button', {name: 'Close the panel'}));
    fireEvent.click(screen.getByRole('button', {name: 'Ask AI'}));
    fireEvent.click(within(panel()).getByRole('button', {name: 'Chats'}));
    const list = screen.getByRole('dialog', {name: 'Chats'});
    expect(within(list).getAllByRole('listitem').map(x => x.querySelector('.cc-ai-row-title')?.textContent)).toEqual(['Cut the pauses', 'Make a summer recap']);
    fireEvent.click(within(list).getByRole('button', {name: /^Make a summer recap/}));
    expect(within(panel()).getByRole('list', {name: 'Messages'})).toHaveTextContent('With calm guitar');
    // deleting the chat on screen goes back to a new chat
    fireEvent.click(within(panel()).getByRole('button', {name: 'Chats'}));
    fireEvent.click(within(screen.getByRole('dialog', {name: 'Chats'})).getByRole('button', {name: 'Delete “Make a summer recap”'}));
    expect(within(panel()).getByRole('heading', {name: 'What are you working on?'})).toBeInTheDocument();
    expect(within(screen.getByRole('dialog', {name: 'Chats'})).getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows the new project’s details and an empty main track', () => {
    render(<App />);
    const details = screen.getByRole('region', {name: 'Details and clip properties'});
    expect(within(details).getByText('1280 × 720')).toBeInTheDocument();
    expect(within(screen.getByRole('region', {name: 'Timeline'})).getByText(/Drag media here and start creating/)).toBeInTheDocument();
  });
});
