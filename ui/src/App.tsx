import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'framer-motion';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClinicalIcon,
  type IconName,
  SkeletonPanel,
  type ToastItem,
  ToastViewport,
} from './components/OpsPrimitives';
import {
  fetchAuthMe,
  fetchCases,
  logout,
  streamPhase3Updates,
  UnauthorizedError,
} from './phase3Api';
import { getRoleLabel } from './phase3Format';
import type { AuthUser, CaseSummaryPayload, LoginResponse } from './phase3Types';
import { CaseMonitorView } from './screens/CaseMonitorView';
import { LoginScreen } from './screens/LoginScreen';
import { Phase2ScenarioSandbox } from './screens/Phase2ScenarioSandbox';
import { Phase3Dashboard } from './screens/Phase3Dashboard';
import {
  Phase3AlertCentre,
  Phase3AuditView,
  Phase3ConfirmationCentre,
  Phase3ConnectionsView,
  Phase3TimelineView,
} from './screens/Phase3OpsScreens';

type NavTab =
  | 'dashboard'
  | 'case_detail'
  | 'alerts'
  | 'confirmations'
  | 'timeline'
  | 'connections'
  | 'audit'
  | 'scenarios';

const TOKEN_STORAGE_KEY = 'miniz_phase3_token';

function parseRouteFromLocation(): {
  tab: NavTab;
  caseId: string | null;
  attemptedProtected: boolean;
} {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/login') {
    return { tab: 'dashboard', caseId: null, attemptedProtected: false };
  }
  if (path === '/dashboard') {
    return { tab: 'dashboard', caseId: null, attemptedProtected: true };
  }
  if (path.startsWith('/cases/')) {
    const cid = decodeURIComponent(path.slice('/cases/'.length));
    return { tab: 'case_detail', caseId: cid || null, attemptedProtected: true };
  }
  if (path === '/alerts') return { tab: 'alerts', caseId: null, attemptedProtected: true };
  if (path === '/confirmations')
    return { tab: 'confirmations', caseId: null, attemptedProtected: true };
  if (path === '/timeline') return { tab: 'timeline', caseId: null, attemptedProtected: true };
  if (path === '/connections') return { tab: 'connections', caseId: null, attemptedProtected: true };
  if (path === '/audit') return { tab: 'audit', caseId: null, attemptedProtected: true };
  if (path === '/scenarios') return { tab: 'scenarios', caseId: null, attemptedProtected: true };
  return { tab: 'dashboard', caseId: null, attemptedProtected: true };
}

function buildPathForState(tab: NavTab, caseId: string | null): string {
  switch (tab) {
    case 'case_detail':
      return caseId ? `/cases/${encodeURIComponent(caseId)}` : '/dashboard';
    case 'alerts':
      return '/alerts';
    case 'confirmations':
      return '/confirmations';
    case 'timeline':
      return '/timeline';
    case 'connections':
      return '/connections';
    case 'audit':
      return '/audit';
    case 'scenarios':
      return '/scenarios';
    default:
      return '/dashboard';
  }
}

