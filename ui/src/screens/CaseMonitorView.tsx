import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import React, { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ClinicalIcon, SkeletonPanel, ViabilityGauge } from '../components/OpsPrimitives';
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
  onNotify?: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

const SAMPLE_HL7_TEMPLATE = (organId: string, stamp: string) =>
  `MSH|^~\\&|LIS|MINIZ-LAB|MINIZ|TRANSPLANT|${stamp}||ORU^R01|MSG-${Date.now()}|P|2.5\rPID|1||${organId}^^^MINIZ\rOBR|1||LAB-991|CROSSMATCH_FINAL^Crossmatch||${stamp}|${stamp}\rOBX|1|ST|XMATCH||NEGATIVE|||F`;

const PRESET_EVENTS: Array<{
  label: string;
  source: string;
  type: string;
  delay: string;
}> = [
  { label: 'Crossmatch Done', source: 'lab_analyser', type: 'crossmatch_completed', delay: '0' },
  { label: 'Theatre Slot OK', source: 'theatre_schedule', type: 'slot_confirmed', delay: '0' },
  { label: 'Transport +45m Delay', source: 'courier_gps', type: 'pickup_departed', delay: '45' },
  { label: 'Gate Arrived', source: 'courier_gps', type: 'arrived_at_hospital_gate', delay: '0' },
  { label: 'Organ Received', source: 'hospital_records', type: 'organ_received', delay: '0' },
  { label: 'Incision Started', source: 'theatre_schedule', type: 'incision_started', delay: '0' },
  { label: 'Surgery Done', source: 'theatre_schedule', type: 'transplant_completed', delay: '0' },
  { label: 'Unmapped IoT Ping', source: 'cooler_telemetry', type: 'seal_temp_ping', delay: '0' },
];

