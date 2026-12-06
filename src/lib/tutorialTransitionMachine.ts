/**
 * Pure 3-Phase Synchronized Tutorial Transition State Machine:
 * Phase 1 Fade-Out (240ms) -> Phase 2 Reposition & Data Swap at opacity 0 (0ms) -> Phase 3 Fade-In (360ms, popup +45ms stagger).
 */

export type TutorialTransitionPhase = 'fadeOut' | 'reposition' | 'fadeIn' | 'idle';

export interface TutorialTransitionState {
  /** Committed step index rendered inside HUD/Overlay (frozen during Phase 1 fadeOut) */
  displayedStepIdx: number;
  /** Committed sub-action index rendered inside HUD/Overlay */
  displayedSubActionIdx: number;
  /** Target step index queued for Phase 2 swap */
  targetStepIdx: number;
  /** Target sub-action index queued for Phase 2 swap */
  targetSubActionIdx: number;
  /** Current 3-phase transition stage */
  phase: TutorialTransitionPhase;
  /** Monotonic cancellation token preventing stale timer/measurement application */
  transitionEpoch: number;
  ringOpacity: number;
  ringScale: number;
  popupOpacity: number;
  popupTranslateY: number;
  popupScale: number;
}

export const TUTORIAL_PHASE_TIMINGS_MS = {
  fadeOut: 240,
  reposition: 0,
  fadeIn: 360,
  popupStagger: 45,
} as const;

export function getTutorialChapterDirection(previous?: number, current?: number): 'forward' | 'back' | null {
  if (previous === undefined || current === undefined || previous === current) return null;
  return current > previous ? 'forward' : 'back';
}

export function createInitialTutorialTransitionState(
  stepIdx = 0,
  subActionIdx = 0
): TutorialTransitionState {
  return {
    displayedStepIdx: stepIdx,
    displayedSubActionIdx: subActionIdx,
    targetStepIdx: stepIdx,
    targetSubActionIdx: subActionIdx,
    phase: 'reposition',
    transitionEpoch: 1,
    ringOpacity: 0,
    ringScale: 0.96,
    popupOpacity: 0,
    popupTranslateY: 10,
    popupScale: 0.97,
  };
}

/**
 * Phase 1 (Fade-Out):
 * Locks `displayedStepIdx` / `displayedSubActionIdx` on the outgoing step so old content fades cleanly
 * without premature text/coordinate snap, while incrementing `transitionEpoch` to cancel any stale timers.
 */
export function beginTutorialTransition(
  prev: TutorialTransitionState,
  nextStepIdx: number,
  nextSubActionIdx: number
): TutorialTransitionState {
  return {
    ...prev,
    targetStepIdx: nextStepIdx,
    targetSubActionIdx: nextSubActionIdx,
    phase: 'fadeOut',
    transitionEpoch: prev.transitionEpoch + 1,
    ringOpacity: 0,
    ringScale: 0.98,
    popupOpacity: 0,
    popupTranslateY: 6,
    popupScale: 0.98,
  };
}

/**
 * Phase 2 (Silent Reposition & Data Swap at opacity 0):
 * Only applies if `epoch === prev.transitionEpoch`. Swaps displayed indices to target indices
 * and primes entrance transforms (`ringScale: 0.96`, `popupTranslateY: 10`, `popupScale: 0.97`) while invisible.
 */
export function advanceToRepositionPhase(
  prev: TutorialTransitionState,
  epoch: number
): TutorialTransitionState {
  if (epoch !== prev.transitionEpoch) return prev;
  return {
    ...prev,
    displayedStepIdx: prev.targetStepIdx,
    displayedSubActionIdx: prev.targetSubActionIdx,
    phase: 'reposition',
    ringOpacity: 0,
    ringScale: 0.96,
    popupOpacity: 0,
    popupTranslateY: 10,
    popupScale: 0.97,
  };
}

/**
 * Phase 3 (Synchronized Fade-In):
 * Only applies if `epoch === prev.transitionEpoch`. Moves settled spotlight ring and popup to final visible transforms.
 */
export function advanceToFadeInPhase(
  prev: TutorialTransitionState,
  epoch: number
): TutorialTransitionState {
  if (epoch !== prev.transitionEpoch) return prev;
  return {
    ...prev,
    displayedStepIdx: prev.targetStepIdx,
    displayedSubActionIdx: prev.targetSubActionIdx,
    phase: 'fadeIn',
    ringOpacity: 1,
    ringScale: 1,
    popupOpacity: 1,
    popupTranslateY: 0,
    popupScale: 1,
  };
}

export function settleTutorialTransition(
  prev: TutorialTransitionState,
  epoch: number
): TutorialTransitionState {
  if (epoch !== prev.transitionEpoch) return prev;
  return {
    ...prev,
    phase: 'idle',
  };
}
