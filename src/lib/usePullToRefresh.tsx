'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PULL_HOLD_PX,
  PULL_THRESHOLD_PX,
  SPRING_CURVE,
  computeRubberBandPull,
  prefersReducedMotion,
  shouldArmPullToRefresh,
} from '@/lib/gesturePhysics';

export const MIN_REFRESH_VISUAL_MS = 760;
const PULL_LOCK_DEADZONE_PX = 12;
const RING_RADIUS = 7.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RING_SPIN_DASHOFFSET = RING_CIRCUMFERENCE * 0.62;

export type PullPhase = 'idle' | 'pulling' | 'armed' | 'refreshing';

export interface UsePullToRefreshOptions {
  getScrollTop: () => number;
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
}

function hasScrolledChild(target: EventTarget | null, boundary: HTMLElement | null): boolean {
  if (typeof window === 'undefined' || !(target instanceof HTMLElement)) return false;
  let cur: HTMLElement | null = target;
  while (cur && cur !== boundary) {
    if (cur.scrollHeight > cur.clientHeight + 2 && cur.scrollTop > 0) {
      const oy = window.getComputedStyle(cur).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

export function usePullToRefresh({
  getScrollTop,
  onRefresh,
  disabled = false,
}: UsePullToRefreshOptions) {
  const [phase, setPhase] = useState<PullPhase>('idle');

  const containerElRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const nativeTouchCleanupRef = useRef<(() => void) | null>(null);
  const detachNativeTouchMoveRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  const pullPxRef = useRef(0);
  const phaseRef = useRef<PullPhase>('idle');
  const refreshingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const getScrollTopRef = useRef(getScrollTop);
  getScrollTopRef.current = getScrollTop;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    pullAnchorY: number;
    startTimeMs: number;
    lastY: number;
    lastTimeMs: number;
    peakVelocityY: number;
    lock: 'none' | 'pull' | 'ignore';
    armed: boolean;
    pointerId: number | null;
    target: EventTarget | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    pullAnchorY: 0,
    startTimeMs: 0,
    lastY: 0,
    lastTimeMs: 0,
    peakVelocityY: 0,
    lock: 'none',
    armed: false,
    pointerId: null,
    target: null,
  });

  const handledNativeEventsRef = useRef<WeakSet<Event>>(new WeakSet());
  const moveRef = useRef<(x: number, y: number, pointerId: number | null) => void>(() => {});
  const beginRef = useRef<(x: number, y: number, target: EventTarget | null, pointerId: number | null) => void>(() => {});
  const finishPullRef = useRef<(allowRefresh?: boolean) => Promise<void>>(async () => {});

  const setDiscretePhase = useCallback((next: PullPhase) => {
    if (phaseRef.current === next) return;
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const applyVisualPull = useCallback((px: number, animate: boolean) => {
    pullPxRef.current = px;
    const content = contentRef.current;
    const indicator = indicatorRef.current;
    const reduced = prefersReducedMotion();
    const transitionStr = animate && !reduced ? `transform 280ms ${SPRING_CURVE}` : 'none';

    if (content) {
      if (px === 0 && !animate) {
        content.style.willChange = '';
        content.style.transition = '';
        content.style.transform = '';
      } else {
        content.style.willChange = px > 0 || animate ? 'transform' : '';
        content.style.transition = transitionStr;
        content.style.transform = px === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, ${px}px, 0)`;
      }
    }

    if (indicator) {
      const progress = Math.min(1, px / PULL_THRESHOLD_PX);
      const isRefresh = refreshingRef.current;
      const visible = isRefresh || px > 4;
      const translateY = isRefresh ? 10 : Math.max(-28, Math.round(px * 0.54) - 22);
      const scale = isRefresh ? 1 : 0.72 + progress * 0.3;

      indicator.style.transition =
        animate && !reduced
          ? `transform 260ms ${SPRING_CURVE}, opacity 160ms ease`
          : 'opacity 90ms ease';
      indicator.style.transform = `translate3d(0, ${translateY}px, 0) scale(${scale.toFixed(3)})`;
      indicator.style.opacity = visible ? String(Math.min(1, isRefresh ? 1 : progress * 1.2)) : '0';

      const arc = indicator.querySelector('[data-ptr-arc]') as SVGCircleElement | null;
      if (arc) {
        if (isRefresh || px === 0) {
          // Clear drag-time inline dashoffset/rotation so React's crisp spinning crescent arc renders cleanly
          arc.style.strokeDashoffset = '';
          arc.style.transform = '';
        } else {
          const dashOffset = RING_CIRCUMFERENCE * (1 - Math.max(0.08, progress * 0.88));
          arc.style.strokeDashoffset = String(dashOffset);
          arc.style.transform = `rotate(${Math.round(progress * 210)}deg)`;
        }
      }

      if (indicator.dataset.ptrInline === 'true') {
        indicator.style.height = `${isRefresh ? PULL_HOLD_PX : px}px`;
        indicator.style.transition =
          animate && !reduced
            ? `height 260ms ${SPRING_CURVE}, opacity 160ms ease`
            : 'none';
      }
    }

    if (animate && px === 0) {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        if (contentRef.current && pullPxRef.current === 0) {
          contentRef.current.style.willChange = '';
          contentRef.current.style.transition = '';
          contentRef.current.style.transform = '';
        }
        settleTimerRef.current = null;
      }, 290);
    }
  }, []);

  const scheduleVisualPull = useCallback(
    (px: number, animate = false) => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (animate) {
        applyVisualPull(px, true);
        return;
      }
      pullPxRef.current = px;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        applyVisualPull(pullPxRef.current, false);
      });
    },
    [applyVisualPull]
  );

  useEffect(() => {
    return () => {
      nativeTouchCleanupRef.current?.();
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  const containerRef = useCallback((node: HTMLElement | null) => {
    nativeTouchCleanupRef.current?.();
    nativeTouchCleanupRef.current = null;
    detachNativeTouchMoveRef.current = null;
    containerElRef.current = node;
    if (!node) return;
    const onNativeTouchStart = (e: TouchEvent) => {
      node.removeEventListener('touchmove', onNativeTouchMove);
      handledNativeEventsRef.current.add(e);
      if (e.touches.length !== 1) {
        void finishPullRef.current(false);
        return;
      }
      beginRef.current(e.touches[0].clientX, e.touches[0].clientY, e.target, null);
      // Scrolling away from the top never installs a blocking move listener.
      if (dragRef.current.active) node.addEventListener('touchmove', onNativeTouchMove, { passive: false });
    };
    const onNativeTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        node.removeEventListener('touchmove', onNativeTouchMove);
        void finishPullRef.current(false);
        return;
      }
      if (dragRef.current.active) {
        handledNativeEventsRef.current.add(e);
        moveRef.current(e.touches[0].clientX, e.touches[0].clientY, null);
      }
      if (dragRef.current.active && dragRef.current.lock === 'pull' && e.cancelable) {
        e.preventDefault();
      }
      if (!dragRef.current.active) node.removeEventListener('touchmove', onNativeTouchMove);
    };
    const onNativeTouchEnd = (e: TouchEvent) => {
      node.removeEventListener('touchmove', onNativeTouchMove);
      if (!dragRef.current.active) return;
      handledNativeEventsRef.current.add(e);
      if (e.changedTouches.length > 0) {
        moveRef.current(e.changedTouches[0].clientX, e.changedTouches[0].clientY, null);
      }
      void finishPullRef.current(true);
    };
    const onNativeTouchCancel = () => {
      node.removeEventListener('touchmove', onNativeTouchMove);
      void finishPullRef.current(false);
    };
    detachNativeTouchMoveRef.current = () => {
      node.removeEventListener('touchmove', onNativeTouchMove);
    };
    node.addEventListener('touchstart', onNativeTouchStart, { passive: true });
    node.addEventListener('touchend', onNativeTouchEnd, { passive: true });
    node.addEventListener('touchcancel', onNativeTouchCancel, { passive: true });
    // Inline consumer refs can detach/reattach when the discrete phase changes.
    if (dragRef.current.active) node.addEventListener('touchmove', onNativeTouchMove, { passive: false });
    nativeTouchCleanupRef.current = () => {
      node.removeEventListener('touchstart', onNativeTouchStart);
      node.removeEventListener('touchmove', onNativeTouchMove);
      node.removeEventListener('touchend', onNativeTouchEnd);
      node.removeEventListener('touchcancel', onNativeTouchCancel);
      detachNativeTouchMoveRef.current = null;
    };
  }, []);

  const cancelPull = useCallback(() => {
    detachNativeTouchMoveRef.current?.();
    const st = dragRef.current;
    if (!st.active && pullPxRef.current === 0) return;
    st.active = false;
    st.lock = 'none';
    st.armed = false;
    st.pointerId = null;
    st.target = null;
    if (!refreshingRef.current) {
      setDiscretePhase('idle');
      scheduleVisualPull(0, true);
    }
  }, [scheduleVisualPull, setDiscretePhase]);

  const finishPull = useCallback(
    async (allowRefresh = true) => {
      detachNativeTouchMoveRef.current?.();
      const st = dragRef.current;
      if (!st.active) return;
      const shouldRefresh =
        allowRefresh && st.lock === 'pull' && st.armed && !refreshingRef.current && !disabledRef.current;

      st.active = false;
      st.lock = 'none';
      st.armed = false;
      st.pointerId = null;
      st.target = null;

      if (shouldRefresh) {
        refreshingRef.current = true;
        setDiscretePhase('refreshing');
        scheduleVisualPull(PULL_HOLD_PX, true);
        const started = Date.now();
        let timeoutId: number | null = null;
        try {
          await Promise.race([
            Promise.resolve(onRefreshRef.current()),
            new Promise<void>((resolve) => {
              timeoutId = window.setTimeout(resolve, 12000);
            }),
          ]);
        } finally {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
          const remain = MIN_REFRESH_VISUAL_MS - (Date.now() - started);
          if (remain > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, remain));
          }
          refreshingRef.current = false;
          setDiscretePhase('idle');
          scheduleVisualPull(0, true);
        }
      } else {
        setDiscretePhase('idle');
        if (pullPxRef.current > 0) {
          scheduleVisualPull(0, true);
        }
      }
    },
    [scheduleVisualPull, setDiscretePhase]
  );

  const begin = useCallback(
    (x: number, y: number, target: EventTarget | null, pointerId: number | null) => {
      dragRef.current.active = false;
      if (disabledRef.current || refreshingRef.current) return;
      const el = target as HTMLElement | null;
      if (el?.closest('input, textarea, select, nav, .leaflet-container, .gm-style, [data-no-pull-refresh="true"], [data-community-control]')) {
        return;
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      const nowMs = Date.now();
      const atTopNow = getScrollTopRef.current() <= 0 && !hasScrolledChild(target, containerElRef.current);
      dragRef.current = {
        // A gesture that starts in content belongs to native scrolling until release.
        active: atTopNow,
        startX: x,
        startY: y,
        pullAnchorY: y,
        startTimeMs: nowMs,
        lastY: y,
        lastTimeMs: nowMs,
        peakVelocityY: 0,
        lock: 'none',
        armed: false,
        pointerId,
        target,
      };
    },
    []
  );

  const move = useCallback(
    (x: number, y: number, pointerId: number | null) => {
      const st = dragRef.current;
      if (!st.active || st.lock === 'ignore' || (pointerId !== null && st.pointerId !== pointerId)) return;

      const nowMs = Date.now();
      const dt = Math.max(8, nowMs - st.lastTimeMs);
      const instVy = (y - st.lastY) / dt;
      if (instVy > st.peakVelocityY) {
        st.peakVelocityY = instVy;
      }
      st.lastY = y;
      st.lastTimeMs = nowMs;

      const atTopNow = getScrollTopRef.current() <= 0 && !hasScrolledChild(st.target, containerElRef.current);

      const dx = x - st.startX;
      const dy = y - st.startY;

      if (st.lock === 'none') {
        if (dy < -2) {
          st.lock = 'ignore';
          st.active = false;
          return;
        }
        if (Math.hypot(dx, dy) < PULL_LOCK_DEADZONE_PX) return;
        if (dy > 0 && dy > Math.abs(dx) * 1.5 && atTopNow) {
          st.lock = 'pull';
          // Preserve travel beyond the direction-lock deadzone for fast swipes.
          st.pullAnchorY = st.startY + PULL_LOCK_DEADZONE_PX;
          setDiscretePhase('pulling');
          // Continue through in the same frame so 1-frame fast swipes can arm immediately.
        } else {
          st.lock = 'ignore';
          st.active = false;
          st.armed = false;
          setDiscretePhase('idle');
          if (pullPxRef.current > 0) scheduleVisualPull(0, true);
          return;
        }
      }

      if (!atTopNow) {
        st.lock = 'ignore';
        st.active = false;
        st.armed = false;
        setDiscretePhase('idle');
        if (pullPxRef.current > 0) scheduleVisualPull(0, true);
        return;
      }

      const effectiveDy = Math.max(0, y - st.pullAnchorY);
      if (dy <= 0) {
        st.lock = 'ignore';
        st.active = false;
        st.armed = false;
        setDiscretePhase('idle');
        scheduleVisualPull(0, true);
        return;
      }
      const damped = computeRubberBandPull(effectiveDy);
      const nextArmed = shouldArmPullToRefresh({
        effectiveDy,
        dampedPx: damped,
        elapsedMs: nowMs - st.startTimeMs,
        peakVelocityY: st.peakVelocityY,
        currentlyArmed: st.armed,
      });
      if (nextArmed && !st.armed) {
        st.armed = true;
        setDiscretePhase('armed');
      } else if (!nextArmed && st.armed) {
        st.armed = false;
        setDiscretePhase('pulling');
      }
      scheduleVisualPull(nextArmed ? Math.max(damped, PULL_THRESHOLD_PX) : damped, false);
    },
    [scheduleVisualPull, setDiscretePhase]
  );

  moveRef.current = move;
  beginRef.current = begin;
  finishPullRef.current = finishPull;

  const refreshing = phase === 'refreshing';
  const armed = phase === 'armed';

  return {
    containerRef,
    contentRef,
    indicatorRef,
    pullPx: refreshing ? PULL_HOLD_PX : armed ? PULL_THRESHOLD_PX : phase === 'pulling' ? 24 : 0,
    refreshing,
    dragging: phase === 'pulling' || phase === 'armed',
    armed,
    cancelPull,
    contentStyle: undefined as React.CSSProperties | undefined,
    contentClassName: '',
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        if (handledNativeEventsRef.current.has(e.nativeEvent)) return;
        if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, e.target, null);
        else if (e.touches.length > 1) cancelPull();
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (handledNativeEventsRef.current.has(e.nativeEvent)) return;
        if (e.touches.length === 1) move(e.touches[0].clientX, e.touches[0].clientY, null);
      },
      onTouchEnd: (e?: React.TouchEvent) => {
        if (e?.nativeEvent && handledNativeEventsRef.current.has(e.nativeEvent)) return;
        if (e?.changedTouches?.length) {
          move(e.changedTouches[0].clientX, e.changedTouches[0].clientY, null);
        }
        void finishPull(true);
      },
      onTouchCancel: () => {
        void finishPull(false);
      },
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        begin(e.clientX, e.clientY, e.target, e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return;
        move(e.clientX, e.clientY, e.pointerId);
      },
      onPointerUp: (e?: React.PointerEvent) => {
        if (e?.pointerType === 'touch') return;
        if (e) {
          move(e.clientX, e.clientY, e.pointerId);
        }
        void finishPull(true);
      },
      onPointerCancel: (e?: React.PointerEvent) => {
        if (e?.pointerType === 'touch') return;
        void finishPull(false);
      },
      onPointerLeave: (e?: React.PointerEvent) => {
        if (e?.pointerType === 'touch') return;
        void finishPull(false);
      },
    },
  };
}

export function PullToRefreshIndicator({
  indicatorRef,
  pullPx,
  refreshing,
  armed,
  inline = false,
  safeTop = false,
}: {
  indicatorRef?: React.RefObject<HTMLDivElement | null>;
  pullPx: number;
  refreshing: boolean;
  armed: boolean;
  inline?: boolean;
  safeTop?: boolean;
}) {
  const active = refreshing || pullPx > 4;

  if (inline) {
    return (
      <div
        ref={indicatorRef}
        data-ptr-inline="true"
        aria-live="polite"
        style={{
          height: refreshing ? `${PULL_HOLD_PX}px` : `${pullPx > 4 ? pullPx : 0}px`,
          opacity: active ? 1 : 0,
        }}
        className="w-full flex items-center justify-center overflow-hidden text-[10.5px] font-semibold text-[var(--kn-text-muted)] select-none pointer-events-none"
      >
        <div className="inline-flex items-center gap-2">
          <svg
            className={`w-4 h-4 text-ink-primary ${refreshing ? 'ptr-spinner-svg animate-spin' : ''}`}
            viewBox="0 0 20 20"
            fill="none"
          >
            <circle cx="10" cy="10" r={RING_RADIUS} stroke="#E5E8EB" strokeWidth="2.1" />
            <circle
              data-ptr-arc
              cx="10"
              cy="10"
              r={RING_RADIUS}
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={refreshing ? RING_SPIN_DASHOFFSET : RING_CIRCUMFERENCE * 0.85}
              style={{ transformOrigin: 'center' }}
            />
          </svg>
          <span>{refreshing ? '更新中...' : armed ? '離して更新' : '引いて更新'}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={indicatorRef}
      aria-live="polite"
      aria-hidden={!active}
      style={{
        transform: refreshing ? 'translate3d(0, 10px, 0) scale(1)' : 'translate3d(0, -28px, 0) scale(0.72)',
        opacity: refreshing ? 1 : 0,
      }}
      className={`pointer-events-none absolute ${safeTop ? 'top-[var(--sat)]' : 'top-0'} inset-x-0 z-30 flex items-center justify-center select-none will-change-transform`}
    >
      <div className="px-3 py-1.5 rounded-full bg-[#FFFFFF] border border-line-subtle shadow-sm inline-flex items-center gap-2 text-[11px] font-semibold text-ink-secondary">
        <svg
          className={`w-4 h-4 text-ink-primary ${refreshing ? 'ptr-spinner-svg animate-spin' : ''}`}
          viewBox="0 0 20 20"
          fill="none"
        >
          <circle cx="10" cy="10" r={RING_RADIUS} stroke="#E5E8EB" strokeWidth="2.2" />
          <circle
            data-ptr-arc
            cx="10"
            cy="10"
            r={RING_RADIUS}
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={refreshing ? RING_SPIN_DASHOFFSET : RING_CIRCUMFERENCE * 0.85}
            style={{ transformOrigin: 'center' }}
          />
        </svg>
        <span className="text-ink-primary">
          {refreshing ? '更新中...' : armed ? '離して更新' : '引いて更新'}
        </span>
      </div>
    </div>
  );
}
