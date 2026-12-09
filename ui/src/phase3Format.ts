import type { ConnectionMode, Phase3StepStatus, TimingSnapshot, UserRole } from './phase3Types';

export function formatUtcShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function formatDurationSigned(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(totalSeconds));
  const hours = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  return `${sign}${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function computeLiveTiming(timing: TimingSnapshot, nowMs: number): {
  remainingToHardSeconds: number;
  remainingToProjectedSeconds: number;
} {
  if (timing.is_case_completed) {
    return {
      remainingToHardSeconds: timing.remaining_to_hard_seconds,
      remainingToProjectedSeconds: timing.remaining_to_projected_seconds,
    };
  }
  const serverMs = Date.parse(timing.server_time_utc);
  const deltaSec = Number.isFinite(serverMs)
    ? Math.max(0, Math.floor((nowMs - serverMs) / 1000))
    : 0;
  return {
    remainingToHardSeconds: timing.remaining_to_hard_seconds - deltaSec,
    remainingToProjectedSeconds: timing.remaining_to_projected_seconds - deltaSec,
  };
}

export function getConnectionBadge(mode: ConnectionMode): {
  label: string;
  cssClass: string;
} {
  if (mode === 'live') {
    return { label: 'LIVE-CONNECTED DATA', cssClass: 'conn-badge-live' };
  }
  if (mode === 'unavailable') {
    return { label: 'CONNECTION UNAVAILABLE', cssClass: 'conn-badge-unavailable' };
  }
  return { label: 'SIMULATED DATA', cssClass: 'conn-badge-simulated' };
}

export function getStepBadgeInfo(status: Phase3StepStatus): {
  label: string;
  cssClass: string;
} {
  switch (status) {
    case 'completed':
      return { label: 'Completed', cssClass: 'status-completed' };
    case 'delayed':
      return { label: 'Delayed', cssClass: 'status-at_risk' };
    case 'conflict':
      return { label: 'Conflict', cssClass: 'status-conflict' };
    case 'in_progress':
      return { label: 'In Progress', cssClass: 'status-in_progress' };
    default:
      return { label: 'Pending', cssClass: 'status-pending' };
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'coordinator':
      return 'Transplant Coordinator';
    case 'clinical_staff':
      return 'Clinical Staff';
    case 'reviewer':
      return 'Quality & Conflict Reviewer';
  }
}
