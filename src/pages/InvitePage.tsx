import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { memorialPath, withLang } from '../../shared/paths.ts';
import type { InviteInfo } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Footer } from '../components/Header.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { SignInForm } from '../components/SignInForm.tsx';
import { useT } from '../i18n.ts';
import { signInChanged } from '../lib/account.ts';
import { useTitle } from '../lib/hooks.ts';

/** /invite/:token: a relative opens the link the owner sent, signs in with that email, and joins. */

type State =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; info: InviteInfo; me: string | null }
  | { status: 'error'; error: unknown };

export default function InvitePage() {
  const { token = '' } = useParams();
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useTitle(`${t('invite.title')} · Alitaptap`);

  useEffect(() => {
    if (state.status !== 'loading') return;
    let live = true;
    Promise.all([api.invite(token), api.me()]).then(
      ([info, me]) => live && setState({ status: 'ready', info, me: me.user?.email ?? null }),
      (cause: unknown) => {
        if (!live) return;
        setState(cause instanceof ApiError && cause.status === 404 ? { status: 'missing' } : { status: 'error', error: cause });
      },
    );
    return () => {
      live = false;
    };
  }, [state.status, token]);

  const join = async (slug: string) => {
    setBusy(true);
    setError('');
    try {
      await api.acceptInvite(token);
      navigate(memorialPath(slug, lang), { state: { joined: true } });
    } catch (cause) {
      setBusy(false);
      if (cause instanceof ApiError && ['expired', 'wrong_email', 'not_found'].includes(cause.code)) return setState({ status: 'loading' });
      setError(t(`errors.${errorKey(cause)}`));
    }
  };

  const switchAccount = async () => {
    try {
      await api.signOut();
    } finally {
      signInChanged();
      setState({ status: 'loading' });
    }
  };

  return (
    <div className="page-light">
      <main id="main" className="page-narrow invite-page">
        {state.status === 'loading' && <PageLoading />}
        {state.status === 'missing' && (
          <div className="notice">
            <h1>{t('invite.missing.title')}</h1>
            <p>{t('invite.missing.body')}</p>
            <Link className="btn btn-gold" to={withLang('/', lang)}>{t('pages.back')}</Link>
          </div>
        )}
        {state.status === 'error' && (
          <div className="notice">
            <h1>{t('errors.loadFailed')}</h1>
            <p>{t(`errors.${errorKey(state.error)}`)}</p>
            <button type="button" className="btn btn-dark" onClick={() => setState({ status: 'loading' })}>
              {t('errors.retry')}
            </button>
          </div>
        )}
        {state.status === 'ready' && (
          <section className="make-step invite-card" aria-labelledby="invite-heading">
            <div className="invite-head">
              <PetPortrait slug={state.info.slug} species={state.info.species} alt="" size={96} />
              <div>
                <p className="eyebrow">{t('invite.eyebrow')}</p>
                <h1 id="invite-heading" className="page-title">{t('invite.heading', { name: state.info.name })}</h1>
              </div>
            </div>

            {state.info.state === 'joined' && (
              <>
                <p>{t('invite.joined')}</p>
                <Link className="btn btn-gold btn-lg" to={memorialPath(state.info.slug, lang)}>{t('invite.open', { name: state.info.name })}</Link>
              </>
            )}

            {state.info.state === 'expired' && <p className="owner-note">{t('invite.expired', { name: state.info.name })}</p>}

            {state.info.state === 'wrong_email' && (
              <>
                <p className="owner-note">{t('invite.wrongEmail', { email: state.info.email, me: state.me ?? '' })}</p>
                <button type="button" className="btn btn-dark" onClick={() => void switchAccount()}>
                  {t('invite.switch')}
                </button>
              </>
            )}

            {state.info.state === 'open' && !state.info.signedIn && (
              <>
                <p>{t('invite.body', { name: state.info.name })}</p>
                <p className="muted">{t('invite.signIn', { email: state.info.email })}</p>
                <SignInForm initialStage="register" verifyLabel={t('invite.signInAndJoin')} onSignedIn={() => setState({ status: 'loading' })} />
              </>
            )}

            {state.info.state === 'open' && state.info.signedIn && (
              <>
                <p>{t('invite.body', { name: state.info.name })}</p>
                <p className="muted">{t('account.signedInAs', { email: state.info.email })}</p>
                <button type="button" className="btn btn-gold btn-lg" onClick={() => void join(state.info.slug)} disabled={busy}>
                  {busy ? t('invite.joining') : t('invite.join')}
                </button>
                <p className="form-error" role="alert">{error}</p>
              </>
            )}
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
