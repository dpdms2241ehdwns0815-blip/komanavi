'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

type ClockSubscriber = (nowMs: number) => void;

interface SharedClockBucket {
  subscribers: Set<ClockSubscriber>;
  timerId: number | null;
}

const sharedClockBuckets = new Map<number, SharedClockBucket>();
let visibilityHooked = false;

function broadcastAllSharedClocks() {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  const now = Date.now();
  sharedClockBuckets.forEach((bucket) => {
    if (bucket.subscribers.size === 0) return;
    bucket.subscribers.forEach((fn) => fn(now));
  });
}

function ensureSharedClockVisibilityListener() {
  if (visibilityHooked || typeof document === 'undefined') return;
  visibilityHooked = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      broadcastAllSharedClocks();
    }
  });
}

function subscribeSharedClock(intervalMs: number, listener: ClockSubscriber): () => void {
  const safeInterval = Math.max(1_000, Math.floor(intervalMs));
  ensureSharedClockVisibilityListener();
  let bucket = sharedClockBuckets.get(safeInterval);
  if (!bucket) {
    bucket = { subscribers: new Set(), timerId: null };
    sharedClockBuckets.set(safeInterval, bucket);
  }
  bucket.subscribers.add(listener);
  if (bucket.timerId === null && typeof window !== 'undefined') {
    const targetBucket = bucket;
    bucket.timerId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const now = Date.now();
      targetBucket.subscribers.forEach((fn) => fn(now));
    }, safeInterval);
  }
  return () => {
    const active = sharedClockBuckets.get(safeInterval);
    if (!active) return;
    active.subscribers.delete(listener);
    if (active.subscribers.size === 0) {
      if (active.timerId !== null && typeof window !== 'undefined') {
        window.clearInterval(active.timerId);
      }
      sharedClockBuckets.delete(safeInterval);
    }
  };
}

/**
 * Lightweight shared live clock tick (default 10s) so `<60s` (`たった今`) -> `N分前` -> `N時間前`
 * updates smoothly in real time across notices, notifications, messages, and posts,
 * sharing one timer per interval bucket and pausing automatically when inactive or hidden.
 */
export function useChatClockTick(intervalMs = 10_000, enabled = true): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    setNowMs(Date.now());
    return subscribeSharedClock(intervalMs, (tickMs) => {
      setNowMs(tickMs);
    });
  }, [intervalMs, enabled]);

  return nowMs;
}

export interface FloatingDateBox {
  label: string;
  top: number;
  bottom: number;
}

export interface ComputeFloatingDateParams {
  containerTop: number;
  containerHeight: number;
  messages: readonly FloatingDateBox[];
  dividers: readonly FloatingDateBox[];
}

export interface ComputedFloatingDateState {
  label: string;
  shouldSuppress: boolean;
}

const FLOATING_PILL_ANCHOR_OFFSET_PX = 14;
const FLOATING_PILL_TOP_CLEARANCE_PX = 4;
const FLOATING_PILL_COLLISION_BAND_PX = 64;

/**
 * Pure geometry resolver for the LINE-style floating date pill:
 * - Picks the date label of the top-most message intersecting the upper viewport.
 * - Suppresses the floating pill whenever ANY inline date divider sits inside the top
 *   collision zone (preventing physical overlap or clipped double-pills) OR whenever
 *   an inline divider with the exact same label is already visible in the viewport.
 */
export function computeFloatingDateState({
  containerTop,
  containerHeight,
  messages,
  dividers,
}: ComputeFloatingDateParams): ComputedFloatingDateState {
  if (messages.length === 0) {
    return { label: '', shouldSuppress: true };
  }

  let pickedLabel = '';
  const anchorY = containerTop + FLOATING_PILL_ANCHOR_OFFSET_PX;
  for (let i = 0; i < messages.length; i += 1) {
    const item = messages[i];
    if (item.bottom > anchorY) {
      pickedLabel = item.label;
      break;
    }
  }
  if (!pickedLabel) {
    pickedLabel = messages[messages.length - 1]?.label ?? '';
  }
  if (!pickedLabel) {
    return { label: '', shouldSuppress: true };
  }

  const viewportBottom = containerTop + Math.max(containerHeight, FLOATING_PILL_COLLISION_BAND_PX);
  const topClearanceEdge = containerTop - FLOATING_PILL_TOP_CLEARANCE_PX;
  const collisionBottomEdge = containerTop + FLOATING_PILL_COLLISION_BAND_PX;

  for (let i = 0; i < dividers.length; i += 1) {
    const divider = dividers[i];
    // Skip dividers that have completely scrolled above the top edge with clearance
    if (divider.bottom <= topClearanceEdge) continue;
    // Any inline divider inside the top pill collision zone would overlap or stack directly under the floating pill
    if (divider.top < collisionBottomEdge) {
      return { label: pickedLabel, shouldSuppress: true };
    }
    // Same-day inline divider already visible on screen makes a second floating pill redundant
    if (divider.label === pickedLabel && divider.top < viewportBottom) {
      return { label: pickedLabel, shouldSuppress: true };
    }
  }

  return { label: pickedLabel, shouldSuppress: false };
}

/**
 * Drives the LINE-style top-center floating date pill as the user scrolls a chat thread:
 * - Reads the top-most visible `[data-chat-date-label]` element inside `scrollContainerRef` inside `rAF`
 * - Suppresses the pill whenever an inline `[data-chat-date-divider="true"]` would overlap or duplicate it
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

    const containerRect = scroller.getBoundingClientRect();
    const messages: FloatingDateBox[] = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const rect = node.getBoundingClientRect();
      messages.push({
        label: node.dataset.chatDateLabel ?? '',
        top: rect.top,
        bottom: rect.bottom,
      });
    }

    const dividerNodes = scroller.querySelectorAll<HTMLElement>('[data-chat-date-divider="true"]');
    const dividers: FloatingDateBox[] = [];
    for (let i = 0; i < dividerNodes.length; i += 1) {
      const dividerNode = dividerNodes[i];
      const rect = dividerNode.getBoundingClientRect();
      dividers.push({
        label: (dividerNode.dataset.chatDateDividerLabel ?? dividerNode.textContent ?? '').trim(),
        top: rect.top,
        bottom: rect.bottom,
      });
    }

    const { label: pickedLabel, shouldSuppress } = computeFloatingDateState({
      containerTop: containerRect.top,
      containerHeight: containerRect.height,
      messages,
      dividers,
    });

    if (pickedLabel && pickedLabel !== labelRef.current) {
      labelRef.current = pickedLabel;
      setFloatingDateLabel(pickedLabel);
    }

    if (shouldSuppress || !pickedLabel) {
      clearHideTimer();
      if (visibleRef.current) {
        visibleRef.current = false;
        setFloatingDateVisible(false);
      }
      return;
    }

    if (showPill && pickedLabel) {
      if (!visibleRef.current) {
        visibleRef.current = true;
        setFloatingDateVisible(true);
      }
      scheduleAutoFade();
    }
  }, [clearHideTimer, scheduleAutoFade, scrollContainerRef]);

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
