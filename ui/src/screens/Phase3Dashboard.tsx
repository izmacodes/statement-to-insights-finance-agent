import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import React, { type FormEvent, useMemo, useState } from 'react';
import { AnimatedCounter, ClinicalIcon, DashboardCharts } from '../components/OpsPrimitives';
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
  onNotify?: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

const DEFAULT_ORGAN_LIMITS: Record<'heart' | 'lungs' | 'liver' | 'kidney', { soft: string; hard: string }> = {
  heart: { soft: '3.0', hard: '4.0' },
  lungs: { soft: '3.0', hard: '4.0' },
  liver: { soft: '6.0', hard: '8.0' },
  kidney: { soft: '18.0', hard: '24.0' },
};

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
  onNotify,
}: Phase3DashboardProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [searchTerm, setSearchTerm] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ConnectionMode>('all');
  const [organFilter, setOrganFilter] = useState<'all' | 'heart' | 'lungs' | 'liver' | 'kidney'>('all');
  const [sortBy, setSortBy] = useState<'urgency' | 'updated' | 'case_id'>('urgency');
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
    let liveCount = 0;
    for (const item of cases) {
      alerts += item.active_alerts_count;
      confirmations += item.pending_confirmations_count;
      if (item.case.connection_mode === 'unavailable') unavailable += 1;
      if (item.case.connection_mode === 'live') liveCount += 1;
      if (item.timing.hard_limit_exceeded) hardRisk += 1;
    }
    return { alerts, confirmations, unavailable, hardRisk, liveCount };
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = cases.filter((item) => {
      if (modeFilter !== 'all' && item.case.connection_mode !== modeFilter) {
        return false;
      }
      if (organFilter !== 'all' && item.case.organ_type.toLowerCase() !== organFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.case.case_id.toLowerCase().includes(q) ||
        item.case.organ_id.toLowerCase().includes(q) ||
        item.case.organ_type.toLowerCase().includes(q) ||
        (item.case.latest_event_summary ?? '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'urgency') {
        return a.timing.remaining_to_hard_seconds - b.timing.remaining_to_hard_seconds;
      }
      if (sortBy === 'updated') {
        return Date.parse(b.case.updated_at) - Date.parse(a.case.updated_at);
      }
      return a.case.case_id.localeCompare(b.case.case_id);
    });
  }, [cases, searchTerm, modeFilter, organFilter, sortBy]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    if (!caseId.trim() || !organId.trim()) {
      setCreateError('Case ID and Organ ID are both required.');
      return;
    }
    setIsCreating(true);
    try {
      const createdId = caseId.trim();
      await createCase(token, {
        case_id: createdId,
        organ_id: organId.trim(),
        organ_type: organType,
        connection_mode: connectionMode,
        soft_limit_hours: softHours ? Number(softHours) : undefined,
        hard_limit_hours: hardHours ? Number(hardHours) : undefined,
      });
      setCreateSuccess(`Created transplant case ${createdId}`);
      onNotify?.('success', 'Case Initialized', `Transplant case ${createdId} persisted to SQLite.`);
      setShowCreateForm(false);
      setCaseId(`MNZ-2026-${Math.floor(200 + Math.random() * 700)}`);
      setOrganId(`ORG-HRT-${Math.floor(200 + Math.random() * 700)}`);
      setSoftHours('');
      setHardHours('');
      await onCaseCreated();
    } catch (err) {
      const msg = (err as Error).message;
      setCreateError(msg);
      onNotify?.('error', 'Case Creation Failed', msg);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="phase3-stack" data-testid="phase3-dashboard">
      {/* KPI Metrics Strip */}
      <section className="live-strip" aria-label="Central operations metrics">
        <div className="metric-card">
          <div className="metric-head">
            <span className="metric-label">Active Transplant Cases</span>
            <ClinicalIcon name="activity" size={16} className="metric-icon" />
          </div>
          <span className="metric-value display-number" data-testid="dash-case-count">
            <AnimatedCounter value={cases.length} />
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
          <div className="metric-head">
            <span className="metric-label">Open Operational Alerts</span>
            <ClinicalIcon name="alerts" size={16} className="metric-icon" />
          </div>
          <span className="metric-value display-number" data-testid="dash-alert-count">
            <AnimatedCounter value={totals.alerts} />
          </span>
          <span className="metric-sub">Click to inspect Alert Centre</span>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => onNavigateTab('confirmations')}
        >
          <div className="metric-head">
            <span className="metric-label">Pending Human Confirmations</span>
            <ClinicalIcon name="confirmations" size={16} className="metric-icon" />
          </div>
          <span className="metric-value display-number" data-testid="dash-confirm-count">
            <AnimatedCounter value={totals.confirmations} />
          </span>
          <span className="metric-sub">Conflicts &amp; unmapped items awaiting review</span>
        </button>

        <button
          type="button"
          className="metric-card metric-card-btn"
          onClick={() => onNavigateTab('connections')}
        >
          <div className="metric-head">
            <span className="metric-label">Telemetry Feed Health</span>
            <ClinicalIcon name="connections" size={16} className="metric-icon" />
          </div>
          <span className="metric-value display-number">
            {streamConnected ? 'LIVE SSE' : 'POLLING'}
          </span>
          <span className="metric-sub">
            {totals.unavailable} unavailable · {totals.liveCount} live ·{' '}
            {lastHeartbeatAt ? formatUtcShort(lastHeartbeatAt) : 'Syncing...'}
          </span>
        </button>
      </section>

      {/* Interactive Analytics & Charts */}
      {cases.length > 0 && (
        <DashboardCharts cases={cases} nowMs={nowMs} onSelectCase={onSelectCase} />
      )}

      {createSuccess && (
        <div className="success-banner" role="status" data-testid="case-created-banner">
          <ClinicalIcon name="check" size={16} />
          <span>{createSuccess}</span>
        </div>
      )}

      {/* Case Directory + Filter Bar + Intake Drawer */}
      <section className="screen-panel" aria-label="Transplant case directory">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">All Tracked Transplant Cases</h2>
            <p className="screen-subtitle">
              Real-time viability windows, 5-stage progress, and explicit data provenance per case
            </p>
          </div>
          <div className="controls-row">
            <div className="search-input-wrap">
              <ClinicalIcon name="search" size={15} className="search-icon" />
              <input
                type="search"
                className="text-input compact-input search-with-icon"
                placeholder="Search case, organ ID, event..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Search cases"
              />
            </div>
            <select
              className="scenario-select compact-select"
              value={organFilter}
              onChange={(e) =>
                setOrganFilter(e.target.value as 'all' | 'heart' | 'lungs' | 'liver' | 'kidney')
              }
              aria-label="Filter by organ category"
            >
              <option value="all">All Organs</option>
              <option value="heart">Heart</option>
              <option value="lungs">Lungs</option>
              <option value="liver">Liver</option>
              <option value="kidney">Kidney</option>
            </select>
            <select
              className="scenario-select compact-select"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'all' | ConnectionMode)}
              aria-label="Filter by connection mode"
            >
              <option value="all">All Feed Modes</option>
              <option value="simulated">Simulated Data</option>
              <option value="live">Live Connected</option>
              <option value="unavailable">Connection Unavailable</option>
            </select>
            <select
              className="scenario-select compact-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'urgency' | 'updated' | 'case_id')}
              aria-label="Sort cases"
            >
              <option value="urgency">Sort: Shortest Window</option>
              <option value="updated">Sort: Recently Updated</option>
              <option value="case_id">Sort: Case ID</option>
            </select>
            {canCreateCase && (
              <button
                type="button"
                className="btn btn-primary"
                data-testid="toggle-create-case-btn"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                <ClinicalIcon name={showCreateForm ? 'close' : 'plus'} size={15} />
                <span>{showCreateForm ? 'Close Intake' : 'New Transplant Case'}</span>
              </button>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {showCreateForm && canCreateCase && (
            <motion.form
              className="inline-form-card"
              onSubmit={(e) => void handleCreate(e)}
              data-testid="create-case-form"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: reducedMotion ? 0.1 : 0.24 }}
            >
              <div className="screen-header">
                <div>
                  <h3 className="step-node-name">Initialize New Transplant Workflow Case</h3>
                  <p className="screen-subtitle">
                    Default illustrative limits for {organType.toUpperCase()}: Soft{' '}
                    {DEFAULT_ORGAN_LIMITS[organType].soft}h / Hard{' '}
                    {DEFAULT_ORGAN_LIMITS[organType].hard}h (operational planning only).
                  </p>
                </div>
              </div>

              {createError && (
                <div className="error-banner" role="alert">
                  <span>{createError}</span>
                </div>
              )}

              <div className="form-grid-3">
                <div className="form-field">
                  <label htmlFor="new-case-id" className="control-label">
                    Case ID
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
                  <label htmlFor="new-organ-id" className="control-label">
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
                  <label htmlFor="new-organ-type" className="control-label">
                    Organ Category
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
                    <option value="heart">Heart</option>
                    <option value="lungs">Lungs</option>
                    <option value="liver">Liver</option>
                    <option value="kidney">Kidney</option>
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="new-conn-mode" className="control-label">
                    Connection Mode
                  </label>
                  <select
                    id="new-conn-mode"
                    className="scenario-select"
                    value={connectionMode}
                    onChange={(e) => setConnectionMode(e.target.value as ConnectionMode)}
                  >
                    <option value="simulated">Simulated Data Feed</option>
                    <option value="live">Live Connected</option>
                    <option value="unavailable">Connection Unavailable</option>
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="new-soft-limit" className="control-label">
                    Soft Limit Override (hrs, optional)
                  </label>
                  <input
                    id="new-soft-limit"
                    type="number"
                    step="0.5"
                    min="0.5"
                    placeholder={`Default ${DEFAULT_ORGAN_LIMITS[organType].soft}h`}
                    className="text-input"
                    value={softHours}
                    onChange={(e) => setSoftHours(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="new-hard-limit" className="control-label">
                    Hard Limit Override (hrs, optional)
                  </label>
                  <input
                    id="new-hard-limit"
                    type="number"
                    step="0.5"
                    min="0.5"
                    placeholder={`Default ${DEFAULT_ORGAN_LIMITS[organType].hard}h`}
                    className="text-input"
                    value={hardHours}
                    onChange={(e) => setHardHours(e.target.value)}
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
                  {isCreating ? 'Saving Case...' : 'Create & Persist Case'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowCreateForm(false)}
                >
                  Cancel
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {filteredCases.length === 0 ? (
          <div className="empty-state">No transplant cases match the current search or filter.</div>
        ) : (
          <div className="cases-grid">
            {filteredCases.map((item, idx) => {
              const c = item.case;
              const t = item.timing;
              const live = computeLiveTiming(t, nowMs);
              const conn = getConnectionBadge(c.connection_mode);
              const hardRisk = t.hard_limit_exceeded || live.remainingToHardSeconds < 0;
              const softRisk = !hardRisk && t.soft_limit_exceeded;
              const elapsedPct =
                t.hard_limit_hours > 0
                  ? Math.min(100, Math.max(2, (t.elapsed_hours / t.hard_limit_hours) * 100))
                  : 0;
              const softPct =
                t.hard_limit_hours > 0
                  ? Math.min(100, (t.soft_limit_hours / t.hard_limit_hours) * 100)
                  : 75;

              return (
                <motion.article
                  key={c.case_id}
                  className={`case-card ${hardRisk ? 'case-card-breach' : softRisk ? 'case-card-risk' : ''}`}
                  data-testid={`case-card-${c.case_id}`}
                  initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: reducedMotion ? 0 : Math.min(idx * 0.04, 0.2), duration: 0.24 }}
                >
                  <div className="case-card-top">
                    <div>
                      <div className="case-id-row">
                        <h3 className="case-id-title">{c.case_id}</h3>
                        <span className="organ-chip">{c.organ_type.toUpperCase()}</span>
                        <span className="organ-chip">{c.organ_id}</span>
                      </div>
                      <div className="case-meta-line">
                        Procurement: {formatUtcShort(c.procurement_time)} · Last Sync:{' '}
                        {formatUtcShort(c.last_sync_at)}
                      </div>
                    </div>
                    <span className={`conn-badge ${conn.cssClass}`}>{conn.label}</span>
                  </div>

                  {c.connection_mode === 'unavailable' && c.connection_error && (
                    <div className="inline-warning-note">
                      <strong>Feed Error:</strong> {c.connection_error}
                    </div>
                  )}

                  {/* Viability Window Progress Bar */}
                  <div className="case-progress-wrap">
                    <div className="case-progress-labels display-number">
                      <span>
                        Elapsed: <strong>{t.elapsed_hours.toFixed(2)}h</strong>
                      </span>
                      <span>
                        Soft {t.soft_limit_hours}h · Hard {t.hard_limit_hours}h
                      </span>
                    </div>
                    <div className="case-progress-track">
                      <div
                        className="horizon-soft-marker"
                        style={{ left: `${softPct}%` }}
                        title={`Soft warning threshold (${t.soft_limit_hours}h)`}
                      />
                      <div
                        className={`case-progress-fill ${hardRisk ? 'breach' : softRisk ? 'risk' : 'ok'}`}
                        style={{ width: `${elapsedPct}%` }}
                      />
                    </div>
                  </div>

                  {/* 5-Stage Mini Pipeline */}
                  <div className="stage-strip" aria-label="Five transplant workflow stages">
                    {item.steps.map((s) => {
                      const badge = getStepBadgeInfo(s.status);
                      return (
                        <div
                          key={s.step_id}
                          className={`stage-mini-pill ${badge.cssClass}`}
                          title={`${s.name}: ${badge.label} (${s.reporting_source})`}
                        >
                          <span className="stage-mini-name">{s.name}</span>
                          <span className="stage-mini-state">{badge.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="case-timing-row">
                    <div className="timing-cell">
                      <span className="summary-key">Remaining to Hard Limit</span>
                      <span
                        className={`timing-val display-number ${
                          hardRisk ? 'text-breach' : ''
                        }`}
                      >
                        {formatDurationSigned(live.remainingToHardSeconds)}
                      </span>
                    </div>
                    <div className="timing-cell">
                      <span className="summary-key">Projected Completion (Est.)</span>
                      <span className="timing-val display-number">
                        {formatUtcShort(t.projected_completion_utc)}
                      </span>
                    </div>
                    <div className="timing-cell">
                      <span className="summary-key">Active / Delayed</span>
                      <span className="timing-val">
                        {t.active_steps.length} active · {t.delayed_steps.length} delayed
                      </span>
                    </div>
                  </div>

                  <div className="case-card-footer">
                    <div className="case-badges-row">
                      <span
                        className={`tab-count ${item.active_alerts_count > 0 ? 'critical' : ''}`}
                      >
                        {item.active_alerts_count} open alerts
                      </span>
                      <span
                        className={`tab-count ${
                          item.pending_confirmations_count > 0 ? 'conflict' : ''
                        }`}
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
                      <span>Open Case Monitor</span>
                      <ClinicalIcon name="chevronRight" size={15} />
                    </button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
