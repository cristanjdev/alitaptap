import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import type { OwnPet } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { DeleteAccount } from '../components/DeleteAccount.tsx';
import { Footer } from '../components/Header.tsx';
import { LanternRopes, type HungPet } from '../components/LanternRopes.tsx';
import { PageLoading } from '../components/Loading.tsx';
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

  /** A pet's lantern; under it, what its family can do with it. */
  const hang = (pet: OwnPet): HungPet => {
    const park = treePark(pet);
    return {
      key: pet.slug,
      name: pet.name,
      to: memorialPath(pet.slug, lang),
      pet,
      note: pet.status !== 'published' ? t(`account.status.${pet.status}`) : pet.role === 'family' ? t('account.shared') : undefined,
      foot: (
        <>
          {pet.role === 'owner' && (
            <>
              <Link to={withLang(`/edit/${pet.slug}`, lang)} aria-label={t('account.editPet', { name: pet.name })}>{t('account.edit')}</Link>
              <Link to={withLang(`/family/${pet.slug}`, lang)} aria-label={t('account.familyOf', { name: pet.name })}>{t('account.family')}</Link>
            </>
          )}
          {park && (
            <Link to={parkPath(park, lang, pet.slug)} state={{ visit: true }} aria-label={t('park.visitTree', { name: pet.name })}>{t('account.tree')}</Link>
          )}
        </>
      ),
    };
  };

  return (
    <div className="page-light">
      {state.status === 'ready' ? (
        <main id="main" className="ropes-page">
          <header className="ropes-head">
            <h1>{t('account.title')}</h1>
            {state.pets.length === 0 && <p>{t('account.empty')}</p>}
            {deleted && <p role="status">{t('account.deleted', { name: deleted })}</p>}
          </header>
          <div className="park-list">
            <LanternRopes large pets={[...state.pets.map(hang), { key: 'make', name: t('pages.how.make'), to: withLang('/make', lang), pet: null }]} />
          </div>
          <footer className="account-foot">
            <p aria-label={t('account.signedInAs', { email: state.email })}>{state.email}</p>
            <button type="button" className="account-remove-btn" onClick={() => void signOut()}>{t('account.signOut')}</button>
            {/* A plain link: the Worker answers with a file to save, signed in by its cookie. */}
            <a className="account-remove-btn" href="/api/me/export" download>{t('account.download')}</a>
            <DeleteAccount
              email={state.email}
              memorials={state.pets.filter((pet) => pet.role === 'owner').length}
              onDeleted={() => {
                signInChanged();
                setAccountDeleted(true);
                setState({ status: 'signedOut' });
              }}
            />
          </footer>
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
