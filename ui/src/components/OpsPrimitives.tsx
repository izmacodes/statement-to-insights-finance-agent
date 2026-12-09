import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeLiveTiming, formatDurationSigned } from '../phase3Format';
import type { CaseSummaryPayload, Phase3StepStatus } from '../phase3Types';

export type IconName =
  | 'dashboard'
  | 'alerts'
  | 'confirmations'
  | 'timeline'
  | 'connections'
  | 'audit'
  | 'scenarios'
  | 'heart'
  | 'lungs'
  | 'liver'
  | 'kidney'
  | 'clock'
  | 'shield'
  | 'check'
  | 'warning'
  | 'conflict'
  | 'logout'
  | 'plus'
  | 'search'
  | 'eye'
  | 'eyeOff'
  | 'chevronDown'
  | 'chevronRight'
  | 'menu'
  | 'close'
  | 'arrowLeft'
  | 'activity'
  | 'refresh';

export function ClinicalIcon({
  name,
  size = 18,
  className = '',
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true as const,
  };

  switch (name) {
    case 'dashboard':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case 'alerts':
      return (
        <svg {...props}>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      );
    case 'confirmations':
      return (
        <svg {...props}>
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case 'timeline':
      return (
        <svg {...props}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'connections':
      return (
        <svg {...props}>
          <path d="M5 12.55a11 11 0 0 1 14.08 0" />
          <path d="M1.42 9a16 16 0 0 1 21.16 0" />
          <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
          <circle cx="12" cy="20" r="1" />
        </svg>
      );
    case 'audit':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'scenarios':
      return (
        <svg {...props}>
          <polygon points="5 3 19 12 5 21 5 3" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...props}>
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      );
    case 'lungs':
    case 'liver':
    case 'kidney':
    case 'activity':
      return (
        <svg {...props}>
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15.5 14" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'check':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case 'warning':
      return (
        <svg {...props}>
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'conflict':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...props}>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      );
    case 'search':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...props}>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'eyeOff':
      return (
        <svg {...props}>
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
      );
    case 'chevronDown':
      return (
        <svg {...props}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      );
    case 'chevronRight':
      return (
        <svg {...props}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...props}>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      );
    case 'close':
      return (
        <svg {...props}>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      );
    case 'arrowLeft':
      return (
        <svg {...props}>
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...props}>
          <polyline points="23 4 23 10 17 10" />
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </svg>
      );
  }
}

export function AnimatedCounter({ value }: { value: number }) {
  const reducedMotion = Boolean(useReducedMotion());
  const [displayed, setDisplayed] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    if (reducedMotion) {
      setDisplayed(value);
      prevRef.current = value;
      return;
    }
    const startVal = prevRef.current;
    const diff = value - startVal;
    if (diff === 0) {
      setDisplayed(value);
      return;
    }
    const duration = 320;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayed(Math.round(startVal + diff * eased));
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        prevRef.current = value;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reducedMotion]);

  return <>{displayed}</>;
}

export interface ToastItem {
  id: string;
  kind: 'success' | 'error' | 'info';
  title: string;
  message: string;
}

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  const reducedMotion = Boolean(useReducedMotion());
  return (
    <div className="toast-viewport" aria-live="polite" aria-label="Operational notifications">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className={`toast-card toast-${t.kind}`}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.96 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, x: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 24, scale: 0.96 }}
            transition={{ duration: reducedMotion ? 0.1 : 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="toast-icon">
              <ClinicalIcon
                name={t.kind === 'error' ? 'warning' : t.kind === 'success' ? 'check' : 'activity'}
                size={16}
              />
            </div>
            <div className="toast-body">
              <div className="toast-title">{t.title}</div>
              <div className="toast-msg">{t.message}</div>
            </div>
            <button
              type="button"
              className="toast-close"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(t.id)}
            >
              <ClinicalIcon name="close" size={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function SkeletonPanel({ rows = 3 }: { rows?: number }) {
  return (
    <div className="screen-panel" aria-busy="true" aria-label="Loading clinical data">
      <div className="skeleton-line skeleton-title" />
      <div className="skeleton-grid">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="skeleton-box" />
        ))}
      </div>
    </div>
  );
}

