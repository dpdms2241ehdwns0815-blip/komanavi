'use client';

import { useRef, type HTMLAttributes, type SyntheticEvent } from 'react';

interface SwipeOptions {
  left?: () => void;
  right?: () => void;
  onLock?: () => void;
  onDragOffset?: (dx: number | null) => boolean | void;
  disabled?: boolean;
}

interface Drag {
  id: number | null;
  x: number;
  y: number;
  start: number;
  locked: boolean;
  canLeft: boolean;
  canRight: boolean;
  panel: HTMLDivElement | null;
}

// Touch events coexist with native vertical scroll. Pointer events cover mouse and pen only.
export function useCommunitySwipe({ left, right, onLock, onDragOffset, disabled }: SwipeOptions): HTMLAttributes<HTMLDivElement> {
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const suppressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearSuppressTimer() {
    if (suppressTimer.current !== null && typeof clearTimeout === 'function') {
      clearTimeout(suppressTimer.current);
      suppressTimer.current = null;
    }
  }

  function scheduleSuppressReset() {
    clearSuppressTimer();
    if (suppressClick.current && typeof setTimeout === 'function') {
      suppressTimer.current = setTimeout(() => {
        suppressClick.current = false;
        suppressTimer.current = null;
      }, 120);
    }
  }

  function reset(committed = false) {
    const panel = drag.current?.panel;
    if (panel) {
      panel.style.transition = committed ? '' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.transform = '';
    }
    onDragOffset?.(null);
    drag.current = null;
  }

  function start(e: SyntheticEvent<HTMLDivElement>, x: number, y: number, id: number | null) {
    reset();
    clearSuppressTimer();
    suppressClick.current = false;
    if (disabled || (typeof window !== 'undefined' && window.innerWidth >= 768) || !(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return;
    const nested = e.target.closest('input, textarea, select, video, [contenteditable="true"], .touch-manipulation, .overflow-x-auto, [data-no-chapter-swipe]:not([data-community-control])');
    let canLeft = Boolean(left);
    let canRight = Boolean(right);
    if (nested && nested !== e.currentTarget && e.currentTarget.contains(nested)) {
      // A chip strip owns the gesture until the user starts a new swipe at its edge.
      if (!nested.matches('.touch-manipulation, .overflow-x-auto')) return;
      canLeft &&= nested.scrollLeft + nested.clientWidth >= nested.scrollWidth - 1;
      canRight &&= nested.scrollLeft <= 1;
    }
    drag.current = { id, x, y, start: Date.now(), locked: false, canLeft, canRight, panel: null };
  }

  function move(e: SyntheticEvent<HTMLDivElement>, x: number, y: number, id: number | null) {
    const st = drag.current;
    if (!st || st.id !== id) return;
    if (disabled) return reset();
    const dx = x - st.x;
    const dy = y - st.y;
    if (!st.locked) {
      if (Math.hypot(dx, dy) < 12) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.2 || !(dx < 0 ? st.canLeft : st.canRight)) return reset();
      st.locked = true;
      if (id !== null) e.currentTarget.setPointerCapture?.(id);
      if (typeof window !== 'undefined') window.getSelection?.()?.removeAllRanges();
      suppressClick.current = true;
      onLock?.();
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        st.panel = e.currentTarget.querySelector<HTMLDivElement>('[data-community-panel]');
        if (st.panel) st.panel.style.transition = 'none';
      }
    }
    e.stopPropagation();
    const offset = Math.sign(dx) * 72 * Math.tanh(Math.max(0, Math.abs(dx) - 8) / 112);
    const handled = onDragOffset?.(offset) === true;
    if (st.panel && !handled) {
      st.panel.style.transform = `translate3d(${offset}px, 0, 0)`;
    } else if (st.panel && handled) {
      st.panel.style.transform = '';
    }
  }

  function end(e: SyntheticEvent<HTMLDivElement>, x: number, y: number, id: number | null) {
    const st = drag.current;
    if (!st || st.id !== id) return;
    if (disabled) return reset();
    if (!st.locked) {
      if (Math.abs(x - st.x) < 24 || Math.abs(x - st.x) <= Math.abs(y - st.y) * 1.2) return reset();
      suppressClick.current = true;
    }
    e.stopPropagation();
    const distance = Math.abs(x - st.x);
    if (distance <= Math.abs(y - st.y) * 1.2) {
      reset();
      scheduleSuppressReset();
      return;
    }
    const speed = distance / Math.max(1, Date.now() - st.start);
    const next = x < st.x ? st.canLeft && left : st.canRight && right;
    if (!next || (distance < 42 && (distance < 24 || speed < 0.28))) {
      reset();
      scheduleSuppressReset();
      return;
    }
    reset(true);
    scheduleSuppressReset();
    next();
  }

  return {
    onTouchStartCapture(e) {
      if (e.touches.length !== 1) return reset();
      start(e, e.touches[0].clientX, e.touches[0].clientY, null);
    },
    onTouchMoveCapture(e) {
      if (e.touches.length !== 1) return reset();
      move(e, e.touches[0].clientX, e.touches[0].clientY, null);
    },
    onTouchEnd(e) {
      if (e.touches.length || !e.changedTouches.length) {
        reset();
        scheduleSuppressReset();
        return;
      }
      end(e, e.changedTouches[0].clientX, e.changedTouches[0].clientY, null);
    },
    onTouchCancel: () => {
      clearSuppressTimer();
      suppressClick.current = false;
      reset();
    },
    onPointerDown(e) {
      if (e.pointerType !== 'touch' && e.button === 0) start(e, e.clientX, e.clientY, e.pointerId);
    },
    onPointerMove(e) {
      if (e.pointerType !== 'touch') move(e, e.clientX, e.clientY, e.pointerId);
    },
    onPointerUp(e) {
      if (e.pointerType !== 'touch') end(e, e.clientX, e.clientY, e.pointerId);
    },
    onPointerCancel(e) {
      if (drag.current?.id === e.pointerId) {
        clearSuppressTimer();
        suppressClick.current = false;
        reset();
      }
    },
    onLostPointerCapture(e) {
      if (drag.current?.id === e.pointerId) {
        clearSuppressTimer();
        suppressClick.current = false;
        reset();
      }
    },
    onPointerLeave(e) {
      if (drag.current?.id === e.pointerId && !drag.current.locked) reset();
    },
    onDragStartCapture(e) {
      if (drag.current) e.preventDefault();
    },
    onClickCapture(e) {
      if (suppressClick.current && e.detail > 0 && e.target instanceof Element && e.currentTarget.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        clearSuppressTimer();
        suppressClick.current = false;
      }
    },
  };
}

export function categorySwipeOptions<T extends string>(
  items: readonly T[], value: T, select: (item: T) => void, edges: SwipeOptions = {}
): SwipeOptions {
  const index = items.indexOf(value);
  // Saved posts are a separate filter, not a boundary of the normal topic list.
  if (index < 0 && items.length) {
    const backToFirst = () => select(items[0]);
    return { ...edges, left: backToFirst, right: backToFirst };
  }
  return {
    ...edges,
    left: index < items.length - 1 ? () => select(items[index + 1]) : edges.left,
    right: index > 0 ? () => select(items[index - 1]) : edges.right,
  };
}

export function useCategorySwipe<T extends string>(
  items: readonly T[], value: T, select: (item: T) => void, edges?: SwipeOptions
) {
  return useCommunitySwipe(categorySwipeOptions(items, value, select, edges));
}
