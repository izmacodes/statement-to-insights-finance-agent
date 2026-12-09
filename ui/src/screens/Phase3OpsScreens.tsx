import { motion, useReducedMotion } from 'framer-motion';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatedCounter, ClinicalIcon, SkeletonPanel } from '../components/OpsPrimitives';
import {
  fetchAlerts,
  fetchAuditLog,
  fetchConfirmations,
  fetchEvents,
  fetchIntegrationSpecs,
  fetchUnmappedEvents,
  resolveConfirmation,
  reviewUnmappedEvent,
  updateAlertStatus,
  updateConnectionMode,
} from '../phase3Api';
import { formatUtcShort, getConnectionBadge } from '../phase3Format';
import type {
  AuditEntry,
  AuthUser,
  CaseSummaryPayload,
  ConnectionMode,
  IntegrationSpecsResponse,
  Phase3Alert,
  Phase3Confirmation,
  Phase3Event,
  UnmappedEventRecord,
} from '../phase3Types';

interface SharedOpsProps {
  token: string;
  user: AuthUser;
  cases: CaseSummaryPayload[];
  refreshTick: number;
  onDataMutated: () => Promise<void>;
  onOpenCase: (caseId: string) => void;
  onNotify?: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

export function Phase3AlertCentre({
  token,
  cases,
  refreshTick,
  onDataMutated,
  onOpenCase,
  onNotify,
}: SharedOpsProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [alerts, setAlerts] = useState<Phase3Alert[]>([]);
  const [caseFilter, setCaseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sevFilter, setSevFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchAlerts(token, {
        case_id: caseFilter || undefined,
        status: statusFilter || undefined,
      });
      setAlerts(res.alerts);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, caseFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const counts = useMemo(() => {
    let open = 0;
    let ack = 0;
    let resolved = 0;
    let critical = 0;
    for (const a of alerts) {
      if (a.status === 'open') open += 1;
      else if (a.status === 'acknowledged') ack += 1;
      else resolved += 1;
      if (a.severity === 'critical' && a.status !== 'resolved') critical += 1;
    }
    return { open, ack, resolved, critical };
  }, [alerts]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return alerts.filter((a) => {
      if (sevFilter && a.severity !== sevFilter) return false;
      if (!q) return true;
      return (
        a.rule_id.toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q) ||
        a.case_id.toLowerCase().includes(q) ||
        (a.step_id ?? '').toLowerCase().includes(q)
      );
    });
  }, [alerts, sevFilter, searchQuery]);

  const handleStatus = async (alertId: string, status: 'acknowledged' | 'resolved') => {
    setErr(null);
    try {
      await updateAlertStatus(token, alertId, status);
      onNotify?.('success', 'Alert Updated', `Alert ${alertId} marked as ${status}.`);
      await load();
      await onDataMutated();
    } catch (e) {
      const msg = (e as Error).message;
      setErr(msg);
      onNotify?.('error', 'Alert Update Failed', msg);
    }
  };

