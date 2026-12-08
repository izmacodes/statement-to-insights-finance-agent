import type { TargetAndTransition, Transition } from 'framer-motion';
import type { VisualStepStatus } from './status';

export const MAX_TRANSITION_SECONDS = 0.36;
export const REDUCED_MOTION_SECONDS = 0.12;

export interface StepMotionConfig {
  initial: TargetAndTransition;
  animate: TargetAndTransition;
  transition: Transition;
  isInfinite: boolean;
}

export interface SimpleMotionConfig {
  initial: TargetAndTransition;
  animate: TargetAndTransition;
  transition: Transition;
  isInfinite: boolean;
}

export function getStepNodeMotion(
  status: VisualStepStatus,
  reducedMotion: boolean
): StepMotionConfig {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, y: 0, scale: 1 },
      transition: { duration: REDUCED_MOTION_SECONDS },
      isInfinite: false,
    };
  }

  if (status === 'completed') {
    return {
      initial: { opacity: 0, y: -4 },
      animate: { opacity: 1, y: 0, scale: 1 },
      transition: { type: 'spring', stiffness: 340, damping: 26, duration: 0.32 },
      isInfinite: false,
    };
  }

  if (status === 'conflict') {
    return {
      initial: { opacity: 0, scale: 0.98 },
      animate: { opacity: 1, y: 0, scale: [1, 1.02, 1] },
      transition: {
        duration: MAX_TRANSITION_SECONDS,
        repeat: Infinity,
        repeatType: 'reverse',
        repeatDelay: 0.35,
        ease: 'easeInOut',
      },
      isInfinite: true,
    };
  }

  // Floating step nodes that settle when completed
  return {
    initial: { opacity: 0, y: 4 },
    animate: { opacity: 1, y: [0, -3, 0], scale: 1 },
    transition: {
      duration: MAX_TRANSITION_SECONDS,
      repeat: Infinity,
      repeatType: 'reverse',
      repeatDelay: 0.35,
      ease: 'easeInOut',
    },
    isInfinite: true,
  };
}

export function getConflictPulseMotion(reducedMotion: boolean): SimpleMotionConfig {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: REDUCED_MOTION_SECONDS },
      isInfinite: false,
    };
  }

  return {
    initial: { opacity: 0, scale: 0.99 },
    animate: { opacity: 1, scale: [1, 1.015, 1] },
    transition: {
      duration: MAX_TRANSITION_SECONDS,
      repeat: Infinity,
      repeatType: 'reverse',
      repeatDelay: 0.35,
      ease: 'easeInOut',
    },
    isInfinite: true,
  };
}

export function getDependencyLineMotion(reducedMotion: boolean): SimpleMotionConfig {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: REDUCED_MOTION_SECONDS },
      isInfinite: false,
    };
  }

  return {
    initial: { pathLength: 0, opacity: 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { duration: MAX_TRANSITION_SECONDS, ease: 'easeOut' },
    isInfinite: false,
  };
}

export function getAlertSlideMotion(reducedMotion: boolean): SimpleMotionConfig {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: REDUCED_MOTION_SECONDS },
      isInfinite: false,
    };
  }

  return {
    initial: { opacity: 0, x: 20 },
    animate: { opacity: 1, x: 0 },
    transition: { type: 'spring', stiffness: 360, damping: 28, duration: 0.34 },
    isInfinite: false,
  };
}

export function getCountdownRingTransition(reducedMotion: boolean): Transition {
  if (reducedMotion) {
    return { duration: REDUCED_MOTION_SECONDS };
  }
  return { duration: MAX_TRANSITION_SECONDS, ease: 'easeOut' };
}
