'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  DEFAULT_UNDERLAY_AUTO_DISMISS_MS,
  DEFAULT_UNDERLAY_COOLDOWN_MS,
  DEFAULT_UNDERLAY_DELAY_MS,
  createUnderlayRevealState,
  reduceUnderlayState,
  shouldTriggerUnderlay,
  type UnderlaySuggestion,
} from '@/lib/underlayReveal';

export interface UseUnderlayRevealOptions {
  tutorialActive?: boolean;
  /** Declarative blocking overlay flag (dismisses immediately when true). */
  hasBlockingOverlay?: boolean;
  /** Dynamic runtime check invoked right when the reveal delay elapses. */
  getHasBlockingOverlay?: () => boolean;
  autoDismissMs?: number;
  defaultDelayMs?: number;
  cooldownMs?: number;
  suppressSameSession?: boolean;
}

export interface TriggerUnderlayOptions {
  /** Post-completion breathing delay before lifting the foreground (default 220ms). */
  delayMs?: number;
  /** Optional debounce window for rapid repeated actions like attendance +/- taps. */
  debounceMs?: number;
  cooldownMs?: number;
  suppressSameSession?: boolean;
}

/**
 * React controller for Toss-style Underlay reveal lifecycle:
 * handles completion breathing delay, rapid-tap debounce, auto-dismiss with touch/focus pause,
 * and strict tutorial / overlay suppression.
 */
export function useUnderlayReveal({
  tutorialActive = false,
  hasBlockingOverlay = false,
  getHasBlockingOverlay,
  autoDismissMs = DEFAULT_UNDERLAY_AUTO_DISMISS_MS,
  defaultDelayMs = DEFAULT_UNDERLAY_DELAY_MS,
  cooldownMs = DEFAULT_UNDERLAY_COOLDOWN_MS,
  suppressSameSession = false,
}: UseUnderlayRevealOptions = {}) {
  const [state, dispatch] = useReducer(
    reduceUnderlayState,
    undefined,
    createUnderlayRevealState
  );
  const [paused, setPaused] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const tutorialRef = useRef(tutorialActive);
  tutorialRef.current = tutorialActive;
  const blockingRef = useRef(hasBlockingOverlay);
  blockingRef.current = hasBlockingOverlay;
  const getBlockingRef = useRef(getHasBlockingOverlay);
  getBlockingRef.current = getHasBlockingOverlay;

  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingTimer = useCallback(() => {
    if (pendingTimerRef.current !== null) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const clearAutoDismissTimer = useCallback(() => {
    if (autoDismissTimerRef.current !== null) {
      clearTimeout(autoDismissTimerRef.current);
      autoDismissTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearPendingTimer();
    clearAutoDismissTimer();
    setPaused(false);
    dispatch({ type: 'DISMISS' });
  }, [clearPendingTimer, clearAutoDismissTimer]);

  const trigger = useCallback(
    (suggestion: UnderlaySuggestion, options?: TriggerUnderlayOptions) => {
      clearPendingTimer();
      const waitMs =
        typeof options?.debounceMs === 'number' && options.debounceMs > 0
          ? options.debounceMs
          : typeof options?.delayMs === 'number'
            ? Math.max(0, options.delayMs)
            : defaultDelayMs;

      pendingTimerRef.current = setTimeout(() => {
        pendingTimerRef.current = null;
        const overlayBlocked = Boolean(
          blockingRef.current || getBlockingRef.current?.()
        );
        const nowMs = Date.now();
        const allowed = shouldTriggerUnderlay({
          id: suggestion.id,
          nowMs,
          state: stateRef.current,
          tutorialActive: tutorialRef.current,
          hasActiveOverlay: overlayBlocked,
          cooldownMs: options?.cooldownMs ?? cooldownMs,
          suppressSameSession: options?.suppressSameSession ?? suppressSameSession,
        });
        if (!allowed) return;
        setPaused(false);
        dispatch({ type: 'SHOW', suggestion, nowMs });
      }, waitMs);
    },
    [clearPendingTimer, defaultDelayMs, cooldownMs, suppressSameSession]
  );

  const triggerAction = useCallback(
    (onAction?: (suggestion: UnderlaySuggestion) => void) => {
      const current = stateRef.current.active;
      if (!current) return;
      clearPendingTimer();
      clearAutoDismissTimer();
      setPaused(false);
      dispatch({ type: 'TRIGGER_ACTION', actionId: current.actionId });
      onAction?.(current);
    },
    [clearPendingTimer, clearAutoDismissTimer]
  );

  const pauseAutoDismiss = useCallback(() => {
    setPaused(true);
  }, []);

  const resumeAutoDismiss = useCallback(() => {
    setPaused(false);
  }, []);

  // Immediately settle down if tutorial or a blocking overlay opens while visible.
  useEffect(() => {
    if (!tutorialActive && !hasBlockingOverlay) return;
    clearPendingTimer();
    if (stateRef.current.active) {
      clearAutoDismissTimer();
      setPaused(false);
      dispatch({ type: 'DISMISS' });
    }
  }, [tutorialActive, hasBlockingOverlay, clearPendingTimer, clearAutoDismissTimer]);

  // Auto-dismiss timer (paused while user touches or focuses the underlay dock).
  useEffect(() => {
    clearAutoDismissTimer();
    if (!state.active || paused || autoDismissMs <= 0) return;
    autoDismissTimerRef.current = setTimeout(() => {
      autoDismissTimerRef.current = null;
      dispatch({ type: 'DISMISS' });
    }, autoDismissMs);
    return clearAutoDismissTimer;
  }, [state.active, paused, autoDismissMs, clearAutoDismissTimer]);

  // Cleanup all timers on unmount.
  useEffect(
    () => () => {
      clearPendingTimer();
      clearAutoDismissTimer();
    },
    [clearPendingTimer, clearAutoDismissTimer]
  );

  return {
    activeSuggestion: state.active,
    isOpen: state.active !== null,
    trigger,
    dismiss,
    triggerAction,
    pauseAutoDismiss,
    resumeAutoDismiss,
  };
}