  return (
    <section className="screen-panel" data-testid="phase3-alerts-view">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Intelligent Alert Centre</h2>
          <p className="screen-subtitle">
            Deduplicated alerts across lab delays, transport delays, theatre conflicts, missing
            expected events, limit violations, unmapped events, and failed connections.
          </p>
        </div>
        <div className="controls-row">
          <input
            type="search"
            className="text-input compact-input"
            placeholder="Search rule or reason..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search alerts"
          />
          <select
            className="scenario-select compact-select"
            value={caseFilter}
            onChange={(e) => setCaseFilter(e.target.value)}
            aria-label="Filter alerts by case"
          >
            <option value="">All Cases</option>
            {cases.map((c) => (
              <option key={c.case.case_id} value={c.case.case_id}>
                {c.case.case_id}
              </option>
            ))}
          </select>
          <select
            className="scenario-select compact-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter alerts by status"
          >
            <option value="">All Statuses</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="resolved">Resolved (History)</option>
          </select>
          <select
            className="scenario-select compact-select"
            value={sevFilter}
            onChange={(e) => setSevFilter(e.target.value)}
            aria-label="Filter alerts by severity"
          >
            <option value="">All Severities</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="ops-mini-kpis">
        <div className="ops-mini-kpi">
          <span className="summary-key">Open</span>
          <strong className="display-number">
            <AnimatedCounter value={counts.open} />
          </strong>
        </div>
        <div className="ops-mini-kpi">
          <span className="summary-key">Critical Active</span>
          <strong className="display-number text-breach">
            <AnimatedCounter value={counts.critical} />
          </strong>
        </div>
        <div className="ops-mini-kpi">
          <span className="summary-key">Acknowledged</span>
          <strong className="display-number">
            <AnimatedCounter value={counts.ack} />
          </strong>
        </div>
        <div className="ops-mini-kpi">
          <span className="summary-key">Resolved History</span>
          <strong className="display-number">
            <AnimatedCounter value={counts.resolved} />
          </strong>
        </div>
      </div>

      <div className="safety-callout">
        <strong>Clinical Decision Boundary:</strong> Operational alerts highlight timing variance,
        feed interruptions, or missing data for human review. MINIZ never automatically classifies
        an organ as safe or unsafe.
      </div>

      {err && (
        <div className="error-banner" role="alert">
          <span>{err}</span>
        </div>
      )}

      {loading ? (
        <SkeletonPanel rows={3} />
      ) : filtered.length === 0 ? (
        <div className="empty-state">No alerts match the selected filters.</div>
      ) : (
        <div className="alert-group">
          {filtered.map((a, idx) => (
            <motion.article
              key={a.alert_id}
              className={`alert-card ${a.severity} ${a.status === 'resolved' ? 'alert-resolved' : ''}`}
              data-testid={`alert-row-${a.alert_id}`}
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reducedMotion ? 0 : Math.min(idx * 0.03, 0.15), duration: 0.2 }}
            >
              <div className="alert-card-head">
                <div className="case-id-row">
                  <span className="alert-rule">
                    <ClinicalIcon
                      name={a.severity === 'critical' ? 'warning' : 'alerts'}
                      size={15}
                    />
                    <span>{a.rule_id}</span>
                  </span>
                  <span className="organ-chip">{a.severity.toUpperCase()}</span>
                  <span className="organ-chip">{a.status.toUpperCase()}</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onOpenCase(a.case_id)}
                  >
                    {a.case_id}
                  </button>
                  {a.step_id && <span className="organ-chip">{a.step_id}</span>}
                </div>

                <div className="controls-row">
                  {a.status === 'open' && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleStatus(a.alert_id, 'acknowledged')}
                    >
                      Acknowledge
                    </button>
                  )}
                  {a.status !== 'resolved' && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleStatus(a.alert_id, 'resolved')}
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>
              <p className="alert-message">{a.reason}</p>
              <div className="alert-steps">
                Created: {formatUtcShort(a.created_at)} · Updated: {formatUtcShort(a.updated_at)}
                {a.acknowledged_by ? ` · Acknowledged by ${a.acknowledged_by}` : ''}
                {a.resolved_at ? ` · Resolved at ${formatUtcShort(a.resolved_at)}` : ''}
              </div>
            </motion.article>
          ))}
        </div>
      )}
    </section>
  );
}

