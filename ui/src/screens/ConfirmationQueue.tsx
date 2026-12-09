import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { StatusIcon } from '../components/StatusIcon';
import { getConflictPulseMotion } from '../motion';
import type { AlertViewModel, JourneyViewModel } from '../parser';
import { STATUS_META } from '../status';

export interface ObservedConflictDetails {
  sources: string[];
  timestamps: Array<{ source: string; timestamp: string }>;
  gapLabel: string;
}

interface ConfirmationQueueProps {
  journey: JourneyViewModel;
  observedConflicts: Record<string, ObservedConflictDetails>;
  locallyConfirmedSteps: Record<string, string>;
  onConfirmLocal: (stepId: string) => void;
}

function extractConflictFromAlerts(
  stepId: string,
  alerts: AlertViewModel[]
): { sources: string[]; gapLabel: string } {
  const r3 = alerts.find(
    (alert) => alert.rule_id === 'R3_CONFLICT' && alert.affected_steps.includes(stepId)
  );
  if (!r3) {
    return { sources: [], gapLabel: 'Unavailable in snapshot' };
  }
  const sourceMatch = r3.message.match(/from\s+([^\s]+)\s+and\s+([^\s(]+)/i);
  const gapMatch = r3.message.match(/\(gap\s+([^>\s)]+)/i);
  return {
    sources: sourceMatch ? [sourceMatch[1], sourceMatch[2]] : [],
    gapLabel: gapMatch ? gapMatch[1] : 'Reported in R3 alert',
  };
}

export function ConfirmationQueue({
  journey,
  observedConflicts,
  locallyConfirmedSteps,
  onConfirmLocal,
}: ConfirmationQueueProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const pulseMotion = getConflictPulseMotion(reducedMotion);

  const conflictSteps = journey.steps.filter((step) => step.status === 'conflict');
  const activeConflicts = conflictSteps.filter(
    (step) => !locallyConfirmedSteps[step.step_id]
  );
  const confirmedLocalEntries = Object.entries(locallyConfirmedSteps);

  return (
    <section
      className="screen-panel"
      aria-label="Confirmation queue"
      data-testid="confirmation-queue"
    >
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Human Confirmation Queue</h2>
          <p className="screen-subtitle">
            Conflicts require human review. Local demo confirmations never write to the backend.
          </p>
        </div>
        <span className="tab-count conflict">{activeConflicts.length} awaiting review</span>
      </div>

      {activeConflicts.length === 0 ? (
        <div className="empty-state">
          No steps currently awaiting conflict confirmation.
        </div>
      ) : (
        <div className="queue-list">
          {activeConflicts.map((step) => {
            const observed = observedConflicts[step.step_id];
            const fromAlert = extractConflictFromAlerts(step.step_id, journey.alerts);
            const sources =
              observed && observed.sources.length >= 2 ? observed.sources : fromAlert.sources;
            const gapLabel = observed?.gapLabel ?? fromAlert.gapLabel;
            const conflictMeta = STATUS_META.conflict;

            return (
              <motion.article
                key={step.step_id}
                className="conflict-card active"
                data-testid={`conflict-card-${step.step_id}`}
                data-infinite-motion={pulseMotion.isInfinite ? 'true' : 'false'}
                initial={pulseMotion.initial}
                animate={pulseMotion.animate}
                transition={pulseMotion.transition}
              >
                <div className="screen-header">
                  <div>
                    <h3 className="step-node-name">
                      {step.name} ({step.step_id})
                    </h3>
                  </div>
                  <span className={`status-badge ${conflictMeta.cssClass}`}>
                    <StatusIcon name={conflictMeta.iconName} />
                    <span>{conflictMeta.label}</span>
                  </span>
                </div>

                <div className="conflict-sources">
                  <div className="source-box">
                    <div className="summary-key">
                      Source 1{sources[0] ? ` (${sources[0]})` : ''}
                    </div>
                    <div className="summary-val">
                      {observed?.timestamps[0]?.timestamp ??
                        'Stream scenario to inspect first source timestamp'}
                    </div>
                  </div>
                  <div className="source-box">
                    <div className="summary-key">
                      Source 2{sources[1] ? ` (${sources[1]})` : ''}
                    </div>
                    <div className="summary-val">
                      {observed?.timestamps[1]?.timestamp ??
                        'Stream scenario to inspect second source timestamp'}
                    </div>
                  </div>
                  <div className="source-box">
                    <div className="summary-key">Reported Time Gap</div>
                    <div className="summary-val display-number">{gapLabel}</div>
                  </div>
                </div>

                <div className="controls-row">
                  <button
                    type="button"
                    className="btn btn-confirm"
                    data-testid={`confirm-btn-${step.step_id}`}
                    onClick={() => onConfirmLocal(step.step_id)}
                  >
                    <StatusIcon name="check" />
                    <span>Confirm — Demo only: not sent to backend</span>
                  </button>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {confirmedLocalEntries.length > 0 && (
        <div className="alert-group">
          <h3 className="alert-group-title">Locally Confirmed (Demo State Only)</h3>
          {confirmedLocalEntries.map(([stepId, confirmedAt]) => (
            <div key={stepId} className="conflict-card">
              <div className="screen-header">
                <strong>{stepId}</strong>
                <span className={`status-badge ${STATUS_META.completed.cssClass}`}>
                  <StatusIcon name={STATUS_META.completed.iconName} />
                  <span>Confirmed locally (Demo only: not sent to backend)</span>
                </span>
              </div>
              <div className="step-node-meta">Recorded in React state at {confirmedAt}</div>
            </div>
          ))}
        </div>
      )}

      <footer className="screen-footer">
        <span>Operational decision-support only</span>
        <span>Demo only: not sent to backend</span>
      </footer>
    </section>
  );
}
