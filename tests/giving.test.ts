import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { givenThisHour, rememberGiven } from '../src/lib/giving.ts';

describe('what this visitor gave this hour', () => {
  let kept: Record<string, string>;
  beforeEach(() => {
    kept = {};
    vi.useFakeTimers({ now: new Date('2026-12-28T10:55:00Z') });
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is kept for each pet and each kind', () => {
    rememberGiven('potpot', 'light');
    expect(givenThisHour('potpot', 'light')).toBe(true);
    expect(givenThisHour('potpot', 'sampaguita')).toBe(false);
    expect(givenThisHour('bruno', 'light')).toBe(false);
  });

  it('ends with the hour of the clock, as on the server', () => {
    rememberGiven('potpot', 'light');
    vi.setSystemTime(new Date('2026-12-28T10:59:59Z'));
    expect(givenThisHour('potpot', 'light')).toBe(true);
    vi.setSystemTime(new Date('2026-12-28T11:00:00Z'));
    expect(givenThisHour('potpot', 'light')).toBe(false);
    rememberGiven('bruno', 'light');
    expect(Object.values(kept)[0]).not.toContain('potpot');
  });

  it('does without the storage when it is broken or closed', () => {
    kept['alitaptap.given'] = '{broken';
    expect(givenThisHour('potpot', 'light')).toBe(false);
    vi.stubGlobal('window', { get localStorage() { throw new Error('closed'); } });
    expect(() => rememberGiven('potpot', 'light')).not.toThrow();
    expect(givenThisHour('potpot', 'light')).toBe(false);
  });
});