export function ViabilityGauge({
  elapsedHours,
  softLimitHours,
  hardLimitHours,
  remainingToHardSeconds,
  isCompleted,
  softExceeded,
  hardExceeded,
}: {
  elapsedHours: number;
  softLimitHours: number;
  hardLimitHours: number;
  remainingToHardSeconds: number;
  isCompleted: boolean;
  softExceeded: boolean;
  hardExceeded: boolean;
}) {
  const reducedMotion = Boolean(useReducedMotion());
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const ratio = hardLimitHours > 0 ? Math.max(0, Math.min(1, elapsedHours / hardLimitHours)) : 0;
  const softRatio = hardLimitHours > 0 ? Math.max(0, Math.min(1, softLimitHours / hardLimitHours)) : 0.75;
  const strokeColor = hardExceeded
    ? 'var(--status-breach-accent)'
    : softExceeded
      ? 'var(--status-at-risk-accent)'
      : isCompleted
        ? 'var(--status-completed-accent)'
        : 'var(--status-in-progress-accent)';

  const softAngleRad = (softRatio * 360 - 90) * (Math.PI / 180);
  const markerX = 82 + radius * Math.cos(softAngleRad);
  const markerY = 82 + radius * Math.sin(softAngleRad);

  return (
    <div className="viability-gauge">
      <svg width="164" height="164" viewBox="0 0 164 164" aria-hidden="true">
        <circle
          cx="82"
          cy="82"
          r={radius}
          fill="none"
          stroke="var(--border-warm)"
          strokeWidth="12"
        />
        <motion.circle
          cx="82"
          cy="82"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={false}
          animate={{ strokeDashoffset: circumference * (1 - ratio) }}
          transition={{ duration: reducedMotion ? 0.1 : 0.35, ease: 'easeOut' }}
          transform="rotate(-90 82 82)"
        />
        <circle
          cx={markerX}
          cy={markerY}
          r="5"
          fill="var(--status-at-risk-accent)"
          stroke="#FFFFFF"
          strokeWidth="2"
        />
      </svg>
      <div className="viability-gauge-center">
        <span className="viability-gauge-label">
          {isCompleted ? 'Completed' : remainingToHardSeconds < 0 ? 'Over Limit' : 'Remaining'}
        </span>
        <span
          className={`viability-gauge-value display-number ${remainingToHardSeconds < 0 ? 'text-breach' : ''}`}
          data-testid="case-live-countdown"
        >
          {formatDurationSigned(remainingToHardSeconds)}
        </span>
        <span className="viability-gauge-sub display-number">
          {Math.round(ratio * 100)}% of {hardLimitHours.toFixed(1)}h window
        </span>
      </div>
    </div>
  );
}

const STAGE_ORDER: Array<{ id: string; label: string; short: string }> = [
  { id: 'compatibility_testing', label: 'Compatibility Testing', short: 'Compat.' },
  { id: 'theatre_booking', label: 'Theatre Booking', short: 'Theatre' },
  { id: 'transport', label: 'Transportation', short: 'Transport' },
  { id: 'hospital_arrival', label: 'Hospital Arrival', short: 'Arrival' },
  { id: 'surgery', label: 'Surgery', short: 'Surgery' },
];

const STATUS_COLORS: Record<Phase3StepStatus, string> = {
  completed: '#0D7369',
  in_progress: '#3653B3',
  delayed: '#945604',
  conflict: '#6835AE',
  pending: '#94A3B8',
};

