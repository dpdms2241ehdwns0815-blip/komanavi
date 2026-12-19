export type SwipeMode = 'pulldown' | 'edgeswipe';
export type ExpandableSheetState = 'default' | 'fullscreen';

export const SWIPE_START_EDGE_PX = 36;
export const SWIPE_LOCK_EDGE_PX = 44;
export const SWIPE_LOCK_DISTANCE_PX = 12;
export const HEADER_DRAG_DISTANCE_PX = 6;
export const BODY_EXPAND_SCROLL_TOLERANCE_PX = 4;
export const DEFAULT_MAX_UP_PX = 140;

const SWIPE_DIRECTION_RATIO = 1.5;
const HEADER_HORIZONTAL_RATIO = 1.2;
const SWIPE_FLICK_DISTANCE_PX = 42;
const SWIPE_FLICK_VELOCITY_PX_MS = 0.42;
const SHEET_EXPAND_UP_THRESHOLD_PX = 36;
const SHEET_COLLAPSE_DOWN_THRESHOLD_PX = 56;
const SHEET_CLOSE_DOWN_THRESHOLD_PX = 76;
const SHEET_FULLSCREEN_DIRECT_CLOSE_PX = 240;
const SHEET_FLICK_VELOCITY_PX_MS = 0.36;

export function swipeVelocity(distance: number, startTime: number, endTime: number): number {
  return distance / Math.max(1, endTime - startTime);
}

export function classifySwipeLock(
  dx: number,
  dy: number,
  atTop: boolean,
  allowHorizontalEdge: boolean,
  edgeDistance: number
): SwipeMode | 'pending' | null {
  if (Math.hypot(dx, dy) < SWIPE_LOCK_DISTANCE_PX) return 'pending';
  if (atTop && dy > 0 && dy > Math.abs(dx) * SWIPE_DIRECTION_RATIO) return 'pulldown';
  if (allowHorizontalEdge && dx > 0 && dx > Math.abs(dy) * SWIPE_DIRECTION_RATIO && edgeDistance < SWIPE_LOCK_EDGE_PX) {
    return 'edgeswipe';
  }
  return null;
}

export function isVerticalSheetDrag(dx: number, dy: number): boolean {
  return dy > 0 && dy > Math.abs(dx) * SWIPE_DIRECTION_RATIO;
}

export function isUpwardSheetDrag(dx: number, dy: number): boolean {
  return dy < 0 && Math.abs(dy) > Math.abs(dx) * SWIPE_DIRECTION_RATIO;
}

export function isHorizontalHeaderDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) > Math.abs(dy) * HEADER_HORIZONTAL_RATIO;
}

export function shouldCloseSwipe(
  mode: SwipeMode | null,
  wasLocked: boolean,
  cancelled: boolean,
  dx: number,
  dy: number,
  startTime: number,
  endTime: number,
  threshold: number
): boolean {
  if (cancelled || !wasLocked || !mode) return false;
  const distance = mode === 'pulldown' ? dy : dx;
  return distance > threshold ||
    (distance > SWIPE_FLICK_DISTANCE_PX && swipeVelocity(distance, startTime, endTime) > SWIPE_FLICK_VELOCITY_PX_MS);
}

export function resolveDefaultCloseThresholdPx(height: number): number {
  if (!height || height <= 0) return SHEET_CLOSE_DOWN_THRESHOLD_PX;
  return Math.min(SHEET_CLOSE_DOWN_THRESHOLD_PX, Math.max(48, Math.round(height * 0.22)));
}

export function resolveFullscreenDirectClosePx(height: number): number {
  if (!height || height <= 0) return SHEET_FULLSCREEN_DIRECT_CLOSE_PX;
  return Math.max(SHEET_FULLSCREEN_DIRECT_CLOSE_PX, Math.round(height * 0.42));
}

export function expandableDragY(rawY: number, maxUpPx: number, state: ExpandableSheetState): number {
  if (state === 'fullscreen') return Math.max(0, rawY);
  return rawY < -maxUpPx ? -maxUpPx + (rawY + maxUpPx) * 0.2 : rawY;
}

export function resolveMaxUpPx(overlayHeight: number, sheetHeight: number): number {
  return Math.max(80, overlayHeight - sheetHeight);
}

export function resolveFlipStartY(nextHeight: number, previousHeight: number, dragDy: number): number {
  return Math.round((nextHeight - previousHeight + dragDy) * 10) / 10;
}

export function resolveExpandableSheetAction(
  state: ExpandableSheetState,
  dy: number,
  fingerDy: number,
  velocityY: number,
  closeThreshold: number,
  directCloseThreshold: number
): 'expand' | 'collapse' | 'close' | 'snap' {
  if (state === 'default') {
    if (
      dy <= -SHEET_EXPAND_UP_THRESHOLD_PX ||
      fingerDy <= -SHEET_EXPAND_UP_THRESHOLD_PX ||
      (fingerDy <= -16 && velocityY <= -SHEET_FLICK_VELOCITY_PX_MS)
    ) return 'expand';
    if (dy >= closeThreshold || (fingerDy >= 36 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)) return 'close';
    return 'snap';
  }
  if (dy >= directCloseThreshold || (dy >= 180 && velocityY >= 1.2)) return 'close';
  if (dy >= SHEET_COLLAPSE_DOWN_THRESHOLD_PX || (fingerDy >= 28 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)) {
    return 'collapse';
  }
  return 'snap';
}
