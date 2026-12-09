import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { StatusIcon } from '../components/StatusIcon';
import {
  getCountdownRingTransition,
  getDependencyLineMotion,
  getStepNodeMotion,
} from '../motion';
import type { JourneyViewModel, StepViewModel } from '../parser';
import { deriveVisualStepStatus, STATUS_META } from '../status';

interface JourneyViewProps {
  journey: JourneyViewModel;
  locallyConfirmedSteps: Record<string, string>;
}

interface NodeLayout {
  leftPct: number;
  topPx: number;
  svgCenterX: number;
  svgCenterY: number;
  svgLeftX: number;
  svgRightX: number;
}

const NODE_LAYOUTS: Record<string, NodeLayout> = {
  compatibility_testing: {
    leftPct: 1,
    topPx: 16,
    svgCenterX: 120,
    svgCenterY: 72,
    svgLeftX: 10,
    svgRightX: 230,
  },
  theatre_booking: {
    leftPct: 1,
    topPx: 172,
    svgCenterX: 120,
    svgCenterY: 228,
    svgLeftX: 10,
    svgRightX: 230,
  },
  transport: {
    leftPct: 26,
    topPx: 16,
    svgCenterX: 370,
    svgCenterY: 72,
    svgLeftX: 260,
    svgRightX: 480,
  },
  hospital_arrival: {
    leftPct: 51,
    topPx: 16,
    svgCenterX: 620,
    svgCenterY: 72,
    svgLeftX: 510,
    svgRightX: 730,
  },
  surgery: {
    leftPct: 76,
    topPx: 94,
    svgCenterX: 870,
    svgCenterY: 150,
    svgLeftX: 760,
    svgRightX: 980,
  },
};

function buildEdgePath(from: NodeLayout, to: NodeLayout): string {
  const x1 = from.svgRightX;
  const y1 = from.svgCenterY;
  const x2 = to.svgLeftX;
  const y2 = to.svgCenterY;
  const midX = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
}