export function CaseMonitorView({
  token,
  user,
  caseId,
  nowMs,
  refreshTick,
  onBack,
  onDataMutated,
  onNotify,
}: CaseMonitorViewProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [detail, setDetail] = useState<CaseDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [expandedStep, setExpandedStep] = useState<string | null>(null);

  // Synthetic event builder state
  const [evSource, setEvSource] = useState('lab_analyser');
  const [evType, setEvType] = useState('crossmatch_completed');
  const [evDelayMin, setEvDelayMin] = useState('0');
  const [evOffsetMin, setEvOffsetMin] = useState('0');
  const [submittingEvent, setSubmittingEvent] = useState(false);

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
      onNotify?.('success', 'Case Updated', successText);
      await loadDetail();
      await onDataMutated();
    } catch (err) {
      const msg = (err as Error).message;
      setActionErr(msg);
      onNotify?.('error', 'Action Failed', msg);
    }
  };

  const handleIngestSynthetic = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const occDate = new Date(Date.now() + Number(evOffsetMin || 0) * 60_000);
    setSubmittingEvent(true);
    try {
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
            submitted_by: user.username,
          },
          is_simulated: detail.case.connection_mode !== 'live',
        });
      }, `Recorded ${evType} from ${evSource}`);
    } finally {
      setSubmittingEvent(false);
    }
  };

  const handleIngestAdapter = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await runAction(async () => {
      const parsedPayload =
        adapterFormat === 'hl7_oru' ? adapterPayload : JSON.parse(adapterPayload);
      await ingestAdapterPayload(token, {
        format: adapterFormat,
        case_id: detail.case.case_id,
        payload: parsedPayload as string | Record<string, unknown>,
        is_simulated: detail.case.connection_mode !== 'live',
      });
    }, `Normalized & ingested ${adapterFormat.toUpperCase()} adapter payload`);
  };

  const handleTimingSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await runAction(
      () =>
        updateTimingConfig(token, detail.case.case_id, {
          soft_limit_hours: Number(softEdit),
          hard_limit_hours: Number(hardEdit),
        }).then(() => undefined),
      `Updated viability window to Soft ${softEdit}h / Hard ${hardEdit}h`
    );
  };

  const handleConnChange = async (mode: ConnectionMode) => {
    if (!detail) return;
    const errText =
      mode === 'unavailable'
        ? 'Manual telemetry feed suspension or hospital gateway timeout'
        : null;
    await runAction(
      () => updateConnectionMode(token, detail.case.case_id, mode, errText).then(() => undefined),
      `Switched feed mode to ${mode.toUpperCase()}`
    );
  };

  if (loading && !detail) {
    return <SkeletonPanel rows={4} />;
  }

  if (error && !detail) {
    return (
      <div className="screen-panel">
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="btn" onClick={onBack}>
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!detail) return null;

  const c = detail.case;
  const t = detail.timing;
  const live = computeLiveTiming(t, nowMs);
  const conn = getConnectionBadge(c.connection_mode);
  const openAlerts = detail.alerts.filter((a) => a.status !== 'resolved');
  const pendingConfs = detail.confirmations.filter((cf) => cf.status === 'pending');

  return (
    <motion.div
      className="phase3-stack"
      data-testid={`case-monitor-${c.case_id}`}
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0.1 : 0.24 }}
    >
      {/* Top Case Header & Provenance */}
      <section className="screen-panel">
        <div className="screen-header">
          <div className="controls-row">
            <button
              type="button"
              className="btn"
              onClick={onBack}
              data-testid="back-to-dash-btn"
            >
              <ClinicalIcon name="arrowLeft" size={15} />
              <span>All Cases</span>
            </button>
            <div>
              <div className="case-id-row">
                <h2 className="screen-title">{c.case_id}</h2>
                <span className="organ-chip">{c.organ_type.toUpperCase()}</span>
                <span className="organ-chip">{c.organ_id}</span>
                <span className={`conn-badge ${conn.cssClass}`}>{conn.label}</span>
              </div>
              <p className="screen-subtitle">
                Procurement (Actual): {formatUtcShort(c.procurement_time)} · Last Sync:{' '}
                {formatUtcShort(c.last_sync_at)}
              </p>
            </div>
          </div>

          {canIngest && (
            <div className="controls-row">
              <span className="control-label">Feed Mode:</span>
              {(['simulated', 'live', 'unavailable'] as ConnectionMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`btn ${c.connection_mode === mode ? 'btn-primary' : ''}`}
                  onClick={() => void handleConnChange(mode)}
                >
                  {mode === 'simulated'
                    ? 'Simulated'
                    : mode === 'live'
                      ? 'Live'
                      : 'Unavailable'}
                </button>
              ))}
            </div>
          )}
        </div>

        {c.connection_mode === 'unavailable' && (
          <div className="error-banner" role="alert" data-testid="case-connection-error">
            <div>
              <strong>Connection Unavailable:</strong>{' '}
              <span>{c.connection_error ?? 'External telemetry feed disconnected.'}</span>
            </div>
          </div>
        )}

        {actionMsg && (
          <div className="success-banner" role="status" data-testid="case-action-success">
            <ClinicalIcon name="check" size={16} />
            <span>{actionMsg}</span>
          </div>
        )}
        {actionErr && (
          <div className="error-banner" role="alert" data-testid="case-action-error">
            <span>{actionErr}</span>
          </div>
        )}

        {/* Hero Countdown Gauge + Provenance Timing Matrix */}
        <div className="case-hero-grid">
          <div className="case-gauge-card">
            <ViabilityGauge
              elapsedHours={t.elapsed_hours}
              softLimitHours={t.soft_limit_hours}
              hardLimitHours={t.hard_limit_hours}
              remainingToHardSeconds={live.remainingToHardSeconds}
              isCompleted={t.is_case_completed}
              softExceeded={t.soft_limit_exceeded}
              hardExceeded={t.hard_limit_exceeded}
            />
            <div className="provenance-note">
              <span className="provenance-pill provenance-actual">Actual</span>
              <span>vs</span>
              <span className="provenance-pill provenance-estimated">Estimated</span>
              <span>Operational planning only — not a clinical prediction</span>
            </div>
          </div>

          <div className="case-timing-grid">
            <div className="metric-card">
              <div className="metric-head">
                <span className="metric-label">Projected Completion</span>
                <span className="provenance-pill provenance-estimated">Estimated</span>
              </div>
              <span className="metric-value display-number" style={{ fontSize: '18px' }}>
                {formatUtcShort(t.projected_completion_utc)}
              </span>
              <span className="metric-sub display-number">
                {t.is_case_completed
                  ? 'All 5 stages completed'
                  : `Countdown: ${formatDurationSigned(live.remainingToProjectedSeconds)}`}
              </span>
            </div>

            <div className="metric-card">
              <div className="metric-head">
                <span className="metric-label">Viability Deadlines</span>
                <span className="provenance-pill provenance-entered">Configured</span>
              </div>
              <span className="metric-value display-number" style={{ fontSize: '18px' }}>
                Soft {t.soft_limit_hours}h · Hard {t.hard_limit_hours}h
              </span>
              <span className="metric-sub">
                Hard limit: {formatUtcShort(t.hard_deadline_utc)}
              </span>
            </div>

            <div className="metric-card">
              <div className="metric-head">
                <span className="metric-label">Elapsed Since Procurement</span>
                <span className="provenance-pill provenance-actual">Verified</span>
              </div>
              <span className="metric-value display-number" style={{ fontSize: '18px' }}>
                {t.elapsed_hours.toFixed(2)} hrs
              </span>
              <span className="metric-sub">
                Remaining critical-path work: {t.remaining_work_hours.toFixed(2)}h
              </span>
            </div>

            <div className="metric-card">
              <div className="metric-head">
                <span className="metric-label">Threshold Variance</span>
                <span
                  className={`provenance-pill ${
                    t.hard_limit_exceeded
                      ? 'provenance-unverified'
                      : t.soft_limit_exceeded
                        ? 'provenance-estimated'
                        : 'provenance-actual'
                  }`}
                >
                  {t.hard_limit_exceeded
                    ? 'Hard Overrun'
                    : t.soft_limit_exceeded
                      ? 'Soft Warning'
                      : 'On Schedule'}
                </span>
              </div>
              <span
                className={`metric-value display-number ${
                  t.hard_limit_exceeded ? 'text-breach' : ''
                }`}
                style={{ fontSize: '18px' }}
              >
                {t.deviation_from_hard_seconds > 0
                  ? `+${formatDurationSigned(t.deviation_from_hard_seconds)} vs Hard`
                  : `${formatDurationSigned(t.deviation_from_hard_seconds)} margin`}
              </span>
              <span className="metric-sub">
                {detail.unmapped_events.filter((u) => u.review_status === 'pending_review').length}{' '}
                unmapped events · {pendingConfs.length} conflicts
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 5-Stage Transplant Workflow Matrix */}
      <section className="screen-panel" aria-label="Five transplant workflow stages">
        <div className="screen-header">
          <div>
            <h3 className="screen-title">5-Stage Workflow Milestone &amp; Provenance Tracker</h3>
            <p className="screen-subtitle">
              Click any stage card to expand full dependency, reporting source, and timestamp
              provenance details
            </p>
          </div>
          <span className="tab-count">
            {t.completed_steps.length} / {detail.steps.length} completed
          </span>
        </div>

        <div className="stage-cards-5">
          {detail.steps.map((s) => {
            const badge = getStepBadgeInfo(s.status);
            const projStepUtc = t.step_projected_completion_utc[s.step_id];
            const isExpanded = expandedStep === s.step_id;
            const hasActual = Boolean(s.completed_at);
            const isUnverified = s.status === 'conflict' || s.status === 'pending';

            return (
              <article
                key={s.step_id}
                className={`stage-detail-card ${badge.cssClass} ${isExpanded ? 'expanded' : ''}`}
                data-testid={`case-step-${s.step_id}`}
              >
                <div className="stage-detail-head">
                  <span className="stage-num">Stage {s.step_order}</span>
                  <span className={`status-badge ${badge.cssClass}`}>{badge.label}</span>
                </div>
                <h4 className="step-node-name">{s.name}</h4>

                <div className="provenance-row">
                  <span
                    className={`provenance-pill ${
                      hasActual
                        ? 'provenance-actual'
                        : isUnverified
                          ? 'provenance-unverified'
                          : 'provenance-estimated'
                    }`}
                  >
                    {hasActual ? 'Actual Timestamp' : isUnverified ? 'Unverified' : 'Estimated'}
                  </span>
                </div>

                <div className="stage-kv-list">
                  <div>
                    <span className="summary-key">Source:</span> <span>{s.reporting_source}</span>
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

                <button
                  type="button"
                  className="stage-expand-btn"
                  onClick={() => setExpandedStep(isExpanded ? null : s.step_id)}
                >
                  <span>{isExpanded ? 'Hide Details' : 'Stage Details'}</span>
                  <ClinicalIcon name={isExpanded ? 'chevronDown' : 'chevronRight'} size={14} />
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      className="stage-expanded-box"
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={{ duration: reducedMotion ? 0.1 : 0.18 }}
                    >
                      <div>
                        <strong>Started (Actual):</strong> {formatUtcShort(s.started_at)}
                      </div>
                      <div>
                        <strong>Est. Duration:</strong> {s.expected_duration_hours}h
                      </div>
                      <div>
                        <strong>Depends On:</strong>{' '}
                        {s.depends_on.length > 0 ? s.depends_on.join(', ') : 'Procurement (Root)'}
                      </div>
                      {s.notes && (
                        <div>
                          <strong>Notes:</strong> {s.notes}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </article>
            );
          })}
        </div>
      </section>

      {/* Pending Conflicts for Case */}
      {pendingConfs.length > 0 && (
        <section className="screen-panel" aria-label="Case conflicts needing human verification">
          <div className="screen-header">
            <div>
              <h3 className="screen-title">
                Pending Conflict Verifications ({pendingConfs.length})
              </h3>
              <p className="screen-subtitle">
                MINIZ preserves both source records and never decides automatically.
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
                    <div className="summary-key">
                      Record A ({String(conf.record_a.source ?? 'A')})
                    </div>
                    <pre className="json-pre">{JSON.stringify(conf.record_a, null, 2)}</pre>
                  </div>
                  <div className="source-box">
                    <div className="summary-key">
                      Record B ({String(conf.record_b.source ?? 'B')})
                    </div>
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

      {/* Case Operational Alerts */}
      <section className="screen-panel" aria-label="Case alerts">
        <div className="screen-header">
          <div>
            <h3 className="screen-title">Case Operational Alerts ({openAlerts.length} active)</h3>
            <p className="screen-subtitle">
              Alerts support human review and never classify an organ as safe or unsafe.
            </p>
          </div>
        </div>
        {detail.alerts.length === 0 ? (
          <div className="empty-state">No alerts recorded for {c.case_id}.</div>
        ) : (
          <div className="alert-group">
            {detail.alerts.map((a) => (
              <div key={a.alert_id} className={`alert-card ${a.severity}`}>
                <div className="alert-card-head">
                  <span className="alert-rule">
                    {a.rule_id} · {a.severity.toUpperCase()} · {a.status.toUpperCase()}
                  </span>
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
                            `Acknowledged alert ${a.alert_id}`
                          )
                        }
                      >
                        Acknowledge
                      </button>
                    )}
                    {a.status !== 'resolved' && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() =>
                          void runAction(
                            () =>
                              updateAlertStatus(token, a.alert_id, 'resolved').then(
                                () => undefined
                              ),
                            `Resolved alert ${a.alert_id}`
                          )
                        }
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                </div>
                <p className="alert-message">{a.reason}</p>
                <div className="alert-steps">
                  Updated: {formatUtcShort(a.updated_at)}
                  {a.acknowledged_by ? ` · Acknowledged by ${a.acknowledged_by}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Telemetry Ingestion & Adapter Controls */}
      {canIngest && (
        <div className="overview-grid">
          <form
            className="screen-panel"
            onSubmit={(e) => void handleIngestSynthetic(e)}
            data-testid="synthetic-event-panel"
          >
            <div className="screen-header">
              <div>
                <h3 className="screen-title">Ingest Workflow Telemetry Event</h3>
                <p className="screen-subtitle">
                  Inject synthetic stage events, delays, or unmapped telemetry payloads.
                </p>
              </div>
            </div>

            <div className="preset-row">
              {PRESET_EVENTS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEvSource(p.source);
                    setEvType(p.type);
                    setEvDelayMin(p.delay);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="ev-source" className="control-label">
                  Source System
                </label>
                <input
                  id="ev-source"
                  className="text-input"
                  value={evSource}
                  onChange={(e) => setEvSource(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="ev-type" className="control-label">
                  Event Type
                </label>
                <input
                  id="ev-type"
                  className="text-input"
                  value={evType}
                  onChange={(e) => setEvType(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="ev-delay" className="control-label">
                  Reported Delay (min)
                </label>
                <input
                  id="ev-delay"
                  type="number"
                  min="0"
                  className="text-input"
                  value={evDelayMin}
                  onChange={(e) => setEvDelayMin(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="ev-offset" className="control-label">
                  Timestamp Offset (min from now)
                </label>
                <input
                  id="ev-offset"
                  type="number"
                  className="text-input"
                  value={evOffsetMin}
                  onChange={(e) => setEvOffsetMin(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              data-testid="submit-synthetic-event"
              disabled={submittingEvent}
            >
              {submittingEvent ? 'Recording Event...' : 'Submit Telemetry Event'}
            </button>
          </form>

          <div className="phase3-stack">
            <form className="screen-panel" onSubmit={(e) => void handleIngestAdapter(e)}>
              <div className="screen-header">
                <div>
                  <h3 className="screen-title">Hospital Adapter Simulator (HL7 / FHIR / GPS)</h3>
                  <p className="screen-subtitle">
                    Normalize raw HL7 v2 ORU, FHIR Slot, or Courier GPS webhook payloads.
                  </p>
                </div>
                <select
                  className="scenario-select compact-select"
                  value={adapterFormat}
                  onChange={(e) =>
                    setAdapterFormat(e.target.value as 'hl7_oru' | 'fhir_slot' | 'gps_webhook')
                  }
                  aria-label="Adapter format"
                >
                  <option value="gps_webhook">GPS Webhook JSON</option>
                  <option value="fhir_slot">FHIR R4 Slot JSON</option>
                  <option value="hl7_oru">HL7 v2 ORU_R01</option>
                </select>
              </div>
              <textarea
                rows={6}
                className="textarea-input"
                value={adapterPayload}
                onChange={(e) => setAdapterPayload(e.target.value)}
                aria-label="Adapter payload"
              />
              <button type="submit" className="btn btn-primary">
                Normalize &amp; Ingest Payload
              </button>
            </form>

            {canConfigTiming && (
              <form className="screen-panel" onSubmit={(e) => void handleTimingSave(e)}>
                <div className="screen-header">
                  <div>
                    <h3 className="screen-title">Coordinator Viability Limits Configuration</h3>
                    <p className="screen-subtitle">
                      Adjust soft warning and hard viability thresholds (persisted &amp; audited).
                    </p>
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="cfg-soft" className="control-label">
                      Soft Limit (hours)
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
                    <label htmlFor="cfg-hard" className="control-label">
                      Hard Limit (hours)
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
                  Save Viability Configuration
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Case Event & Audit Log Trace */}
      <section className="screen-panel" aria-label="Case activity history">
        <div className="screen-header">
          <div>
            <h3 className="screen-title">Case Activity &amp; Audit Trace</h3>
            <p className="screen-subtitle">
              Recent events ({detail.events.length}) and audited governance actions (
              {detail.audit.length}) for {c.case_id}
            </p>
          </div>
        </div>
        {detail.events.length === 0 ? (
          <div className="empty-state">No events recorded for this case yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Stage</th>
                  <th>Source / Dept</th>
                  <th>Occurred (UTC)</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <tbody>
                {detail.events.slice(0, 12).map((ev) => (
                  <tr key={ev.event_id}>
                    <td>
                      <strong>{ev.source_event_type}</strong>
                      <div className="table-sub">{ev.event_id}</div>
                    </td>
                    <td>{ev.step_id ?? 'Unmapped'}</td>
                    <td>
                      {ev.source}
                      <div className="table-sub">{ev.department}</div>
                    </td>
                    <td>{formatUtcShort(ev.occurred_at)}</td>
                    <td>
                      <span className="status-badge status-pending">{ev.verification_status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </motion.div>
  );
}
