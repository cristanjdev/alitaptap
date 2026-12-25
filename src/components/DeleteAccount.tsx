import { useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { Dialog } from './Dialog.tsx';

const OWN_ERRORS = ['bad_password', 'sign_in_left', 'auth_unavailable'];

/** "Delete my account" on Your memorials: says what goes, and asks for the password again. */
export function DeleteAccount({ email, memorials, onDeleted }: { email: string; memorials: number; onDeleted: () => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const passwordId = useId();
  const errorId = useId();

  const close = () => {
    // Once it has started, wait for the answer.
    if (busy) return;
    setOpen(false);
    setPassword('');
    setError('');
  };

  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteAccount(password);
      onDeleted();
    } catch (cause) {
      setBusy(false);
      setError(
        cause instanceof ApiError && OWN_ERRORS.includes(cause.code)
          ? t(`account.remove.errors.${cause.code}`)
          : t(`errors.${errorKey(cause)}`),
      );
      input.current?.select();
    }
  };

  return (
    <>
      <button type="button" className="account-remove-btn" onClick={() => setOpen(true)}>
        {t('account.remove.open')}
      </button>
      <Dialog open={open} onClose={close} labelledBy={titleId}>
        <form className="dialog-body" onSubmit={(event) => void remove(event)}>
          <h2 id={titleId}>{t('account.remove.title')}</h2>
          {memorials > 0 && <p>{t('account.remove.memorials', { count: memorials })}</p>}
          <p>{t('account.remove.body')}</p>
          <p className="account-remove-stays">{t('account.remove.stays')}</p>
          <div className="signin-field">
            <label className="field-label" htmlFor={passwordId}>{t('account.remove.password')}</label>
            {/* For password managers: which account the password is for. */}
            <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
            <input
              id={passwordId}
              ref={input}
              className="signin-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
              aria-invalid={error !== '' || undefined}
              aria-describedby={error ? errorId : undefined}
            />
          </div>
          {error && <p className="form-error" id={errorId} role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn btn-outline" onClick={close} disabled={busy}>
              {t('account.remove.keep')}
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy || !password}>
              {busy ? t('account.remove.deleting') : t('account.remove.confirm')}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
