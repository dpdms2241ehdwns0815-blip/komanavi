/**
 * Shared 120fps Instagram-grade gesture physics, rubber-band damping, and vector locking helpers.
 */

export const SPRING_CURVE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const DISMISS_CURVE = 'cubic-bezier(0.4, 0, 0.2, 1)';

export const PULL_THRESHOLD_PX = 58;
export const PULL_MAX_PX = 104;
export const PULL_HOLD_PX = 48;
export const PULL_FAST_FLICK_MIN_DY_PX = 42;
export const PULL_FAST_FLICK_MIN_VELOCITY_PX_MS = 0.38;
export const PULL_FAST_FLICK_UNARM_DY_PX = 24;

export function shouldArmPullToRefresh(params: {
  effectiveDy: number;
  dampedPx: number;
  elapsedMs: number;
  peakVelocityY: number;
  currentlyArmed: boolean;
}): boolean {
  const { effectiveDy, dampedPx, elapsedMs, peakVelocityY, currentlyArmed } = params;
  if (effectiveDy <= 0) return false;
  if (dampedPx >= PULL_THRESHOLD_PX) return true;
  const avgVelocityY = effectiveDy / Math.max(16, elapsedMs);
  const fastFlick =
    effectiveDy >= PULL_FAST_FLICK_MIN_DY_PX &&
    (peakVelocityY >= PULL_FAST_FLICK_MIN_VELOCITY_PX_MS ||
      avgVelocityY >= PULL_FAST_FLICK_MIN_VELOCITY_PX_MS);
  if (fastFlick) return true;
  if (currentlyArmed && effectiveDy >= PULL_FAST_FLICK_UNARM_DY_PX) return true;
  return false;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Smooth asymptotic iOS/Instagram rubber-band pull resistance. */
export function computeRubberBandPull(rawDy: number, maxPx = PULL_MAX_PX): number {
  if (!Number.isFinite(rawDy) || rawDy <= 0) return 0;
  return Math.round(maxPx * (1 - Math.exp(-(rawDy * 0.64) / maxPx)));
}

/** Symmetrical asymptotic rubber-band resistance at carousel boundaries (first/last page). */
export function computeEdgeRubberBand(rawDelta: number, maxOvershoot = 64): number {
  if (!Number.isFinite(rawDelta) || rawDelta === 0) return 0;
  const sign = rawDelta < 0 ? -1 : 1;
  const mag = Math.abs(rawDelta);
  return sign * Math.round(maxOvershoot * (1 - Math.exp(-(mag * 0.42) / maxOvershoot)) * 10) / 10;
}

/** Computes a flick-velocity-matched compositor snap duration (ms). */
export function computeSpringSnapDuration(
  remainingPx: number,
  velocityPxPerMs = 0,
  minMs = 200,
  maxMs = 340
): number {
  if (prefersReducedMotion()) return 1;
  const absV = Math.min(2.4, Math.max(0, Math.abs(velocityPxPerMs)));
  const distFactor = Math.min(1, Math.max(0.2, Math.abs(remainingPx) / 340));
  const raw = maxMs - absV * 68 - (1 - distFactor) * 45;
  return Math.round(Math.max(minMs, Math.min(maxMs, raw)));
}

export type GestureAxis = 'pending' | 'horizontal' | 'vertical';

/**
 * Classifies a touch/pointer drag vector cleanly without losing natural diagonal thumb arcs.
 * Once radial distance clears `deadzonePx`, returns either `'horizontal'` or `'vertical'`.
 */
export function classifySwipeVector(dx: number, dy: number, deadzonePx = 10): GestureAxis {
  if (Math.hypot(dx, dy) < deadzonePx) return 'pending';
  return Math.abs(dx) >= Math.abs(dy) * 0.92 ? 'horizontal' : 'vertical';
}
