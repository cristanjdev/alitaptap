import { useState } from 'react';
import { Link } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { memorialPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { DatesTodayItem } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { LanternRopes } from '../components/LanternRopes.tsx';
import { Loading } from '../components/Loading.tsx';
import { useT } from '../i18n.ts';
import { longDate } from '../lib/format.ts';
import { givenThisHour, rememberGiven, sendGift } from '../lib/giving.ts';
import { useAsync, useTitle } from '../lib/hooks.ts';
import { todaySigns } from '../lib/pet-sentence.ts';

/** /dates-today: every pet whose marked date (9th night, 40th day, birthday, etc.) falls today. */
export default function DatesTodayPage() {
  const { t, lang } = useT();
  const dates = useAsync(() => api.datesToday(), []);
  const [lit, setLit] = useState<ReadonlySet<string>>(new Set());
  const [thanks, setThanks] = useState('');
  const [problem, setProblem] = useState('');
  const day = manilaDay();

  useTitle(`${t('park.datesToday')} · Alitaptap`);

  /** The lantern brightens on the press; it goes back only if the light could not be sent. */
  const light = async (item: DatesTodayItem) => {
    setProblem('');
    setLit((old) => new Set(old).add(item.slug));
    try {
      await sendGift(item.slug, 'light');
      rememberGiven(item.slug, 'light');
      setThanks(t('park.lit', { name: item.name }));
    } catch (error) {
      setLit((old) => new Set([...old].filter((slug) => slug !== item.slug)));
      setProblem(t(`errors.${errorKey(error)}`));
    }
  };

  return (
    <div className="page-light">
      <main id="main" className="ropes-page">
        <header className="ropes-head">
          <h1>{t('park.datesToday')}</h1>
          <p className="ropes-day">{longDate(day, lang)}</p>
          <p className="visually-hidden" role="status">{thanks}</p>
          {problem && <p className="ropes-problem" role="alert">{problem}</p>}
        </header>

        <div className="park-list">
          {dates.status === 'loading' && <Loading />}

          {dates.status === 'error' && (
            <div className="notice">
              <h1>{t('errors.loadFailed')}</h1>
              <p>{t(`errors.${errorKey(dates.error)}`)}</p>
              <button type="button" className="btn btn-dark" onClick={dates.retry}>
                {t('errors.retry')}
              </button>
            </div>
          )}

          {dates.status === 'ready' && dates.data!.length === 0 && (
            <div className="park-list-empty">
              <p>{t('home.noDates')}</p>
              <Link to={withLang('/', lang)} className="btn btn-gold btn-lg">{t('nav.islands')}</Link>
            </div>
          )}

          {dates.status === 'ready' && dates.data!.length > 0 && (
            <LanternRopes
              large
              pets={dates.data!.map((item) => {
                const isLit = lit.has(item.slug) || givenThisHour(item.slug, 'light');
                return {
                  key: item.slug,
                  name: item.name,
                  to: memorialPath(item.slug, lang),
                  pet: item,
                  days: todaySigns(item.kinds, null, day, t).map((sign) => sign.board),
                  note: placeName(item.place) ?? undefined,
                  lit: isLit,
                  foot: (
                    <button
                      type="button"
                      className="btn btn-light-firefly"
                      onClick={() => void light(item)}
                      disabled={isLit}
                      aria-label={isLit ? undefined : t('home.lightFor', { name: item.name })}
                    >
                      <GoldDot />
                      {t(isLit ? 'dates.lit' : 'memorial.light')}
                    </button>
                  ),
                };
              })}
            />
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
