import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import type { OwnPet } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { DeleteAccount } from '../components/DeleteAccount.tsx';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageLoading } from '../components/Loading.tsx';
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

/** The park with this pet's tree, if it has one. */
const treePark = (pet: OwnPet): string | null =>
  // An older database doesn't say: a province's link leads to the park in use now.
  pet.park !== undefined ? pet.park : pet.visibility === 'public' && pet.status === 'published' ? pet.place : null;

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
  const [accountDeleted, setAccountDeleted] = useState(false);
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
          <div className="page-wide account-body">
            <div className="account-layout">
              <aside className="account-rail" aria-label={t('account.eyebrow')}>
                <div className="account-rail-profile">
                  <div className="account-rail-id" aria-label={t('account.signedInAs', { email: state.email })}>
                    <span className="account-avatar" aria-hidden="true">
                      {[...state.email.trim()][0]?.toUpperCase() || 'A'}
                    </span>
                    <div className="account-rail-meta">
                      <span className="account-rail-eyebrow">{t('account.eyebrow')}</span>
                      <strong className="account-email">{state.email}</strong>
                    </div>
                  </div>
                  <div className="account-rail-stats">
                    <div className="account-rail-stat">
                      <strong>{state.pets.length}</strong>
                      <span>{t('account.statsMemorials')}</span>
                    </div>
                    <div className="account-rail-stat">
                      <strong>{state.pets.filter((p) => p.visibility === 'public' && p.status === 'published').length}</strong>
                      <span>{t('account.statsInParks')}</span>
                    </div>
                  </div>
                  <button type="button" className="account-signout-btn" onClick={() => void signOut()}>
                    {t('account.signOut')}
                  </button>
                </div>

                <section className="account-rail-data" aria-labelledby="account-data-title">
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
                  <DeleteAccount
                    email={state.email}
                    memorials={state.pets.filter((pet) => pet.role === 'owner').length}
                    onDeleted={() => {
                      signInChanged();
                      setAccountDeleted(true);
                      setState({ status: 'signedOut' });
                    }}
                  />
                </section>
              </aside>

              <div className="account-main">
                <header className="account-main-head">
                  <h1>{t('account.title')}</h1>
                  {state.pets.length > 0 && (
                    <span className="account-main-count">
                      {t('account.count', { count: state.pets.length })}
                    </span>
                  )}
                </header>

                {deleted && (
                  <p className="owner-note account-deleted-note" role="status">
                    {t('account.deleted', { name: deleted })}
                  </p>
                )}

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
                          <span className="account-pet-media">
                            <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={128} />
                          </span>
                          <span className="account-pet-info">
                            <span className="account-pet-name">{pet.name}</span>
                            <span className="account-pet-meta">{t(`species.${pet.species}`)}</span>
                            <span className="own-pet-badges">
                              <span className={`own-pet-status ${pet.status}`}>{t(`account.status.${pet.status}`)}</span>
                              {pet.role === 'family' && <span className="own-pet-status family">{t('account.familyBadge')}</span>}
                            </span>
                          </span>
                        </Link>
                        <div className="account-pet-foot">
                          {treePark(pet) && (
                            <Link to={parkPath(treePark(pet)!, lang, pet.slug)} state={{ visit: true }} className="account-pet-tree">
                              <Icon name="tree" size={17} />
                              <span>{t('park.visitTree', { name: pet.name })}</span>
                            </Link>
                          )}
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
                    <li className="account-add-item">
                      <Link to={withLang('/make', lang)} className="account-add-card">
                        <span className="account-add-plus" aria-hidden="true">+</span>
                        <span className="account-add-title">{t('account.addTitle')}</span>
                        <span className="account-add-hint">{t('account.addHint')}</span>
                      </Link>
                    </li>
                  </ul>
                )}
              </div>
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
              {accountDeleted && (
                <p className="owner-note account-deleted-note" role="status">
                  {t('account.remove.done')}
                </p>
              )}
              <SignInForm
                onStageChange={setSignInStage}
                onSignedIn={() => {
                  setAccountDeleted(false);
                  setSignInStage('sign-in');
                  setState({ status: 'loading' });
                }}
              />
            </section>
          </div>
        </main>
      ) : (
        <main id="main" className="page-narrow account-page">
          {state.status === 'loading' && <PageLoading />}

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