export function Phase3ConfirmationCentre({
  token,
  user,
  refreshTick,
  onDataMutated,
  onOpenCase,
  onNotify,
}: SharedOpsProps) {
  const [confirmations, setConfirmations] = useState<Phase3Confirmation[]>([]);
  const [unmapped, setUnmapped] = useState<UnmappedEventRecord[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [stepPick, setStepPick] = useState<Record<string, string>>({});
  const [unmappedNotes, setUnmappedNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const canResolve = user.role === 'coordinator' || user.role === 'reviewer';

  const load = useCallback(async () => {
    try {
      const [confRes, unmRes] = await Promise.all([
        fetchConfirmations(token),
        fetchUnmappedEvents(token),
      ]);
      setConfirmations(confRes.confirmations);
      setUnmapped(unmRes.unmapped_events);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const handleResolve = async (confId: string, accepted: 'record_a' | 'record_b') => {
    setErr(null);
    setMsg(null);
    try {
      const reason = reasons[confId] ?? '';
      await resolveConfirmation(token, confId, accepted, reason);
      const text = `Resolved conflict ${confId} accepting ${
        accepted === 'record_a' ? 'Record A' : 'Record B'
      }`;
      setMsg(text);
      onNotify?.('success', 'Conflict Resolved', text);
      await load();
      await onDataMutated();
    } catch (e) {
      const text = (e as Error).message;
      setErr(text);
      onNotify?.('error', 'Resolution Failed', text);
    }
  };

  const handleReviewUnmapped = async (
    unmappedId: string,
    reviewStatus: 'mapped' | 'dismissed'
  ) => {
    setErr(null);
    setMsg(null);
    try {
      await reviewUnmappedEvent(token, unmappedId, {
        review_status: reviewStatus,
        mapped_step_id:
          reviewStatus === 'mapped' ? stepPick[unmappedId] || 'transport' : null,
        review_notes:
          unmappedNotes[unmappedId] ??
          (reviewStatus === 'mapped' ? 'Mapped by hospital reviewer' : 'Dismissed as non-critical'),
      });
      const text = `Unmapped event ${unmappedId} marked as ${reviewStatus}`;
      setMsg(text);
      onNotify?.('success', 'Unmapped Event Triaged', text);
      await load();
      await onDataMutated();
    } catch (e) {
      const text = (e as Error).message;
      setErr(text);
      onNotify?.('error', 'Triage Failed', text);
    }
  };

  const pendingConfs = confirmations.filter((c) => c.status === 'pending');
  const resolvedConfs = confirmations.filter((c) => c.status === 'resolved');
  const pendingUnmapped = unmapped.filter((u) => u.review_status === 'pending_review');
  const reviewedUnmapped = unmapped.filter((u) => u.review_status !== 'pending_review');

  if (loading && confirmations.length === 0 && unmapped.length === 0) {
    return <SkeletonPanel rows={4} />;
  }

  return (
    <div className="phase3-stack" data-testid="phase3-confirmations-view">
      {msg && (
        <div className="success-banner" role="status" data-testid="confirm-success-banner">
          <ClinicalIcon name="check" size={16} />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="error-banner" role="alert" data-testid="confirm-error-banner">
          <span>{err}</span>
        </div>
      )}

      {/* Pending Conflict Queue */}
      <section className="screen-panel" aria-label="Pending conflict confirmations">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">
              Pending Conflict Verifications ({pendingConfs.length})
            </h2>
            <p className="screen-subtitle">
              Conflicting timestamps, out-of-order steps, and theatre clashes require explicit human
              review and a written rationale.
            </p>
          </div>
          {!canResolve && (
            <span className="status-badge status-at_risk">
              View-only ({user.role}) · Coordinator or Reviewer required
            </span>
          )}
        </div>

        {pendingConfs.length === 0 ? (
          <div className="empty-state">No conflicts awaiting human confirmation.</div>
        ) : (
          <div className="queue-list">
            {pendingConfs.map((c) => (
              <article
                key={c.confirmation_id}
                className="conflict-card active"
                data-testid={`pending-conf-${c.confirmation_id}`}
              >
                <div className="screen-header">
                  <div>
                    <strong>
                      {c.confirmation_id} · {c.conflict_type}
                    </strong>{' '}
                    ·{' '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenCase(c.case_id)}
                    >
                      {c.case_id}
                    </button>
                    <div className="screen-subtitle">{c.difference_summary}</div>
                  </div>
                  <span className="status-badge status-conflict">Awaiting Review</span>
                </div>

                <div className="conflict-sources">
                  <div className="source-box">
                    <div className="summary-key">
                      Record A ({String(c.record_a.source ?? 'Source A')})
                    </div>
                    <pre className="json-pre">{JSON.stringify(c.record_a, null, 2)}</pre>
                  </div>
                  <div className="source-box">
                    <div className="summary-key">
                      Record B ({String(c.record_b.source ?? 'Source B')})
                    </div>
                    <pre className="json-pre">{JSON.stringify(c.record_b, null, 2)}</pre>
                  </div>
                </div>

                {canResolve && (
                  <div className="resolve-bar">
                    <input
                      type="text"
                      className="text-input"
                      data-testid={`conf-reason-${c.confirmation_id}`}
                      placeholder="Mandatory review reason (min 3 chars)..."
                      value={reasons[c.confirmation_id] ?? ''}
                      onChange={(e) =>
                        setReasons((p) => ({ ...p, [c.confirmation_id]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-confirm"
                      data-testid={`accept-a-${c.confirmation_id}`}
                      onClick={() => void handleResolve(c.confirmation_id, 'record_a')}
                    >
                      Accept Record A
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      data-testid={`accept-b-${c.confirmation_id}`}
                      onClick={() => void handleResolve(c.confirmation_id, 'record_b')}
                    >
                      Accept Record B
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Unmapped Event Queue */}
      <section
        className="screen-panel"
        aria-label="Unmapped event preservation queue"
        data-testid="unmapped-events-section"
      >
        <div className="screen-header">
          <div>
            <h2 className="screen-title">
              Unmapped Events Preserved for Review ({pendingUnmapped.length} pending)
            </h2>
            <p className="screen-subtitle">
              Unknown source payloads are never silently dropped — map them to a workflow stage or
              dismiss with an audit note.
            </p>
          </div>
        </div>

        {unmapped.length === 0 ? (
          <div className="empty-state">No unmapped events recorded.</div>
        ) : (
          <div className="queue-list">
            {unmapped.map((u) => (
              <article key={u.unmapped_id} className="conflict-card">
                <div className="screen-header">
                  <div>
                    <strong>
                      {u.unmapped_id} · {u.source}:{u.source_event_type}
                    </strong>{' '}
                    ·{' '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenCase(u.case_id)}
                    >
                      {u.case_id}
                    </button>
                    <div className="screen-subtitle">
                      Occurred: {formatUtcShort(u.occurred_at)} · Received:{' '}
                      {formatUtcShort(u.received_at)}
                    </div>
                  </div>
                  <span
                    className={`status-badge ${
                      u.review_status === 'pending_review' ? 'status-at_risk' : 'status-completed'
                    }`}
                  >
                    {u.review_status}
                  </span>
                </div>
                <pre className="json-pre">{JSON.stringify(u.payload, null, 2)}</pre>

                {u.review_status === 'pending_review' && canResolve ? (
                  <div className="resolve-bar">
                    <select
                      className="scenario-select compact-select"
                      value={stepPick[u.unmapped_id] ?? 'transport'}
                      onChange={(e) =>
                        setStepPick((p) => ({ ...p, [u.unmapped_id]: e.target.value }))
                      }
                      aria-label={`Select step for ${u.unmapped_id}`}
                    >
                      <option value="compatibility_testing">Compatibility Testing</option>
                      <option value="theatre_booking">Theatre Booking</option>
                      <option value="transport">Transportation</option>
                      <option value="hospital_arrival">Hospital Arrival</option>
                      <option value="surgery">Surgery</option>
                    </select>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Reviewer triage notes..."
                      value={unmappedNotes[u.unmapped_id] ?? ''}
                      onChange={(e) =>
                        setUnmappedNotes((p) => ({ ...p, [u.unmapped_id]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleReviewUnmapped(u.unmapped_id, 'mapped')}
                    >
                      Map to Stage
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleReviewUnmapped(u.unmapped_id, 'dismissed')}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : (
                  u.reviewed_by && (
                    <div className="alert-steps">
                      Reviewed by {u.reviewed_by} ({formatUtcShort(u.reviewed_at)}) ·{' '}
                      {u.mapped_step_id ? `Mapped to ${u.mapped_step_id} · ` : ''}
                      {u.review_notes}
                    </div>
                  )
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Resolved Confirmation History */}
      {resolvedConfs.length > 0 && (
        <section className="screen-panel" aria-label="Resolved confirmation history">
          <h3 className="screen-title">Resolved Confirmation History ({resolvedConfs.length})</h3>
          <div className="queue-list">
            {resolvedConfs.map((c) => (
              <div key={c.confirmation_id} className="conflict-card">
                <div className="screen-header">
                  <strong>
                    {c.confirmation_id} · {c.case_id} ({c.step_id})
                  </strong>
                  <span className="status-badge status-completed">
                    Accepted {c.accepted_record_label} by {c.reviewer_username}
                  </span>
                </div>
                <div className="screen-subtitle">
                  Reason: {c.review_reason} · {formatUtcShort(c.reviewed_at)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function Phase3TimelineView({
  token,
  cases,
  refreshTick,
  onOpenCase,
}: SharedOpsProps) {
  const [events, setEvents] = useState<Phase3Event[]>([]);
  const [caseFilter, setCaseFilter] = useState('');
  const [stepFilter, setStepFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [verifFilter, setVerifFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchEvents(token, {
        case_id: caseFilter || undefined,
        step_id: stepFilter || undefined,
        event_type: typeFilter.trim() || undefined,
        verification_status: verifFilter || undefined,
      });
      setEvents(res.events);
    } finally {
      setLoading(false);
    }
  }, [token, caseFilter, stepFilter, typeFilter, verifFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  return (
    <section className="screen-panel" data-testid="phase3-timeline-view">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Chronological Operational Event Timeline</h2>
          <p className="screen-subtitle">
            Complete event trace showing source system, reporting department, actual event time,
            MINIZ received time, and verification status.
          </p>
        </div>
        <div className="controls-row">
          <select
            className="scenario-select compact-select"
            value={caseFilter}
            onChange={(e) => setCaseFilter(e.target.value)}
            aria-label="Filter timeline by case"
          >
            <option value="">All Cases</option>
            {cases.map((c) => (
              <option key={c.case.case_id} value={c.case.case_id}>
                {c.case.case_id}
              </option>
            ))}
          </select>
          <select
            className="scenario-select compact-select"
            value={stepFilter}
            onChange={(e) => setStepFilter(e.target.value)}
            aria-label="Filter timeline by stage"
          >
            <option value="">All Stages</option>
            <option value="compatibility_testing">Compatibility Testing</option>
            <option value="theatre_booking">Theatre Booking</option>
            <option value="transport">Transportation</option>
            <option value="hospital_arrival">Hospital Arrival</option>
            <option value="surgery">Surgery</option>
          </select>
          <input
            type="search"
            className="text-input compact-input"
            placeholder="Exact event type..."
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter timeline by event type"
          />
          <select
            className="scenario-select compact-select"
            value={verifFilter}
            onChange={(e) => setVerifFilter(e.target.value)}
            aria-label="Filter timeline by verification status"
          >
            <option value="">All Verification States</option>
            <option value="verified">Verified</option>
            <option value="conflict_pending_review">Conflict Pending</option>
            <option value="unmapped_pending_review">Unmapped Pending</option>
            <option value="reviewed_mapped">Reviewed &amp; Mapped</option>
          </select>
        </div>
      </div>

      {loading ? (
        <SkeletonPanel rows={4} />
      ) : events.length === 0 ? (
        <div className="empty-state">No events match the current timeline filters.</div>
      ) : (
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Case ID</th>
                <th>Stage</th>
                <th>Department / Source</th>
                <th>Event Time (UTC)</th>
                <th>MINIZ Received</th>
                <th>Verification / Origin</th>
                <th>Payload</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => {
                const isOpen = expandedId === ev.event_id;
                const verifClass =
                  ev.verification_status === 'verified' || ev.verification_status === 'reviewed_mapped'
                    ? 'status-completed'
                    : ev.verification_status.includes('conflict')
                      ? 'status-conflict'
                      : ev.verification_status.includes('unmapped')
                        ? 'status-at_risk'
                        : 'status-pending';
                return (
                  <React.Fragment key={ev.event_id}>
                    <tr>
                      <td>
                        <strong>{ev.source_event_type}</strong>
                        <div className="table-sub">{ev.event_id}</div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onOpenCase(ev.case_id)}
                        >
                          {ev.case_id}
                        </button>
                      </td>
                      <td>{ev.step_id ?? 'Unmapped'}</td>
                      <td>
                        {ev.department}
                        <div className="table-sub">{ev.source}</div>
                      </td>
                      <td>{formatUtcShort(ev.occurred_at)}</td>
                      <td>{formatUtcShort(ev.received_at)}</td>
                      <td>
                        <span className={`status-badge ${verifClass}`}>
                          {ev.verification_status}
                        </span>{' '}
                        <span className="organ-chip">
                          {ev.is_simulated ? 'SIMULATED' : 'LIVE'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setExpandedId(isOpen ? null : ev.event_id)}
                        >
                          {isOpen ? 'Hide' : 'Inspect'}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={8}>
                          <pre className="json-pre">{JSON.stringify(ev.payload, null, 2)}</pre>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Phase3ConnectionsView({
  token,
  user,
  cases,
  onDataMutated,
  onOpenCase,
  onNotify,
}: SharedOpsProps) {
  const [specs, setSpecs] = useState<IntegrationSpecsResponse | null>(null);
  const [connErr, setConnErr] = useState<string | null>(null);

  const canSwitch = user.role === 'coordinator' || user.role === 'clinical_staff';

  useEffect(() => {
    fetchIntegrationSpecs(token)
      .then(setSpecs)
      .catch((e) => setConnErr((e as Error).message));
  }, [token]);

  const handleMode = async (caseId: string, mode: ConnectionMode) => {
    setConnErr(null);
    try {
      await updateConnectionMode(
        token,
        caseId,
        mode,
        mode === 'unavailable' ? 'Simulated telemetry link interruption' : null
      );
      onNotify?.('success', 'Connection Updated', `${caseId} feed set to ${mode.toUpperCase()}.`);
      await onDataMutated();
    } catch (e) {
      const msg = (e as Error).message;
      setConnErr(msg);
      onNotify?.('error', 'Connection Switch Failed', msg);
    }
  };

  return (
    <div className="phase3-stack" data-testid="phase3-connections-view">
      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Hospital Feed Connection Health</h2>
            <p className="screen-subtitle">
              Explicit live vs simulated vs connection-unavailable status per transplant case.
            </p>
          </div>
        </div>
        {connErr && (
          <div className="error-banner" role="alert">
            <span>{connErr}</span>
          </div>
        )}
        <div className="queue-list">
          {cases.map((item) => {
            const c = item.case;
            const badge = getConnectionBadge(c.connection_mode);
            return (
              <div key={c.case_id} className="conflict-card">
                <div className="screen-header">
                  <div>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenCase(c.case_id)}
                    >
                      {c.case_id}
                    </button>{' '}
                    · {c.organ_id} ({c.organ_type.toUpperCase()})
                    <div className="screen-subtitle">
                      Last Sync: {formatUtcShort(c.last_sync_at)}
                      {c.connection_error ? ` · ${c.connection_error}` : ''}
                    </div>
                  </div>
                  <div className="controls-row">
                    <span className={`conn-badge ${badge.cssClass}`}>{badge.label}</span>
                    {canSwitch && (
                      <>
                        <button
                          type="button"
                          className={`btn ${c.connection_mode === 'simulated' ? 'btn-primary' : ''}`}
                          onClick={() => void handleMode(c.case_id, 'simulated')}
                        >
                          Simulated
                        </button>
                        <button
                          type="button"
                          className={`btn ${c.connection_mode === 'live' ? 'btn-primary' : ''}`}
                          onClick={() => void handleMode(c.case_id, 'live')}
                        >
                          Live
                        </button>
                        <button
                          type="button"
                          className={`btn ${c.connection_mode === 'unavailable' ? 'btn-danger' : ''}`}
                          onClick={() => void handleMode(c.case_id, 'unavailable')}
                        >
                          Simulate Outage
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">External Integration Contract Specifications</h2>
            <p className="screen-subtitle">
              {specs?.status ?? 'Loading integration contracts...'} — HL7 v2, FHIR R4, and signed
              GPS webhook ingestion contracts.
            </p>
          </div>
        </div>
        {specs?.interfaces.map((iface) => (
          <div key={iface.system} className="conflict-card">
            <div className="screen-header">
              <strong>{iface.system}</strong>
              <span className="organ-chip">{iface.protocol}</span>
            </div>
            <pre className="json-pre">{JSON.stringify(iface.sample_payload, null, 2)}</pre>
          </div>
        ))}
      </section>
    </div>
  );
}

export function Phase3AuditView({
  token,
  cases,
  refreshTick,
  onOpenCase,
}: SharedOpsProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [caseFilter, setCaseFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetchAuditLog(token, caseFilter || undefined);
      setEntries(res.audit_log);
    } finally {
      setLoading(false);
    }
  }, [token, caseFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.action.toLowerCase().includes(q) ||
        e.actor_username.toLowerCase().includes(q) ||
        e.actor_role.toLowerCase().includes(q) ||
        (e.case_id ?? '').toLowerCase().includes(q)
    );
  }, [entries, searchQuery]);

  return (
    <section className="screen-panel" data-testid="phase3-audit-view">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Operational Audit History</h2>
          <p className="screen-subtitle">
            Immutable log of logins, case creations, event ingestions, alert updates, conflict
            resolutions, and timing changes.
          </p>
        </div>
        <div className="controls-row">
          <input
            type="search"
            className="text-input compact-input"
            placeholder="Filter by action or actor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search audit log"
          />
          <select
            className="scenario-select compact-select"
            value={caseFilter}
            onChange={(e) => setCaseFilter(e.target.value)}
            aria-label="Filter audit log by case"
          >
            <option value="">All Cases &amp; Auth</option>
            {cases.map((c) => (
              <option key={c.case.case_id} value={c.case.case_id}>
                {c.case.case_id}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <SkeletonPanel rows={4} />
      ) : filtered.length === 0 ? (
        <div className="empty-state">No audit records found.</div>
      ) : (
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Timestamp (UTC)</th>
                <th>Actor / Role</th>
                <th>Action</th>
                <th>Case</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => (
                <tr key={a.audit_id}>
                  <td>{formatUtcShort(a.timestamp)}</td>
                  <td>
                    <strong>{a.actor_username}</strong>
                    <div className="table-sub">{a.actor_role}</div>
                  </td>
                  <td>
                    <span className="status-badge status-in_progress">{a.action}</span>
                  </td>
                  <td>
                    {a.case_id ? (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenCase(a.case_id!)}
                      >
                        {a.case_id}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {a.entity_type}
                    <div className="table-sub">{a.entity_id ?? '—'}</div>
                  </td>
                  <td>
                    <code className="audit-code">{JSON.stringify(a.details)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
