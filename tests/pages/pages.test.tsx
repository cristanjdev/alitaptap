import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { draw, signedIn } from './render.ts';
import type { DateKind, DatesTodayItem } from '../../shared/types.ts';
import { Header } from '../../src/components/Header.tsx';
import { LanternRopes, type HungPet } from '../../src/components/LanternRopes.tsx';
import { ParkKeys, ParkSheet, ParkSign } from '../../src/components/ParkSign.tsx';
import AccountPage from '../../src/pages/AccountPage.tsx';
import DatesTodayPage from '../../src/pages/DatesTodayPage.tsx';
import EditPage from '../../src/pages/EditPage.tsx';
import FamilyPage from '../../src/pages/FamilyPage.tsx';
import HomePage from '../../src/pages/HomePage.tsx';
import HowPage from '../../src/pages/HowPage.tsx';
import InfoPage, { NotFoundPage, type InfoKey } from '../../src/pages/InfoPage.tsx';
import InvitePage from '../../src/pages/InvitePage.tsx';
import MakePage from '../../src/pages/MakePage.tsx';
import MemorialPage from '../../src/pages/MemorialPage.tsx';
import RemindersOffPage from '../../src/pages/RemindersOffPage.tsx';
import SearchPage from '../../src/pages/SearchPage.tsx';

const LOADING = 'loading';

