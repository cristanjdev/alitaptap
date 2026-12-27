import { afterEach, describe, expect, it } from 'vitest';
import type { Grove, MadeMemorial, Memorial, ParkList, ParkSummary } from '../../shared/types.ts';
import { Browser, memorialForm } from './helpers.ts';
import { moderator as reviewer, StaffBrowser, superadmin } from './staff-helpers.ts';

const BANTAY = 'bantay-b3sw5h';


const read = async (path: string) => (await new Browser().call(path)).body;

// The sample store lives as long as this test file: put the parks back after every test.
afterEach(async () => {
  const admin = await superadmin();
  await admin.call('/api/parks/layout', { json: { layout: 'province' } });
  for (const park of ['batanes', 'luzon']) {
    await admin.call('/api/parks/open', { json: { park, open: true } });
  }
});

describe('park layouts', () => {
  it('start as one park per province', async () => {
    const list = (await read('/api/parks')) as ParkList;
    expect(list.layout).toBe('province');
    expect(list.parks).toHaveLength(101);
    expect(list.parks.find((p) => p.code === 'cebu')).toEqual({ code: 'cebu', open: true, lanterns: 50, trees: 50, groves: 1 });
  });

  it('are switched by superadmins only, in the admin app', async () => {
    expect((await new StaffBrowser().call('/api/parks')).status).toBe(401);
    // The public site has no staff routes at all now.
    const owner = new Browser();
    await owner.signIn('parks-owner@example.com');
    expect((await owner.call('/api/admin/parks/layout', { method: 'POST', json: { layout: 'island' } })).status).toBe(404);
    const mod = await reviewer();
    expect((await mod.call('/api/parks')).status).toBe(403);
    expect((await mod.call('/api/parks/layout', { json: { layout: 'island' } })).status).toBe(403);

    const admin = await superadmin();
    expect((await admin.call('/api/parks/layout', { json: { layout: 'galaxy' } })).status).toBe(400);
    expect((await admin.call('/api/parks/open', { json: { park: 'atlantis', open: false } })).status).toBe(400);
    expect((await admin.call('/api/parks/open', { json: { park: 'cebu', open: 'no' } })).status).toBe(400);
  });

  it('move nobody: island parks show the same pets, and switching back restores every slot', async () => {
    const before = ((await read(`/api/memorials/${BANTAY}`)) as Memorial).lantern;
    const admin = await superadmin();
    const switched = await admin.call('/api/parks/layout', { json: { layout: 'island' } });
    expect((switched.body as ParkList).parks.map((p) => p.code)).toEqual(['elsewhere', 'luzon', 'mindanao', 'visayas']);

    expect(((await read('/api/parks')) as ParkList).layout).toBe('island');
    expect(((await read(`/api/memorials/${BANTAY}`)) as Memorial).lantern).toMatchObject({ place: 'visayas' });
    // An old province link answers with its island park; the page follows it.
    expect((await read('/api/parks/cebu')) as ParkSummary).toMatchObject({ place: 'visayas', open: true });
    const grove = (await read('/api/parks/visayas/groves/0')) as Grove;
    expect(grove.lanterns.map((l) => l.slug)).toContain(BANTAY);
    expect(((await read('/api/dates-today?place=visayas')) as { slug: string }[]).map((d) => d.slug)).toContain(BANTAY);

    await admin.call('/api/parks/layout', { json: { layout: 'province' } });
    expect(((await read(`/api/memorials/${BANTAY}`)) as Memorial).lantern).toEqual(before);
    expect((await new Browser().call('/api/parks/visayas')).status).toBe(404);
  });

  it('close a park to new lanterns and hang the waiting memorials when it opens', async () => {
    const admin = await superadmin();
    const closed = await admin.call('/api/parks/open', { json: { park: 'batanes', open: false } });
    expect((closed.body as ParkList).parks.find((p) => p.code === 'batanes')).toMatchObject({ open: false });
    expect((await read('/api/parks/batanes')) as ParkSummary).toMatchObject({ open: false });

    const owner = new Browser();
    await owner.signIn('parks-owner2@example.com');
    const made = (await owner.call('/api/memorials', {
      method: 'POST',
      form: memorialForm({ name: 'Hintay', species: 'aspin', place: 'batanes', passed: '2026-12-07' }),
    })).body as MadeMemorial;
    expect(made.status).toBe('published');
    // The memorial is public; only its lantern waits.
    expect(((await read(`/api/memorials/${made.slug}`)) as Memorial).lantern).toBeNull();

    // Its island park is open, so in the island layout it already hangs.
    await admin.call('/api/parks/layout', { json: { layout: 'island' } });
    expect(((await read(`/api/memorials/${made.slug}`)) as Memorial).lantern).toMatchObject({ place: 'luzon' });
    await admin.call('/api/parks/layout', { json: { layout: 'province' } });

    await admin.call('/api/parks/open', { json: { park: 'batanes', open: true } });
    expect(((await read(`/api/memorials/${made.slug}`)) as Memorial).lantern).toMatchObject({ place: 'batanes' });
  });
});
