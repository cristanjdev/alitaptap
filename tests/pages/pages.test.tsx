import { describe, expect, it } from 'vitest';
import { draw, signedIn } from './render.ts';
import { Header } from '../../src/components/Header.tsx';
import AccountPage from '../../src/pages/AccountPage.tsx';
import DatesTodayPage from '../../src/pages/DatesTodayPage.tsx';
import EditPage from '../../src/pages/EditPage.tsx';
import FamilyPage from '../../src/pages/FamilyPage.tsx';
import HomePage from '../../src/pages/HomePage.tsx';
import InfoPage, { NotFoundPage, type InfoKey } from '../../src/pages/InfoPage.tsx';
import InvitePage from '../../src/pages/InvitePage.tsx';
import MakePage from '../../src/pages/MakePage.tsx';
import MemorialPage from '../../src/pages/MemorialPage.tsx';
import RemindersOffPage from '../../src/pages/RemindersOffPage.tsx';
import SearchPage from '../../src/pages/SearchPage.tsx';

const LOADING = 'loading';

describe('pages, as they first appear', () => {
  it.each([
    ['home', HomePage, '/', '/', 'Choose an island to walk'],
    ['make a memorial', MakePage, '/make', '/make', 'Start with a photo'],
    ['search', SearchPage, '/search', '/search', 'Find a pet'],
    ['not found', NotFoundPage, '/nowhere', '*', 'This page wandered off'],
    ['dates today', DatesTodayPage, '/dates-today', '/dates-today', LOADING],
    ['a memorial', MemorialPage, '/m/bantay-b3sw5h', '/m/:slug', LOADING],
    ['an invitation', InvitePage, '/invite/abc', '/invite/:token', LOADING],
    ['stop reminders', RemindersOffPage, '/reminders/off/abc?s=1', '/reminders/off/:id', LOADING],
  ] as const)('%s', (_name, page, path, pattern, text) => {
    signedIn(false);
    expect(draw(page, path, pattern)).toContain(text);
  });

  it.each(['about', 'how', 'privacy', 'terms'] satisfies InfoKey[])('the %s page has its text', (key) => {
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
