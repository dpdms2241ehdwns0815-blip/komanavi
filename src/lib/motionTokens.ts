/**
 * Centralized 120fps Graceful Motion Tokens for JavaScript / Canvas / State Machine sync.
 * Mirrors CSS variables declared in `src/styles/motion.css`.
 */

export const EASE_GRACEFUL_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)' as const;
export const EASE_GRACEFUL_IN = 'cubic-bezier(0.4, 0, 0.2, 1)' as const;

export const MOTION_DURATIONS_MS = {
  modal: 360,
  sheet: 400,
  popup: 340,
  exit: 240,
  tap: 130,
  tutorialFadeOut: 240,
  tutorialReposition: 0,
  tutorialFadeIn: 360,
  tutorialPopupStagger: 45,
} as const;

export const MOTION_TOKENS = {
  easeOut: EASE_GRACEFUL_OUT,
  easeIn: EASE_GRACEFUL_IN,
  durationsMs: MOTION_DURATIONS_MS,
  gpuTransitionTransformOpacity: `transform ${MOTION_DURATIONS_MS.modal}ms ${EASE_GRACEFUL_OUT}, opacity ${MOTION_DURATIONS_MS.modal}ms ${EASE_GRACEFUL_OUT}`,
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
