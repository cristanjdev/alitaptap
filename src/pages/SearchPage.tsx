import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { memorialPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { Lantern, SearchResult } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { LanternRopes, type HungPet } from '../components/LanternRopes.tsx';
import { Loading } from '../components/Loading.tsx';
import { useT } from '../i18n.ts';
import { useAsync, useTitle } from '../lib/hooks.ts';

/** Two ropes of pets to meet before anyone searches, from the park with the most lanterns: others each day. */
const TO_MEET = 14;

async function petsToMeet(): Promise<Lantern[]> {
  const { parks } = await api.parks();
  const park = parks.reduce((most, one) => (one.lanterns > most.lanterns ? one : most));
  if (park.lanterns === 0) return [];
  const day = Math.floor(Date.parse(manilaDay()) / 86_400_000);
  const { lanterns } = await api.grove(park.code, day % (park.groves ?? 1));
  const from = (day * TO_MEET) % Math.max(1, lanterns.length);
  return [...lanterns.slice(from), ...lanterns.slice(0, from)].slice(0, TO_MEET);
}

export default function SearchPage() {
  const { t, lang } = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const q = (params.get('q') ?? '').trim().slice(0, 40);
  const searching = q.length >= 2;
  const [draft, setDraft] = useState(q);
  const results = useAsync<SearchResult[]>(() => (searching ? api.search(q) : Promise.resolve([])), [q]);
  const meet = useAsync<Lantern[]>(() => (searching ? Promise.resolve([]) : petsToMeet()), [searching]);

  useEffect(() => setDraft(q), [q]);
  useTitle(`${t('search.title')} · Alitaptap`);

  const found = useMemo(
    () =>
      results.data?.map((pet): HungPet => ({
        key: pet.slug,
        name: pet.name,
        to: memorialPath(pet.slug, lang),
        pet,
        note: placeName(pet.place) ?? undefined,
      })) ?? [],
    [results.data, lang],
  );
  const others = useMemo(
    () => meet.data?.map((pet): HungPet => ({ key: pet.slug, name: pet.name, to: memorialPath(pet.slug, lang), pet })) ?? [],
    [meet.data, lang],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (next.length >= 2) navigate(withLang(`/search?q=${encodeURIComponent(next)}`, lang));
  };

  return (
    <div className="page-light">
      <main id="main" className="ropes-page">
        <header className="ropes-head">
          <h1>{t('search.title')}</h1>
          <form role="search" className="ropes-search" onSubmit={submit}>
            <div className="park-filter-field">
              <Icon name="search" size={20} />
              <label htmlFor="search-q" className="visually-hidden">{t('home.findLabel')}</label>
              <input
                id="search-q"
                type="search"
                // Ready to type when you come from the menu; not over results you are reading.
                autoFocus={q === ''}
                placeholder={t('home.findPlaceholder')}
                value={draft}
                maxLength={40}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="btn btn-gold">{t('header.search')}</button>
            </div>
          </form>
        </header>

        <div className="park-list">
          {!searching ? (
            others.length > 0 && <LanternRopes pets={others} most={2} />
          ) : results.status === 'loading' ? (
            <Loading />
          ) : results.status === 'error' ? (
            <div className="notice">
              <h1>{t('errors.loadFailed')}</h1>
              <p>{t(`errors.${errorKey(results.error)}`)}</p>
              <button type="button" className="btn btn-dark" onClick={results.retry}>{t('errors.retry')}</button>
            </div>
          ) : (
            <section aria-labelledby="search-results">
              <h2 id="search-results" className="visually-hidden">{t('search.resultsFor', { q })}</h2>
              {found.length === 0 ? (
                <div className="park-list-empty">
                  <p>{t('search.none', { q })}</p>
                  <Link to={withLang('/', lang)} className="btn btn-outline">{t('nav.islands')}</Link>
                </div>
              ) : (
                <LanternRopes key={q} pets={found} />
              )}
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
