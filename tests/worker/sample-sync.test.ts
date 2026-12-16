import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockStore } from '../../worker/mock-store.ts';
import { followAdminParks } from '../../worker/sample-sync.ts';

const ADMIN = 'http://localhost:5175/api/sample/parks';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the public sample server following the admin one', () => {
  it('takes on the admin app’s layout and closed parks, and opens them again', async () => {
    vi.useFakeTimers();
    const store = new MockStore();
    let answer: unknown = { layout: 'island', closed: ['visayas'] };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(answer)));

    await followAdminParks(store, ADMIN);
    const list = await store.parkList();
    expect(list.layout).toBe('island');
    expect(list.parks.find((p) => p.code === 'visayas')?.open).toBe(false);
    expect((await store.getPark('abra'))?.place).toBe('luzon');

    // Asked again only after a pause.
    answer = { layout: 'province', closed: [] };
    await followAdminParks(store, ADMIN);
    expect((await store.parkList()).layout).toBe('island');
    vi.advanceTimersByTime(2500);
    await followAdminParks(store, ADMIN);
    expect(store.parkSettings()).toEqual({ layout: 'province', closed: [] });
  });

  it('keeps its own settings when the admin app is not running or answers nonsense', async () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(10_000);
    const store = new MockStore();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('connection refused'); }));
    await followAdminParks(store, ADMIN);
    expect(store.parkSettings()).toEqual({ layout: 'province', closed: [] });

    vi.advanceTimersByTime(2500);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ layout: 'moon', closed: 'all' })));
    await followAdminParks(store, ADMIN);
    expect(store.parkSettings()).toEqual({ layout: 'province', closed: [] });
  });
});
