import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { memorialPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { SearchResult } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { Loading } from '../components/Loading.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { useT } from '../i18n.ts';
import { useAsync, useTitle } from '../lib/hooks.ts';

export default function SearchPage() {
  const { t, lang } = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const q = (params.get('q') ?? '').trim().slice(0, 40);
  const [draft, setDraft] = useState(q);
  const results = useAsync<SearchResult[]>(() => (q.length >= 2 ? api.search(q) : Promise.resolve([])), [q]);

  useEffect(() => setDraft(q), [q]);
  useTitle(`${t('search.title')} · Alitaptap`);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (next.length >= 2) navigate(withLang(`/search?q=${encodeURIComponent(next)}`, lang));
  };

  return (
    <div className="page-light">
      <main id="main" className="page-shell">
        <header className="page-hero">
          <div className="page-hero-inner">
            <div className="page-hero-title">
              <h1>{t('search.title')}</h1>
              <p className="page-hero-lead">{t('search.hint')}</p>
            </div>
            <form role="search" className="find-form search-hero-form" onSubmit={submit}>
              <label htmlFor="search-q" className="visually-hidden">{t('home.findLabel')}</label>
              <div className="find-row">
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
                <button type="submit" className="icon-button dark" aria-label={t('header.search')}>
                  <Icon name="search" />
                </button>
              </div>
            </form>
          </div>
        </header>

        <div className="page-wide search-body">
          {q.length < 2 ? null : results.status === 'loading' ? (
            <Loading />
          ) : results.status === 'error' ? (
            <div className="notice">
              <h1>{t('errors.loadFailed')}</h1>
              <p>{t(`errors.${errorKey(results.error)}`)}</p>
              <button type="button" className="btn btn-dark" onClick={results.retry}>{t('errors.retry')}</button>
            </div>
          ) : (
            <section aria-labelledby="search-results">
              <div className="search-results-head">
                <h2 id="search-results" className="eyebrow">{t('search.resultsFor', { q })}</h2>
                <span className="park-list-count">{t('park.lanterns', { count: results.data!.length })}</span>
              </div>
              {results.data!.length === 0 ? (
                <div className="park-list-empty">
                  <GoldDot />
                  <p>{t('search.none', { q })}</p>
                  <Link to={withLang('/', lang)} className="btn btn-outline">{t('park.backToIslands')}</Link>
                </div>
              ) : (
                <ul className="lantern-list">
                  {results.data!.map((pet) => (
                    <li key={pet.slug}>
                      <Link to={memorialPath(pet.slug, lang)} className="lantern-card">
                        <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={60} className="rounded" />
                        <span className="lantern-card-text">
                          <span className="lantern-card-name">{pet.name}</span>
                          <span className="muted">{[t(`species.${pet.species}`), placeName(pet.place)].filter(Boolean).join(' · ')}</span>
                        </span>
                        <Icon name="chevron-right" size={18} className="lantern-card-arrow" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
