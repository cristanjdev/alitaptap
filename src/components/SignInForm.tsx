import { useId, useRef, useState, type FormEvent } from 'react';
import { passwordProblem } from '../../shared/passwords.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { signInChanged } from '../lib/account.ts';

/** Which form shows. "code" follows "register" and "forgot", never "sign-in". */
export type SignInStage = 'sign-in' | 'register' | 'forgot' | 'code';

/**
 * Email and password. Registering, or replacing a forgotten password, also takes the 6-digit
 * code from an email, once; six digits typed or pasted (phones offer the code from the email
 * or messages) go through straight away.
 */
export function SignInForm({
  initialStage = 'sign-in',
  verifyLabel,
  registerSubmitLabel,
  showModeTabs = false,
  onSignedIn,
  onStageChange,
}: {
  initialStage?: Exclude<SignInStage, 'code'>;
  /** The button that signs in, when signing in also does something else, such as saving. */
  verifyLabel?: string;
  /** Optional custom submit label while creating an account (e.g. "Create account & save"). */
  registerSubmitLabel?: string;
  /** Show a top segmented switcher between Create account and Sign in. */
  showModeTabs?: boolean;
  onSignedIn: (email: string) => void;
  onStageChange?: (stage: SignInStage) => void;
}) {
  const { t } = useT();
  const [stage, setStage] = useState<SignInStage>(initialStage);
  // Where the code step came from, to go back to.
  const [codeFor, setCodeFor] = useState<'register' | 'forgot'>('register');
  const [stageDir, setStageDir] = useState<'none' | 'forward' | 'backward'>('none');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [code, setCode] = useState('');
  const [codeFocused, setCodeFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const emailId = useId();
  const passwordId = useId();
  const hintId = useId();
  const codeId = useId();
  const errorId = useId();

  const updateStage = (next: SignInStage) => {
    setStage(next);
    onStageChange?.(next);
  };

  /** Between the forms, keeping the email but not the password. */
  const switchTo = (next: Exclude<SignInStage, 'code'>) => {
    setStageDir(next === 'sign-in' ? 'backward' : 'forward');
    setPassword('');
    setShown(false);
    setCode('');
    setInfo('');
    setError('');
    updateStage(next);
  };

  const problem = (cause: unknown): string => {
    if (cause instanceof ApiError && cause.code === 'weak_password') {
      return t(`signIn.errors.password_${String(cause.details.problem)}`);
    }
    if (cause instanceof ApiError && ['bad_email', 'bad_code', 'bad_password', 'auth_unavailable'].includes(cause.code)) {
      return t(`signIn.errors.${cause.code}`);
    }
    return t(`errors.${errorKey(cause)}`);
  };

  const send = async (again: boolean) => {
    const address = email.trim();
    setBusy(true);
    setError('');
    try {
      await api.startSignIn(address);
      if (stage === 'register' || stage === 'forgot') {
        setCodeFor(stage);
        setStageDir('forward');
      }
      updateStage('code');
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
      const result = await api.verifySignIn(email.trim(), value, password);
      signInChanged();
      onSignedIn(result.user.email);
    } catch (cause) {
      setBusy(false);
      // The code is used up by now, so a refused password starts again from its own form.
      if (cause instanceof ApiError && cause.code === 'weak_password') switchTo(codeFor);
      setError(problem(cause));
      codeInput.current?.select();
    }
  };

  const signIn = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api.signIn(email.trim(), password);
      signInChanged();
      onSignedIn(result.user.email);
    } catch (cause) {
      setError(problem(cause));
      setBusy(false);
      passwordInput.current?.select();
    }
  };

  const onDetails = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !email.trim() || !password) return;
    if (stage === 'sign-in') {
      void signIn();
      return;
    }
    const refused = passwordProblem(password, email);
    if (refused) {
      setError(t(`signIn.errors.password_${refused}`));
      passwordInput.current?.focus();
      return;
    }
    void send(false);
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

  const activeSlot = Math.min(code.length, 5);
  // Mark only the field the message is about; a refused sign-in could be either.
  const emailWrong = error === t('signIn.errors.bad_email') || error === t('signIn.errors.bad_password');
  const passwordWrong = error !== '' && error !== t('signIn.errors.bad_email');
  const passwordLongEnough = password.length >= 8;
  const showTabsNow = showModeTabs && (stage === 'register' || stage === 'sign-in');

  return (
    <div className="signin">
      {showTabsNow && (
        <div className="signin-mode-tabs" role="tablist" aria-label={t('signIn.title')}>
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'register'}
            className={stage === 'register' ? 'signin-mode-tab is-active' : 'signin-mode-tab'}
            disabled={busy}
            onClick={() => {
              if (stage !== 'register') switchTo('register');
            }}
          >
            {t('signIn.submit.register')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stage === 'sign-in'}
            className={stage === 'sign-in' ? 'signin-mode-tab is-active' : 'signin-mode-tab'}
            disabled={busy}
            onClick={() => {
              if (stage !== 'sign-in') switchTo('sign-in');
            }}
          >
            {t('signIn.title')}
          </button>
        </div>
      )}
      {stage !== 'code' ? (
        <form key={stage} className={stageClass} onSubmit={onDetails} noValidate>
          <div className="signin-field">
            <label className="field-label" htmlFor={emailId}>{t('signIn.email')}</label>
            <input
              id={emailId}
              className="signin-input"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              placeholder={t('signIn.emailPlaceholder')}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={emailWrong || undefined}
              aria-describedby={error ? errorId : undefined}
            />
          </div>
          <div className="signin-field">
            <div className="signin-label-row">
              <label className="field-label" htmlFor={passwordId}>
                {stage === 'forgot' ? t('signIn.newPassword') : t('signIn.password')}
              </label>
              {stage === 'sign-in' ? (
                <button type="button" className="signin-text-btn" disabled={busy} onClick={() => switchTo('forgot')}>
                  {t('signIn.forgot')}
                </button>
              ) : (
                <span className={passwordLongEnough ? 'signin-rule is-met' : 'signin-rule'} aria-live="polite">
                  {passwordLongEnough && (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                  {t('signIn.minCharsShort')}
                </span>
              )}
            </div>
            <div className="signin-password">
              <input
                id={passwordId}
                ref={passwordInput}
                className="signin-input"
                type={shown ? 'text' : 'password'}
                autoComplete={stage === 'sign-in' ? 'current-password' : 'new-password'}
                autoCapitalize="none"
                spellCheck={false}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={passwordWrong || undefined}
                aria-describedby={[stage === 'sign-in' ? '' : hintId, error ? errorId : ''].filter(Boolean).join(' ') || undefined}
              />
              <button type="button" className="signin-text-btn" aria-pressed={shown} aria-controls={passwordId} aria-label={t('signIn.showPassword')} onClick={() => setShown((on) => !on)}>
                {shown ? t('signIn.hide') : t('signIn.show')}
              </button>
            </div>
            {stage !== 'sign-in' && <p className="signin-hint" id={hintId}>{t(`signIn.hint.${stage}`)}</p>}
          </div>
          {error && <p className="form-error signin-error" id={errorId} role="alert">{error}</p>}
          <button type="submit" className="btn btn-dark btn-lg signin-submit" disabled={busy || !email.trim() || !password}>
            {stage === 'sign-in'
              ? busy ? t('signIn.verifying') : verifyLabel ?? t('signIn.verify')
              : stage === 'register'
                ? busy ? t('signIn.sending') : registerSubmitLabel ?? t('signIn.submit.register')
                : busy ? t('signIn.sending') : t('signIn.submit.forgot')}
          </button>
          {!showTabsNow && (
            <p className="signin-switch">
              {stage === 'sign-in' ? t('signIn.newHere') : stage === 'register' ? t('signIn.haveAccount') : t('signIn.remembered')}{' '}
              <button type="button" className="signin-text-btn is-link" disabled={busy} onClick={() => switchTo(stage === 'sign-in' ? 'register' : 'sign-in')}>
                {stage === 'sign-in' ? t('signIn.register') : t('signIn.title')}
              </button>
            </p>
          )}
        </form>
      ) : (
        <form key="code" className={stageClass} onSubmit={onCode} noValidate>
          <div className="signin-sent-note" role="status">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <polyline points="22,6 12,13 2,6" />
            </svg>
            <span>{info}</span>
          </div>

          <div className="signin-field">
            <label className="field-label" htmlFor={codeId}>{t('signIn.code')}</label>
            <div className={codeFocused ? 'otp-group is-focused' : error ? 'otp-group is-invalid' : 'otp-group'}>
              <input
                id={codeId}
                ref={codeInput}
                className="otp-native-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={code}
                onFocus={() => setCodeFocused(true)}
                onBlur={() => setCodeFocused(false)}
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
                  setCode(digits);
                  if (error) setError('');
                  if (digits.length === 6) void verify(digits);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
              />
              <div className="otp-slots" aria-hidden="true">
                {Array.from({ length: 6 }, (_, index) => {
                  const digit = code[index] ?? '';
                  const isActive = codeFocused && index === activeSlot;
                  return (
                    <span
                      key={index}
                      className={[
                        'otp-slot',
                        digit ? 'has-value' : '',
                        isActive ? 'is-active' : '',
                      ].filter(Boolean).join(' ')}
                    >
                      {digit}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {error && <p className="form-error signin-error" id={errorId} role="alert">{error}</p>}

          <button type="submit" className="btn btn-dark btn-lg signin-submit" disabled={busy || code.length !== 6}>
            {busy ? t('signIn.verifying') : verifyLabel ?? t(`signIn.confirm.${codeFor}`)}
          </button>

          <div className="signin-links">
            <button type="button" className="signin-text-btn" disabled={busy} onClick={() => void send(true)}>
              {t('signIn.resend')}
            </button>
            <span className="signin-sep" aria-hidden="true">·</span>
            <button
              type="button"
              className="signin-text-btn"
              disabled={busy}
              onClick={() => {
                switchTo(codeFor);
                setStageDir('backward');
              }}
            >
              {t('signIn.otherEmail')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
