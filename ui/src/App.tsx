import { MotionConfig } from 'framer-motion';
import { default as React, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const TOKEN_STORAGE_KEY = 'viraflow_phase3_token';

function parseRouteFromLocation(): { tab: NavTab; caseId: string | null; attemptedProtected: boolean } {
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
  if (path === '/confirmations') return { tab: 'confirmations', caseId: null, attemptedProtected: true };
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

export function App() {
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

  const [cases, setCases] = useState<CaseSummaryPayload[]>([]);
  const [casesError, setCasesError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState<boolean>(false);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const streamAbortRef = useRef<AbortController | null>(null);

  const navigate = useCallback((tab: NavTab, caseId: string | null = null) => {
    setActiveTab(tab);
    setSelectedCaseId(caseId);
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
    // Role-based landing destination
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

  if (authChecking) {
    return (
      <div className="app-shell">
        <div className="screen-panel">
          <div className="empty-state">Verifying hospital staff session...</div>
        </div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="app-shell">
          <LoginScreen blockedNotice={blockedNotice} onLoginSuccess={handleLoginSuccess} />
          <footer className="global-footer" data-testid="global-footer">
            Operational decision-support only · This platform never allocates organs, determines
            compatibility, authorizes surgery, or overrides clinicians and statutory authorities
          </footer>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <header className="top-bar">
          <div className="brand-block">
            <span className="brand-eyebrow">
              ViraFlow · Hospital Transplant Operations & Viability Monitor
            </span>
            <h1 className="brand-title">Centralized Transplant Workflow Monitor</h1>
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
              data-testid="logout-btn"
              onClick={() => void handleLogoutClick()}
            >
              Sign Out
            </button>
          </div>
        </header>

        <nav className="nav-tabs" aria-label="ViraFlow Hospital Operations Navigation">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'dashboard' || activeTab === 'case_detail' ? 'active' : ''}`}
            data-testid="nav-dashboard"
            onClick={() => navigate('dashboard')}
          >
            Dashboard
            <span className="tab-count">{cases.length}</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'alerts' ? 'active' : ''}`}
            data-testid="nav-alerts"
            onClick={() => navigate('alerts')}
          >
            Alert Centre
            <span className={`tab-count ${totalAlerts > 0 ? 'critical' : ''}`}>{totalAlerts}</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'confirmations' ? 'active' : ''}`}
            data-testid="nav-confirmations"
            onClick={() => navigate('confirmations')}
          >
            Confirmations &amp; Unmapped
            <span className={`tab-count ${totalConfirmations > 0 ? 'conflict' : ''}`}>
              {totalConfirmations}
            </span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'timeline' ? 'active' : ''}`}
            data-testid="nav-timeline"
            onClick={() => navigate('timeline')}
          >
            Event Timeline
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'connections' ? 'active' : ''}`}
            data-testid="nav-connections"
            onClick={() => navigate('connections')}
          >
            Connections &amp; Specs
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'audit' ? 'active' : ''}`}
            data-testid="nav-audit"
            onClick={() => navigate('audit')}
          >
            Audit History
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'scenarios' ? 'active' : ''}`}
            data-testid="nav-scenarios"
            onClick={() => navigate('scenarios')}
          >
            Scenario Replay
          </button>
        </nav>

        {casesError && (
          <div className="error-banner" role="alert">
            <div>
              <strong>API Error:</strong> <span>{casesError}</span>
            </div>
            <button type="button" className="btn btn-danger" onClick={() => void refreshCases()}>
              Retry
            </button>
          </div>
        )}

        <main className="main-workspace">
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
            />
          )}

          {activeTab === 'scenarios' && <Phase2ScenarioSandbox />}
        </main>

        <footer className="global-footer" data-testid="global-footer">
          Operational decision-support only · This platform never allocates organs, determines
          compatibility, authorizes surgery, or overrides clinicians and statutory authorities
        </footer>
      </div>
    </MotionConfig>
  );
}
