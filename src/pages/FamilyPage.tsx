import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { memorialPath, withLang } from '../../shared/paths.ts';
import type { FamilyInvite, FamilyMember, Memorial } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { SignInForm } from '../components/SignInForm.tsx';
import { useT } from '../i18n.ts';
import { isSignedIn, signInChanged } from '../lib/account.ts';
import { longDate } from '../lib/format.ts';
import { useTitle } from '../lib/hooks.ts';

/**
 * /family/:slug: the owner invites family (plan: family_members, "who can open a family-only
 * memorial"). Each invitation is a link the owner sends themselves, by Messenger or any
 * chat; it works only for the email it was made for, for 14 days.
 */

type State =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'notOwner' }
  | { status: 'ready'; memorial: Memorial; members: FamilyMember[] }
  | { status: 'error'; error: unknown };

export default function FamilyRoute() {
  const { slug = '' } = useParams();
  return <FamilyPage key={slug} slug={slug} />;
}

function FamilyPage({ slug }: { slug: string }) {
  const { t, lang } = useT();
  const [state, setState] = useState<State>(() => (isSignedIn() ? { status: 'loading' } : { status: 'signedOut' }));
  const [attempt, setAttempt] = useState(0);

  useTitle(`${t('family.title')} · Alitaptap`);

  useEffect(() => {
    if (state.status !== 'loading') return;
    let live = true;
    (async (): Promise<State> => {
      const me = await api.me();
      if (!me.user) {
        signInChanged();
        return { status: 'signedOut' };
      }
      try {
        const [memorial, family] = await Promise.all([api.memorial(slug), api.family(slug)]);
        return memorial.isOwner ? { status: 'ready', memorial, members: family.members } : { status: 'notOwner' };
      } catch (error) {
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return { status: 'notOwner' };
        throw error;
      }
    })().then(
      (next) => live && setState(next),
      (error: unknown) => live && setState({ status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [state.status, slug, attempt]);

  return (
    <div className="page-light">
      {state.status === 'ready' ? (
        <main id="main" className="page-shell family-page">
          <Family
            memorial={state.memorial}
            members={state.members}
            onMembers={(members) => setState({ ...state, members })}
          />
        </main>
      ) : (
        <main id="main" className="page-narrow family-page">
          {state.status === 'loading' && <PageLoading />}
          {state.status === 'signedOut' && (
            <section className="auth-card" aria-labelledby="family-signin-title">
              <h1 id="family-signin-title" className="page-title">{t('family.title')}</h1>
              <p className="muted">{t('edit.signIn')}</p>
              <SignInForm onSignedIn={() => setState({ status: 'loading' })} />
            </section>
          )}
          {state.status === 'notOwner' && (
            <div className="notice">
              <h1>{t('family.notOwner')}</h1>
              <p>{t('edit.notOwner.body')}</p>
              <Link className="btn btn-gold" to={withLang('/sign-in', lang)}>{t('account.title')}</Link>
            </div>
          )}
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

function Family({ memorial, members, onMembers }: { memorial: Memorial; members: FamilyMember[]; onMembers: (m: FamilyMember[]) => void }) {
  const { t, lang } = useT();
  const { slug, name } = memorial;
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<FamilyInvite | null>(null);
  const [removing, setRemoving] = useState<FamilyMember | null>(null);
  const emailId = useId();
  const removeTitle = useId();

  const reload = async () => onMembers((await api.family(slug)).members);

  const send = async (address: string) => {
    setError('');
    setBusy(address);
    try {
      const made = await api.inviteFamily(slug, address, lang);
      setInvite(made);
      setEmail('');
      await reload();
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : '';
      setError(['bad_email', 'self', 'already_family', 'limit'].includes(code) ? t(`family.errors.${code}`) : t(`errors.${errorKey(cause)}`));
    } finally {
      setBusy(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(email);
  };

  const remove = async (member: FamilyMember) => {
    setBusy(member.id);
    try {
      await api.removeFamily(member.id);
      if (invite?.id === member.id) setInvite(null);
      setRemoving(null);
      await reload();
    } catch (cause) {
      setError(t(`errors.${errorKey(cause)}`));
      setRemoving(null);
    } finally {
      setBusy(null);
    }
  };

  const expired = (member: FamilyMember) => !member.joined && member.expiresAt !== null && member.expiresAt < new Date().toISOString();

  return (
    <>
      <header className="page-hero">
        <div className="page-hero-inner">
          <div className="page-hero-inline">
            <Link className="pill" to={memorialPath(slug, lang)}>
              <Icon name="back" size={16} />
              {t('edit.back', { name })}
            </Link>
            <div className="page-hero-end">
              <h1>{t('family.title')}</h1>
              <p className="page-hero-lead">{t('family.intro', { name })}</p>
            </div>
          </div>
        </div>
      </header>

      <div className="page-wide family-body">
        <div className="family-grid">
        <section className="make-step" aria-labelledby="family-invite-title">
        <h2 id="family-invite-title">{t('family.invite')}</h2>
        <form className="signin-form" onSubmit={submit} noValidate>
          <label className="field-label" htmlFor={emailId}>{t('family.email')}</label>
          <div className="field-row">
            <input
              id={emailId}
              type="email"
              autoComplete="off"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
            />
            <button type="submit" className="btn btn-dark" disabled={busy !== null || !email.trim()}>
              {busy !== null && busy === email ? t('family.making') : t('family.makeLink')}
            </button>
          </div>
          <p className="muted small-print">{t('family.how')}</p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </form>
        {invite && <InviteLink invite={invite} name={name} />}
      </section>

      <section aria-labelledby="family-list-title">
        <h2 id="family-list-title" className="section-title">{t('family.listTitle')}</h2>
        {members.length === 0 ? (
          <p className="muted">{t('family.nobody')}</p>
        ) : (
          <ul className="family-list">
            {members.map((member) => (
              <li key={member.id} className="family-row">
                <span className="family-who">
                  <span className="family-email">{member.email}</span>
                  <span className={member.joined ? 'family-state joined' : expired(member) ? 'family-state expired' : 'family-state'}>
                    {member.joined
                      ? t('family.joined', { date: longDate(manilaDay(new Date(member.acceptedAt!)), lang) })
                      : expired(member)
                        ? t('family.expired')
                        : t('family.waiting', { date: longDate(manilaDay(new Date(member.expiresAt!)), lang) })}
                  </span>
                </span>
                <span className="family-actions">
                  {!member.joined && (
                    <button type="button" className="btn btn-outline" onClick={() => void send(member.email)} disabled={busy !== null}>
                      {t('family.newLink')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => (member.joined ? setRemoving(member) : void remove(member))}
                    disabled={busy !== null}
                    aria-label={member.joined ? t('family.removeWho', { email: member.email }) : t('family.cancelWho', { email: member.email })}
                  >
                    {member.joined ? t('family.remove') : t('family.cancel')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small-print">{t('family.canDo')}</p>
      </section>
        </div>
      </div>

      <Dialog open={removing !== null} onClose={() => setRemoving(null)} labelledBy={removeTitle}>
        {removing && (
          <div className="dialog-body">
            <h2 id={removeTitle}>{t('family.removeTitle')}</h2>
            <p>{t('family.removeBody', { email: removing.email, name })}</p>
            <div className="dialog-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRemoving(null)} autoFocus>
                {t('report.cancel')}
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void remove(removing)} disabled={busy !== null}>
                {t('family.remove')}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

/** The link just made: shown once, to copy or share straight into a chat. */
function InviteLink({ invite, name }: { invite: FamilyInvite; name: string }) {
  const { t, lang } = useT();
  const [copied, setCopied] = useState(false);
  const linkId = useId();
  const text = t('family.shareText', { name });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.link);
      setCopied(true);
    } catch {
      (document.getElementById(linkId) as HTMLInputElement | null)?.select();
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: t('family.shareTitle', { name }), text, url: invite.link });
    } catch {
      // The share sheet was closed.
    }
  };

  return (
    <div className="invite-link" role="status">
      <p>
        <strong>{t('family.sendTo', { email: invite.email })}</strong>
      </p>
      <input id={linkId} className="invite-link-input" readOnly value={invite.link} onFocus={(e) => e.target.select()} aria-label={t('family.linkLabel')} />
      <div className="made-actions">
        <button type="button" className="btn btn-teal" onClick={() => void copy()}>
          <Icon name="link" size={16} />
          {copied ? t('memorial.copied') : t('memorial.copyLink')}
        </button>
        {typeof navigator.share === 'function' && (
          <button type="button" className="btn btn-outline" onClick={() => void share()}>
            <Icon name="share" size={16} />
            {t('memorial.share')}
          </button>
        )}
      </div>
      <p className="muted small-print">{t('family.linkNote', { date: longDate(manilaDay(new Date(invite.expiresAt)), lang) })}</p>
    </div>
  );
}
