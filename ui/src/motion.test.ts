import { describe, expect, it } from 'vitest';
import {
  getAlertSlideMotion,
  getConflictPulseMotion,
  getCountdownRingTransition,
  getDependencyLineMotion,
  getStepNodeMotion,
} from './motion';

describe('Motion specifications and prefers-reduced-motion', () => {
  it('keeps normal transitions under 400 ms and disables infinite motion when completed', () => {
    const inProgress = getStepNodeMotion('in_progress', false);
    const conflict = getStepNodeMotion('conflict', false);
    const completed = getStepNodeMotion('completed', false);
    const line = getDependencyLineMotion(false);
    const alert = getAlertSlideMotion(false);
    const ring = getCountdownRingTransition(false);

    expect(inProgress.isInfinite).toBe(true);
    expect(conflict.isInfinite).toBe(true);
    expect(completed.isInfinite).toBe(false);
    expect((inProgress.transition as { duration?: number }).duration).toBeLessThan(0.4);
    expect((conflict.transition as { duration?: number }).duration).toBeLessThan(0.4);
    expect((completed.transition as { duration?: number }).duration).toBeLessThan(0.4);
    expect((line.transition as { duration?: number }).duration).toBeLessThan(0.4);
    expect((alert.transition as { duration?: number }).duration).toBeLessThan(0.4);
    expect((ring as { duration?: number }).duration).toBeLessThan(0.4);
  });

  it('disables floating and pulsing and uses <=150 ms fade under prefers-reduced-motion', () => {
    for (const status of ['pending', 'in_progress', 'conflict', 'completed', 'breach'] as const) {
      const node = getStepNodeMotion(status, true);
      expect(node.isInfinite).toBe(false);
      expect((node.transition as { repeat?: number }).repeat).toBeUndefined();
      expect((node.transition as { duration?: number }).duration).toBeLessThan(0.15);
    }

    const pulse = getConflictPulseMotion(true);
    const line = getDependencyLineMotion(true);
    const alert = getAlertSlideMotion(true);
    const ring = getCountdownRingTransition(true);

    expect(pulse.isInfinite).toBe(false);
    expect((pulse.transition as { duration?: number }).duration).toBeLessThan(0.15);
    expect((line.transition as { duration?: number }).duration).toBeLessThan(0.15);
    expect((alert.transition as { duration?: number }).duration).toBeLessThan(0.15);
    expect((ring as { duration?: number }).duration).toBeLessThan(0.15);
  });
});
