import { useEffect, useRef, useState } from 'react';
import type { AuthResult, Bootstrap } from '../shared';

type AuthViewProps = {
  mode: 'login' | 'signup';
  email?: string | null;
  onAuthed: (bootstrap: Bootstrap) => void;
};

const EMPTY = { workspaceName: 'Purlin', name: '', email: '', password: '' };

export function AuthView({ mode, email, onAuthed }: AuthViewProps) {
  const [form, setForm] = useState({ ...EMPTY, email: email ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  const finish = (result: AuthResult) => {
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onAuthed(result.bootstrap);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = mode === 'signup'
        ? await window.purlin.signup(form)
        : await window.purlin.login({ email: form.email, password: form.password });
      finish(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not unlock the workspace.');
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    setError(null);
    setBusy(true);
    try {
      finish(await window.purlin.skipAuth());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not open the workspace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <section className="auth-brand" aria-label="About Purlin">
        <div className="auth-mark">
          <svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" fillRule="evenodd" d="M6 21V3h8.5l4.5 4.5v6.5H9V21H6Z M9 6h7v6.5H9V6Z" />
          </svg>
          <strong>Purlin</strong>
        </div>
        <h1>Hold the roof up.</h1>
        <p>Issues, boards, decisions, and the agents working beside you — in one local workspace.</p>
        <ul className="auth-points">
          <li>One SQLite file you can copy, back up, and own.</li>
          <li>Agents work through scoped MCP tokens, never ambient access.</li>
          <li>Nothing leaves this machine unless you explicitly enable it.</li>
        </ul>
        <div className="auth-quiet">Solo by default. Team mode stays optional.</div>
      </section>

      <section className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <div className="auth-kicker">{mode === 'signup' ? 'First run' : 'Locked'}</div>
          <h2>{mode === 'signup' ? 'Create your workspace' : 'Welcome back'}</h2>
          <p className="auth-sub">
            {mode === 'signup'
              ? 'This account unlocks the app on this device. No server, no email verification.'
              : 'Unlock the local workspace on this device.'}
          </p>

          {mode === 'signup' && (
            <>
              <label className="auth-field">
                <span>Workspace</span>
                <input data-purlin-id="auth-workspace" value={form.workspaceName} onChange={update('workspaceName')} autoComplete="organization" />
              </label>
              <label className="auth-field">
                <span>Your name</span>
                <input ref={first} data-purlin-id="auth-name" value={form.name} onChange={update('name')} autoComplete="name" placeholder="Ada Lovelace" />
              </label>
            </>
          )}

          <label className="auth-field">
            <span>Email</span>
            <input
              ref={mode === 'login' ? first : undefined}
              data-purlin-id="auth-email"
              type="email"
              value={form.email}
              onChange={update('email')}
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <input
              data-purlin-id="auth-password"
              type="password"
              value={form.password}
              onChange={update('password')}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
            />
          </label>

          {error && <div className="auth-error" role="alert">{error}</div>}

          <button data-purlin-id="auth-submit" className="auth-submit" type="submit" disabled={busy}>
            {mode === 'signup' ? 'Create workspace' : 'Unlock workspace'}
          </button>

          {mode === 'signup' && (
            <button data-purlin-id="auth-skip" className="auth-skip" type="button" onClick={() => void skip()} disabled={busy}>
              Continue without an account
            </button>
          )}

          <div className="auth-note">
            Passwords are hashed with scrypt and stay in your local database. Use the same account to
            unlock a Team hub later.
          </div>
        </form>
      </section>
    </div>
  );
}
