import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { StatusIcon } from '../components/StatusIcon';
import { getAlertSlideMotion } from '../motion';
import type { AlertViewModel } from '../parser';
import { type AlertSeverity, SEVERITY_LABELS } from '../status';

interface AlertPanelProps {
  alerts: AlertViewModel[];
}

const SEVERITY_ORDER: AlertSeverity[] = ['critical', 'warning', 'info'];

function severityIcon(severity: AlertSeverity) {
  if (severity === 'critical') return 'breach' as const;
  if (severity === 'warning') return 'warning' as const;
  return 'clock' as const;
}

export function AlertPanel({ alerts }: AlertPanelProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const slideMotion = getAlertSlideMotion(reducedMotion);

  const grouped = SEVERITY_ORDER.map((severity) => ({
    severity,
    items: alerts.filter((alert) => alert.severity === severity),
  })).filter((group) => group.items.length > 0);

  return (
    <section className="screen-panel" aria-label="Alert panel" data-testid="alert-panel">
      <div className="screen-header">
        <div>
          <h2 className="screen-title">Alert Panel</h2>
          <p className="screen-subtitle">
            Backend-evaluated alerts grouped by severity (messages shown verbatim)
          </p>
        </div>
        <span className="tab-count">{alerts.length} total</span>
      </div>

      {grouped.length === 0 ? (
        <div className="empty-state">No active alerts for the current snapshot.</div>
      ) : (
        <div className="alert-groups">
          {grouped.map((group) => (
            <div key={group.severity} className="alert-group">
              <h3 className="alert-group-title">
                {SEVERITY_LABELS[group.severity]} ({group.items.length})
              </h3>
              {group.items.map((alert, idx) => (
                <motion.article
                  key={`${alert.rule_id}-${idx}-${alert.affected_steps.join(',')}`}
                  className={`alert-card ${alert.severity}`}
                  data-testid={`alert-${alert.rule_id}`}
                  initial={slideMotion.initial}
                  animate={slideMotion.animate}
                  transition={slideMotion.transition}
                >
                  <div className="alert-card-head">
                    <span className="alert-rule">
                      <StatusIcon name={severityIcon(alert.severity)} />
                      <span>{alert.rule_id}</span>
                    </span>
                    <span className="alert-steps">
                      Affected: {alert.affected_steps.join(', ')}
                    </span>
                  </div>
                  <p className="alert-message">{alert.message}</p>
                </motion.article>
              ))}
            </div>
          ))}
        </div>
      )}

      <footer className="screen-footer">
        <span>Operational decision-support only</span>
        <span>Numbers shown exactly as reported by backend</span>
      </footer>
    </section>
  );
}