export function JourneyView({ journey, locallyConfirmedSteps }: JourneyViewProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const lineMotion = getDependencyLineMotion(reducedMotion);

  const hardLimit = journey.organ.hard_limit_hours;
  const remaining = journey.time_remaining_hours;
  const clampedFraction = Math.max(0, Math.min(1, remaining / hardLimit));

  const ringRadius = 72;
  const circumference = 2 * Math.PI * ringRadius;
  const targetOffset = circumference * (1 - clampedFraction);

  const ringStatus =
    remaining < 0 || journey.projected_finish_hours > hardLimit
      ? 'breach'
      : remaining < 1
        ? 'at_risk'
        : 'completed';
  const ringMeta = STATUS_META[ringStatus];

  const stepsById = new Map<string, StepViewModel>(
    journey.steps.map((step) => [step.step_id, step])
  );

  const edges: Array<{ id: string; d: string }> = [];
  for (const step of journey.steps) {
    const toLayout = NODE_LAYOUTS[step.step_id];
    if (!toLayout) continue;
    for (const depId of step.depends_on) {
      const fromLayout = NODE_LAYOUTS[depId];
      if (!fromLayout) continue;
      edges.push({
        id: `${depId}->${step.step_id}`,
        d: buildEdgePath(fromLayout, toLayout),
      });
    }
  }

  return (
    <section className="screen-panel" aria-label="Journey view" data-testid="journey-view">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">
            Organ Journey: {journey.organ.organ_type.toUpperCase()} ({journey.organ.organ_id})
          </h2>
          <p className="screen-subtitle">
            Scenario {journey.scenario} · As of {journey.as_of}
          </p>
        </div>
        <span className={`status-badge ${ringMeta.cssClass}`}>
          <StatusIcon name={ringMeta.iconName} />
          <span>{ringMeta.label}</span>
        </span>
      </div>

      <div className="journey-hero">
        <div className="ring-wrap" data-testid="countdown-ring">
          <svg width="176" height="176" viewBox="0 0 176 176" aria-hidden="true">
            <circle
              cx="88"
              cy="88"
              r={ringRadius}
              fill="none"
              stroke="var(--border-warm)"
              strokeWidth="12"
            />
            <motion.circle
              cx="88"
              cy="88"
              r={ringRadius}
              fill="none"
              stroke={ringMeta.accentCssVar}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={false}
              animate={{ strokeDashoffset: targetOffset }}
              transition={getCountdownRingTransition(reducedMotion)}
              transform="rotate(-90 88 88)"
            />
          </svg>
          <div className="ring-center">
            <span className="ring-hours display-number" data-testid="ring-time-remaining">
              {remaining.toFixed(2)}h
            </span>
            <span className="ring-caption">Time remaining</span>
          </div>
        </div>

        <div className="organ-summary">
          <div className="summary-item">
            <div className="summary-key">Organ Type &amp; ID</div>
            <div className="summary-val">
              {journey.organ.organ_type} · {journey.organ.organ_id}
            </div>
          </div>
          <div className="summary-item">
            <div className="summary-key">Viability Window (Soft / Hard)</div>
            <div className="summary-val display-number">
              {journey.organ.soft_limit_hours.toFixed(1)}h / {hardLimit.toFixed(1)}h
            </div>
          </div>
          <div className="summary-item">
            <div className="summary-key">Projected Finish vs Hard Limit</div>
            <div className="summary-val display-number" data-testid="projected-vs-hard">
              {journey.projected_finish_hours.toFixed(2)}h vs {hardLimit.toFixed(1)}h
            </div>
          </div>
          <div className="summary-item">
            <div className="summary-key">Procurement Time (UTC)</div>
            <div className="summary-val">{journey.organ.procurement_time}</div>
          </div>
        </div>
      </div>

      <div className="graph-container">
        <div className="graph-canvas" data-testid="step-graph">
          <svg
            className="graph-edges"
            viewBox="0 0 1000 306"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {edges.map((edge) => (
              <motion.path
                key={edge.id}
                d={edge.d}
                fill="none"
                stroke="#A89F91"
                strokeWidth="2.2"
                strokeDasharray="6 4"
                initial={lineMotion.initial}
                animate={lineMotion.animate}
                transition={lineMotion.transition}
              />
            ))}
          </svg>

          {journey.steps.map((step) => {
            const layout = NODE_LAYOUTS[step.step_id];
            if (!layout || !stepsById.has(step.step_id)) return null;

            const locallyConfirmed = Boolean(locallyConfirmedSteps[step.step_id]);
            const visualStatus = deriveVisualStepStatus(
              step.step_id,
              step.status,
              journey.alerts,
              locallyConfirmed
            );
            const meta = STATUS_META[visualStatus];
            const nodeMotion = getStepNodeMotion(visualStatus, reducedMotion);

            return (
              <motion.article
                key={step.step_id}
                className="step-node"
                data-testid={`step-node-${step.step_id}`}
                data-infinite-motion={nodeMotion.isInfinite ? 'true' : 'false'}
                style={{
                  left: `${layout.leftPct}%`,
                  top: `${layout.topPx}px`,
                  width: '22%',
                }}
                initial={nodeMotion.initial}
                animate={nodeMotion.animate}
                transition={nodeMotion.transition}
              >
                <div className="step-node-top">
                  <h3 className="step-node-name">{step.name}</h3>
                </div>
                <span className={`status-badge ${meta.cssClass}`}>
                  <StatusIcon name={meta.iconName} />
                  <span>{meta.label}</span>
                </span>
                <div className="step-node-meta display-number">
                  Expected: {step.expected_duration_hours.toFixed(1)}h
                </div>
              </motion.article>
            );
          })}
        </div>
      </div>

      <footer className="screen-footer">
        <span>Operational decision-support only</span>
        <span>Read-only view · No hospital writes</span>
      </footer>
    </section>
  );
}
