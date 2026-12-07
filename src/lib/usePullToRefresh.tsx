'use client';

import React, { useCallback, useRef, useState } from 'react';

const PULL_THRESHOLD_PX = 54;
const PULL_MAX_PX = 84;
const PULL_HOLD_PX = 44;
const MIN_REFRESH_VISUAL_MS = 320;

export interface UsePullToRefreshOptions {
  getScrollTop: () => number;
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
}

export function usePullToRefresh({
  getScrollTop,
  onRefresh,
  disabled = false,
}: UsePullToRefreshOptions) {
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lock: 'none' | 'pull' | 'ignore';
    armed: boolean;
    pointerId: number | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    lock: 'none',
    armed: false,
    pointerId: null,
  });

  const refreshingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const getScrollTopRef = useRef(getScrollTop);
  getScrollTopRef.current = getScrollTop;

  const finishPull = useCallback(async () => {
    const st = dragRef.current;
    if (!st.active) return;
    const shouldRefresh = st.lock === 'pull' && st.armed && !refreshingRef.current && !disabled;
    st.active = false;
    st.lock = 'none';
    st.armed = false;
    st.pointerId = null;
    setDragging(false);

    if (shouldRefresh) {
      refreshingRef.current = true;
      setRefreshing(true);
      setPullPx(PULL_HOLD_PX);
      const started = Date.now();
      try {
        await onRefreshRef.current();
      } finally {
        const remain = MIN_REFRESH_VISUAL_MS - (Date.now() - started);
        if (remain > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remain));
        }
        refreshingRef.current = false;
        setRefreshing(false);
        setPullPx(0);
      }
    } else {
      setPullPx(0);
    }
  }, [disabled]);

  const begin = useCallback(
    (x: number, y: number, target: EventTarget | null, pointerId: number | null) => {
      if (disabled || refreshingRef.current || getScrollTopRef.current() > 2) return;
      const el = target as HTMLElement | null;
      if (el?.closest('input, textarea, select, .leaflet-container, [data-no-pull-refresh="true"]')) return;
      dragRef.current = { active: true, startX: x, startY: y, lock: 'none', armed: false, pointerId };
    },
    [disabled]
  );

  const move = useCallback((x: number, y: number, pointerId: number | null) => {
    const st = dragRef.current;
    if (!st.active || st.lock === 'ignore' || (pointerId !== null && st.pointerId !== pointerId)) return;
    const dx = x - st.startX;
    const dy = y - st.startY;
    if (st.lock === 'none') {
      // Wait for a deliberate drag vector before committing or cancelling pull-to-refresh
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy > 0 && dy >= Math.abs(dx) * 1.05 && getScrollTopRef.current() <= 2) {
        st.lock = 'pull';
      } else {
        st.lock = 'ignore';
        st.active = false;
        st.armed = false;
        setDragging(false);
        setPullPx(0);
        return;
      }
    }
    if (getScrollTopRef.current() > 2) {
      st.armed = false;
      setDragging(false);
      setPullPx(0);
      return;
    }
    setDragging(true);
    const effectiveDy = Math.max(0, dy);
    const damped = Math.min(PULL_MAX_PX, Math.round(effectiveDy * 0.5));
    if (damped >= PULL_THRESHOLD_PX && !st.armed) {
      st.armed = true;
    } else if (damped < PULL_THRESHOLD_PX) {
      st.armed = false;
    }
    setPullPx(damped);
  }, []);

  return {
    pullPx,
    refreshing,
    dragging,
    armed: pullPx >= PULL_THRESHOLD_PX,
    contentStyle: (pullPx > 0 || refreshing
      ? {
          transform: `translate3d(0, ${pullPx}px, 0)`,
          willChange: 'transform',
        }
      : undefined) as React.CSSProperties | undefined,
    contentClassName: dragging
      ? ''
      : 'transition-transform duration-200 ease-out motion-reduce:transition-none',
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, e.target, null);
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (e.touches.length === 1) move(e.touches[0].clientX, e.touches[0].clientY, null);
      },
      onTouchEnd: () => {
        void finishPull();
      },
      onTouchCancel: () => {
        void finishPull();
      },
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        begin(e.clientX, e.clientY, e.target, e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return;
        move(e.clientX, e.clientY, e.pointerId);
      },
      onPointerUp: () => {
        void finishPull();
      },
      onPointerCancel: () => {
        void finishPull();
      },
      onPointerLeave: () => {
        void finishPull();
      },
    },
  };
}

export function PullToRefreshIndicator({
  pullPx,
  refreshing,
  armed,
  inline = false,
}: {
  pullPx: number;
  refreshing: boolean;
  armed: boolean;
  inline?: boolean;
}) {
  if (inline) {
    if (!refreshing && pullPx <= 6) return null;
    const height = refreshing ? PULL_HOLD_PX : pullPx;
    const progress = Math.min(1, pullPx / PULL_THRESHOLD_PX);
    return (
      <div
        aria-live="polite"
        style={{
          height: `${height}px`,
          transition: refreshing || pullPx === 0 ? 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        }}
        className="w-full flex items-center justify-center overflow-hidden text-[10.5px] font-semibold text-[#71717A] select-none"
      >
        <div className="inline-flex items-center gap-2">
          <span
            className={`w-4 h-4 rounded-full border-2 border-[#D4D4D8] border-t-[#111111] ${
              refreshing ? 'animate-spin' : ''
            }`}
            style={refreshing ? undefined : { transform: `rotate(${Math.round(progress * 270)}deg)` }}
          />
          <span>{refreshing ? '更新中...' : armed ? '離して更新' : '引いて更新'}</span>
        </div>
      </div>
    );
  }

  const visible = refreshing || pullPx > 6;
  const progress = Math.min(1, pullPx / PULL_THRESHOLD_PX);
  const translateY = refreshing ? 10 : Math.max(-28, Math.round(pullPx * 0.55) - 22);

  return (
    <div
      aria-live="polite"
      aria-hidden={!visible}
      style={{
        transform: `translate3d(0, ${translateY}px, 0)`,
        opacity: visible ? Math.min(1, refreshing ? 1 : progress * 1.15) : 0,
      }}
      className="pointer-events-none absolute top-0 inset-x-0 z-20 flex items-center justify-center transition-opacity duration-150 select-none will-change-transform"
    >
      <div className="px-3 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] shadow-sm inline-flex items-center gap-2 text-[11px] font-semibold text-[#52525B]">
        <span
          className={`w-3.5 h-3.5 rounded-full border-2 border-[#E4E4E7] border-t-[#111111] ${
            refreshing ? 'animate-spin' : ''
          }`}
          style={refreshing ? undefined : { transform: `rotate(${Math.round(progress * 270)}deg)` }}
        />
        <span className="text-[#52525B]">
          {refreshing ? '更新中...' : armed ? '離して更新' : '引いて更新'}
        </span>
      </div>
    </div>
  );
}
