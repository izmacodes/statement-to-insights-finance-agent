import { motion, useReducedMotion } from 'framer-motion';
import React, { type FormEvent, useEffect, useState } from 'react';
import { ClinicalIcon } from '../components/OpsPrimitives';
import { fetchDemoAccounts, login } from '../phase3Api';
import type { DemoAccount, LoginResponse, UserRole } from '../phase3Types';

interface LoginScreenProps {
  blockedNotice: string | null;
  onLoginSuccess: (session: LoginResponse) => void;
}

const ROLE_DESCRIPTIONS: Record<UserRole, { badge: string; scope: string }> = {
  coordinator: {
    badge: 'Full Coordination',
    scope: 'Create cases, ingest events, adjust timing limits, resolve conflicts & manage alerts.',
  },
  clinical_staff: {
    badge: 'Bedside & Lab Ops',
    scope: 'Monitor workflows, ingest telemetry, update connection feeds & acknowledge alerts.',
  },
  reviewer: {
    badge: 'Governance & Audit',
    scope: 'Inspect discrepancies, resolve conflicts, triage unmapped events & review audit logs.',
  },
};

export function LoginScreen({ blockedNotice, onLoginSuccess }: LoginScreenProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
        // Manual sign-in remains functional if demo account directory fails
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim()) {
      setError('Please enter your authorized hospital staff username.');
      return;
    }
    if (!password) {
      setError('Please enter your staff password.');
      return;
    }
    setIsSubmitting(true);
    try {
      const session = await login(username.trim(), password);
      onLoginSuccess(session);
    } catch (err) {
      setError((err as Error).message || 'Authentication failed. Check your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-shell" data-testid="login-screen">
      <motion.div
        className="login-container"
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
        animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0.12 : 0.36, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* Left Clinical Hero Panel */}
        <section className="login-hero" aria-label="MINIZ platform overview">
          <div className="login-hero-top">
            <div className="login-brand-lockup">
              <div className="login-monogram" aria-hidden="true">
                MZ
              </div>
              <div>
                <div className="login-brand-name">MINIZ</div>
                <div className="login-brand-sub">Hospital Transplant Operations · Phase 3</div>
              </div>
            </div>
            <span className={`live-pill ${reducedMotion ? 'no-pulse' : ''}`}>
              <span className="live-pill-dot" />
              REAL-TIME MONITOR
            </span>
          </div>

          <div className="login-hero-copy">
            <h1 className="login-hero-title">
              Precision Workflow Coordination &amp; Viability Monitoring
            </h1>
            <p className="login-hero-desc">
              Unified operational visibility across Compatibility Testing, Theatre Booking,
              Cold-Chain Transport, Hospital Arrival, and Surgery with live countdowns, conflict
              triage, and immutable audit logging.
            </p>
          </div>

          <div className="login-pillar-grid">
            {[
              { icon: 'clock' as const, title: '5-Stage DAG', sub: 'Live countdowns & soft/hard limits' },
              { icon: 'shield' as const, title: 'Role-Enforced', sub: 'Coordinator, Clinical & Reviewer RBAC' },
              { icon: 'timeline' as const, title: 'SSE Telemetry', sub: 'HL7 v2, FHIR & GPS adapter feeds' },
            ].map((item, idx) => (
              <motion.div
                key={item.title}
                className="login-pillar-card"
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: reducedMotion ? 0 : 0.1 + idx * 0.06, duration: 0.28 }}
              >
                <ClinicalIcon name={item.icon} size={18} className="login-pillar-icon" />
                <div className="login-pillar-title">{item.title}</div>
                <div className="login-pillar-sub">{item.sub}</div>
              </motion.div>
            ))}
          </div>

          <div className="login-safety-box">
            <ClinicalIcon name="shield" size={16} />
            <span>
              <strong>Clinical Safety Boundary:</strong> MINIZ is an operational workflow monitor
              and decision-support system only. It never allocates organs, determines recipient
              eligibility, declares organs safe/unsafe, or overrides clinicians and statutory
              authorities.
            </span>
          </div>
        </section>

        {/* Right Sign-In & Role Access Card */}
        <section className="login-form-panel" aria-label="Authorized staff sign-in">
          <div className="login-form-header">
            <span className="brand-eyebrow">Authorized Access Gate</span>
            <h2 className="login-form-title">Hospital Staff Sign-In</h2>
            <p className="screen-subtitle">
              Authenticate with your staff account or select a role profile below to inspect
              role-specific workflows.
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
            <motion.div
              className="error-banner"
              role="alert"
              data-testid="login-error"
              initial={reducedMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
            >
              <div>
                <strong>Sign-In Error:</strong> <span>{error}</span>
              </div>
            </motion.div>
          )}

          <form className="login-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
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
              <div className="password-input-wrap">
                <input
                  id="login-password"
                  data-testid="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter staff password"
                  className="text-input password-input"
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <ClinicalIcon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                  <span>{showPassword ? 'Hide' : 'Show'}</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-block login-submit-btn"
              data-testid="login-submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Verifying Staff Session...' : 'Sign In to MINIZ Operations'}
            </button>
          </form>

          <div className="demo-accounts-section">
            <div className="demo-accounts-heading">
              <span>Synthetic Demo Staff Accounts</span>
              <span className="organ-chip">RBAC Verified</span>
            </div>

            {demoAccounts.length === 0 ? (
              <div className="empty-state">Loading authorized role directory...</div>
            ) : (
              <div className="demo-account-list">
                {demoAccounts.map((acc) => {
                  const meta = ROLE_DESCRIPTIONS[acc.role];
                  const selected = username === acc.username;
                  return (
                    <div
                      key={acc.username}
                      className={`demo-account-item ${selected ? 'selected' : ''}`}
                    >
                      <div className="demo-account-info">
                        <div className="demo-acc-role">
                          {acc.label} <span className="organ-chip">{meta.badge}</span>
                        </div>
                        <div className="demo-acc-creds">
                          <code>{acc.username}</code>
                        </div>
                        <div className="demo-acc-perm">{meta.scope}</div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${selected ? 'btn-primary' : ''}`}
                        data-testid={`fill-demo-${acc.role}`}
                        onClick={() => {
                          setUsername(acc.username);
                          setPassword(acc.password);
                          setError(null);
                        }}
                      >
                        {selected ? 'Selected' : 'Use Role'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </motion.div>
    </div>
  );
}
