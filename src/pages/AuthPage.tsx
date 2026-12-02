import { useState, type FormEvent } from 'react';
import { useAuth } from '../lib/auth';

type AuthMode = 'login' | 'signup' | 'forgot';

export default function AuthPage() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const {
    user,
    loading,
    configured,
    recoveryMode,
    signInWithPassword,
    signUpWithPassword,
    requestPasswordReset,
    updatePassword,
    clearRecoveryMode,
  } = useAuth();

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!configured) {
      setError('Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.');
      return;
    }

    if (mode !== 'forgot' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const result = await requestPasswordReset(email);
        if (result.error) {
          setError(result.error);
          return;
        }
        setNotice('Password reset link sent! Check your email inbox.');
        return;
      }

      if (mode === 'login') {
        const result = await signInWithPassword(email, password);
        if (result.error) {
          setError(result.error);
          return;
        }
        return;
      }

      const result = await signUpWithPassword(email, password, displayName);
      if (result.error) {
        setError(result.error);
        return;
      }

      if (result.needsEmailConfirmation) {
        setNotice('Account created! Check your inbox for a confirmation link before signing in.');
        setPassword('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (password.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await updatePassword(password);
      if (result.error) {
        setError(result.error);
        return;
      }
      setPassword('');
      setNotice('Password updated! You are signed in.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <section className="page auth-wrap">
        <div className="auth-card">
          <p className="eyebrow">Premier League Hub</p>
          <h1>Checking session…</h1>
        </div>
      </section>
    );
  }

  if (recoveryMode && user) {
    return (
      <section className="page auth-wrap">
        <div className="auth-card">
          <p className="eyebrow">Reset Password</p>
          <h1>Choose a new password</h1>
          <p className="sub">Enter a new password for {user.email ?? 'your account'}.</p>

          {error && (
            <div className="alert" role="alert">
              {error}
            </div>
          )}

          <form className="auth-form" onSubmit={(event) => void handlePasswordUpdate(event)}>
            <label className="field">
              <span className="field__label">New password</span>
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
              />
            </label>
            <div className="auth-account__actions">
              <button type="submit" className="btn" disabled={submitting}>
                {submitting ? 'Updating…' : 'Update password'}
              </button>
              <button type="button" className="btn btn--ghost" onClick={clearRecoveryMode} disabled={submitting}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      </section>
    );
  }

  return (
    <section className="page auth-wrap">
      <div className="auth-card">
        <p className="eyebrow">Premier League Match Hub</p>
        <h1>
          {mode === 'login' ? 'Sign in to continue' : mode === 'signup' ? 'Create your account' : 'Reset your password'}
        </h1>
        <p className="sub">
          {mode === 'login'
            ? 'Access live, upcoming, and past Premier League matches with win probabilities and full match statistics.'
            : mode === 'signup'
              ? 'Sign up to unlock Premier League fixtures, live scores, win probabilities, and detailed statistics.'
              : 'Enter your email and we will send you a password reset link.'}
        </p>

        <div className="segmented auth-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'segmented__item is-active' : 'segmented__item'}
            onClick={() => switchMode('login')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={mode === 'signup' ? 'segmented__item is-active' : 'segmented__item'}
            onClick={() => switchMode('signup')}
          >
            Sign up
          </button>
        </div>

        {!configured && (
          <div className="notice" role="status">
            <strong>Supabase not configured:</strong> add your Supabase URL and anon/publishable key in <code>.env</code>{' '}
            to enable login and signup.
          </div>
        )}

        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}

        {notice && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}

        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          {mode === 'signup' && (
            <label className="field">
              <span className="field__label">Name (optional)</span>
              <input
                type="text"
                autoComplete="name"
                placeholder="Alex Morgan"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                disabled={submitting || !configured}
              />
            </label>
          )}

          <label className="field">
            <span className="field__label">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={submitting || !configured}
            />
          </label>

          {mode !== 'forgot' && (
            <label className="field">
              <span className="field__label">Password</span>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder="At least 6 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting || !configured}
              />
            </label>
          )}

          <button type="submit" className="btn auth-submit" disabled={submitting || !configured}>
            {submitting
              ? mode === 'login'
                ? 'Signing in…'
                : mode === 'signup'
                  ? 'Creating account…'
                  : 'Sending reset link…'
              : mode === 'login'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Sign up'
                  : 'Send reset link'}
          </button>

          {mode === 'login' ? (
            <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>
              Forgot password?
            </button>
          ) : mode === 'forgot' ? (
            <button type="button" className="link-btn" onClick={() => switchMode('login')}>
              Back to sign in
            </button>
          ) : null}
        </form>
      </div>
    </section>
  );
}
