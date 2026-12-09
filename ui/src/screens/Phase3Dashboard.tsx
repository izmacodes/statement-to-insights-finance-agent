import { type FormEvent, useMemo, useState } from 'react';
import { createCase } from '../phase3Api';
import {
  computeLiveTiming,
  formatDurationSigned,
  formatUtcShort,
  getConnectionBadge,
  getStepBadgeInfo,
} from '../phase3Format';
import type { AuthUser, CaseSummaryPayload, ConnectionMode } from '../phase3Types';

interface Phase3DashboardProps {
  token: string;
  user: AuthUser;
  cases: CaseSummaryPayload[];
  nowMs: number;
  lastHeartbeatAt: string | null;
  streamConnected: boolean;
  onSelectCase: (caseId: string) => void;
  onCaseCreated: () => Promise<void>;
  onNavigateTab: (tab: 'alerts' | 'confirmations' | 'timeline' | 'connections') => void;
}

export function Phase3Dashboard({
  token,
  user,
  cases,
  nowMs,
  lastHeartbeatAt,
  streamConnected,
  onSelectCase,
  onCaseCreated,
  onNavigateTab,
}: Phase3DashboardProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ConnectionMode>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [caseId, setCaseId] = useState(`MNZ-2026-${Math.floor(200 + Math.random() * 700)}`);
  const [organId, setOrganId] = useState(`ORG-HRT-${Math.floor(200 + Math.random() * 700)}`);
  const [organType, setOrganType] = useState<'heart' | 'lungs' | 'liver' | 'kidney'>('heart');
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('simulated');
  const [softHours, setSoftHours] = useState('');
  const [hardHours, setHardHours] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const canCreateCase = user.role === 'coordinator' || user.role === 'clinical_staff';

  const totals = useMemo(() => {
    let alerts = 0;
    let confirmations = 0;
    let unavailable = 0;
    let hardRisk = 0;
    for (const item of cases) {
      alerts += item.active_alerts_count;
      confirmations += item.pending_confirmations_count;
      if (item.case.connection_mode === 'unavailable') unavailable += 1;
      if (item.timing.hard_limit_exceeded) hardRisk += 1;
    }
    return { alerts, confirmations, unavailable, hardRisk };
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return cases.filter((item) => {
      if (modeFilter !== 'all' && item.case.connection_mode !== modeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.case.case_id.toLowerCase().includes(q) ||
        item.case.organ_id.toLowerCase().includes(q) ||
        item.case.organ_type.toLowerCase().includes(q)
      );
    });
  }, [cases, searchTerm, modeFilter]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    setIsCreating(true);
    try {
      await createCase(token, {
        case_id: caseId.trim(),
        organ_id: organId.trim(),
        organ_type: organType,
        connection_mode: connectionMode,
        soft_limit_hours: softHours ? Number(softHours) : undefined,
        hard_limit_hours: hardHours ? Number(hardHours) : undefined,
      });
      setCreateSuccess(`Created transplant case ${caseId.trim()}`);
      setShowCreateForm(false);
      setCaseId(`MNZ-2026-${Math.floor(200 + Math.random() * 700)}`);
      setOrganId(`ORG-HRT-${Math.floor(200 + Math.random() * 700)}`);
      await onCaseCreated();
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="phase3-stack" data-testid="phase3-dashboard">
      <section className="live-strip" aria-label="Central operations metrics">
        <div className="metric-card">
          <span className="metric-label">Active Transplant Cases</span>
          <span className="metric-value display-number" data-testid="dash-case-count">
            {cases.length}
          </span>
          <span className="metric-sub">
            {totals.hardRisk} exceeding hard viability projection
          </span>
        </div>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => onNavigateTab('alerts')}
        >
          <span className="metric-label">Active Unresolved Alerts</span>
          <span className="metric-value display-number" data-testid="dash-alert-count">
            {totals.alerts}
          </span>
          <span className="metric-sub">Click to open Alert Centre</span>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => onNavigateTab('confirmations')}
        >
          <span className="metric-label">Pending Confirmations</span>
          <span className="metric-value display-number" data-testid="dash-confirm-count">
            {totals.confirmations}
          </span>
          <span className="metric-sub">Conflicts awaiting human sign-off</span>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => onNavigateTab('connections')}
        >
          <span className="metric-label">Telemetry Feed Health</span>
          <span className="metric-value display-number">
            {streamConnected ? 'SSE Live' : 'Reconnecting'}
          </span>
          <span className="metric-sub">
            {totals.unavailable} unavailable · Last update {formatUtcShort(lastHeartbeatAt)}
          </span>
        </button>
      </section>

      {createSuccess && (
        <div className="success-banner" role="status" data-testid="case-created-banner">
          <span>{createSuccess}</span>
        </div>
      )}

      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Central Transplant Case Monitor</h2>
            <p className="screen-subtitle">
              Real-time five-stage progress, backend-computed countdowns, projected completion, and
              explicit data source provenance.
            </p>
          </div>
          <div className="controls-row">
            <input
              type="search"
              className="text-input compact-input"
              placeholder="Search Case ID, Organ ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Search active cases"
            />
            <select
              className="scenario-select compact-select"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'all' | ConnectionMode)}
              aria-label="Filter by connection mode"
            >
              <option value="all">All Sources</option>
              <option value="simulated">Simulated Data</option>
              <option value="live">Live-Connected</option>
              <option value="unavailable">Unavailable</option>
            </select>
            {canCreateCase && (
              <button
                type="button"
                className="btn btn-primary"
                data-testid="toggle-create-case-btn"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                {showCreateForm ? 'Close Form' : '+ New Case'}
              </button>
            )}
          </div>
        </div>

        {showCreateForm && canCreateCase && (
          <form
            className="inline-form-card"
            onSubmit={(e) => void handleCreate(e)}
            data-testid="create-case-form"
          >
            <h3 className="step-node-name">Register New Transplant Workflow Case</h3>
            {createError && (
              <div className="error-banner" role="alert">
                <span>{createError}</span>
              </div>
            )}
            <div className="form-grid-3">
              <div className="form-field">
                <label className="control-label" htmlFor="new-case-id">
                  ViraFlow Case ID
                </label>
                <input
                  id="new-case-id"
                  data-testid="new-case-id"
                  className="text-input"
                  value={caseId}
                  onChange={(e) => setCaseId(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="control-label" htmlFor="new-organ-id">
                  Organ ID
                </label>
                <input
                  id="new-organ-id"
                  data-testid="new-organ-id"
                  className="text-input"
                  value={organId}
                  onChange={(e) => setOrganId(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="control-label" htmlFor="new-organ-type">
                  Organ Type
                </label>
                <select
                  id="new-organ-type"
                  data-testid="new-organ-type"
                  className="scenario-select"
                  value={organType}
                  onChange={(e) =>
                    setOrganType(e.target.value as 'heart' | 'lungs' | 'liver' | 'kidney')
                  }
                >
                  <option value="heart">Heart (3h soft / 4h hard)</option>
                  <option value="lungs">Lungs (3h soft / 4h hard)</option>
                  <option value="liver">Liver (6h soft / 8h hard)</option>
                  <option value="kidney">Kidney (18h soft / 24h hard)</option>
                </select>
              </div>
              <div className="form-field">
                <label className="control-label" htmlFor="new-conn-mode">
                  Data Source Mode
                </label>
                <select
                  id="new-conn-mode"
                  className="scenario-select"
                  value={connectionMode}
                  onChange={(e) => setConnectionMode(e.target.value as ConnectionMode)}
                >
                  <option value="simulated">Simulated Data</option>
                  <option value="live">Live-Connected Data</option>
                  <option value="unavailable">Connection Unavailable</option>
                </select>
              </div>
              <div className="form-field">
                <label className="control-label" htmlFor="new-soft-limit">
                  Soft Limit Override (hrs, optional)
                </label>
                <input
                  id="new-soft-limit"
                  type="number"
                  step="0.5"
                  min="0.5"
                  className="text-input"
                  value={softHours}
                  onChange={(e) => setSoftHours(e.target.value)}
                  placeholder="Default by organ"
                />
              </div>
              <div className="form-field">
                <label className="control-label" htmlFor="new-hard-limit">
                  Hard Limit Override (hrs, optional)
                </label>
                <input
                  id="new-hard-limit"
                  type="number"
                  step="0.5"
                  min="0.5"
                  className="text-input"
                  value={hardHours}
                  onChange={(e) => setHardHours(e.target.value)}
                  placeholder="Default by organ"
                />
              </div>
            </div>
            <div className="controls-row">
              <button
                type="submit"
                className="btn btn-primary"
                data-testid="submit-create-case"
                disabled={isCreating}
              >
                {isCreating ? 'Creating...' : 'Initialize Case Workflow'}
              </button>
            </div>
          </form>
        )}

        {filteredCases.length === 0 ? (
          <div className="empty-state">No transplant cases match your current search or filter.</div>
        ) : (
          <div className="cases-grid">
            {filteredCases.map((item) => {
              const { case: c, steps, timing } = item;
              const live = computeLiveTiming(timing, nowMs);
              const connBadge = getConnectionBadge(c.connection_mode);
              const limitStatusClass = timing.hard_limit_exceeded
                ? 'status-breach'
                : timing.soft_limit_exceeded
                  ? 'status-at_risk'
                  : 'status-completed';

              return (
                <article
                  key={c.case_id}
                  className="case-card"
                  data-testid={`case-card-${c.case_id}`}
                >
                  <div className="case-card-top">
                    <div>
                      <div className="case-id-row">
                        <h3 className="case-id-title">{c.case_id}</h3>
                        <span className="organ-chip">
                          {c.organ_type.toUpperCase()} · {c.organ_id}
                        </span>
                      </div>
                      <div className="case-meta-line">
                        Procured {formatUtcShort(c.procurement_time)} · Last update{' '}
                        {formatUtcShort(c.last_sync_at)}
                      </div>
                    </div>
                    <span className={`conn-badge ${connBadge.cssClass}`}>{connBadge.label}</span>
                  </div>

                  {c.connection_mode === 'unavailable' && c.connection_error && (
                    <div className="inline-warning-note">
                      <strong>Feed Error:</strong> {c.connection_error}
                    </div>
                  )}

                  <div className="stage-strip" aria-label="Five workflow stages">
                    {steps.map((s) => {
                      const info = getStepBadgeInfo(s.status);
                      return (
                        <div key={s.step_id} className={`stage-mini-pill ${info.cssClass}`}>
                          <span className="stage-mini-name">{s.name}</span>
                          <span className="stage-mini-state">{info.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="case-timing-row">
                    <div className="timing-cell">
                      <span className="summary-key">Remaining Monitoring Time</span>
                      <span
                        className={`timing-val display-number ${live.remainingToHardSeconds < 0 ? 'text-breach' : ''}`}
                      >
                        {formatDurationSigned(live.remainingToHardSeconds)}
                      </span>
                    </div>
                    <div className="timing-cell">
                      <span className="summary-key">Projected Completion</span>
                      <span className="timing-val">{formatUtcShort(timing.projected_completion_utc)}</span>
                    </div>
                    <div className="timing-cell">
                      <span className="summary-key">Limit Status</span>
                      <span className={`status-badge ${limitStatusClass}`}>
                        {timing.hard_limit_exceeded
                          ? 'Hard Limit Exceeded'
                          : timing.soft_limit_exceeded
                            ? 'Soft Limit Warning'
                            : 'Within Limits'}
                      </span>
                    </div>
                  </div>

                  <div className="case-card-footer">
                    <div className="case-badges-row">
                      <span
                        className={`tab-count ${item.active_alerts_count > 0 ? 'critical' : ''}`}
                      >
                        {item.active_alerts_count} active alerts
                      </span>
                      <span
                        className={`tab-count ${item.pending_confirmations_count > 0 ? 'conflict' : ''}`}
                      >
                        {item.pending_confirmations_count} pending confirmations
                      </span>
                      <span className="latest-ev-text">
                        Latest: {c.latest_event_summary ?? 'Initialized'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      data-testid={`open-case-${c.case_id}`}
                      onClick={() => onSelectCase(c.case_id)}
                    >
                      Open Monitor
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
