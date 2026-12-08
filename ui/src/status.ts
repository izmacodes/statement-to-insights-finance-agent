export type BackendStepStatus = 'pending' | 'in_progress' | 'completed' | 'conflict';

export type VisualStepStatus =
  | 'completed'
  | 'at_risk'
  | 'breach'
  | 'in_progress'
  | 'conflict'
  | 'pending';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface StatusMeta {
  status: VisualStepStatus;
  label: string;
  iconName: 'check' | 'warning' | 'breach' | 'clock' | 'conflict' | 'circle';
  cssClass: string;
  accentCssVar: string;
}

export const STATUS_META: Record<VisualStepStatus, StatusMeta> = {
  completed: {
    status: 'completed',
    label: 'Completed',
    iconName: 'check',
    cssClass: 'status-completed',
    accentCssVar: 'var(--status-completed-accent)',
  },
  at_risk: {
    status: 'at_risk',
    label: 'At Risk',
    iconName: 'warning',
    cssClass: 'status-at_risk',
    accentCssVar: 'var(--status-at-risk-accent)',
  },
  breach: {
    status: 'breach',
    label: 'Breach / Critical',
    iconName: 'breach',
    cssClass: 'status-breach',
    accentCssVar: 'var(--status-breach-accent)',
  },
  in_progress: {
    status: 'in_progress',
    label: 'In Progress',
    iconName: 'clock',
    cssClass: 'status-in_progress',
    accentCssVar: 'var(--status-in-progress-accent)',
  },
  conflict: {
    status: 'conflict',
    label: 'Conflict (Needs Confirm)',
    iconName: 'conflict',
    cssClass: 'status-conflict',
    accentCssVar: 'var(--status-conflict-accent)',
  },
  pending: {
    status: 'pending',
    label: 'Pending',
    iconName: 'circle',
    cssClass: 'status-pending',
    accentCssVar: 'var(--status-pending-accent)',
  },
};

export interface AlertRuleInput {
  rule_id: string;
  severity: AlertSeverity;
  affected_steps: string[];
}

export function deriveVisualStepStatus(
  stepId: string,
  backendStatus: BackendStepStatus,
  alerts: AlertRuleInput[],
  locallyConfirmed: boolean
): VisualStepStatus {
  if (locallyConfirmed) {
    return 'completed';
  }
  if (backendStatus === 'completed') {
    return 'completed';
  }
  if (backendStatus === 'conflict') {
    return 'conflict';
  }

  const relevantAlerts = alerts.filter((alert) => alert.affected_steps.includes(stepId));
  const hasCriticalBreach = relevantAlerts.some(
    (alert) =>
      alert.severity === 'critical' &&
      (alert.rule_id === 'PROJECTED_BREACH' ||
        alert.rule_id === 'R1_DOWNSTREAM_IMPACT' ||
        alert.rule_id === 'R4_LOW_TIME')
  );
  const hasWarningRisk = relevantAlerts.some(
    (alert) =>
      alert.rule_id === 'R1_DOWNSTREAM_IMPACT' ||
      alert.rule_id === 'R2_OVERRUN' ||
      alert.rule_id === 'BLOCKED_BY_DEPENDENCY' ||
      alert.severity === 'warning'
  );

  if (hasCriticalBreach) {
    return 'breach';
  }
  if (hasWarningRisk) {
    return 'at_risk';
  }
  if (backendStatus === 'in_progress') {
    return 'in_progress';
  }
  return 'pending';
}

export const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  critical: 'Critical',
  warning: 'Warning',
  info: 'Info',
};
