import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  fetchCaseDetail,
  ingestAdapterPayload,
  ingestEvent,
  resolveConfirmation,
  updateAlertStatus,
  updateConnectionMode,
  updateTimingConfig,
} from '../phase3Api';
import {
  computeLiveTiming,
  formatDurationSigned,
  formatUtcShort,
  getConnectionBadge,
  getStepBadgeInfo,
} from '../phase3Format';
import type { AuthUser, CaseDetailPayload, ConnectionMode } from '../phase3Types';

interface CaseMonitorViewProps {
  token: string;
  user: AuthUser;
  caseId: string;
  nowMs: number;
  refreshTick: number;
  onBack: () => void;
  onDataMutated: () => Promise<void>;
}

const SAMPLE_HL7_TEMPLATE = (organId: string, stamp: string) =>
  `MSH|^~\\&|LIS|ViraFlow-LAB|ViraFlow|TRANSPLANT|${stamp}||ORU^R01|MSG-${Date.now()}|P|2.5\rPID|1||${organId}^^^ViraFlow\rOBR|1||LAB-991|CROSSMATCH_FINAL^Crossmatch||${stamp}|${stamp}\rOBX|1|ST|XMATCH||NEGATIVE|||F`;

export function CaseMonitorView({
  token,
  user,
  caseId,
  nowMs,
  refreshTick,
  onBack,
  onDataMutated,
}: CaseMonitorViewProps) {
  const [detail, setDetail] = useState<CaseDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  // Synthetic event builder state
  const [evSource, setEvSource] = useState('lab_analyser');
  const [evType, setEvType] = useState('crossmatch_completed');
  const [evDelayMin, setEvDelayMin] = useState('0');
  const [evOffsetMin, setEvOffsetMin] = useState('0');

  // Adapter ingest state
  const [adapterFormat, setAdapterFormat] = useState<'hl7_oru' | 'fhir_slot' | 'gps_webhook'>(
    'gps_webhook'
  );
  const [adapterPayload, setAdapterPayload] = useState('');

  // Timing config state
  const [softEdit, setSoftEdit] = useState('');
  const [hardEdit, setHardEdit] = useState('');

  // Confirmation resolution state
  const [reasonByConf, setReasonByConf] = useState<Record<string, string>>({});

  const canIngest = user.role === 'coordinator' || user.role === 'clinical_staff';
  const canConfigTiming = user.role === 'coordinator';
  const canResolveConflict = user.role === 'coordinator' || user.role === 'reviewer';

  const loadDetail = useCallback(async () => {
    try {
      const data = await fetchCaseDetail(token, caseId);
      setDetail(data);
      setSoftEdit((prev) => prev || String(data.case.soft_limit_hours));
      setHardEdit((prev) => prev || String(data.case.hard_limit_hours));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [token, caseId]);

  useEffect(() => {
    setLoading(true);
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadDetail();
    }
  }, [refreshTick, loadDetail]);

  useEffect(() => {
    if (!detail) return;
    const oid = detail.case.organ_id;
    const isoNow = new Date().toISOString();
    if (adapterFormat === 'gps_webhook') {
      setAdapterPayload(
        JSON.stringify(
          {
            organ_id: oid,
            event: 'arrived_at_hospital_gate',
            timestamp: isoNow,
            delay_minutes: 0,
          },
          null,
          2
        )
      );
    } else if (adapterFormat === 'fhir_slot') {
      setAdapterPayload(
        JSON.stringify(
          {
            resourceType: 'Slot',
            id: `SLOT-${Date.now()}`,
            organ_id: oid,
            status: 'busy-unavailable',
            start: isoNow,
          },
          null,
          2
        )
      );
    } else {
      const hl7Ts = isoNow.replace(/[-:]/g, '').slice(0, 14) + 'Z';
      setAdapterPayload(SAMPLE_HL7_TEMPLATE(oid, hl7Ts));
    }
  }, [adapterFormat, detail?.case.organ_id]);

  const runAction = async (fn: () => Promise<void>, successText: string) => {
    setActionErr(null);
    setActionMsg(null);
    try {
      await fn();
      setActionMsg(successText);
      await loadDetail();
      await onDataMutated();
    } catch (err) {
      setActionErr((err as Error).message);
    }
  };

  const handleIngestSynthetic = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const occDate = new Date(Date.now() + Number(evOffsetMin || 0) * 60_000);
    await runAction(async () => {
      await ingestEvent(token, {
        event_id: `SIM-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        case_id: detail.case.case_id,
        organ_id: detail.case.organ_id,
        source: evSource,
        source_event_type: evType,
        occurred_at: occDate.toISOString(),
        payload: {
          delay_minutes: Number(evDelayMin || 0),
          synthetic_ui_submission: true,
        },
        is_simulated: detail.case.connection_mode !== 'live',
      });
    }, `Submitted ${evSource}:${evType} for ${detail.case.case_id}`);
  };

  const handleQuickPreset = async (
    source: string,
    sourceEventType: string,
    delayMinutes = 0,
    offsetMinutes = 0
  ) => {
    if (!detail) return;
    const occDate = new Date(Date.now() + offsetMinutes * 60_000);
    await runAction(async () => {
      await ingestEvent(token, {
        event_id: `PRESET-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        case_id: detail.case.case_id,
        organ_id: detail.case.organ_id,
        source,
        source_event_type: sourceEventType,
        occurred_at: occDate.toISOString(),
        payload: { delay_minutes: delayMinutes, preset: true },
        is_simulated: detail.case.connection_mode !== 'live',
      });
    }, `Ingested synthetic event ${source}:${sourceEventType}`);
  };

  const handleAdapterIngest = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await runAction(async () => {
      const parsedPayload =
        adapterFormat === 'hl7_oru' ? adapterPayload : JSON.parse(adapterPayload);
      await ingestAdapterPayload(token, {
        format: adapterFormat,
        case_id: detail.case.case_id,
        payload: parsedPayload,
        is_simulated: detail.case.connection_mode !== 'live',
      });
    }, `Normalized & ingested ${adapterFormat.toUpperCase()} payload`);
  };

  const handleSaveTiming = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await runAction(async () => {
      await updateTimingConfig(token, detail.case.case_id, {
        soft_limit_hours: Number(softEdit),
        hard_limit_hours: Number(hardEdit),
      });
    }, 'Updated case viability limits and recalculated alerts');
  };

  if (loading && !detail) {
    return (
      <section className="screen-panel">
        <div className="empty-state">Loading case monitoring workspace...</div>
      </section>
    );
  }

  if (error || !detail) {
    return (
      <section className="screen-panel">
        <div className="error-banner" role="alert">
          <span>{error ?? 'Case could not be loaded.'}</span>
          <button type="button" className="btn" onClick={onBack}>
            Back to Dashboard
          </button>
        </div>
      </section>
    );
  }

  const { case: c, steps, timing, alerts, confirmations, unmapped_events, events, audit } = detail;
  const connBadge = getConnectionBadge(c.connection_mode);
  const live = computeLiveTiming(timing, nowMs);
  const pendingConfs = confirmations.filter((x) => x.status === 'pending');

  return (
    <div className="phase3-stack" data-testid={`case-monitor-${c.case_id}`}>
      <section className="screen-panel">
        <div className="screen-header">
          <div>
            <div className="case-id-row">
              <button type="button" className="btn" onClick={onBack} data-testid="back-to-dash-btn">
                ← All Cases
              </button>
              <h2 className="screen-title">
                Case {c.case_id} · {c.organ_type.toUpperCase()} ({c.organ_id})
              </h2>
              <span className={`conn-badge ${connBadge.cssClass}`}>{connBadge.label}</span>
            </div>
            <p className="screen-subtitle">
              Procurement: {formatUtcShort(c.procurement_time)} · Last Sync:{' '}
              {formatUtcShort(c.last_sync_at)} · Latest Event: {c.latest_event_summary ?? '—'}
            </p>
          </div>

          {canIngest && (
            <div className="controls-row">
              <label htmlFor="case-conn-select" className="control-label">
                Connection
              </label>
              <select
                id="case-conn-select"
                className="scenario-select compact-select"
                value={c.connection_mode}
                onChange={(e) => {
                  const next = e.target.value as ConnectionMode;
                  void runAction(
                    () =>
                      updateConnectionMode(
                        token,
                        c.case_id,
                        next,
                        next === 'unavailable'
                          ? 'Simulated hospital gateway timeout during monitoring check'
                          : null
                      ).then(() => undefined),
                    `Connection mode set to ${next.toUpperCase()}`
                  );
                }}
              >
                <option value="simulated">Simulated Data</option>
                <option value="live">Live-Connected</option>
                <option value="unavailable">Unavailable (Simulate Failure)</option>
              </select>
            </div>
          )}
        </div>

        {c.connection_mode === 'unavailable' && (
          <div className="error-banner" role="alert" data-testid="case-connection-error">
            <div>
              <strong>Connection Unavailable:</strong>{' '}
              <span>{c.connection_error || 'Hospital telemetry connection failed.'}</span>
            </div>
          </div>
        )}

        {actionMsg && (
          <div className="success-banner" role="status" data-testid="case-action-success">
            <span>{actionMsg}</span>
          </div>
        )}
        {actionErr && (
          <div className="error-banner" role="alert" data-testid="case-action-error">
            <span>{actionErr}</span>
          </div>
        )}

        <div className="live-strip">
          <div className="metric-card">
            <span className="metric-label">Remaining Monitoring Time</span>
            <span
              className={`metric-value display-number ${live.remainingToHardSeconds < 0 ? 'text-breach' : ''}`}
              data-testid="case-live-countdown"
            >
              {formatDurationSigned(live.remainingToHardSeconds)}
            </span>
            <span className="metric-sub">
              Hard deadline: {formatUtcShort(timing.hard_deadline_utc)}
            </span>
          </div>

          <div className="metric-card">
            <span className="metric-label">Projected Completion</span>
            <span className="metric-value" style={{ fontSize: '18px' }}>
              {formatUtcShort(timing.projected_completion_utc)}
            </span>
            <span className="metric-sub">
              {timing.is_case_completed
                ? 'Case workflow completed'
                : `Est. remaining work: ${formatDurationSigned(live.remainingToProjectedSeconds)}`}
            </span>
          </div>

          <div className="metric-card">
            <span className="metric-label">Time Deviation vs Limits</span>
            <span
              className={`metric-value display-number ${timing.deviation_from_hard_seconds > 0 ? 'text-breach' : ''}`}
            >
              {formatDurationSigned(timing.deviation_from_hard_seconds)}
            </span>
            <span className="metric-sub">
              vs Soft ({timing.soft_limit_hours}h):{' '}
              {formatDurationSigned(timing.deviation_from_soft_seconds)}
            </span>
          </div>

          <div className="metric-card">
            <span className="metric-label">Configured Viability Limits</span>
            <span className="metric-value display-number">
              {timing.soft_limit_hours}h / {timing.hard_limit_hours}h
            </span>
            <span className="metric-sub">
              {timing.hard_limit_exceeded
                ? 'EXPECTED TO EXCEED HARD LIMIT'
                : timing.soft_limit_exceeded
                  ? 'Exceeds Soft Warning Threshold'
                  : 'Within configured thresholds'}
            </span>
          </div>
        </div>
      </section>

      <section className="screen-panel" aria-label="Five-stage transplant workflow">
        <div className="screen-header">
          <div>
            <h3 className="screen-title">5-Stage Transplant Workflow Tracker</h3>
            <p className="screen-subtitle">
              Compatibility Testing &amp; Theatre Booking run in parallel; Transport depends on
              Compatibility; Hospital Arrival depends on Transport; Surgery requires all 4 upstream
              stages.
            </p>
          </div>
        </div>

        <div className="stage-cards-5">
          {steps.map((s) => {
            const badge = getStepBadgeInfo(s.status);
            const projStepUtc = timing.step_projected_completion_utc[s.step_id];
            return (
              <article
                key={s.step_id}
                className={`stage-detail-card ${badge.cssClass}`}
                data-testid={`case-step-${s.step_id}`}
              >
                <div className="stage-detail-head">
                  <span className="stage-num">Stage {s.step_order}</span>
                  <span className={`status-badge ${badge.cssClass}`}>{badge.label}</span>
                </div>
                <h4 className="step-node-name">{s.name}</h4>
                <div className="stage-kv-list">
                  <div>
                    <span className="summary-key">Dependencies:</span>{' '}
                    <span>{s.depends_on.length ? s.depends_on.join(', ') : 'None (parallel)'}</span>
                  </div>
                  <div>
                    <span className="summary-key">Source:</span> <span>{s.reporting_source}</span>
                  </div>
                  <div>
                    <span className="summary-key">Started:</span>{' '}
                    <span>{formatUtcShort(s.started_at)}</span>
                  </div>
                  <div>
                    <span className="summary-key">Expected:</span>{' '}
                    <span>{formatUtcShort(projStepUtc || s.expected_completion_at)}</span>
                  </div>
                  <div>
                    <span className="summary-key">Actual Done:</span>{' '}
                    <span>{formatUtcShort(s.completed_at)}</span>
                  </div>
                  <div>
                    <span className="summary-key">Delay:</span>{' '}
                    <span className={s.delay_minutes > 0 ? 'text-breach' : ''}>
                      {s.delay_minutes > 0 ? `+${s.delay_minutes} min` : 'On schedule'}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {pendingConfs.length > 0 && (
        <section className="screen-panel" aria-label="Case conflicts needing human verification">
          <div className="screen-header">
            <div>
              <h3 className="screen-title">Pending Conflict Verifications ({pendingConfs.length})</h3>
              <p className="screen-subtitle">
                ViraFlow preserves both source records and never decides automatically.
              </p>
            </div>
          </div>
          <div className="queue-list">
            {pendingConfs.map((conf) => (
              <article key={conf.confirmation_id} className="conflict-card active">
                <div className="screen-header">
                  <div>
                    <strong>
                      {conf.confirmation_id} · {conf.conflict_type}
                    </strong>
                    <div className="screen-subtitle">{conf.difference_summary}</div>
                  </div>
                  <span className="status-badge status-conflict">Awaiting Human Review</span>
                </div>
                <div className="conflict-sources">
                  <div className="source-box">
                    <div className="summary-key">Record A ({String(conf.record_a.source ?? 'A')})</div>
                    <pre className="json-pre">{JSON.stringify(conf.record_a, null, 2)}</pre>
                  </div>
                  <div className="source-box">
                    <div className="summary-key">Record B ({String(conf.record_b.source ?? 'B')})</div>
                    <pre className="json-pre">{JSON.stringify(conf.record_b, null, 2)}</pre>
                  </div>
                </div>
                {canResolveConflict ? (
                  <div className="resolve-bar">
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Mandatory reviewer justification..."
                      value={reasonByConf[conf.confirmation_id] ?? ''}
                      onChange={(e) =>
                        setReasonByConf((prev) => ({
                          ...prev,
                          [conf.confirmation_id]: e.target.value,
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-confirm"
                      onClick={() =>
                        void runAction(
                          () =>
                            resolveConfirmation(
                              token,
                              conf.confirmation_id,
                              'record_a',
                              reasonByConf[conf.confirmation_id] ?? ''
                            ).then(() => undefined),
                          `Resolved ${conf.confirmation_id} accepting Record A`
                        )
                      }
                    >
                      Accept Record A
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        void runAction(
                          () =>
                            resolveConfirmation(
                              token,
                              conf.confirmation_id,
                              'record_b',
                              reasonByConf[conf.confirmation_id] ?? ''
                            ).then(() => undefined),
                          `Resolved ${conf.confirmation_id} accepting Record B`
                        )
                      }
                    >
                      Accept Record B
                    </button>
                  </div>
                ) : (
                  <div className="inline-warning-note">
                    Signed in as Clinical Staff — only Coordinators or Reviewers can authorize
                    conflict resolutions.
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {canIngest && (
        <section className="overview-grid">
          <div className="screen-panel" data-testid="synthetic-event-panel">
            <div className="screen-header">
              <div>
                <h3 className="screen-title">Synthetic Event &amp; Scenario Injector</h3>
                <p className="screen-subtitle">
                  Submit test events to test timing, delays, conflicts, or unmapped triage (always
                  marked simulated unless live).
                </p>
              </div>
              <span className="conn-badge conn-badge-simulated">SIMULATED INGESTION</span>
            </div>

            <div className="preset-row">
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('lab_analyser', 'crossmatch_completed', 0)}
              >
                + Lab Complete
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('lab_analyser', 'crossmatch_started', 35)}
              >
                + Lab Delay (35m)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('theatre_schedule', 'slot_confirmed', 0)}
              >
                + Confirm Theatre
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('courier_gps', 'pickup_departed', 50)}
              >
                + Transport Delay (50m)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void handleQuickPreset('courier_gps', 'arrived_at_hospital_gate', 0)
                }
              >
                + Gate Arrival
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('hospital_records', 'organ_received', 0)}
              >
                + Hospital Intake Done
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('theatre_schedule', 'transplant_completed', 0)}
              >
                + Surgery Complete
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void handleQuickPreset('hospital_records', 'theatre_slot_logged', 0, 20)
                }
              >
                + Trigger Conflict (+20m)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleQuickPreset('vendor_iot', 'unknown_cooler_alert', 0)}
              >
                + Unmapped Event
              </button>
            </div>

            <form className="login-form" onSubmit={(e) => void handleIngestSynthetic(e)}>
              <div className="form-grid-2">
                <div className="form-field">
                  <label className="control-label" htmlFor="sim-source">
                    Source System
                  </label>
                  <select
                    id="sim-source"
                    className="scenario-select"
                    value={evSource}
                    onChange={(e) => setEvSource(e.target.value)}
                  >
                    <option value="lab_analyser">lab_analyser (LIS)</option>
                    <option value="theatre_schedule">theatre_schedule (OT)</option>
                    <option value="courier_gps">courier_gps (Logistics)</option>
                    <option value="hospital_records">hospital_records (HIS)</option>
                    <option value="vendor_sensor">vendor_sensor (Unmapped Demo)</option>
                  </select>
                </div>
                <div className="form-field">
                  <label className="control-label" htmlFor="sim-type">
                    Source Event Type
                  </label>
                  <input
                    id="sim-type"
                    className="text-input"
                    value={evType}
                    onChange={(e) => setEvType(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="control-label" htmlFor="sim-delay">
                    Reported Delay (minutes)
                  </label>
                  <input
                    id="sim-delay"
                    type="number"
                    min="0"
                    className="text-input"
                    value={evDelayMin}
                    onChange={(e) => setEvDelayMin(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="control-label" htmlFor="sim-offset">
                    Timestamp Offset (minutes from now)
                  </label>
                  <input
                    id="sim-offset"
                    type="number"
                    className="text-input"
                    value={evOffsetMin}
                    onChange={(e) => setEvOffsetMin(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary" data-testid="submit-synthetic-event">
                Ingest Synthetic Event
              </button>
            </form>
          </div>

          <div className="screen-panel">
            <div className="screen-header">
              <div>
                <h3 className="screen-title">HL7 / FHIR / GPS Adapter Ingestion</h3>
                <p className="screen-subtitle">
                  Test real adapter parsing into normalized ViraFlow events.
                </p>
              </div>
            </div>

            <form className="login-form" onSubmit={(e) => void handleAdapterIngest(e)}>
              <div className="form-field">
                <label className="control-label" htmlFor="adapter-format">
                  Adapter Protocol
                </label>
                <select
                  id="adapter-format"
                  className="scenario-select"
                  value={adapterFormat}
                  onChange={(e) =>
                    setAdapterFormat(e.target.value as 'hl7_oru' | 'fhir_slot' | 'gps_webhook')
                  }
                >
                  <option value="gps_webhook">Courier GPS Webhook JSON</option>
                  <option value="fhir_slot">FHIR R4 Slot JSON</option>
                  <option value="hl7_oru">HL7 v2.5 ORU^R01 Message</option>
                </select>
              </div>
              <div className="form-field">
                <label className="control-label" htmlFor="adapter-payload">
                  Payload
                </label>
                <textarea
                  id="adapter-payload"
                  className="textarea-input"
                  rows={6}
                  value={adapterPayload}
                  onChange={(e) => setAdapterPayload(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">
                Parse &amp; Ingest via Adapter
              </button>
            </form>

            {canConfigTiming && (
              <form className="inline-form-card" onSubmit={(e) => void handleSaveTiming(e)}>
                <h4 className="step-node-name">Coordinator Viability Threshold Config</h4>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="control-label" htmlFor="cfg-soft">
                      Soft Limit (hrs)
                    </label>
                    <input
                      id="cfg-soft"
                      type="number"
                      step="0.5"
                      min="0.5"
                      className="text-input"
                      value={softEdit}
                      onChange={(e) => setSoftEdit(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label className="control-label" htmlFor="cfg-hard">
                      Hard Limit (hrs)
                    </label>
                    <input
                      id="cfg-hard"
                      type="number"
                      step="0.5"
                      min="0.5"
                      className="text-input"
                      value={hardEdit}
                      onChange={(e) => setHardEdit(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn">
                  Save Timing Thresholds
                </button>
              </form>
            )}
          </div>
        </section>
      )}

      <section className="overview-grid">
        <div className="screen-panel">
          <div className="screen-header">
            <h3 className="screen-title">Case Alerts ({alerts.length})</h3>
          </div>
          {alerts.length === 0 ? (
            <div className="empty-state">No alerts recorded for this case.</div>
          ) : (
            <div className="alert-group">
              {alerts.map((a) => (
                <article key={a.alert_id} className={`alert-card severity-${a.severity}`}>
                  <div className="alert-card-head">
                    <span className="alert-rule-id">
                      {a.rule_id} · {a.status.toUpperCase()}
                    </span>
                    <span className="status-badge status-pending">{a.alert_id}</span>
                  </div>
                  <p className="alert-message">{a.reason}</p>
                  {a.status !== 'resolved' && (
                    <div className="controls-row">
                      {a.status === 'open' && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            void runAction(
                              () =>
                                updateAlertStatus(token, a.alert_id, 'acknowledged').then(
                                  () => undefined
                                ),
                              `Alert ${a.alert_id} acknowledged`
                            )
                          }
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void runAction(
                            () => updateAlertStatus(token, a.alert_id, 'resolved').then(() => undefined),
                            `Alert ${a.alert_id} resolved`
                          )
                        }
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="screen-panel">
          <div className="screen-header">
            <h3 className="screen-title">Recent Events ({events.length}) &amp; Unmapped ({unmapped_events.length})</h3>
          </div>
          {events.length === 0 ? (
            <div className="empty-state">No events recorded yet for this case.</div>
          ) : (
            <div className="timeline-list">
              {events.slice(0, 10).map((ev) => (
                <div key={ev.event_id} className="timeline-item">
                  <div className="timeline-meta">
                    <strong>{ev.source_event_type}</strong> · {ev.source} · {ev.department}
                    {ev.step_id ? ` · Stage: ${ev.step_id}` : ''}
                  </div>
                  <div className="timeline-meta">
                    Event: {formatUtcShort(ev.occurred_at)} · Received: {formatUtcShort(ev.received_at)} ·{' '}
                    <span className="status-badge status-pending">{ev.verification_status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          {audit.length > 0 && (
            <div style={{ marginTop: '14px' }}>
              <h4 className="alert-group-title">Recent Audit Entries ({audit.length})</h4>
              <div className="timeline-list">
                {audit.slice(0, 5).map((aud) => (
                  <div key={aud.audit_id} className="timeline-item">
                    <div className="timeline-meta">
                      <strong>{aud.action}</strong> by {aud.actor_username} ({aud.actor_role}) ·{' '}
                      {formatUtcShort(aud.timestamp)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