function AppWorkspace() {
  const reducedMotion = Boolean(useReducedMotion());
  const initialRoute = useMemo(() => parseRouteFromLocation(), []);

  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(Boolean(token));
  const [blockedNotice, setBlockedNotice] = useState<string | null>(
    !token && initialRoute.attemptedProtected
      ? `Access to '${window.location.pathname}' requires an authorized hospital login.`
      : null
  );

  const [activeTab, setActiveTab] = useState<NavTab>(initialRoute.tab);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(initialRoute.caseId);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const [cases, setCases] = useState<CaseSummaryPayload[]>([]);
  const [casesError, setCasesError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState<boolean>(false);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const streamAbortRef = useRef<AbortController | null>(null);

  const pushToast = useCallback(
    (kind: 'success' | 'error' | 'info', title: string, message: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const navigate = useCallback((tab: NavTab, caseId: string | null = null) => {
    setActiveTab(tab);
    setSelectedCaseId(caseId);
    setMobileMenuOpen(false);
    const nextPath = buildPathForState(tab, caseId);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ tab, caseId }, '', nextPath);
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      const parsed = parseRouteFromLocation();
      if (!token && parsed.attemptedProtected) {
        setBlockedNotice(`Access to '${window.location.pathname}' requires login.`);
        window.history.replaceState({}, '', '/');
        return;
      }
      setActiveTab(parsed.tab);
      setSelectedCaseId(parsed.caseId);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [token]);

  // 1-second monotonic UI ticker for live countdown display
  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [user]);

  const handleForceLogout = useCallback((notice?: string) => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
    try {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setToken(null);
    setUser(null);
    setCases([]);
    setStreamConnected(false);
    setBlockedNotice(notice ?? null);
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  // Validate stored token on mount
  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      if (window.location.pathname !== '/' && window.location.pathname !== '/login') {
        window.history.replaceState({}, '', '/');
      }
      return;
    }
    setAuthChecking(true);
    fetchAuthMe(token)
      .then((res) => {
        setUser(res.user);
        setBlockedNotice(null);
      })
      .catch(() => {
        handleForceLogout('Your session expired or is invalid. Please sign in again.');
      })
      .finally(() => setAuthChecking(false));
  }, [token, handleForceLogout]);

  const refreshCases = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetchCases(token);
      setCases(res.cases);
      setCasesError(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        handleForceLogout('Session expired. Please sign in again.');
      } else {
        setCasesError((err as Error).message);
      }
    }
  }, [token, handleForceLogout]);

  // Load initial cases and connect live SSE stream once authenticated
  useEffect(() => {
    if (!token || !user) return;
    void refreshCases();

    let cancelled = false;
    let retryTimer: number | null = null;

    const connectStream = () => {
      if (cancelled) return;
      if (streamAbortRef.current) streamAbortRef.current.abort();
      const ctrl = new AbortController();
      streamAbortRef.current = ctrl;

      streamPhase3Updates(
        token,
        (heartbeat) => {
          if (cancelled) return;
          setStreamConnected(true);
          setLastHeartbeatAt(heartbeat.server_time_utc);
          setCases(heartbeat.cases);
          setCasesError(null);
        },
        ctrl.signal
      ).catch((err) => {
        if (cancelled || (err as Error).name === 'AbortError') return;
        setStreamConnected(false);
        if (err instanceof UnauthorizedError) {
          handleForceLogout('Session expired. Please sign in again.');
          return;
        }
        retryTimer = window.setTimeout(connectStream, 3500);
      });
    };

    connectStream();

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (streamAbortRef.current) streamAbortRef.current.abort();
    };
  }, [token, user, refreshCases, handleForceLogout]);

  const handleLoginSuccess = (session: LoginResponse) => {
    try {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, session.token);
    } catch {
      // ignore storage errors
    }
    setToken(session.token);
    setUser(session.user);
    setBlockedNotice(null);
    pushToast('info', 'Signed In', `Welcome, ${session.user.full_name}`);
    if (session.user.role === 'reviewer') {
      navigate('confirmations', null);
    } else {
      navigate('dashboard', null);
    }
  };

  const handleLogoutClick = async () => {
    if (token) {
      try {
        await logout(token);
      } catch {
        // still clear client session
      }
    }
    handleForceLogout(null);
  };

  const totalAlerts = useMemo(
    () => cases.reduce((acc, c) => acc + c.active_alerts_count, 0),
    [cases]
  );
  const totalConfirmations = useMemo(
    () => cases.reduce((acc, c) => acc + c.pending_confirmations_count, 0),
    [cases]
  );

  const navItems: Array<{
    id: Exclude<NavTab, 'case_detail'>;
    label: string;
    icon: IconName;
    testId: string;
    badge?: number;
    badgeKind?: 'critical' | 'conflict';
  }> = [
    {
      id: 'dashboard',
      label: 'Operations Dashboard',
      icon: 'dashboard',
      testId: 'nav-dashboard',
      badge: cases.length,
    },
    {
      id: 'alerts',
      label: 'Alert Centre',
      icon: 'alerts',
      testId: 'nav-alerts',
      badge: totalAlerts,
      badgeKind: totalAlerts > 0 ? 'critical' : undefined,
    },
    {
      id: 'confirmations',
      label: 'Confirmations & Unmapped',
      icon: 'confirmations',
      testId: 'nav-confirmations',
      badge: totalConfirmations,
      badgeKind: totalConfirmations > 0 ? 'conflict' : undefined,
    },
    {
      id: 'timeline',
      label: 'Event Timeline',
      icon: 'timeline',
      testId: 'nav-timeline',
    },
    {
      id: 'connections',
      label: 'Connections & Specs',
      icon: 'connections',
      testId: 'nav-connections',
    },
    {
      id: 'audit',
      label: 'Audit History',
      icon: 'audit',
      testId: 'nav-audit',
    },
    {
      id: 'scenarios',
      label: 'Scenario Replay',
      icon: 'scenarios',
      testId: 'nav-scenarios',
    },
  ];

  if (authChecking) {
    return (
      <div className="app-shell">
        <SkeletonPanel rows={4} />
      </div>
    );
  }

  if (!token || !user) {
    return (
      <div className="app-shell">
        <LoginScreen blockedNotice={blockedNotice} onLoginSuccess={handleLoginSuccess} />
        <footer className="global-footer" data-testid="global-footer">
          Operational decision-support only · MINIZ never allocates organs, determines
          compatibility, declares organs safe or unsafe, or overrides clinicians and statutory
          authorities
        </footer>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />

      <header className="top-bar">
        <div className="top-bar-left">
          <button
            type="button"
            className="btn mobile-menu-btn"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            <ClinicalIcon name={mobileMenuOpen ? 'close' : 'menu'} size={18} />
          </button>
          <div className="brand-lockup-inline">
            <div className="brand-monogram" aria-hidden="true">
              MZ
            </div>
            <div className="brand-block">
              <span className="brand-eyebrow">
                MINIZ · Hospital Transplant Operations &amp; Viability Monitor
              </span>
              <h1 className="brand-title">Centralized Transplant Workflow Monitor</h1>
            </div>
          </div>
        </div>

        <div className="controls-row">
          <div className="user-pill" data-testid="logged-in-user">
            <span className="user-pill-name">{user.full_name}</span>
            <span className="user-pill-role">
              {getRoleLabel(user.role)} · {user.department}
            </span>
          </div>
          <span
            className={`conn-badge ${streamConnected ? 'conn-badge-live' : 'conn-badge-simulated'}`}
            data-testid="stream-health-pill"
          >
            {streamConnected ? 'STREAM LIVE' : 'SYNCING'}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => void refreshCases()}
            title="Refresh live data"
          >
            <ClinicalIcon name="refresh" size={14} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn"
            data-testid="logout-btn"
            onClick={() => void handleLogoutClick()}
          >
            <ClinicalIcon name="logout" size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <div className="ops-frame">
        {/* Responsive Animated Navigation Sidebar */}
        <aside
          className={`ops-sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}
          aria-label="MINIZ Hospital Operations Navigation"
        >
          <nav className="nav-tabs nav-sidebar-list">
            {navItems.map((item) => {
              const isActive =
                activeTab === item.id ||
                (item.id === 'dashboard' && activeTab === 'case_detail');
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-tab ${isActive ? 'active' : ''}`}
                  data-testid={item.testId}
                  onClick={() => navigate(item.id)}
                >
                  {isActive && !reducedMotion && (
                    <motion.span
                      layoutId="miniz-nav-indicator"
                      className="nav-active-bar"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    />
                  )}
                  <ClinicalIcon name={item.icon} size={17} />
                  <span className="nav-tab-label">{item.label}</span>
                  {typeof item.badge === 'number' && (
                    <span className={`tab-count ${item.badgeKind ?? ''}`}>{item.badge}</span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="sidebar-safety-card">
            <div className="sidebar-safety-title">
              <ClinicalIcon name="shield" size={14} />
              <span>Decision-Support Scope</span>
            </div>
            <p className="sidebar-safety-copy">
              Monitors timing and workflow telemetry only. Clinical, surgical, and allocation
              authority stays with licensed clinicians.
            </p>
          </div>
        </aside>

        <main className="main-workspace">
          {casesError && (
            <div className="error-banner" role="alert">
              <div>
                <strong>API Error:</strong> <span>{casesError}</span>
              </div>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void refreshCases()}
              >
                Retry
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${selectedCaseId ?? ''}`}
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: reducedMotion ? 0.08 : 0.18 }}
            >
              {activeTab === 'dashboard' && (
                <Phase3Dashboard
                  token={token}
                  user={user}
                  cases={cases}
                  nowMs={nowMs}
                  lastHeartbeatAt={lastHeartbeatAt}
                  streamConnected={streamConnected}
                  onSelectCase={(cid) => navigate('case_detail', cid)}
                  onCaseCreated={refreshCases}
                  onNavigateTab={(t) => navigate(t)}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'case_detail' && selectedCaseId && (
                <CaseMonitorView
                  token={token}
                  user={user}
                  caseId={selectedCaseId}
                  nowMs={nowMs}
                  refreshTick={refreshTick}
                  onBack={() => navigate('dashboard')}
                  onDataMutated={refreshCases}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'alerts' && (
                <Phase3AlertCentre
                  token={token}
                  user={user}
                  cases={cases}
                  refreshTick={refreshTick}
                  onDataMutated={refreshCases}
                  onOpenCase={(cid) => navigate('case_detail', cid)}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'confirmations' && (
                <Phase3ConfirmationCentre
                  token={token}
                  user={user}
                  cases={cases}
                  refreshTick={refreshTick}
                  onDataMutated={refreshCases}
                  onOpenCase={(cid) => navigate('case_detail', cid)}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'timeline' && (
                <Phase3TimelineView
                  token={token}
                  user={user}
                  cases={cases}
                  refreshTick={refreshTick}
                  onDataMutated={refreshCases}
                  onOpenCase={(cid) => navigate('case_detail', cid)}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'connections' && (
                <Phase3ConnectionsView
                  token={token}
                  user={user}
                  cases={cases}
                  refreshTick={refreshTick}
                  onDataMutated={refreshCases}
                  onOpenCase={(cid) => navigate('case_detail', cid)}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'audit' && (
                <Phase3AuditView
                  token={token}
                  user={user}
                  cases={cases}
                  refreshTick={refreshTick}
                  onDataMutated={refreshCases}
                  onOpenCase={(cid) => navigate('case_detail', cid)}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'scenarios' && <Phase2ScenarioSandbox />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <footer className="global-footer" data-testid="global-footer">
        Operational decision-support only · MINIZ never allocates organs, determines
        compatibility, declares organs safe or unsafe, or overrides clinicians and statutory
        authorities
      </footer>
    </div>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppWorkspace />
    </MotionConfig>
  );
}
