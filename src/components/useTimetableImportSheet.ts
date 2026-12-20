'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { attachEdgeDragTouchGuard } from '@/lib/edgeDragTouchGuard';
import { hapticLight } from '@/lib/haptics';
import { EASE_GRACEFUL_IN, EASE_GRACEFUL_OUT, MOTION_DURATIONS_MS } from '@/lib/motionTokens';

type SheetState = 'default' | 'fullscreen';

const SHEET_EXPAND_UP_THRESHOLD_PX = 48;
const SHEET_COLLAPSE_DOWN_THRESHOLD_PX = 56;
const SHEET_CLOSE_DOWN_THRESHOLD_PX = 90;
const SHEET_FLICK_VELOCITY_PX_MS = 0.42;
const SHEET_SNAP_TRANSITION = `transform ${MOTION_DURATIONS_MS.popup}ms ${EASE_GRACEFUL_OUT}`;
const SHEET_CLOSE_TRANSITION = `transform ${MOTION_DURATIONS_MS.exit}ms ${EASE_GRACEFUL_IN}`;

function getCurrentTranslateY(el: HTMLElement): number {
  if (typeof window === 'undefined') return 0;
  const transformValue = window.getComputedStyle(el).transform;
  if (!transformValue || transformValue === 'none') return 0;
  if (typeof DOMMatrixReadOnly !== 'undefined') {
    return new DOMMatrixReadOnly(transformValue).m42;
  }
  return 0;
}

