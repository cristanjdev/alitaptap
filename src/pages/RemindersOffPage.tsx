import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { memorialPath, withLang } from '../../shared/paths.ts';
import type { ReminderLink } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Footer } from '../components/Header.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { useT } from '../i18n.ts';
import { useTitle } from '../lib/hooks.ts';

/**
 * /reminders/off/:id?s=: the stop link in every reminder email. Works without signing in;
 * the link's signature is the check. Stopping takes a press, so mail scanners that open
 * links don't stop anyone's reminders.
 */

type State =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'ready'; link: ReminderLink }
  | { status: 'stopped'; link: ReminderLink }
  | { status: 'error'; error: unknown };

export default function RemindersOffPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const sig = params.get('s') ?? '';
  const { t, lang } = useT();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useTitle(`${t('reminders.off.title')} · Alitaptap`);

  useEffect(() => {
    if (state.status !== 'loading') return;
    let live = true;
    api.reminderLink(id, sig).then(
      (link) => live && setState({ status: 'ready', link }),
      (cause: unknown) => {
        if (!live) return;
        setState(cause instanceof ApiError && cause.status === 404 ? { status: 'missing' } : { status: 'error', error: cause });
      },
    );
    return () => {
      live = false;
    };
  }, [state.status, id, sig]);

  const stop = async (link: ReminderLink) => {
    setBusy(true);
    setError('');
    try {
      await api.stopReminder(id, sig);
      setState({ status: 'stopped', link });
    } catch (cause) {
      setError(t(`errors.${errorKey(cause)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-light">
      <main id="main" className="page-narrow">
        {state.status === 'loading' && <PageLoading />}
        {state.status === 'missing' && (
          <div className="notice">
            <h1>{t('reminders.off.missingTitle')}</h1>
            <p>{t('reminders.off.missingBody')}</p>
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
          <div className="notice">
            <h1>{t('reminders.off.heading', { name: state.link.name })}</h1>
            <p>{t('reminders.off.body', { name: state.link.name })}</p>
            <button type="button" className="btn btn-dark" onClick={() => void stop(state.link)} disabled={busy}>
              {busy ? t('reminders.off.stopping') : t('reminders.off.stop')}
            </button>
            {error && <p className="form-error" role="alert">{error}</p>}
          </div>
        )}
        {state.status === 'stopped' && (
          <div className="notice">
            <h1>{t('reminders.off.done', { name: state.link.name })}</h1>
            <p>{t('reminders.off.again', { name: state.link.name })}</p>
            <Link className="btn btn-gold" to={memorialPath(state.link.slug, lang)}>
              {t('invite.open', { name: state.link.name })}
            </Link>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
