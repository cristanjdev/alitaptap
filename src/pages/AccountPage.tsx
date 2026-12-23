import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { memorialPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { OwnPet } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { SignInForm, type SignInStage } from '../components/SignInForm.tsx';
import { useT } from '../i18n.ts';
import { isSignedIn, signInChanged } from '../lib/account.ts';
import { useTitle } from '../lib/hooks.ts';

type State =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'ready'; email: string; pets: OwnPet[] }
  | { status: 'error'; error: unknown };

/** /sign-in: the sign-in form, and once signed in, "Your memorials". */
export default function AccountPage() {
  const { t, lang } = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<State>(() => (isSignedIn() ? { status: 'loading' } : { status: 'signedOut' }));
  const [attempt, setAttempt] = useState(0);
  const [signInStage, setSignInStage] = useState<SignInStage>('sign-in');
  // Just deleted on "Change memorial": said once, then dropped from history.
  const [deleted] = useState(() => (location.state as { deleted?: string } | null)?.deleted ?? null);
  useEffect(() => {
    if (deleted) navigate(location.pathname, { replace: true, state: null });
  }, [deleted, navigate, location.pathname]);

  useTitle(`${state.status === 'ready' ? t('account.title') : t('signIn.title')} · Alitaptap`);

  useEffect(() => {
    if (state.status !== 'loading') return;
    let live = true;
    (async () => {
      const me = await api.me();
      if (!me.user) {
        signInChanged();
        return { status: 'signedOut' } as const;
      }
      return { status: 'ready', email: me.user.email, pets: await api.myMemorials() } as const;
    })().then(
      (next) => live && setState(next),
      (error: unknown) => live && setState({ status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [state.status, attempt]);

  const signOut = async () => {
    try {
      await api.signOut();
    } finally {
      signInChanged();
      setState({ status: 'signedOut' });
    }
  };

  return (
    <div className="page-light">
      {state.status === 'ready' ? (
        <main id="main" className="page-shell account-page">
          <header className="page-hero account-hero">
            <div className="page-hero-inner">
              <div className="account-hero-row">
                <div className="account-hero-title">
                  <h1>{t('account.title')}</h1>
                </div>
                <div className="account-hero-end">
                  <div className="account-email-row">
                    <span className="account-identity" aria-label={t('account.signedInAs', { email: state.email })}>
                      <span className="account-avatar" aria-hidden="true">
                        {[...state.email.trim()][0]?.toUpperCase() || 'A'}
                      </span>
                      <strong className="account-email">{state.email}</strong>
                    </span>
                    <button type="button" className="account-signout" onClick={() => void signOut()}>
                      {t('account.signOut')}
                    </button>
                  </div>
                  {state.pets.length > 0 && (
                    <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg">
                      {t('header.makeMemorial')}
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </header>

          <div className="page-wide account-body">
            {deleted && (
              <p className="owner-note account-deleted-note" role="status">
                {t('account.deleted', { name: deleted })}
              </p>
            )}
            <div className="account-grid">
              <div className="account-main">
                {state.pets.length === 0 ? (
                  <section className="account-empty" aria-label={t('account.title')}>
                    <svg className="account-empty-bough" viewBox="0 0 800 220" preserveAspectRatio="none" aria-hidden="true">
                      <path d="M 810 24 Q 640 62 490 54 Q 360 48 260 78" stroke="#071923" strokeWidth="10" strokeLinecap="round" fill="none" />
                      <path d="M 620 50 Q 672 24 724 14" stroke="#071923" strokeWidth="6" strokeLinecap="round" fill="none" />
                      <ellipse cx="678" cy="24" rx="34" ry="13" transform="rotate(-16 678 24)" fill="rgba(42, 92, 68, 0.55)" />
                      <ellipse cx="470" cy="50" rx="28" ry="11" transform="rotate(-12 470 50)" fill="rgba(42, 92, 68, 0.45)" />
                      <circle cx="340" cy="112" r="3.2" fill="#f4c95d" opacity="0.72" />
                      <circle cx="630" cy="148" r="2.8" fill="#f4c95d" opacity="0.58" />
                      <circle cx="170" cy="156" r="2.4" fill="#f4c95d" opacity="0.46" />
                    </svg>
                    <div className="account-empty-inner">
                      <span className="account-empty-lantern" aria-hidden="true">
                        <GoldDot />
                      </span>
                      <h2>{t('account.empty')}</h2>
                      <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg">
                        {t('header.makeMemorial')}
                      </Link>
                    </div>
                  </section>
                ) : (
                  <ul className="account-pets">
                    {state.pets.map((pet) => (
                      <li key={pet.slug} className="account-pet-card">
                        <Link to={memorialPath(pet.slug, lang)} className="account-pet-top">
                          <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={68} />
                          <span className="account-pet-info">
                            <span className="account-pet-name">{pet.name}</span>
                            <span className="account-pet-meta">
                              {[t(`species.${pet.species}`), placeName(pet.place), t(`account.visibility.${pet.visibility}`)].filter(Boolean).join(' · ')}
                            </span>
                            <span className="own-pet-badges">
                              <span className={`own-pet-status ${pet.status}`}>{t(`account.status.${pet.status}`)}</span>
                              {pet.role === 'family' && <span className="own-pet-status family">{t('account.familyBadge')}</span>}
                            </span>
                          </span>
                        </Link>
                        <div className="account-pet-foot">
                          <Link to={memorialPath(pet.slug, lang)} className="account-pet-link">
                            {t('park.openMemorial')}
                          </Link>
                          {pet.role === 'owner' && (
                            <span className="account-pet-owner-links">
                              <Link to={withLang(`/family/${pet.slug}`, lang)} className="account-pet-link muted">
                                {t('memorial.family')}
                              </Link>
                              <Link
                                to={withLang(`/edit/${pet.slug}`, lang)}
                                className="account-pet-link accent"
                                aria-label={t('account.editPet', { name: pet.name })}
                              >
                                {t('account.edit')}
                              </Link>
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <aside className="account-data-card" aria-labelledby="account-data-title">
                <div className="account-data-head">
                  <h2 id="account-data-title">{t('account.data.title')}</h2>
                  <p>{t('account.data.body')}</p>
                </div>
                {/* A plain link: the Worker answers with a file to save, signed in by its cookie. */}
                <a className="btn btn-outline account-data-btn" href="/api/me/export" download>
                  <Icon name="download" size={16} />
                  {t('account.data.download')}
                </a>
                <p className="account-data-note">{t('account.data.delete')}</p>
              </aside>
            </div>
          </div>
        </main>
      ) : state.status === 'signedOut' ? (
        <main id="main" className="account-dusk-main">
          <div className="account-dusk-fireflies" aria-hidden="true" />
          <div className="auth-float-wrap">
            <div className="auth-float-seal" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z" />
              </svg>
            </div>
            <section className="auth-card is-dusk" aria-labelledby="signin-title">
              <h1 id="signin-title" className="page-title">
                {signInStage === 'code'
                  ? t('signIn.codeTitle')
                  : signInStage === 'register'
                    ? t('signIn.registerTitle')
                    : signInStage === 'forgot'
                      ? t('signIn.forgotTitle')
                      : t('signIn.title')}
              </h1>
              <SignInForm
                onStageChange={setSignInStage}
                onSignedIn={() => {
                  setSignInStage('sign-in');
                  setState({ status: 'loading' });
                }}
              />
            </section>
          </div>
        </main>
      ) : (
        <main id="main" className="page-narrow account-page">
          {state.status === 'loading' && <p className="muted" role="status">…</p>}

          {state.status === 'error' && (
            <div className="notice">
              <h1>{t('errors.loadFailed')}</h1>
              <p>{t(`errors.${errorKey(state.error)}`)}</p>
              <button
                type="button"
                className="btn btn-dark"
                onClick={() => {
                  setState({ status: 'loading' });
                  setAttempt((n) => n + 1);
                }}
              >
                {t('errors.retry')}
              </button>
            </div>
          )}
        </main>
      )}
      <Footer />
    </div>
  );
}
