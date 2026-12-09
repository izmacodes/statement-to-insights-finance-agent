import { useCallback, useEffect, useMemo, useState } from 'react';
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
}

export function Phase3AlertCentre({
  token,
  cases,
  refreshTick,
  onDataMutated,
  onOpenCase,
}: SharedOpsProps) {
  const [alerts, setAlerts] = useState<Phase3Alert[]>([]);
  const [caseFilter, setCaseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sevFilter, setSevFilter] = useState('');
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

  const filtered = useMemo(
    () => (sevFilter ? alerts.filter((a) => a.severity === sevFilter) : alerts),
    [alerts, sevFilter]
  );

  const handleStatus = async (alertId: string, status: 'acknowledged' | 'resolved') => {
    setErr(null);
    try {
      await updateAlertStatus(token, alertId, status);
      await load();
      await onDataMutated();
    } catch (e) {
      setErr((e as Error).message);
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

      {err && (
        <div className="error-banner" role="alert">
          <span>{err}</span>
        </div>
      )}

      {loading ? (
        <div className="empty-state">Loading alert ledger...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">No alerts match the selected filters.</div>
      ) : (
        <div className="alert-group">
          {filtered.map((a) => (
            <article
              key={a.alert_id}
              className={`alert-card severity-${a.severity}`}
              data-testid={`alert-row-${a.alert_id}`}
            >
              <div className="alert-card-head">
                <div className="case-id-row">
                  <span className="alert-rule-id">{a.rule_id}</span>
                  <span className="status-badge status-pending">{a.alert_id}</span>
                  <span className="status-badge status-in_progress">{a.case_id}</span>
                  {a.step_id && <span className="organ-chip">{a.step_id}</span>}
                </div>
                <span
                  className={`status-badge ${
                    a.status === 'resolved'
                      ? 'status-completed'
                      : a.status === 'acknowledged'
                        ? 'status-in_progress'
                        : 'status-breach'
                  }`}
                >
                  {a.status.toUpperCase()}
                </span>
              </div>
              <p className="alert-message">{a.reason}</p>
              <div className="alert-affected">
                Created: {formatUtcShort(a.created_at)} · Updated: {formatUtcShort(a.updated_at)}
                {a.resolved_at ? ` · Resolved: ${formatUtcShort(a.resolved_at)}` : ''}
                {a.acknowledged_by ? ` · Ack by: ${a.acknowledged_by}` : ''}
              </div>
              <div className="controls-row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => onOpenCase(a.case_id)}
                >
                  Inspect Case
                </button>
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
                    Mark Resolved
                  </button>
                )}
              </div>
            </article>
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
}: SharedOpsProps) {
  const [confirmations, setConfirmations] = useState<Phase3Confirmation[]>([]);
  const [unmapped, setUnmapped] = useState<UnmappedEventRecord[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [mapChoice, setMapChoice] = useState<Record<string, string>>({});
  const [mapNotes, setMapNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const canReview = user.role === 'coordinator' || user.role === 'reviewer';

  const load = useCallback(async () => {
    try {
      const [cRes, uRes] = await Promise.all([
        fetchConfirmations(token),
        fetchUnmappedEvents(token),
      ]);
      setConfirmations(cRes.confirmations);
      setUnmapped(uRes.unmapped_events);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const handleResolve = async (
    confId: string,
    label: 'record_a' | 'record_b'
  ) => {
    setErr(null);
    setMsg(null);
    const reason = (reasons[confId] ?? '').trim();
    if (reason.length < 3) {
      setErr('Please enter a clinical/operational justification (minimum 3 characters).');
      return;
    }
    try {
      await resolveConfirmation(token, confId, label, reason);
      setMsg(`Confirmation ${confId} resolved (${label}) and recorded in audit history.`);
      await load();
      await onDataMutated();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleUnmappedReview = async (
    unmId: string,
    status: 'mapped' | 'dismissed'
  ) => {
    setErr(null);
    setMsg(null);
    const step = mapChoice[unmId] || 'transport';
    const notes = mapNotes[unmId] || 'Reviewed by authorized operator';
    try {
      await reviewUnmappedEvent(token, unmId, {
        review_status: status,
        mapped_step_id: status === 'mapped' ? step : null,
        review_notes: notes,
      });
      setMsg(`Unmapped event ${unmId} marked ${status}.`);
      await load();
      await onDataMutated();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const pendingConfs = confirmations.filter((c) => c.status === 'pending');
  const resolvedConfs = confirmations.filter((c) => c.status === 'resolved');
  const pendingUnmapped = unmapped.filter((u) => u.review_status === 'pending_review');

  return (
    <div className="phase3-stack" data-testid="phase3-confirmations-view">
      {msg && (
        <div className="success-banner" role="status" data-testid="confirm-success-banner">
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="error-banner" role="alert" data-testid="confirm-error-banner">
          <span>{err}</span>
        </div>
      )}

      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Human Confirmation &amp; Conflict Queue</h2>
            <p className="screen-subtitle">
              Both conflicting source records are preserved verbatim. Authorized Coordinators and
              Reviewers must inspect and record a reason; ViraFlow never auto-resolves conflicts.
            </p>
          </div>
          <span className="tab-count conflict">{pendingConfs.length} pending</span>
        </div>

        {!canReview && (
          <div className="inline-warning-note">
            You are signed in as <strong>Clinical Staff</strong>. You can inspect conflicts here,
            but only a <strong>Coordinator</strong> or <strong>Reviewer</strong> can authorize
            resolutions.
          </div>
        )}

        {pendingConfs.length === 0 ? (
          <div className="empty-state">No conflicting operational records awaiting confirmation.</div>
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
                    <h3 className="step-node-name">
                      {c.confirmation_id} · Case {c.case_id} ({c.step_id ?? 'workflow'})
                    </h3>
                    <p className="screen-subtitle">{c.difference_summary}</p>
                  </div>
                  <div className="controls-row">
                    <button type="button" className="btn" onClick={() => onOpenCase(c.case_id)}>
                      Open Case
                    </button>
                    <span className="status-badge status-conflict">{c.conflict_type}</span>
                  </div>
                </div>

                <div className="conflict-sources">
                  <div className="source-box">
                    <div className="summary-key">
                      Record A · Source: {String(c.record_a.source ?? 'Unknown')}
                    </div>
                    <pre className="json-pre">{JSON.stringify(c.record_a, null, 2)}</pre>
                  </div>
                  <div className="source-box">
                    <div className="summary-key">
                      Record B · Source: {String(c.record_b.source ?? 'Unknown')}
                    </div>
                    <pre className="json-pre">{JSON.stringify(c.record_b, null, 2)}</pre>
                  </div>
                </div>

                {canReview && (
                  <div className="resolve-bar">
                    <input
                      type="text"
                      className="text-input"
                      data-testid={`conf-reason-${c.confirmation_id}`}
                      placeholder="Enter verification reason (required)..."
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

        {resolvedConfs.length > 0 && (
          <div className="alert-group" style={{ marginTop: '18px' }}>
            <h3 className="alert-group-title">Audited Verification History ({resolvedConfs.length})</h3>
            {resolvedConfs.map((c) => (
              <div key={c.confirmation_id} className="timeline-item">
                <div className="timeline-meta">
                  <strong>{c.confirmation_id}</strong> ({c.case_id} · {c.step_id}) — Accepted{' '}
                  <strong>{c.accepted_record_label}</strong> by {c.reviewer_username} (
                  {c.reviewer_role}) at {formatUtcShort(c.reviewed_at)}
                </div>
                <div className="timeline-meta">Reason: {c.review_reason}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="screen-panel" data-testid="unmapped-events-section">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Unmapped &amp; Unfamiliar Events Queue</h2>
            <p className="screen-subtitle">
              Unrecognized vendor/department events are preserved here for human triage rather than
              being silently dropped.
            </p>
          </div>
          <span className="tab-count">{pendingUnmapped.length} pending triage</span>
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
                    </strong>
                    <div className="screen-subtitle">
                      Case {u.case_id} ({u.organ_id}) · Event ID {u.event_id} · Received{' '}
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

                {u.review_status === 'pending_review' && canReview ? (
                  <div className="resolve-bar">
                    <select
                      className="scenario-select compact-select"
                      value={mapChoice[u.unmapped_id] ?? 'transport'}
                      onChange={(e) =>
                        setMapChoice((p) => ({ ...p, [u.unmapped_id]: e.target.value }))
                      }
                    >
                      <option value="compatibility_testing">Map to Compatibility Testing</option>
                      <option value="theatre_booking">Map to Theatre Booking</option>
                      <option value="transport">Map to Transportation</option>
                      <option value="hospital_arrival">Map to Hospital Arrival</option>
                      <option value="surgery">Map to Surgery</option>
                    </select>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Triage notes..."
                      value={mapNotes[u.unmapped_id] ?? ''}
                      onChange={(e) =>
                        setMapNotes((p) => ({ ...p, [u.unmapped_id]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleUnmappedReview(u.unmapped_id, 'mapped')}
                    >
                      Map to Stage
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleUnmappedReview(u.unmapped_id, 'dismissed')}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : u.reviewed_by ? (
                  <div className="timeline-meta">
                    Reviewed by {u.reviewed_by} at {formatUtcShort(u.reviewed_at)} ·{' '}
                    {u.mapped_step_id ? `Mapped to ${u.mapped_step_id}` : 'Dismissed'} ·{' '}
                    {u.review_notes}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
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

  const load = useCallback(async () => {
    const res = await fetchEvents(token, {
      case_id: caseFilter || undefined,
      step_id: stepFilter || undefined,
      event_type: typeFilter.trim() || undefined,
      verification_status: verifFilter || undefined,
    });
    setEvents(res.events);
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
            ViraFlow received time, and verification status.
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

      {events.length === 0 ? (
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
                <th>ViraFlow Received</th>
                <th>Verification / Origin</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.event_id}>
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
                    <span className="status-badge status-pending">{ev.verification_status}</span>{' '}
                    <span
                      className={`conn-badge ${ev.is_simulated ? 'conn-badge-simulated' : 'conn-badge-live'}`}
                    >
                      {ev.is_simulated ? 'SIMULATED' : 'LIVE'}
                    </span>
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

export function Phase3ConnectionsView({
  token,
  user,
  cases,
  onDataMutated,
}: SharedOpsProps) {
  const [specs, setSpecs] = useState<IntegrationSpecsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canEdit = user.role === 'coordinator' || user.role === 'clinical_staff';

  useEffect(() => {
    fetchIntegrationSpecs(token)
      .then(setSpecs)
      .catch((e) => setErr((e as Error).message));
  }, [token]);

  const toggleConn = async (caseId: string, mode: ConnectionMode) => {
    setErr(null);
    try {
      await updateConnectionMode(
        token,
        caseId,
        mode,
        mode === 'unavailable' ? 'Telemetry endpoint unreachable (simulated connection fault)' : null
      );
      await onDataMutated();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="phase3-stack" data-testid="phase3-connections-view">
      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">System Connections &amp; Telemetry Provenance</h2>
            <p className="screen-subtitle">
              Explicit distinction between simulated feeds, live-connected endpoints, and unavailable
              connections.
            </p>
          </div>
        </div>

        {err && (
          <div className="error-banner" role="alert">
            <span>{err}</span>
          </div>
        )}

        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Case ID</th>
                <th>Connection State</th>
                <th>Last Sync (UTC)</th>
                <th>Latest Event</th>
                <th>Error Details</th>
                {canEdit && <th>Mode Control</th>}
              </tr>
            </thead>
            <tbody>
              {cases.map((item) => {
                const c = item.case;
                const badge = getConnectionBadge(c.connection_mode);
                return (
                  <tr key={c.case_id}>
                    <td>
                      <strong>{c.case_id}</strong>
                      <div className="table-sub">
                        {c.organ_type.toUpperCase()} · {c.organ_id}
                      </div>
                    </td>
                    <td>
                      <span className={`conn-badge ${badge.cssClass}`}>{badge.label}</span>
                    </td>
                    <td>{formatUtcShort(c.last_sync_at)}</td>
                    <td>{c.latest_event_summary ?? '—'}</td>
                    <td className="text-breach">{c.connection_error ?? 'None'}</td>
                    {canEdit && (
                      <td>
                        <select
                          className="scenario-select compact-select"
                          value={c.connection_mode}
                          onChange={(e) =>
                            void toggleConn(c.case_id, e.target.value as ConnectionMode)
                          }
                        >
                          <option value="simulated">Simulated</option>
                          <option value="live">Live-Connected</option>
                          <option value="unavailable">Unavailable</option>
                        </select>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Hospital Integration Interfaces (HL7 / FHIR / GPS)</h2>
            <p className="screen-subtitle">
              Documented contracts ready for hospital IT &amp; clinical governance approval. Live
              hospital MLLP/VPN feeds are not connected in this prototype.
            </p>
          </div>
          <span className="conn-badge conn-badge-simulated">CONTRACTS READY</span>
        </div>

        {specs && (
          <div className="cases-grid">
            {specs.interfaces.map((iface) => (
              <article key={iface.system} className="case-card">
                <h3 className="step-node-name">{iface.system}</h3>
                <div className="screen-subtitle">{iface.protocol}</div>
                <pre className="json-pre">{JSON.stringify(iface.sample_payload, null, 2)}</pre>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function Phase3AuditView({ token, cases, refreshTick }: SharedOpsProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [caseFilter, setCaseFilter] = useState('');

  useEffect(() => {
    fetchAuditLog(token, caseFilter || undefined)
      .then((res) => setEntries(res.audit_log))
      .catch(() => setEntries([]));
  }, [token, caseFilter, refreshTick]);

  return (
    <section className="screen-panel" data-testid="phase3-audit-view">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Operational &amp; Verification Audit History</h2>
          <p className="screen-subtitle">
            Append-only audit trail of logins, case creation, timing changes, event ingestion, alert
            updates, and human conflict resolutions.
          </p>
        </div>
        <select
          className="scenario-select compact-select"
          value={caseFilter}
          onChange={(e) => setCaseFilter(e.target.value)}
          aria-label="Filter audit log by case"
        >
          <option value="">All Cases &amp; Auth Events</option>
          {cases.map((c) => (
            <option key={c.case.case_id} value={c.case.case_id}>
              {c.case.case_id}
            </option>
          ))}
        </select>
      </div>

      {entries.length === 0 ? (
        <div className="empty-state">No audit records found.</div>
      ) : (
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Timestamp (UTC)</th>
                <th>Action</th>
                <th>Actor / Role</th>
                <th>Case</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.audit_id}>
                  <td>{formatUtcShort(e.timestamp)}</td>
                  <td>
                    <strong>{e.action}</strong>
                    <div className="table-sub">{e.audit_id}</div>
                  </td>
                  <td>
                    {e.actor_username}
                    <div className="table-sub">{e.actor_role}</div>
                  </td>
                  <td>{e.case_id ?? '—'}</td>
                  <td>
                    {e.entity_type}
                    {e.entity_id ? ` (${e.entity_id})` : ''}
                  </td>
                  <td>
                    <code className="audit-code">{JSON.stringify(e.details)}</code>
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