export function useTimetableImportSheet(onClose: () => void) {
  const [sheetState, setSheetState] = useState<SheetState>('default');
  const [hasSheetInteracted, setHasSheetInteracted] = useState(false);
  const sheetStateRef = useRef<SheetState>('default');
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const headerDragZoneRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const prevSheetHeightRef = useRef<number | null>(null);
  const pendingFlipOffsetRef = useRef<number | null>(null);
  const isClosingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const lastPointerToggleAtRef = useRef(0);

  const dragRef = useRef<{
    active: boolean;
    source: 'header' | 'body' | null;
    locked: boolean;
    hasMoved: boolean;
    startedOnGrabber: boolean;
    pointerId: number | null;
    sx: number;
    sy: number;
    baseY: number;
    dy: number;
    fingerDy: number;
    startTime: number;
    maxUpPx: number;
  }>({
    active: false,
    source: null,
    locked: false,
    hasMoved: false,
    startedOnGrabber: false,
    pointerId: null,
    sx: 0,
    sy: 0,
    baseY: 0,
    dy: 0,
    fingerDy: 0,
    startTime: 0,
    maxUpPx: 140,
  });

  const clearPendingAnimations = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPendingAnimations();
    };
  }, [clearPendingAnimations]);

  const snapBackToRest = useCallback(() => {
    const el = sheetRef.current;
    if (!el) return;
    clearPendingAnimations();
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.style.animation = 'none';
    el.style.transition = reduced ? 'transform 1ms linear' : SHEET_SNAP_TRANSITION;
    el.style.transform = 'translate3d(0, 0px, 0)';
    snapTimerRef.current = window.setTimeout(() => {
      el.style.willChange = '';
      snapTimerRef.current = null;
    }, reduced ? 20 : 350);
  }, [clearPendingAnimations]);

  const animateClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    const el = sheetRef.current;
    if (!el) {
      isClosingRef.current = false;
      onClose();
      return;
    }
    clearPendingAnimations();
    setHasSheetInteracted(true);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const closeDistance = Math.max(
      el.getBoundingClientRect().height,
      typeof window !== 'undefined' ? window.innerHeight : 800
    );
    el.style.animation = 'none';
    el.style.willChange = 'transform';
    el.style.transition = reduced ? 'none' : SHEET_CLOSE_TRANSITION;
    el.style.transform = `translate3d(0, ${closeDistance}px, 0)`;
    snapTimerRef.current = window.setTimeout(() => {
      el.style.willChange = '';
      snapTimerRef.current = null;
      isClosingRef.current = false;
      onClose();
    }, reduced ? 0 : MOTION_DURATIONS_MS.exit);
  }, [clearPendingAnimations, onClose]);

  const transitionSheetState = useCallback(
    (nextState: SheetState, currentDragDy = 0) => {
      if (isClosingRef.current) return;
      const prevState = sheetStateRef.current;
      if (prevState === nextState) {
        snapBackToRest();
        return;
      }
      if (nextState === 'fullscreen') {
        // Triggers Capacitor Haptics ImpactStyle.Light
        void hapticLight();
      }
      prevSheetHeightRef.current = sheetRef.current?.getBoundingClientRect().height ?? null;
      pendingFlipOffsetRef.current = currentDragDy;
      sheetStateRef.current = nextState;
      setHasSheetInteracted(true);
      setSheetState(nextState);
    },
    [snapBackToRest]
  );

  // GPU-only FLIP snap between default (84dvh) and fullscreen (100dvh) using translate3d only
  useLayoutEffect(() => {
    const dragDy = pendingFlipOffsetRef.current;
    const prevH = prevSheetHeightRef.current;
    pendingFlipOffsetRef.current = null;
    prevSheetHeightRef.current = null;
    if (dragDy === null || prevH === null) return;

    const el = sheetRef.current;
    if (!el) return;
    clearPendingAnimations();

    const nextH = el.getBoundingClientRect().height;
    const startY = Math.round((nextH - prevH + dragDy) * 10) / 10;

    el.style.animation = 'none';
    el.style.transition = 'none';
    el.style.willChange = 'transform';
    el.style.transform = `translate3d(0, ${startY}px, 0)`;
    void el.getBoundingClientRect();

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.style.transition = reduced ? 'transform 1ms linear' : SHEET_SNAP_TRANSITION;
      el.style.transform = 'translate3d(0, 0px, 0)';
      snapTimerRef.current = window.setTimeout(() => {
        el.style.willChange = '';
        snapTimerRef.current = null;
      }, reduced ? 20 : 350);
    });
  }, [sheetState, clearPendingAnimations]);

  const nativeBodyMoves = useRef(new WeakSet<Event>());
  const bodyTouchRef = useRef<{ start: (event: TouchEvent) => boolean; move: (event: TouchEvent) => void; cancel: () => void }>({ start: () => false, move: () => {}, cancel: () => {} });
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    return attachEdgeDragTouchGuard(scroller, {
      start: (event) => bodyTouchRef.current.start(event),
      move: (event) => { nativeBodyMoves.current.add(event); bodyTouchRef.current.move(event); },
      active: () => dragRef.current.active && dragRef.current.source === 'body',
      locked: () => dragRef.current.locked,
      cancel: () => bodyTouchRef.current.cancel(),
    });
  }, []);

  const isNestedScrollAtTop = useCallback((target: EventTarget | null): boolean => {
    const mainScroller = scrollRef.current;
    if (mainScroller && mainScroller.scrollTop > 0) return false;
    let cur = target instanceof HTMLElement ? target : null;
    while (cur && cur !== sheetRef.current) {
      if (cur !== mainScroller) {
        const style = window.getComputedStyle(cur);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          cur.scrollHeight > cur.clientHeight &&
          cur.scrollTop > 0
        ) {
          return false;
        }
      }
      cur = cur.parentElement;
    }
    return true;
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isClosingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button:not([data-sheet-grabber]), input, textarea, select, a, [data-no-sheet-drag]')) {
      return;
    }
    e.stopPropagation();

    const el = sheetRef.current;
    if (!el) return;

    const baseY = snapTimerRef.current !== null || rafRef.current !== null ? getCurrentTranslateY(el) : 0;
    clearPendingAnimations();

    const overlayH =
      overlayRef.current?.getBoundingClientRect().height ??
      (typeof window !== 'undefined' ? window.innerHeight : 800);
    const sheetH = el.getBoundingClientRect().height;
    const maxUpPx = Math.max(80, overlayH - sheetH);

    el.style.animation = 'none';
    el.style.transition = 'none';
    el.style.willChange = 'transform';
    if (baseY !== 0) {
      el.style.transform = `translate3d(0, ${baseY}px, 0)`;
    }
    setHasSheetInteracted(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }

    dragRef.current = {
      active: true,
      source: 'header',
      locked: true,
      hasMoved: false,
      startedOnGrabber: Boolean(target.closest('[data-sheet-grabber]')),
      pointerId: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      baseY,
      dy: baseY,
      fingerDy: 0,
      startTime: performance.now(),
      maxUpPx,
    };
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'header') return;
    if (d.pointerId !== null && e.pointerId !== d.pointerId) return;

    const rawDx = e.clientX - d.sx;
    const fingerDy = e.clientY - d.sy;
    if (!d.hasMoved && Math.hypot(rawDx, fingerDy) < 6) return;
    d.hasMoved = true;
    d.fingerDy = fingerDy;

    const rawY = d.baseY + fingerDy;
    let nextY: number;
    if (sheetStateRef.current === 'fullscreen') {
      nextY = Math.max(0, rawY);
    } else if (rawY < -d.maxUpPx) {
      nextY = -d.maxUpPx + (rawY + d.maxUpPx) * 0.2;
    } else {
      nextY = rawY;
    }

    d.dy = nextY;
    const el = sheetRef.current;
    if (el) {
      el.style.transform = `translate3d(0, ${nextY}px, 0)`;
    }
  };

  const finishHeaderDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'header') return;
    if (d.pointerId !== null && e.pointerId !== d.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const wasMoved = d.hasMoved;
    const startedOnGrabber = d.startedOnGrabber;
    const dy = d.dy;
    const fingerDy = d.fingerDy;
    const elapsed = Math.max(1, performance.now() - d.startTime);

    d.active = false;
    d.source = null;
    d.locked = false;
    d.pointerId = null;

    if (startedOnGrabber) lastPointerToggleAtRef.current = Date.now();

    if (cancelled) {
      snapBackToRest();
      return;
    }

    if (startedOnGrabber && !wasMoved) {
      const nextState: SheetState = sheetStateRef.current === 'default' ? 'fullscreen' : 'default';
      transitionSheetState(nextState, 0);
      return;
    }

    if (!wasMoved) {
      snapBackToRest();
      return;
    }

    const velocityY = fingerDy / elapsed;
    if (sheetStateRef.current === 'default') {
      if (
        dy <= -SHEET_EXPAND_UP_THRESHOLD_PX ||
        fingerDy <= -SHEET_EXPAND_UP_THRESHOLD_PX ||
        (fingerDy <= -20 && velocityY <= -SHEET_FLICK_VELOCITY_PX_MS)
      ) {
        transitionSheetState('fullscreen', dy);
        return;
      }
      if (
        dy >= SHEET_CLOSE_DOWN_THRESHOLD_PX ||
        (fingerDy >= 44 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
      ) {
        animateClose();
        return;
      }
      snapBackToRest();
      return;
    }

    if (
      dy >= SHEET_COLLAPSE_DOWN_THRESHOLD_PX ||
      (fingerDy >= 28 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
    ) {
      transitionSheetState('default', dy);
      return;
    }
    snapBackToRest();
  };

  const handleGrabberClick = () => {
    if (Date.now() - lastPointerToggleAtRef.current < 250) return;
    const nextState: SheetState = sheetStateRef.current === 'default' ? 'fullscreen' : 'default';
    transitionSheetState(nextState, 0);
  };

  const beginBodyDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (isClosingRef.current || dragRef.current.active) return;
    if ((target as HTMLElement | null)?.closest('input, textarea, select, [data-no-sheet-drag]')) return;
    if (headerDragZoneRef.current?.contains(target as Node)) return;
    if (!isNestedScrollAtTop(target)) return;

    dragRef.current = {
      active: true,
      source: 'body',
      locked: false,
      hasMoved: false,
      startedOnGrabber: false,
      pointerId: null,
      sx: clientX,
      sy: clientY,
      baseY: 0,
      dy: 0,
      fingerDy: 0,
      startTime: performance.now(),
      maxUpPx: 140,
    };
  };

  const moveBodyDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    const d = dragRef.current;
    const el = sheetRef.current;
    if (!el || !d.active || d.source !== 'body') return;

    const rawDx = clientX - d.sx;
    const rawDy = clientY - d.sy;

    if (!d.locked) {
      if (Math.hypot(rawDx, rawDy) < 12) return;
      if (isNestedScrollAtTop(target) && rawDy > 0 && rawDy > Math.abs(rawDx) * 1.5) {
        const baseY =
          snapTimerRef.current !== null || rafRef.current !== null ? getCurrentTranslateY(el) : 0;
        clearPendingAnimations();
        d.locked = true;
        d.hasMoved = true;
        d.baseY = baseY;
        el.style.animation = 'none';
        el.style.transition = 'none';
        el.style.willChange = 'transform';
        setHasSheetInteracted(true);
      } else {
        d.active = false;
        d.source = null;
        d.locked = false;
        return;
      }
    }

    const nextY = Math.max(0, d.baseY + rawDy);
    d.fingerDy = rawDy;
    d.dy = nextY;
    el.style.transform = `translate3d(0, ${nextY}px, 0)`;
  };

  bodyTouchRef.current = {
    start: (event) => {
      beginBodyDrag(event.touches[0].clientX, event.touches[0].clientY, event.target);
      return dragRef.current.active && dragRef.current.source === 'body';
    },
    move: (event) => moveBodyDrag(event.touches[0].clientX, event.touches[0].clientY, event.target),
    cancel: () => finishBodyDrag(true),
  };

  const finishBodyDrag = (cancelled = false) => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'body') return;

    const wasLocked = d.locked;
    const dy = d.dy;
    const fingerDy = d.fingerDy;
    const elapsed = Math.max(1, performance.now() - d.startTime);

    d.active = false;
    d.source = null;
    d.locked = false;

    if (!wasLocked) return;

    if (cancelled) {
      snapBackToRest();
      return;
    }

    const velocityY = fingerDy / elapsed;
    if (sheetStateRef.current === 'fullscreen') {
      if (
        dy >= SHEET_COLLAPSE_DOWN_THRESHOLD_PX ||
        (fingerDy >= 28 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
      ) {
        transitionSheetState('default', dy);
        return;
      }
      snapBackToRest();
      return;
    }

    if (
      dy >= SHEET_CLOSE_DOWN_THRESHOLD_PX ||
      (fingerDy >= 44 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
    ) {
      animateClose();
      return;
    }
    snapBackToRest();
  };

  const handleBodyTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select')) return;
    beginBodyDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
  };

  const handleBodyTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (nativeBodyMoves.current.has(e.nativeEvent)) return;
    if (e.touches.length !== 1) {
      finishBodyDrag(true);
      return;
    }
    moveBodyDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
  };

  const handleBodyMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, input, textarea, select, a, label, [data-no-sheet-drag]')) return;
    beginBodyDrag(e.clientX, e.clientY, e.target);
  };

  const handleBodyMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.active && dragRef.current.source === 'body') {
      moveBodyDrag(e.clientX, e.clientY, e.target);
    }
  };

  return {
    sheetState,
    hasSheetInteracted,
    overlayRef,
    sheetRef,
    headerDragZoneRef,
    scrollRef,
    handleHeaderPointerDown,
    handleHeaderPointerMove,
    finishHeaderDrag,
    handleGrabberClick,
    handleBodyTouchStart,
    handleBodyTouchMove,
    finishBodyDrag,
    handleBodyMouseDown,
    handleBodyMouseMove,
  };
}
