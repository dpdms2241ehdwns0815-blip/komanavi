'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

/**
 * Lightweight live clock tick (default 10s) so `<60s` (`たった今`) -> `N分前` -> `N時間前`
 * updates smoothly in real time across notices, notifications, messages, and posts,
 * plus on app foreground resume.
 */
export function useChatClockTick(intervalMs = 10_000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [intervalMs]);

  return nowMs;
}

/**
 * Drives the LINE-style top-center floating date pill as the user scrolls a chat thread:
 * - Reads the top-most visible `[data-chat-date-label]` element inside `scrollContainerRef` inside `rAF`
 * - Reveals the pill while scrolling/touch-dragging
 * - Auto-fades out smoothly `fadeDelayMs` (default 1300ms) after scrolling stops
 */
export function useChatFloatingDate(
  scrollContainerRef: React.RefObject<HTMLDivElement | null>,
  resetKey: string,
  fadeDelayMs = 1300
) {
  const [floatingDateLabel, setFloatingDateLabel] = useState<string>('');
  const [floatingDateVisible, setFloatingDateVisible] = useState(false);

  const labelRef = useRef('');
  const visibleRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const resetAtRef = useRef<number>(Date.now());
  const userGestureSeenRef = useRef<boolean>(false);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoFade = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      visibleRef.current = false;
      setFloatingDateVisible(false);
    }, fadeDelayMs);
  }, [clearHideTimer, fadeDelayMs]);

  const measureTopVisibleDate = useCallback((showPill: boolean) => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    const nodes = scroller.querySelectorAll<HTMLElement>('[data-chat-date-label]');
    if (nodes.length === 0) return;

    const containerTop = scroller.getBoundingClientRect().top;
    let pickedLabel = '';
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const rect = node.getBoundingClientRect();
      if (rect.bottom > containerTop + 10) {
        pickedLabel = node.dataset.chatDateLabel ?? '';
        break;
      }
    }
    if (!pickedLabel) {
      const lastNode = nodes[nodes.length - 1];
      pickedLabel = lastNode?.dataset.chatDateLabel ?? '';
    }

    if (pickedLabel && pickedLabel !== labelRef.current) {
      labelRef.current = pickedLabel;
      setFloatingDateLabel(pickedLabel);
    }

    if (showPill && pickedLabel) {
      if (!visibleRef.current) {
        visibleRef.current = true;
        setFloatingDateVisible(true);
      }
      scheduleAutoFade();
    }
  }, [scheduleAutoFade, scrollContainerRef]);

  const triggerScrollActivity = useCallback((fromGesture = false) => {
    if (fromGesture) userGestureSeenRef.current = true;
    const allowShow = userGestureSeenRef.current || Date.now() - resetAtRef.current > 240;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      measureTopVisibleDate(allowShow);
    });
  }, [measureTopVisibleDate]);

  useEffect(() => {
    clearHideTimer();
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    resetAtRef.current = Date.now();
    userGestureSeenRef.current = false;
    visibleRef.current = false;
    setFloatingDateVisible(false);
    labelRef.current = '';
    setFloatingDateLabel('');
  }, [resetKey, clearHideTimer]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [clearHideTimer]);

  return {
    floatingDateLabel,
    floatingDateVisible,
    handleChatScroll: useCallback(() => triggerScrollActivity(false), [triggerScrollActivity]),
    handleChatTouchMove: useCallback(() => triggerScrollActivity(true), [triggerScrollActivity]),
  };
}
