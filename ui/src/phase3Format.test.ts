import { describe, expect, it } from 'vitest';
import {
  computeLiveTiming,
  formatDurationSigned,
  getConnectionBadge,
  getStepBadgeInfo,
} from './phase3Format';
import type { TimingSnapshot } from './phase3Types';

const BASE_TIMING: TimingSnapshot = {
  server_time_utc: '2026-12-09T10:00:00.000000+00:00',
  procurement_time_utc: '2026-12-09T09:00:00.000000+00:00',
  soft_limit_hours: 3,
  hard_limit_hours: 4,
  soft_deadline_utc: '2026-12-09T12:00:00.000000+00:00',
  hard_deadline_utc: '2026-12-09T13:00:00.000000+00:00',
  projected_completion_utc: '2026-12-09T12:30:00.000000+00:00',
  remaining_to_hard_seconds: 10800,
  remaining_to_projected_seconds: 9000,
  deviation_from_soft_seconds: 1800,
  deviation_from_hard_seconds: -1800,
  elapsed_hours: 1,
  remaining_work_hours: 2.5,
  is_case_completed: false,
  soft_limit_exceeded: true,
  hard_limit_exceeded: false,
  completed_steps: ['compatibility_testing'],
  active_steps: ['transport'],
  delayed_steps: [],
  pending_steps: ['hospital_arrival', 'surgery'],
  conflict_steps: [],
  step_projected_completion_utc: {},
};

describe('phase3Format', () => {
  it('computes continuous live countdown deltas without resetting', () => {
    const tPlus30s = Date.parse('2026-12-09T10:00:30.000Z');
    const live = computeLiveTiming(BASE_TIMING, tPlus30s);
    expect(live.remainingToHardSeconds).toBe(10770);
    expect(live.remainingToProjectedSeconds).toBe(8970);
    expect(formatDurationSigned(-125)).toBe('-00h 02m 05s');
  });

  it('returns clear badges for simulated, live, unavailable, and delayed states', () => {
    expect(getConnectionBadge('simulated').label).toBe('SIMULATED DATA');
    expect(getConnectionBadge('live').label).toBe('LIVE-CONNECTED DATA');
    expect(getConnectionBadge('unavailable').label).toBe('CONNECTION UNAVAILABLE');
    expect(getStepBadgeInfo('delayed').label).toBe('Delayed');
    expect(getStepBadgeInfo('conflict').label).toBe('Conflict');
  });
});
