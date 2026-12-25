import { useId, useState, type FormEvent } from 'react';
import type { Staff } from '../../../shared/admin.ts';
import { api } from '../api.ts';
import { ErrorNote, useTitle } from '../lib.tsx';

type View = 'sign-in' | 'reset-email' | 'reset';

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6);

/**
 * Staff sign in with their password and the code their authenticator app shows. Setting a
 * password the first time, or a forgotten one, takes an email code plus the authenticator
 * code. The page never says whether an address is staff.
 */
export default function SignInPage({ onSignedIn }: { onSignedIn: (staff: Staff) => void }) {
  const [view, setView] = useState<View>('sign-in');
  useTitle(view === 'sign-in' ? 'Sign in' : 'Set your password');
  const [email, setEmail] = useState('');

  return (
    <main className="signin">
      <div className="signin-card">
        <div className="brand signin-brand">
          <img src="/favicon.svg" alt="" width={56} height={56} />
          <span>
            Alitaptap <strong>admin</strong>
          </span>
        </div>
        {view === 'sign-in' && (
          <SignInForm email={email} setEmail={setEmail} onSignedIn={onSignedIn} onForgot={() => setView('reset-email')} />
        )}
        {view === 'reset-email' && (
          <ResetEmailForm email={email} setEmail={setEmail} onSent={() => setView('reset')} onBack={() => setView('sign-in')} />
        )}
        {view === 'reset' && <ResetForm email={email} onSignedIn={onSignedIn} onBack={() => setView('reset-email')} />}
      </div>
    </main>
  );
}

function PasswordInput({ id, value, onChange, autoComplete }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="password-field">
      <input id={id} type={shown ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} required />
      <button type="button" className="password-toggle" aria-pressed={shown} aria-controls={id} onClick={() => setShown(!shown)}>
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (event: FormEvent, action: () => Promise<void>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function SignInForm(props: {
  email: string;
  setEmail: (v: string) => void;
  onSignedIn: (staff: Staff) => void;
  onForgot: () => void;
}) {
  const { email, setEmail } = props;
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const { busy, error, run } = useSubmit();
  const ids = { email: useId(), password: useId(), totp: useId() };

  const submit = (event: FormEvent) =>
    run(event, async () => {
      const { staff } = await api.signIn(email.trim(), password, totp);
      props.onSignedIn(staff);
    });

  return (
    <form className="signin-form" onSubmit={(e) => void submit(e)}>
      <div className="signin-head">
        <h1>Sign in</h1>
        <p className="muted">Enter your staff email, password and 6-digit authenticator code.</p>
      </div>

      <div className="signin-field">
        <label className="label" htmlFor={ids.email}>Email</label>
        <input id={ids.email} type="email" autoComplete="username" placeholder="you@alitaptap.ph" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </div>

      <div className="signin-field">
        <label className="label" htmlFor={ids.password}>Password</label>
        <PasswordInput id={ids.password} value={password} onChange={setPassword} autoComplete="current-password" />
      </div>

      <div className="signin-field">
        <label className="label" htmlFor={ids.totp}>Authenticator code</label>
        <input
          id={ids.totp}
          className="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          value={totp}
          onChange={(e) => setTotp(digits(e.target.value))}
          required
        />
      </div>

      {error !== null && <ErrorNote error={error} />}

      <button type="submit" className="btn btn-primary btn-block" disabled={busy || !email.trim() || !password || totp.length !== 6}>
        {busy ? 'Checking…' : 'Sign in'}
      </button>

      <div className="signin-foot">
        <button type="button" className="signin-alt" onClick={props.onForgot}>
          First time, or forgot your password?
        </button>
      </div>

    </form>
  );
}

function ResetEmailForm(props: { email: string; setEmail: (v: string) => void; onSent: () => void; onBack: () => void }) {
  const { email, setEmail } = props;
  const { busy, error, run } = useSubmit();
  const id = useId();

  const submit = (event: FormEvent) =>
    run(event, async () => {
      await api.startReset(email.trim());
      props.onSent();
    });

  return (
    <form className="signin-form" onSubmit={(e) => void submit(e)}>
      <div className="signin-head">
        <h1>Set your password</h1>
        <p className="muted">We email you a 6-digit code. You will also need your authenticator app.</p>
      </div>

      <div className="signin-field">
        <label className="label" htmlFor={id}>Email</label>
        <input id={id} type="email" autoComplete="username" placeholder="you@alitaptap.ph" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </div>

      {error !== null && <ErrorNote error={error} />}

      <button type="submit" className="btn btn-primary btn-block" disabled={busy || !email.trim()}>
        {busy ? 'Sending…' : 'Email me a code'}
      </button>

      <div className="signin-foot">
        <button type="button" className="signin-alt" onClick={props.onBack}>
          Back to sign in
        </button>
      </div>
    </form>
  );
}

function ResetForm(props: { email: string; onSignedIn: (staff: Staff) => void; onBack: () => void }) {
  const { email } = props;
  const [code, setCode] = useState('');
  const [totp, setTotp] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const { busy, error, run } = useSubmit();
  const ids = { code: useId(), totp: useId(), password: useId(), again: useId() };
  const mismatch = again.length > 0 && again !== password;

  const submit = (event: FormEvent) =>
    run(event, async () => {
      const { staff } = await api.reset(email.trim(), code, totp, password);
      props.onSignedIn(staff);
    });

  return (
    <form className="signin-form" onSubmit={(e) => void submit(e)}>
      <div className="signin-head">
        <h1>Set your password</h1>
        <p className="muted">
          If <strong>{email}</strong> is a staff address, a 6-digit code is on its way.
        </p>
      </div>

      <div className="signin-codes">
        <div className="signin-field">
          <label className="label" htmlFor={ids.code}>Email code</label>
          <input id={ids.code} className="code" inputMode="numeric" autoComplete="off" placeholder="000000" value={code} onChange={(e) => setCode(digits(e.target.value))} required autoFocus />
        </div>
        <div className="signin-field">
          <label className="label" htmlFor={ids.totp}>Authenticator code</label>
          <input id={ids.totp} className="code" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" value={totp} onChange={(e) => setTotp(digits(e.target.value))} required />
        </div>
      </div>

      <div className="signin-field">
        <label className="label" htmlFor={ids.password}>New password</label>
        <PasswordInput id={ids.password} value={password} onChange={setPassword} autoComplete="new-password" />
        <p className="hint">At least 12 characters.</p>
      </div>

      <div className="signin-field">
        <label className="label" htmlFor={ids.again}>Confirm new password</label>
        <PasswordInput id={ids.again} value={again} onChange={setAgain} autoComplete="new-password" />
        {mismatch && <p className="field-error" role="alert">The two passwords do not match.</p>}
      </div>

      {error !== null && <ErrorNote error={error} />}

      <button
        type="submit"
        className="btn btn-primary btn-block"
        disabled={busy || code.length !== 6 || totp.length !== 6 || [...password].length < 12 || again !== password}
      >
        {busy ? 'Saving…' : 'Set password and sign in'}
      </button>

      <div className="signin-foot">
        <button type="button" className="signin-alt" onClick={props.onBack}>
          Send a new code
        </button>
      </div>
    </form>
  );
}
