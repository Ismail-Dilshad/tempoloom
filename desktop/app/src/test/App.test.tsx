import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen, within} from '@testing-library/react';
import {App} from '@/app/App';
import {timecode} from '@/lib/sample';

describe('the editor window', () => {
  it('shows every area of the editor', () => {
    render(<App />);
    for (const area of ['Library', 'Player', 'Properties', 'Timeline']) {
      expect(screen.getByRole('region', {name: area})).toBeInTheDocument();
    }
    expect(screen.getByRole('complementary', {name: 'Assistant'})).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', {name: 'Editing mode'})).toBeInTheDocument();
  });

  it('marks the clips the AI changed until they are reviewed', () => {
    render(<App />);
    const timeline = screen.getByRole('region', {name: 'Timeline'});
    const marked = timeline.querySelectorAll('.tl-clip.ai');
    expect([...marked].map(c => c.textContent)).toEqual(['Meet Loom', 'intro-wide.mp4']);
  });

  it('selects a clip and shows its properties; closes and reopens the assistant', () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('region', {name: 'Timeline'})).getByRole('button', {name: 'team-talk.mp4'}));
    expect(within(screen.getByRole('region', {name: 'Properties'})).getByRole('heading', {name: 'team-talk.mp4'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Close the assistant'}));
    expect(screen.queryByRole('complementary', {name: 'Assistant'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: /Ask AI/}));
    expect(screen.getByRole('complementary', {name: 'Assistant'})).toBeInTheDocument();
  });

  it('writes timecodes as minutes, seconds and frames', () => {
    expect(timecode(0)).toBe('00:00:00');
    expect(timecode(65.5)).toBe('01:05:15');
  });
});
