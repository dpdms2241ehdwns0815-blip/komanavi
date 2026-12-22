export const CHAT_PIN_BOTTOM_EPSILON_PX = 20;
export const CHAT_JUMP_BUTTON_SHOW_PX = 120;
export const CHAT_JUMP_BUTTON_HIDE_PX = 80;
export const CHAT_REPIN_USER_GESTURE_COOLDOWN_MS = 600;

export interface ChatScrollEvaluationInput {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  prevScrollTop: number | null;
  prevScrollHeight: number | null;
  isTouchActive: boolean;
  isDraggingUp: boolean;
  nowMs: number;
  lastUserGestureAtMs: number;
  programmaticScrollUntilMs: number;
  currentShowJumpToBottom: boolean;
}

export interface ChatScrollEvaluationResult {
  distanceFromBottom: number;
  /** `true` when user is flush at bottom, `false` when user scrolled away/up, `null` to keep current pin state. */
  pinnedToBottom: boolean | null;
  clearProgrammaticGuard: boolean;
  resetUnreadCount: boolean;
  showJumpToBottom: boolean;
}

/**
 * Pure scroll state resolver for chat timelines (OpenChat, DM, KomaTomo).
 * Separates strict bottom-pinning (<= 20px, immediately disengaged on any upward scroll)
 * from the floating "↓ 最新" jump button hysteresis (hide <= 80px, show > 120px) so
 * small upward scrolls never get yanked back to the bottom.
 */
export function evaluateChatScrollEvent({
  scrollTop,
  scrollHeight,
  clientHeight,
  prevScrollTop,
  prevScrollHeight,
  isTouchActive,
  isDraggingUp,
  nowMs,
  lastUserGestureAtMs,
  programmaticScrollUntilMs,
  currentShowJumpToBottom,
}: ChatScrollEvaluationInput): ChatScrollEvaluationResult {
  const distanceFromBottom = Math.max(0, scrollHeight - scrollTop - clientHeight);
  const movedUpward =
    prevScrollTop !== null &&
    scrollTop < prevScrollTop - 2 &&
    (prevScrollHeight === null || scrollHeight >= prevScrollHeight - 2);
  const isRecentUserGesture = isTouchActive || nowMs - lastUserGestureAtMs < 1500;
  const isProgrammatic = nowMs < programmaticScrollUntilMs;

  const userScrolledUp =
    movedUpward ||
    (isDraggingUp && distanceFromBottom > 4) ||
    (isRecentUserGesture && !isProgrammatic && distanceFromBottom > CHAT_PIN_BOTTOM_EPSILON_PX);

  const isFlushAtBottom =
    distanceFromBottom <= CHAT_PIN_BOTTOM_EPSILON_PX && !isDraggingUp && !movedUpward;

  const showJumpToBottom =
    distanceFromBottom <= CHAT_JUMP_BUTTON_HIDE_PX
      ? false
      : distanceFromBottom > CHAT_JUMP_BUTTON_SHOW_PX
        ? true
        : currentShowJumpToBottom;

  if (userScrolledUp) {
    return {
      distanceFromBottom,
      pinnedToBottom: false,
      clearProgrammaticGuard: movedUpward || isDraggingUp,
      resetUnreadCount: false,
      showJumpToBottom,
    };
  }

  if (isFlushAtBottom) {
    return {
      distanceFromBottom,
      pinnedToBottom: true,
      clearProgrammaticGuard: true,
      resetUnreadCount: true,
      showJumpToBottom: false,
    };
  }

  return {
    distanceFromBottom,
    pinnedToBottom: null,
    clearProgrammaticGuard: false,
    resetUnreadCount: false,
    showJumpToBottom,
  };
}

export interface ShouldRepinChatToBottomInput {
  hasPrependAnchor: boolean;
  hasPendingJump?: boolean;
  hasSearchQuery: boolean;
  userScrolledUp: boolean;
  userTouchActive: boolean;
  entryPinToBottom: boolean;
  isPinnedToBottom: boolean;
  nowMs: number;
  lastUserGestureAtMs: number;
  distanceFromBottom: number;
}

/**
 * Guard for layout/image-load auto-repinning: never yanks the viewport while the user
 * is touching, within the post-gesture momentum cooldown, or after any upward scroll.
 */
export function shouldRepinChatToBottom({
  hasPrependAnchor,
  hasPendingJump = false,
  hasSearchQuery,
  userScrolledUp,
  userTouchActive,
  entryPinToBottom,
  isPinnedToBottom,
  nowMs,
  lastUserGestureAtMs,
  distanceFromBottom,
}: ShouldRepinChatToBottomInput): boolean {
  if (
    hasPrependAnchor ||
    hasPendingJump ||
    hasSearchQuery ||
    userScrolledUp ||
    userTouchActive
  ) {
    return false;
  }
  if (!entryPinToBottom && !isPinnedToBottom) {
    return false;
  }
  if (lastUserGestureAtMs > 0 && nowMs - lastUserGestureAtMs < CHAT_REPIN_USER_GESTURE_COOLDOWN_MS) {
    return false;
  }
  return distanceFromBottom > 1;
}
