'use client';

import { useRef } from 'react';

interface SwipeToCloseOptions {
  onClose: () => void;
  threshold?: number;
  allowHorizontalEdge?: boolean;
}

/**
 * Reusable downward-swipe-to-close handler for post details, modals, and bottom sheets.
 * Works with both touch (mobile) and mouse/pointer drag (desktop preview),
 * and triggers when pulling down from the top header or anywhere in the body while scrollTop <= 2.
 */
export function useSwipeToClose({
  onClose,
  threshold = 80,
  allowHorizontalEdge = false,
}: SwipeToCloseOptions) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    mode: 'pulldown' | 'edgeswipe' | null;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    startTime: number;
  }>({
    active: false,
    mode: null,
    locked: false,
    sx: 0,
    sy: 0,
    dx: 0,
    dy: 0,
    startTime: 0,
  });

  const startDrag = (x: number, y: number, fromHandle: boolean) => {
    const el = sheetRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = x - rect.left;
    const atTop = (scrollRef.current?.scrollTop ?? 0) <= 2;

    if (fromHandle) {
      dragRef.current = {
        active: true,
        mode: 'pulldown',
        locked: true,
        sx: x,
        sy: y,
        dx: 0,
        dy: 0,
        startTime: Date.now(),
      };
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.willChange = 'transform';
    } else if (atTop || (allowHorizontalEdge && relX >= 0 && relX < 36)) {
      dragRef.current = {
        active: true,
        mode: atTop ? 'pulldown' : 'edgeswipe',
        locked: false,
        sx: x,
        sy: y,
        dx: 0,
        dy: 0,
        startTime: Date.now(),
      };
    } else {
      dragRef.current.active = false;
      dragRef.current.mode = null;
      dragRef.current.locked = false;
    }
  };

  const moveDrag = (x: number, y: number) => {
    const el = sheetRef.current;
    const d = dragRef.current;
    if (!el || !d.active || !d.mode) return;

    const rawDx = x - d.sx;
    const rawDy = y - d.sy;

    if (!d.locked) {
      if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return;
      const atTop = (scrollRef.current?.scrollTop ?? 0) <= 2;
      if (atTop && rawDy > 0 && rawDy > Math.abs(rawDx) * 1.15) {
        d.mode = 'pulldown';
        d.locked = true;
        el.style.animation = 'none';
        el.style.transition = 'none';
        el.style.willChange = 'transform';
      } else if (allowHorizontalEdge && rawDx > 0 && rawDx > Math.abs(rawDy) * 1.25 && d.sx - el.getBoundingClientRect().left < 40) {
        d.mode = 'edgeswipe';
        d.locked = true;
        el.style.animation = 'none';
        el.style.transition = 'none';
        el.style.willChange = 'transform';
      } else {
        d.active = false;
        d.mode = null;
        return;
      }
    }

    if (d.mode === 'pulldown') {
      d.dy = Math.max(0, rawDy);
      el.style.transform = `translate3d(0, ${d.dy}px, 0)`;
    } else {
      d.dx = Math.max(0, rawDx);
      el.style.transform = `translate3d(${d.dx}px, 0, 0)`;
    }
  };

  const endDrag = () => {
    const el = sheetRef.current;
    const d = dragRef.current;
    if (!el || !d.active) return;

    const mode = d.mode;
    const wasLocked = d.locked;
    const elapsed = Math.max(1, Date.now() - d.startTime);
    const dy = d.dy;
    const dx = d.dx;
    const velocityY = dy / elapsed;
    const velocityX = dx / elapsed;

    d.active = false;
    d.mode = null;
    d.locked = false;

    const shouldClose =
      wasLocked &&
      ((mode === 'pulldown' && (dy > threshold || (dy > 42 && velocityY > 0.42))) ||
        (mode === 'edgeswipe' && (dx > threshold || (dx > 42 && velocityX > 0.42))));

    if (shouldClose) {
      el.style.transition = 'transform 240ms cubic-bezier(0.4, 0, 0.2, 1)';
      el.style.transform = mode === 'pulldown' ? 'translate3d(0, 100%, 0)' : 'translate3d(100%, 0, 0)';
      setTimeout(() => {
        el.style.willChange = '';
        onClose();
      }, 220);
    } else if (wasLocked) {
      el.style.transition = 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';
      setTimeout(() => {
        el.style.willChange = '';
      }, 370);
    }
  };

  const sheetHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length === 1 && !dragRef.current.active) {
        startDrag(e.touches[0].clientX, e.touches[0].clientY, false);
      }
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (e.touches.length === 1) {
        moveDrag(e.touches[0].clientX, e.touches[0].clientY);
      }
    },
    onTouchEnd: endDrag,
    onTouchCancel: endDrag,
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest('button, input, textarea, select, a, [data-no-sheet-drag]')) return;
      if (!dragRef.current.active) {
        startDrag(e.clientX, e.clientY, false);
      }
    },
    onMouseMove: (e: React.MouseEvent) => {
      if (dragRef.current.active) {
        moveDrag(e.clientX, e.clientY);
      }
    },
    onMouseUp: endDrag,
    onMouseLeave: endDrag,
  };

  const handleHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length === 1) {
        e.stopPropagation();
        startDrag(e.touches[0].clientX, e.touches[0].clientY, true);
      }
    },
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest('button, input, textarea, select, a')) return;
      e.stopPropagation();
      startDrag(e.clientX, e.clientY, true);
    },
  };

  return { sheetRef, scrollRef, sheetHandlers, handleHandlers };
}
