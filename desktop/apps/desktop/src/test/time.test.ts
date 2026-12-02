// Times to the millisecond (the timeline's clock, ruler and drag times), and reading a typed time.
import {describe, expect, it} from 'vitest';
import {parseTime, precise} from '@/lib/time';

describe('times to the millisecond', () => {
  it('writes minutes, seconds and milliseconds, past an hour with the hours', () => {
    expect(precise(0)).toBe('00:00.000');
    expect(precise(62.5)).toBe('01:02.500');
    expect(precise(3725.0456)).toBe('1:02:05.046');
    expect(precise(1.25, 1)).toBe('00:01.2');
    expect(precise(1.25, 0)).toBe('00:01');
  });

  it('reads seconds, minutes and hours as typed, and nothing else', () => {
    expect(parseTime('62.5')).toBe(62.5);
    expect(parseTime('1:02.5')).toBe(62.5);
    expect(parseTime(' 0:01:02.500 ')).toBe(62.5);
    expect(parseTime('.25')).toBe(0.25);
    expect(parseTime('00:01:02:15', 30)).toBe(62.5);
    expect(parseTime('00:01:02:15')).toBeNull();
    for (const bad of ['', 'abc', '1:2:3:4', '1.5:20', '-3']) expect(parseTime(bad)).toBeNull();
  });
});
