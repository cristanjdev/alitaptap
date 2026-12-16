import { useId, useRef, useState, type FormEvent } from 'react';
import { ApiError, api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { signInChanged } from '../lib/account.ts';

/**
 * Email, then the 6-digit code from the email (plan: sign-in by email one-time code, no
 * password). Six digits typed or pasted (phones offer the code from the email or messages)
 * sign in straight away.
 */
export function SignInForm({ verifyLabel, onSignedIn }: { verifyLabel?: string; onSignedIn: (email: string) => void }) {
  const { t } = useT();
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [stageDir, setStageDir] = useState<'none' | 'forward' | 'backward'>('none');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const emailId = useId();
  const codeId = useId();
  const errorId = useId();

  const problem = (cause: unknown): string => {
    if (cause instanceof ApiError && ['bad_email', 'bad_code', 'auth_unavailable'].includes(cause.code)) {
      return t(`signIn.errors.${cause.code}`);
    }
    return t(`errors.${errorKey(cause)}`);
  };

  const send = async (again: boolean) => {
    const address = email.trim();
    setBusy(true);
    setError('');
    try {
      const result = await api.startSignIn(address);
      setDevCode(result.devCode ?? null);
      if (stage !== 'code') setStageDir('forward');
      setStage('code');
      setCode('');
      setInfo(again ? t('signIn.resent') : t('signIn.sent', { email: address }));
      requestAnimationFrame(() => codeInput.current?.focus());
    } catch (cause) {
      setError(problem(cause));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    if (busy || value.length !== 6) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.verifySignIn(email.trim(), value);
      signInChanged();
      onSignedIn(result.user.email);
    } catch (cause) {
      setError(problem(cause));
      setBusy(false);
      codeInput.current?.select();
    }
  };

  const onEmail = (event: FormEvent) => {
    event.preventDefault();
    if (!busy && email.trim()) void send(false);
  };

  const onCode = (event: FormEvent) => {
    event.preventDefault();
    void verify(code);
  };

  const stageClass =
    stageDir === 'forward'
      ? 'signin-form step-enter-forward'
      : stageDir === 'backward'
        ? 'signin-form step-enter-backward'
        : 'signin-form';

  return (
    <div className="signin">
      {stage === 'email' ? (
        <form key="email" className={stageClass} onSubmit={onEmail} noValidate>
          <label className="field-label" htmlFor={emailId}>{t('signIn.email')}</label>
          <div className="field-row">
            <input
              id={emailId}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
            />
            <button type="submit" className="btn btn-dark btn-lg" disabled={busy || !email.trim()}>
              {busy ? t('signIn.sending') : t('signIn.send')}
            </button>
          </div>
        </form>
      ) : (
        <form key="code" className={stageClass} onSubmit={onCode} noValidate>
          <p className="form-ok" role="status">{info}</p>
          {devCode && <p className="dev-code">{t('signIn.devCode', { code: devCode })}</p>}
          <label className="field-label" htmlFor={codeId}>{t('signIn.code')}</label>
          <div className="field-row">
            <input
              id={codeId}
              ref={codeInput}
              className="code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(digits);
                if (digits.length === 6) void verify(digits);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
            />
            <button type="submit" className="btn btn-gold btn-lg" disabled={busy || code.length !== 6}>
              {busy ? t('signIn.verifying') : verifyLabel ?? t('signIn.verify')}
            </button>
          </div>
          <p className="signin-links">
            <button type="button" className="link-button" disabled={busy} onClick={() => void send(true)}>
              {t('signIn.resend')}
            </button>
            <button
              type="button"
              className="link-button"
              disabled={busy}
              onClick={() => {
                setStageDir('backward');
                setStage('email');
                setCode('');
                setDevCode(null);
                setInfo('');
                setError('');
              }}
            >
              {t('signIn.otherEmail')}
            </button>
          </p>
        </form>
      )}
      <p className="form-error" id={errorId} role="alert">{error}</p>
    </div>
  );
}
