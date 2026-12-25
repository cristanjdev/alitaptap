import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { ISLAND_PARKS, PLACES, type ParkLayout, type Place } from '../../shared/places.ts';
import { api } from '../api.ts';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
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
  const lanternCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (parks.status === 'ready') {
      for (const p of parks.data!.parks) {
        if (p.lanterns > 0) map.set(p.code, p.lanterns);
      }
    }
    return map;
  }, [parks]);
  const totalLanterns = parks.status === 'ready'
    ? parks.data!.parks.reduce((sum, p) => sum + p.lanterns, 0)
    : 0;

  return (
    <>
      <main id="main" className="home">
        {narrow ? (
          // Phone (design: Phone-Home): the title over the dusk sky, the islands, then a
          // dusk sheet with today's dates (when any) and "Make a memorial". The header has search.
          <div className="home-phone">
            <div className="home-phone-intro">
              <h1 id="home-title">{t('home.title')}</h1>
              <p>{t('home.intro')}</p>
            </div>
            <IslandsMap layout={layout ?? 'province'} />
            <div className="home-sheet">
              <DatesTodayStrip />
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
            <IslandsMap layout={layout ?? 'province'} />
            <div className="home-hero-fade" aria-hidden="true" />
            <section className="home-plain-col" aria-labelledby="home-title">
              <div className="home-plain-head">
                <h1 id="home-title">{t('home.title')}</h1>
                <p className="home-plain-lead">{t('home.intro')}</p>
              </div>
              <ol className="home-plain-steps">
                <li>
                  <span className="home-plain-num" aria-hidden="true">1</span>
                  <span>{t('home.step1')}</span>
                </li>
                <li>
                  <span className="home-plain-num" aria-hidden="true">2</span>
                  <span>{t('home.step2')}</span>
                </li>
                <li>
                  <span className="home-plain-num" aria-hidden="true">3</span>
                  <span>{t('home.step3')}</span>
                </li>
              </ol>
              <div className="home-plain-bottom">
                <DatesTodayStrip inline />
                <p className="home-plain-count">
                  <GoldDot />
                  <span>
                    {totalLanterns > 0
                      ? t('home.lanternsGlowing', { count: totalLanterns })
                      : t('home.freeNote')}
                  </span>
                </p>
              </div>
            </section>
          </div>
        )}
        <AllParks layout={layout} lanternCounts={lanternCounts} />
      </main>
      <Footer />
    </>
  );
}

/** Today's 9th nights, 40th days and birthdays — only shown when pets are remembered today. */
function DatesTodayStrip({ inline = false }: { inline?: boolean }) {
  const { t, lang } = useT();
  const dates = useAsync(() => api.datesToday(), []);

  if (dates.status !== 'ready' || dates.data!.length === 0) return null;

  return (
    <section aria-labelledby="dates-today" className={inline ? 'home-dates-inline' : 'dates-today'}>
      <h2 id="dates-today" className="eyebrow">{t('home.datesToday')}</h2>
      <ul className="date-chips">
        {dates.data!.slice(0, 4).map((item) => (
          <li key={item.slug}>
            <Link to={memorialPath(item.slug, lang)} className="date-chip">
              <GoldDot />
              {item.name} · {t(`dates.${item.kinds[0]!}`)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

type ParkGroupKey = 'luzon' | 'metroManila' | 'visayas' | 'mindanao' | 'elsewhere';

const GROUPS: { key: ParkGroupKey; places: (p: Place) => boolean }[] = [
  { key: 'luzon', places: (p) => p.group === 'luzon' && !p.ncr },
  { key: 'metroManila', places: (p) => p.ncr },
  { key: 'visayas', places: (p) => p.group === 'visayas' },
  { key: 'mindanao', places: (p) => p.group === 'mindanao' },
  { key: 'elsewhere', places: (p) => p.group === 'elsewhere' },
];

const normalizeSearch = (value: string) =>
  value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function AllParks({ layout, lanternCounts }: { layout: ParkLayout | null; lanternCounts: Map<string, number> }) {
  const { t, lang } = useT();
  const [activeGroup, setActiveGroup] = useState<ParkGroupKey>('luzon');
  const [query, setQuery] = useState('');

  const grouped = useMemo(
    () => GROUPS.map((group) => ({ ...group, items: PLACES.filter(group.places) })),
    [],
  );

  const trimmed = query.trim();
  const normalizedQuery = normalizeSearch(trimmed);

  const visiblePlaces = useMemo(() => {
    if (normalizedQuery) {
      return PLACES.filter((place) => normalizeSearch(place.name).includes(normalizedQuery));
    }
    return grouped.find((group) => group.key === activeGroup)?.items ?? [];
  }, [activeGroup, grouped, normalizedQuery]);

  return (
    <section id="all-parks" className="all-parks" aria-labelledby="all-parks-title">
      <div className="all-parks-head">
        <h2 id="all-parks-title">{t('home.allParks')}</h2>
        {layout === 'island' && <p className="muted">{t('home.allParksIntroIsland')}</p>}
        {layout === 'province' && (
          <>
            <p className="muted">{t('home.allParksIntro')}</p>
            <label className="all-parks-search">
              <Icon name="search" size={16} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('home.filterParks')}
                aria-label={t('home.filterParksLabel')}
              />
              {query && (
                <button
                  type="button"
                  className="all-parks-clear"
                  onClick={() => setQuery('')}
                  aria-label={t('home.clearFilter')}
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </label>
          </>
        )}
      </div>

      {layout === 'island' && (
        <ul className="park-links park-links-few island-park-links">
          {ISLAND_PARKS.map((park) => {
            const count = lanternCounts.get(park.code) ?? 0;
            return (
              <li key={park.code}>
                <Link to={parkPath(park.code, lang)} className={count > 0 ? 'has-lights' : undefined}>
                  <span>{park.name}</span>
                  {count > 0 && <span className="park-link-count">{count}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {layout === 'province' && (
        <>
          <div className="park-tabs" role="tablist" aria-label={t('home.parkGroupsLabel')}>
            {grouped.map((group) => {
              const selected = !normalizedQuery && activeGroup === group.key;
              return (
                <button
                  key={group.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={selected ? 'park-tab is-active' : 'park-tab'}
                  onClick={() => {
                    setQuery('');
                    setActiveGroup(group.key);
                  }}
                >
                  <span>{t(`home.${group.key}`)}</span>
                  <span className="park-tab-count">{group.items.length}</span>
                </button>
              );
            })}
          </div>

          {visiblePlaces.length === 0 ? (
            <p className="all-parks-empty">{t('home.noParksMatch', { query: trimmed })}</p>
          ) : (
            <ul
              className={visiblePlaces.length <= 4 ? 'park-links park-links-few' : 'park-links'}
              role="tabpanel"
            >
              {visiblePlaces.map((place) => {
                const count = lanternCounts.get(place.code) ?? 0;
                return (
                  <li key={place.code}>
                    <Link to={parkPath(place.code, lang)} className={count > 0 ? 'has-lights' : undefined}>
                      <span>{place.name}</span>
                      {count > 0 && <span className="park-link-count">{count}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
