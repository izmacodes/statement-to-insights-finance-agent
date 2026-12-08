import { describe, expect, it } from 'vitest';
import { STATUS_META, type VisualStepStatus, deriveVisualStepStatus } from './status';

describe('Status metadata and derivation', () => {
  it('pairs every visual status with a distinct icon and non-empty label', () => {
    const statuses: VisualStepStatus[] = [
      'completed',
      'at_risk',
      'breach',
      'in_progress',
      'conflict',
      'pending',
    ];
    const icons = new Set<string>();
    for (const status of statuses) {
      const meta = STATUS_META[status];
      expect(meta).toBeDefined();
      expect(meta.label.trim().length).toBeGreaterThan(0);
      expect(meta.cssClass).toBe(`status-${status}`);
      icons.add(meta.iconName);
    }
    expect(icons.size).toBe(statuses.length);
  });

  it('derives breach, at_risk, conflict, in_progress, pending, and local confirm accurately', () => {
    expect(deriveVisualStepStatus('transport', 'completed', [], false)).toBe('completed');
    expect(deriveVisualStepStatus('theatre_booking', 'conflict', [], false)).toBe('conflict');
    expect(deriveVisualStepStatus('theatre_booking', 'conflict', [], true)).toBe('completed');
    expect(deriveVisualStepStatus('transport', 'in_progress', [], false)).toBe('in_progress');
    expect(deriveVisualStepStatus('surgery', 'pending', [], false)).toBe('pending');

    expect(
      deriveVisualStepStatus(
        'compatibility_testing',
        'in_progress',
        [{ rule_id: 'R2_OVERRUN', severity: 'warning', affected_steps: ['compatibility_testing'] }],
        false
      )
    ).toBe('at_risk');

    expect(
      deriveVisualStepStatus(
        'transport',
        'in_progress',
        [{ rule_id: 'PROJECTED_BREACH', severity: 'critical', affected_steps: ['transport'] }],
        false
      )
    ).toBe('breach');
  });
});
