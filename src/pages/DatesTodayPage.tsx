import { useState } from 'react';
import { Link } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { memorialPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { DatesTodayItem } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { useT } from '../i18n.ts';
import { longDate } from '../lib/format.ts';
import { useAsync, useTitle } from '../lib/hooks.ts';

/** /dates-today: every pet whose marked date (9th night, 40th day, birthday, etc.) falls today. */
export default function DatesTodayPage() {
  const { t, lang } = useT();
  const dates = useAsync(() => api.datesToday(), []);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const todayLabel = longDate(manilaDay(), lang);

  useTitle(`${t('nav.datesToday')} · Alitaptap`);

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
    <div className="page-light">
      <main id="main" className="page-shell">
        <header className="page-hero">
          <div className="page-hero-inner">
            <div className="page-hero-row">
              <div className="page-hero-title">
                <p className="eyebrow dates-page-day">{todayLabel}</p>
                <h1>{t('nav.datesToday')}</h1>
                <p className="page-hero-lead">{t('dates.todayIntro')}</p>
              </div>
              <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg">
                {t('header.makeMemorial')}
              </Link>
            </div>
          </div>
        </header>

        <div className="page-wide dates-body">
          {notice && (
            <p className="owner-note dates-notice" role="status" aria-live="polite">
              {notice}
            </p>
          )}

          {dates.status === 'loading' && <p className="muted" role="status">…</p>}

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
              <GoldDot />
              <p>{t('home.noDates')}</p>
              <Link to={withLang('/', lang)} className="btn btn-teal btn-lg">
                {t('nav.islands')}
              </Link>
            </div>
          )}

          {dates.status === 'ready' && dates.data!.length > 0 && (
            <ul className="dates-grid">
              {dates.data!.map((item) => (
                <li key={item.slug} className="dates-card">
                  <Link to={memorialPath(item.slug, lang)} className="dates-card-media" tabIndex={-1} aria-hidden="true">
                    <PetPortrait slug={item.slug} species={item.species} photo={item.photo} alt="" size={128} className="dates-card-img" />
                  </Link>
                  <div className="dates-card-content">
                    <div className="dates-card-head">
                      <Link to={memorialPath(item.slug, lang)} className="dates-card-name">
                        {item.name}
                      </Link>
                      <div className="dates-card-meta muted">
                        {[t(`species.${item.species}`), placeName(item.place)].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <div className="dates-card-foot">
                      <div className="dates-card-chips">
                        {item.kinds.map((kind) => (
                          <span key={kind} className="chip chip-gold">
                            {t(`dates.${kind}`)}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="btn btn-light-firefly"
                        onClick={() => void light(item)}
                        disabled={busy === item.slug}
                        aria-label={t('home.lightFor', { name: item.name })}
                      >
                        <GoldDot />
                        {t('memorial.light')}
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
