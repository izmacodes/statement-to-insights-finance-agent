import { type FormEvent, useEffect, useState } from 'react';
import { fetchDemoAccounts, login } from '../phase3Api';
import type { DemoAccount, LoginResponse } from '../phase3Types';

interface LoginScreenProps {
  blockedNotice: string | null;
  onLoginSuccess: (session: LoginResponse) => void;
}

export function LoginScreen({ blockedNotice, onLoginSuccess }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    let active = true;
    fetchDemoAccounts()
      .then((res) => {
        if (active) setDemoAccounts(res.accounts);
      })
      .catch(() => {
        // Login still works even if demo accounts fail to load
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setIsSubmitting(true);
    try {
      const session = await login(username.trim(), password);
      onLoginSuccess(session);
    } catch (err) {
      setError((err as Error).message || 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-shell" data-testid="login-screen">
      <div className="login-layout">
        <section className="login-card">
          <div className="brand-block">
            <span className="brand-eyebrow">MINIZ Hospital Transplant Operations · Phase 3</span>
            <h1 className="brand-title">Authorized Hospital Sign-In</h1>
            <p className="screen-subtitle">
              Centralized transplant workflow monitoring, countdown tracking, conflict verification,
              and operational audit trail.
            </p>
          </div>

          {blockedNotice && (
            <div className="error-banner" role="alert" data-testid="route-blocked-notice">
              <div>
                <strong>Authentication Required:</strong> <span>{blockedNotice}</span>
              </div>
            </div>
          )}

          {error && (
            <div className="error-banner" role="alert" data-testid="login-error">
              <div>
                <strong>Sign-In Error:</strong> <span>{error}</span>
              </div>
            </div>
          )}

          <form className="login-form" onSubmit={(e) => void handleSubmit(e)}>
            <div className="form-field">
              <label htmlFor="login-username" className="control-label">
                Staff Username
              </label>
              <input
                id="login-username"
                data-testid="login-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. coord.arya"
                className="text-input"
              />
            </div>

            <div className="form-field">
              <label htmlFor="login-password" className="control-label">
                Password
              </label>
              <input
                id="login-password"
                data-testid="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter staff password"
                className="text-input"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block"
              data-testid="login-submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Verifying Credentials...' : 'Sign In to MINIZ Operations'}
            </button>
          </form>

          <div className="safety-callout">
            <strong>Safety &amp; Clinical Boundary:</strong> Decision-support and workflow
            monitoring only. MINIZ never allocates organs, determines compatibility, authorizes
            surgery, or overrides clinicians and statutory authorities.
          </div>
        </section>

        <aside className="demo-accounts-card" aria-label="Synthetic demonstration accounts">
          <div className="screen-header">
            <div>
              <h2 className="screen-title">Synthetic Demo Accounts</h2>
              <p className="screen-subtitle">
                Prototype hospital role accounts (click to autofill credentials).
              </p>
            </div>
            <span className="conn-badge conn-badge-simulated">SYNTHETIC AUTH</span>
          </div>

          <div className="demo-account-list">
            {demoAccounts.map((acc) => (
              <div key={acc.username} className="demo-account-item">
                <div>
                  <div className="demo-acc-role">{acc.label}</div>
                  <div className="demo-acc-creds">
                    <code>{acc.username}</code> · <code>{acc.password}</code>
                  </div>
                  <div className="demo-acc-perm">
                    {acc.role === 'coordinator'
                      ? 'Full workflow monitoring, case creation, timing config, event ingestion, alerts & conflict resolution.'
                      : acc.role === 'clinical_staff'
                        ? 'Case monitoring, synthetic event ingestion, connection updates & alert acknowledgement (conflict resolution restricted).'
                        : 'Read-only case monitoring, conflict confirmation review, unmapped event triage & audit history.'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn"
                  data-testid={`fill-demo-${acc.role}`}
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword(acc.password);
                    setError(null);
                  }}
                >
                  Use Account
                </button>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