export function DashboardCharts({
  cases,
  nowMs,
  onSelectCase,
}: {
  cases: CaseSummaryPayload[];
  nowMs: number;
  onSelectCase: (caseId: string) => void;
}) {
  const reducedMotion = Boolean(useReducedMotion());
  const [hoveredStage, setHoveredStage] = useState<string | null>(null);
  const [chartFocus, setChartFocus] = useState<'all' | 'attention'>('all');

  const stageDistribution = useMemo(() => {
    return STAGE_ORDER.map((stage) => {
      const counts: Record<Phase3StepStatus, number> = {
        completed: 0,
        in_progress: 0,
        delayed: 0,
        conflict: 0,
        pending: 0,
      };
      for (const item of cases) {
        const step = item.steps.find((s) => s.step_id === stage.id);
        if (step) {
          counts[step.status] = (counts[step.status] ?? 0) + 1;
        }
      }
      return { ...stage, counts, total: cases.length || 1 };
    });
  }, [cases]);

  const caseBars = useMemo(() => {
    const filtered =
      chartFocus === 'attention'
        ? cases.filter(
            (c) =>
              c.active_alerts_count > 0 ||
              c.pending_confirmations_count > 0 ||
              c.timing.soft_limit_exceeded ||
              c.case.connection_mode === 'unavailable'
          )
        : cases;

    return filtered
      .map((item) => {
        const live = computeLiveTiming(item.timing, nowMs);
        const hardHours = Math.max(0.5, item.timing.hard_limit_hours);
        const elapsedPct = Math.min(100, Math.max(4, (item.timing.elapsed_hours / hardHours) * 100));
        const softPct = Math.min(100, (item.timing.soft_limit_hours / hardHours) * 100);
        return {
          caseId: item.case.case_id,
          organType: item.case.organ_type.toUpperCase(),
          elapsedHours: item.timing.elapsed_hours,
          hardHours,
          elapsedPct,
          softPct,
          remainingSec: live.remainingToHardSeconds,
          alerts: item.active_alerts_count,
          conflicts: item.pending_confirmations_count,
          hardExceeded: item.timing.hard_limit_exceeded,
          softExceeded: item.timing.soft_limit_exceeded,
          completed: item.timing.is_case_completed,
        };
      })
      .slice(0, 6);
  }, [cases, nowMs, chartFocus]);

  return (
    <section className="charts-grid" aria-label="Real-time operational analytics">
      {/* Chart 1: 5-Stage Workflow Distribution */}
      <div className="screen-panel chart-card">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Workflow Stage Progress Distribution</h2>
            <p className="screen-subtitle">
              Live stage status breakdown across {cases.length} tracked transplant case
              {cases.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="chart-legend" aria-label="Stage status legend">
            {(
              [
                ['completed', 'Completed'],
                ['in_progress', 'In Progress'],
                ['delayed', 'Delayed'],
                ['conflict', 'Conflict'],
                ['pending', 'Pending'],
              ] as Array<[Phase3StepStatus, string]>
            ).map(([key, label]) => (
              <span key={key} className="legend-item">
                <span className="legend-dot" style={{ background: STATUS_COLORS[key] }} />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="stacked-bars-list">
          {stageDistribution.map((row) => {
            const isHovered = hoveredStage === row.id;
            return (
              <div
                key={row.id}
                className={`stacked-bar-row ${isHovered ? 'hovered' : ''}`}
                onMouseEnter={() => setHoveredStage(row.id)}
                onMouseLeave={() => setHoveredStage(null)}
              >
                <div className="stacked-bar-head">
                  <span className="stacked-bar-label">{row.label}</span>
                  <span className="stacked-bar-stats display-number">
                    {row.counts.completed}/{cases.length} done
                    {row.counts.delayed > 0 ? ` · ${row.counts.delayed} delayed` : ''}
                    {row.counts.conflict > 0 ? ` · ${row.counts.conflict} conflict` : ''}
                  </span>
                </div>
                <div className="stacked-bar-track" role="img" aria-label={`${row.label} distribution`}>
                  {(['completed', 'in_progress', 'delayed', 'conflict', 'pending'] as Phase3StepStatus[]).map(
                    (statusKey) => {
                      const pct = (row.counts[statusKey] / row.total) * 100;
                      if (pct <= 0) return null;
                      return (
                        <motion.div
                          key={statusKey}
                          className="stacked-bar-seg"
                          title={`${row.label}: ${row.counts[statusKey]} ${statusKey.replace('_', ' ')}`}
                          style={{ background: STATUS_COLORS[statusKey] }}
                          initial={reducedMotion ? false : { width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: reducedMotion ? 0.1 : 0.35, ease: 'easeOut' }}
                        />
                      );
                    }
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Chart 2: Case Viability Window & Alert Pressure */}
      <div className="screen-panel chart-card">
        <div className="screen-header">
          <div>
            <h2 className="screen-title">Viability Window Utilization</h2>
            <p className="screen-subtitle">
              Elapsed time vs Soft warning &amp; Hard limit (click a case bar to open monitor)
            </p>
          </div>
          <div className="segmented-control" role="group" aria-label="Chart case filter">
            <button
              type="button"
              className={`seg-btn ${chartFocus === 'all' ? 'active' : ''}`}
              onClick={() => setChartFocus('all')}
            >
              All ({cases.length})
            </button>
            <button
              type="button"
              className={`seg-btn ${chartFocus === 'attention' ? 'active' : ''}`}
              onClick={() => setChartFocus('attention')}
            >
              Attention
            </button>
          </div>
        </div>

        {caseBars.length === 0 ? (
          <div className="empty-state">No cases match this chart filter.</div>
        ) : (
          <div className="horizon-bars-list">
            {caseBars.map((bar) => {
              const barColor = bar.hardExceeded
                ? 'var(--status-breach-accent)'
                : bar.softExceeded
                  ? 'var(--status-at-risk-accent)'
                  : bar.completed
                    ? 'var(--status-completed-accent)'
                    : 'var(--status-in-progress-accent)';

              return (
                <button
                  key={bar.caseId}
                  type="button"
                  className="horizon-bar-row"
                  onClick={() => onSelectCase(bar.caseId)}
                >
                  <div className="horizon-bar-meta">
                    <span className="horizon-case-id">
                      {bar.caseId} <span className="organ-chip">{bar.organType}</span>
                    </span>
                    <span className="horizon-values display-number">
                      {bar.elapsedHours.toFixed(1)}h / {bar.hardHours.toFixed(1)}h
                      {bar.alerts > 0 ? ` · ${bar.alerts} alert${bar.alerts > 1 ? 's' : ''}` : ''}
                    </span>
                  </div>
                  <div className="horizon-track">
                    <div
                      className="horizon-soft-marker"
                      style={{ left: `${bar.softPct}%` }}
                      title="Soft warning threshold"
                    />
                    <motion.div
                      className="horizon-fill"
                      style={{ background: barColor }}
                      initial={reducedMotion ? false : { width: 0 }}
                      animate={{ width: `${bar.elapsedPct}%` }}
                      transition={{ duration: reducedMotion ? 0.1 : 0.35, ease: 'easeOut' }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
