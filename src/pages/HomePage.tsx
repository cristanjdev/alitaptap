import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { ISLAND_PARKS, PLACES, placeName, type ParkLayout, type Place } from '../../shared/places.ts';
import type { DatesTodayItem } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { useT } from '../i18n.ts';
import { useAsync, useNarrow, useTitle } from '../lib/hooks.ts';
import { IslandsMap } from './IslandsMap.tsx';

export default function HomePage() {
  const { t, lang } = useT();
  const narrow = useNarrow();
  useTitle(`${t('brand')} · ${t('home.title')}`);
  // Moderators choose province parks or island parks; until we know, the map assumes provinces.
  const parks = useAsync(() => api.parks(), []);
  const layout: ParkLayout | null = parks.status === 'ready' ? parks.data!.layout : parks.status === 'error' ? 'province' : null;

  return (
    <>
      <main id="main" className="home">
        {narrow ? (
          // Phone (design: Phone-Home): the title over the dusk sky, the islands, then a
          // pearl sheet with today's dates and "Make a memorial". The header has search.
          <div className="home-phone">
            <div className="home-phone-intro">
              <h1 id="home-title">{t('home.title')}</h1>
              <p>{t('home.intro')}</p>
            </div>
            <IslandsMap layout={layout ?? 'province'} />
            <div className="home-sheet">
              <DatesToday chips />
              <div className="home-sheet-actions">
                <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg grow">{t('header.makeMemorial')}</Link>
                <Link to={withLang('/#all-parks', lang)} className="icon-button outline" aria-label={t('home.showList')}>
                  <Icon name="list" />
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="home-hero">
            <section className="home-panel" aria-labelledby="home-title">
              <div>
                <h1 id="home-title">{t('home.title')}</h1>
                <p className="lead">{t('home.intro')}</p>
              </div>
              <FindForm />
              <DatesToday />
              <RememberCard />
            </section>
            <IslandsMap layout={layout ?? 'province'} />
          </div>
        )}
        <AllParks layout={layout} />
      </main>
      <Footer />
    </>
  );
}

function FindForm() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    if (q.length >= 2) navigate(withLang(`/search?q=${encodeURIComponent(q)}`, lang));
  };
  return (
    <form role="search" className="find-form" onSubmit={submit}>
      <label htmlFor="home-find" className="field-label">{t('home.findLabel')}</label>
      <div className="find-row">
        <input
          id="home-find"
          type="search"
          placeholder={t('home.findPlaceholder')}
          value={query}
          maxLength={40}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="icon-button dark" aria-label={t('header.search')}>
          <Icon name="search" />
        </button>
      </div>
    </form>
  );
}

/** Today's 9th nights, 40th days and birthdays: rows with a Light button, or on phones chips. */
function DatesToday({ chips = false }: { chips?: boolean }) {
  const { t, lang } = useT();
  const dates = useAsync(() => api.datesToday(), []);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const light = async (item: DatesTodayItem) => {
    setBusy(item.slug);
    try {
      const result = await api.light(item.slug);
      setNotice(t(result.lit ? 'park.lit' : 'memorial.alreadyLit', { name: item.name }));
    } catch (error) {
      setNotice(t(`errors.${errorKey(error)}`));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="dates-today" className="dates-today">
      <h2 id="dates-today" className="eyebrow">{t('home.datesToday')}</h2>
      {dates.status === 'loading' && <p className="muted" role="status">…</p>}
      {dates.status === 'error' && (
        <p className="muted">
          {t('errors.loadFailed')}{' '}
          <button type="button" className="link-button" onClick={dates.retry}>{t('errors.retry')}</button>
        </p>
      )}
      {dates.status === 'ready' && dates.data!.length === 0 && <p className="muted">{t('home.noDates')}</p>}
      {chips && dates.status === 'ready' && dates.data!.length > 0 && (
        <ul className="date-chips">
          {dates.data!.slice(0, 5).map((item) => (
            <li key={item.slug}>
              <Link to={memorialPath(item.slug, lang)} className="date-chip">
                <GoldDot />
                {item.name} · {t(`dates.${item.kinds[0]!}`)}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!chips && dates.status === 'ready' && dates.data!.length > 0 && (
        <ul className="pet-rows">
          {dates.data!.slice(0, 5).map((item) => (
            <li key={item.slug} className="pet-row">
              <PetPortrait slug={item.slug} species={item.species} photo={item.photo} alt="" size={48} className="rounded" />
              <div className="pet-row-text">
                <Link to={memorialPath(item.slug, lang)} className="pet-row-name">{item.name}</Link>
                <div className="pet-row-meta">
                  {[t(`dates.${item.kinds[0]!}`), placeName(item.place)].filter(Boolean).join(' · ')}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-light-firefly"
                onClick={() => light(item)}
                disabled={busy === item.slug}
                aria-label={t('home.lightFor', { name: item.name })}
              >
                <GoldDot />
                {t('memorial.light')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!chips && <p className="action-notice" role="status" aria-live="polite">{notice}</p>}
    </section>
  );
}

function RememberCard() {
  const { t, lang } = useT();
  return (
    <div className="remember-card">
      <h2>{t('home.rememberTitle')}</h2>
      <p>{t('home.rememberBody')}</p>
      <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg">{t('header.makeMemorial')}</Link>
    </div>
  );
}

const GROUPS: { key: 'luzon' | 'metroManila' | 'visayas' | 'mindanao' | 'elsewhere'; places: (p: Place) => boolean }[] = [
  { key: 'luzon', places: (p) => p.group === 'luzon' && !p.ncr },
  { key: 'metroManila', places: (p) => p.ncr },
  { key: 'visayas', places: (p) => p.group === 'visayas' },
  { key: 'mindanao', places: (p) => p.group === 'mindanao' },
  { key: 'elsewhere', places: (p) => p.group === 'elsewhere' },
];

function AllParks({ layout }: { layout: ParkLayout | null }) {
  const { t, lang } = useT();
  return (
    <section id="all-parks" className="all-parks" aria-labelledby="all-parks-title">
      <h2 id="all-parks-title">{t('home.allParks')}</h2>
      {layout === 'island' && (
        <>
          <p className="muted">{t('home.allParksIntroIsland')}</p>
          <ul className="park-links island-park-links">
            {ISLAND_PARKS.map((park) => (
              <li key={park.code}>
                <Link to={parkPath(park.code, lang)}>{park.name}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {layout === 'province' && <p className="muted">{t('home.allParksIntro')}</p>}
      {layout === 'province' && <div className="park-groups">
        {GROUPS.map((group) => (
          <section key={group.key} aria-labelledby={`parks-${group.key}`} className={`park-group park-group-${group.key}`}>
            <h3 id={`parks-${group.key}`}>{t(`home.${group.key}`)}</h3>
            <ul className="park-links">
              {PLACES.filter(group.places).map((place) => (
                <li key={place.code}>
                  <Link to={parkPath(place.code, lang)}>{place.name}</Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>}
    </section>
  );
}