it('the loading state finds its drawing, screen and words in index.html', () => {
  const page = readFileSync('index.html', 'utf8');
  const code = readFileSync('src/components/Loading.tsx', 'utf8');
  const needed = [...code.matchAll(/(?:href="#|getElementById\(')([\w-]+)/g)].map((match) => match[1]);
  expect(needed).toHaveLength(4);
  for (const id of needed) expect(page.split(`id="${id}"`)).toHaveLength(2);
});

describe('pages, as they first appear', () => {
  it.each([
    ['home', HomePage, '/', '/', 'Choose an island to walk'],
    ['make a memorial', MakePage, '/make', '/make', 'Start with a photo'],
    ['search', SearchPage, '/search', '/search', 'Find a Pet'],
    ['how it works', HowPage, '/how-it-works', '/how-it-works', 'Friends Visit'],
    ['not found', NotFoundPage, '/nowhere', '*', 'This page wandered off'],
    ['dates today', DatesTodayPage, '/dates-today', '/dates-today', LOADING],
    ['a memorial', MemorialPage, '/m/bantay-b3sw5h', '/m/:slug', LOADING],
    ['an invitation', InvitePage, '/invite/abc', '/invite/:token', LOADING],
    ['stop reminders', RemindersOffPage, '/reminders/off/abc?s=1', '/reminders/off/:id', LOADING],
  ] as const)('%s', (_name, page, path, pattern, text) => {
    signedIn(false);
    expect(draw(page, path, pattern)).toContain(text);
  });

  it.each(['about', 'privacy', 'terms'] satisfies InfoKey[])('the %s page has its text', (key) => {
    const html = draw(() => <InfoPage page={key} />);
    expect(html).toMatch(/<h1>[^<.]+<\/h1>/);
    expect(html).toMatch(/<p>[^<]{20,}<\/p>/);
  });

  it('the account page asks to sign in, and loads your memorials once you have', () => {
    signedIn(false);
    const signIn = draw(AccountPage, '/sign-in');
    expect(signIn).toContain('type="email"');
    expect(signIn).toContain('type="password"');
    signedIn(true);
    expect(draw(AccountPage, '/sign-in')).not.toContain('type="password"');
  });

  it.each([
    ['changing a memorial', EditPage, '/edit/:slug'],
    ['family', FamilyPage, '/family/:slug'],
  ] as const)('%s asks to sign in first', (_name, page, pattern) => {
    signedIn(false);
    expect(draw(page, pattern.replace(':slug', 'bantay-b3sw5h'), pattern)).toContain('type="password"');
  });

  it('the header leads to finding a pet, and marks the page you are on', () => {
    signedIn(false);
    const html = draw(() => <Header dark />, '/search');
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Find a pet<\/a>/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).not.toContain('<input');
  });

  it('the language is one closed globe button that says which language is on', () => {
    signedIn(false);
    expect(draw(() => <Header dark />, '/search')).toMatch(/aria-expanded="false"[^>]*aria-label="Language: English"/);
    const filipino = draw(() => <Header dark />, '/fil/search');
    expect(filipino).toContain(': Filipino"');
    expect(filipino).not.toContain('id="lang-list"');
  });

  it('works under /fil too', () => {
    signedIn(false);
    expect(draw(MakePage, '/fil/make', '/fil/make')).not.toBe('');
  });
});

it('pets hang on a rope: the day in gold, a dark lantern where a pet can still come', () => {
  const pet = (name: string): HungPet => ({ key: name, name, to: `/m/${name}`, pet: { slug: name, species: 'aspin', photo: null }, note: '2014 – 2025' });
  const html = draw(() => (
    <LanternRopes
      pets={[
        { ...pet('Choco'), days: ['12th Birthday', 'Adoption Day'], note: undefined },
        { ...pet('Bantay'), foot: <button type="button">Light</button> },
        { key: 'make', name: 'Make a Memorial', to: '/make', pet: null },
      ]}
    />
  ));
  expect(html.match(/hung-name">[^<]+/g)).toEqual(['hung-name">Choco', 'hung-name">Bantay', 'hung-name">Make a Memorial']);
  expect(html.match(/hung-day">[^<]+/g)).toEqual(['hung-day">12th Birthday', 'hung-day">Adoption Day']);
  expect(html.match(/hung-years">[^<]+/g)).toEqual(['hung-years">2014 – 2025']);
  expect(html.match(/hung-lantern is-(today|dark)/g)).toEqual(['hung-lantern is-today', 'hung-lantern is-dark']);
  // A button may not stand inside a link.
  expect(html).toMatch(/<\/a><div class="hung-foot"><button type="button">Light</);
});

describe("the park's sign", () => {
  const pet = (name: string, kind: DateKind): DatesTodayItem =>
    ({ slug: `${name.toLowerCase()}-b3sw5h`, name, species: 'aspin', place: 'sulu', photo: null, kinds: [kind] });
  const nothing = () => undefined;
  const sign = { title: 'Mindanao Island Park', empty: null, onWalk: nothing, onList: nothing, children: null };
  const pets = [pet('Tisoy', 'fortieth_day'), pet('Bantay', 'birthday')];
  const EMPTY = 'No lanterns here yet.';

  it('has a way to walk to each pet remembered today, and to see them all', () => {
    const html = draw(() => <ParkSign {...sign} id="s" today={pets} away={false} onPoint={nothing} />);
    expect(html).toContain("Walk there to Bantay's lantern");
    // Pointed at, a photo says the name and "Walk there", and nothing else.
    expect(html).toMatch(/park-sign-plate"><strong>Bantay<\/strong><span class="park-sign-go">Walk there<svg/);
    expect(html).toMatch(/data-place="1"[^>]*>.*?Tisoy's lantern/);
    expect(html).not.toMatch(/\d+ trees?/);
    expect(html).toContain('>Dates Today<');
    expect(html).toContain('See all');
    expect(html).not.toContain('No lanterns here yet.');
  });

  it('hangs three photos at most, and on a phone says what each is remembered for', () => {
    const many = [...pets, pet('Luna', 'birthday'), pet('Muning', 'undas')];
    expect(draw(() => <ParkSign {...sign} id="s" today={many} away={false} onPoint={nothing} />)).not.toContain('Muning');
    const phone = draw(() => <ParkSheet {...sign} id="s" today={many} hint={null} open onClose={nothing} />);
    expect(phone).toMatch(/<strong>Tisoy<\/strong><span class="park-sheet-kind">40th day</);
    expect(phone).not.toContain('Muning');
  });

  it('says so on a day without dates, and nothing before it knows', () => {
    const none = draw(() => <ParkSign {...sign} id="s" today={[]} away={false} onPoint={nothing} />);
    expect(none).toContain('>No Dates Today<');
    expect(none).toContain('See all');
    expect(none).not.toContain('No lanterns here yet.');
    expect(draw(() => <ParkSheet {...sign} id="s" today={null} hint={null} open onClose={nothing} />)).not.toContain('Dates Today');
  });

  it('offers to make a memorial in a park without lanterns, on a phone too', () => {
    for (const html of [
      draw(() => <ParkSign {...sign} empty={EMPTY} id="s" today={[]} away={false} onPoint={nothing} />),
      draw(() => <ParkSheet {...sign} empty={EMPTY} id="s" today={[]} hint={null} open onClose={nothing} />),
    ]) {
      expect(html).toContain('No lanterns here yet.');
      expect(html).toContain('href="/make"');
      expect(html).not.toContain('See all');
    }
  });

  it('says how to move by keys, or by thumb on a touch screen', () => {
    expect(draw(() => <ParkKeys shown touch={false} />)).toMatch(/<kbd>W A S D<\/kbd>Walk/);
    expect(draw(() => <ParkKeys shown touch />)).toContain('Thumb stick to walk');
  });
});
