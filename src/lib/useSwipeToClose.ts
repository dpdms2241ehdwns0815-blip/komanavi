'use client';

import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { attachEdgeDragTouchGuard } from '@/lib/edgeDragTouchGuard';
import { EASE_GRACEFUL_IN, EASE_GRACEFUL_OUT, MOTION_DURATIONS_MS } from '@/lib/motionTokens';
import {
  BODY_EXPAND_SCROLL_TOLERANCE_PX,
  DEFAULT_MAX_UP_PX,
  HEADER_DRAG_DISTANCE_PX,
  SWIPE_LOCK_DISTANCE_PX,
  SWIPE_START_EDGE_PX,
  classifySwipeLock,
  expandableDragY,
  isHorizontalHeaderDrag,
  isUpwardSheetDrag,
  isVerticalSheetDrag,
  resolveDefaultCloseThresholdPx,
  resolveExpandableSheetAction,
  resolveFullscreenDirectClosePx,
  resolveFlipStartY,
  resolveMaxUpPx,
  shouldCloseSwipe,
  swipeVelocity,
} from '@/lib/swipeUtils';
import type { ExpandableSheetState } from '@/lib/swipeUtils';

interface SwipeToCloseOptions {
  onClose: () => void;
  threshold?: number;
  allowHorizontalEdge?: boolean;
}

function isInsideScrollableHorizontal(target: EventTarget | null): boolean {
  let cur = target instanceof Element ? target : null;
  while (cur) {
    if (
      cur.hasAttribute('data-no-sheet-drag') ||
      cur.classList.contains('leaflet-container') ||
      cur.classList.contains('touch-pan-x')
    ) {
      return true;
    }
    if (cur.classList.contains('overflow-x-auto') && cur.scrollWidth > cur.clientWidth + 1) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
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
  const moveRafRef = useRef<number | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isClosingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pendingDragTransformRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    mode: 'pulldown' | 'edgeswipe' | null;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    cachedLeft: number;
    startTime: number;
  }>({
    active: false,
    mode: null,
    locked: false,
    sx: 0,
    sy: 0,
    dx: 0,
    dy: 0,
    cachedLeft: 0,
    startTime: 0,
  });

  const cancelPendingSwipeRaf = useCallback(() => {
    if (moveRafRef.current !== null) {
      window.cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    pendingDragTransformRef.current = null;
  }, []);

  useEffect(() => () => {
    cancelPendingSwipeRaf();
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    isClosingRef.current = false;
    dragRef.current.active = false;
  }, [cancelPendingSwipeRaf]);

  const scheduleSheetDragTranslate = (x: number, y: number) => {
    pendingDragTransformRef.current = { x, y };
    if (moveRafRef.current !== null) return;
    moveRafRef.current = window.requestAnimationFrame(() => {
      moveRafRef.current = null;
      const pt = pendingDragTransformRef.current;
      pendingDragTransformRef.current = null;
      if (pt && sheetRef.current) {
        sheetRef.current.style.transform = `translate3d(${pt.x}px, ${pt.y}px, 0)`;
      }
    });
  };

  const startDrag = (x: number, y: number, fromHandle: boolean) => {
    const el = sheetRef.current;
    if (!el || isClosingRef.current) return;
    cancelPendingSwipeRaf();
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const rect = el.getBoundingClientRect();
    const relX = x - rect.left;
    const atTop = (scrollRef.current?.scrollTop ?? 0) <= 0;

    if (fromHandle) {
      dragRef.current = {
        active: true,
        mode: 'pulldown',
        locked: true,
        sx: x,
        sy: y,
        dx: 0,
        dy: 0,
        cachedLeft: rect.left,
        startTime: Date.now(),
      };
      el.style.animation = 'none';
      el.style.transition = 'none';
      el.style.willChange = 'transform';
    } else if (atTop || (allowHorizontalEdge && relX >= 0 && relX < SWIPE_START_EDGE_PX)) {
      dragRef.current = {
        active: true,
        mode: atTop ? 'pulldown' : 'edgeswipe',
        locked: false,
        sx: x,
        sy: y,
        dx: 0,
        dy: 0,
        cachedLeft: rect.left,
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
      const atTop = (scrollRef.current?.scrollTop ?? 0) <= 0;
      const lock = classifySwipeLock(rawDx, rawDy, atTop, allowHorizontalEdge, d.sx - d.cachedLeft);
      if (lock === 'pending') return;
      if (lock === 'pulldown') {
        d.mode = 'pulldown';
        d.locked = true;
        d.sy = y;
        el.style.animation = 'none';
        el.style.transition = 'none';
        el.style.willChange = 'transform';
      } else if (lock === 'edgeswipe') {
        d.mode = 'edgeswipe';
        d.locked = true;
        d.sx = x;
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
      d.dy = Math.max(0, y - d.sy);
      scheduleSheetDragTranslate(0, d.dy);
    } else {
      d.dx = Math.max(0, x - d.sx);
      scheduleSheetDragTranslate(d.dx, 0);
    }
  };

  const endDrag = (cancelled = false) => {
    const el = sheetRef.current;
    const d = dragRef.current;
    cancelPendingSwipeRaf();
    if (!el || !d.active) return;

    const mode = d.mode;
    const wasLocked = d.locked;
    const dy = d.dy;
    const dx = d.dx;
    const endTime = Date.now();

    d.active = false;
    d.mode = null;
    d.locked = false;

    const shouldClose = shouldCloseSwipe(mode, wasLocked, cancelled, dx, dy, d.startTime, endTime, threshold);

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (shouldClose) {
      isClosingRef.current = true;
      el.style.transition = reduceMotion ? 'none' : `transform ${MOTION_DURATIONS_MS.exit}ms ${EASE_GRACEFUL_IN}`;
      el.style.transform = mode === 'pulldown' ? 'translate3d(0, 100%, 0)' : 'translate3d(100%, 0, 0)';
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        isClosingRef.current = false;
        el.style.willChange = '';
        if (sheetRef.current === el) onCloseRef.current();
      }, reduceMotion ? 0 : MOTION_DURATIONS_MS.exit);
    } else if (wasLocked) {
      el.style.transition = reduceMotion ? 'none' : `transform ${MOTION_DURATIONS_MS.modal}ms ${EASE_GRACEFUL_OUT}`;
      el.style.transform = 'translate3d(0, 0, 0)';
      settleTimerRef.current = setTimeout(() => {
        settleTimerRef.current = null;
        el.style.willChange = '';
      }, reduceMotion ? 0 : MOTION_DURATIONS_MS.modal);
    }
  };

  const sheetHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      if (isInsideScrollableHorizontal(e.target)) return;
      if (e.touches.length === 1 && !dragRef.current.active) {
        startDrag(e.touches[0].clientX, e.touches[0].clientY, false);
      }
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (e.touches.length === 1) {
        moveDrag(e.touches[0].clientX, e.touches[0].clientY);
      } else {
        endDrag(true);
      }
    },
    onTouchEnd: () => endDrag(),
    onTouchCancel: () => endDrag(true),
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest('button, input, textarea, select, a') || isInsideScrollableHorizontal(t)) return;
      if (!dragRef.current.active) {
        startDrag(e.clientX, e.clientY, false);
      }
    },
    onMouseMove: (e: React.MouseEvent) => {
      if (dragRef.current.active) {
        moveDrag(e.clientX, e.clientY);
      }
    },
    onMouseUp: () => endDrag(),
    onMouseLeave: () => endDrag(),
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

export type { ExpandableSheetState } from '@/lib/swipeUtils';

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

export function getExpandableSheetOverlayClass(
  isFullscreen: boolean,
  zIndexClass = 'z-50'
): string {
  return `absolute inset-0 lg:left-[82px] xl:left-[238px] ${zIndexClass} flex flex-col items-center ${
    isFullscreen
      ? 'justify-start p-0 md:justify-center md:p-5 lg:items-center lg:justify-center lg:p-6'
      : 'justify-end p-0 md:justify-center md:p-6 lg:items-center lg:justify-center lg:p-6'
  } overflow-hidden`;
}

export function getExpandableSheetFrameClass(
  isFullscreen: boolean,
  hasInteracted: boolean,
  defaultSizeClass = 'h-[88%] max-h-[92%]'
): string {
  const anim = hasInteracted ? '' : ' anim-up';
  if (isFullscreen) {
    return `kn-expandable-sheet kn-expandable-sheet-fullscreen relative min-h-0 w-full max-w-full h-full max-h-full md:max-w-[720px] md:h-[90dvh] md:max-h-[90dvh] md:rounded-[24px] md:border md:border-[#E5EAF2] md:shadow-[0_24px_60px_rgba(25,31,40,0.16)] lg:max-w-[780px] bg-[var(--kn-surface)] rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] flex flex-col overflow-hidden${anim}`;
  }
  return `kn-expandable-sheet relative min-h-0 w-full max-w-full ${defaultSizeClass} md:max-w-[560px] md:w-full md:max-h-[85dvh] md:rounded-[24px] md:border md:border-[#E5EAF2] md:shadow-[0_24px_60px_rgba(25,31,40,0.16)] bg-[var(--kn-surface)] rounded-t-[var(--kn-radius-sheet)] border-0 shadow-[var(--kn-shadow-sheet)] flex flex-col overflow-hidden${anim}`;
}

/**
 * Reusable 2-state expandable bottom sheet (default <-> fullscreen) matching TimetableImportModal:
 * - Swipe up on header/grabber (or tap grabber) -> expands smoothly via GPU FLIP to 100dvh fullscreen
 * - Swipe down on header or top-of-scroll body -> collapses fullscreen to default, or closes from default
 */
export function useExpandableSheet({
  onClose,
  initialState = 'default',
}: {
  onClose: () => void;
  initialState?: ExpandableSheetState;
}) {
  const [sheetState, setSheetState] = useState<ExpandableSheetState>(initialState);
  const [hasSheetInteracted, setHasSheetInteracted] = useState(false);
  const sheetStateRef = useRef<ExpandableSheetState>(initialState);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const headerDragZoneRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const prevSheetHeightRef = useRef<number | null>(null);
  const pendingFlipOffsetRef = useRef<number | null>(null);
  const isClosingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const dragMoveRafRef = useRef<number | null>(null);
  const pendingDragYRef = useRef<number | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const lastPointerToggleAtRef = useRef(0);
  const touchMoveCleanupRef = useRef<(() => void) | null>(null);
  const nativeBodyMoves = useRef(new WeakSet<Event>());
  const bodyTouchRef = useRef<{ start: (event: TouchEvent) => boolean; move: (event: TouchEvent) => void }>({ start: () => false, move: () => {} });
  const suppressNextHeaderClickRef = useRef(0);

  const dragRef = useRef<{
    active: boolean;
    source: 'header' | 'body' | null;
    locked: boolean;
    hasMoved: boolean;
    startedOnGrabber: boolean;
    startedOnControl: boolean;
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
    startedOnControl: false,
    pointerId: null,
    sx: 0,
    sy: 0,
    baseY: 0,
    dy: 0,
    fingerDy: 0,
    startTime: 0,
    maxUpPx: DEFAULT_MAX_UP_PX,
  });

  const clearPendingAnimations = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (dragMoveRafRef.current !== null) {
      window.cancelAnimationFrame(dragMoveRafRef.current);
      dragMoveRafRef.current = null;
    }
    pendingDragYRef.current = null;
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  }, []);

  const scheduleExpandableDragY = useCallback((nextY: number) => {
    pendingDragYRef.current = nextY;
    if (dragMoveRafRef.current !== null) return;
    dragMoveRafRef.current = window.requestAnimationFrame(() => {
      dragMoveRafRef.current = null;
      const y = pendingDragYRef.current;
      pendingDragYRef.current = null;
      if (y !== null && sheetRef.current) {
        sheetRef.current.style.transform = `translate3d(0, ${y}px, 0)`;
      }
    });
  }, []);

  useEffect(() => () => clearPendingAnimations(), [clearPendingAnimations]);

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

  const cancelBodyDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag.active || drag.source !== 'body') return;
    const wasLocked = drag.locked;
    drag.active = false;
    drag.locked = false;
    drag.source = null;
    if (wasLocked) snapBackToRest();
  }, [snapBackToRest]);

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
    (nextState: ExpandableSheetState, currentDragDy = 0) => {
      if (isClosingRef.current) return;
      const prevState = sheetStateRef.current;
      if (prevState === nextState) {
        snapBackToRest();
        return;
      }
      prevSheetHeightRef.current = sheetRef.current?.getBoundingClientRect().height ?? null;
      pendingFlipOffsetRef.current = currentDragDy;
      sheetStateRef.current = nextState;
      setHasSheetInteracted(true);
      setSheetState(nextState);
    },
    [snapBackToRest]
  );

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
    const startY = resolveFlipStartY(nextH, prevH, dragDy);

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

  const setSheetRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null && sheetRef.current !== null) {
        isClosingRef.current = false;
        dragRef.current.active = false;
        dragRef.current.locked = false;
        dragRef.current.source = null;
        dragRef.current.pointerId = null;
        clearPendingAnimations();
        if (sheetStateRef.current !== initialState) {
          sheetStateRef.current = initialState;
          setSheetState(initialState);
        }
        setHasSheetInteracted(false);
      }
      sheetRef.current = node;
    },
    [clearPendingAnimations, initialState]
  );

  const setScrollRef = useCallback((node: HTMLDivElement | null) => {
    touchMoveCleanupRef.current?.();
    touchMoveCleanupRef.current = null;
    scrollRef.current = node;
    if (!node) return;
    touchMoveCleanupRef.current = attachEdgeDragTouchGuard(node, {
      start: (event) => bodyTouchRef.current.start(event),
      move: (event) => { nativeBodyMoves.current.add(event); bodyTouchRef.current.move(event); },
      active: () => dragRef.current.active && dragRef.current.source === 'body',
      locked: () => dragRef.current.locked,
      cancel: cancelBodyDrag,
    });
  }, [cancelBodyDrag]);

  useEffect(() => () => touchMoveCleanupRef.current?.(), []);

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
    if (target.closest('input, textarea, select, [data-no-sheet-drag]')) {
      return;
    }
    const startedOnGrabber = Boolean(target.closest('[data-sheet-grabber]'));
    const startedOnControl = Boolean(target.closest('button:not([data-sheet-grabber]), a'));
    e.stopPropagation();

    const el = sheetRef.current;
    if (!el) return;

    const baseY = snapTimerRef.current !== null || rafRef.current !== null ? getCurrentTranslateY(el) : 0;
    const overlayH =
      overlayRef.current?.getBoundingClientRect().height ??
      (typeof window !== 'undefined' ? window.innerHeight : 800);
    const sheetH = el.getBoundingClientRect().height;
    const maxUpPx = resolveMaxUpPx(overlayH, sheetH);

    if (!startedOnControl) {
      clearPendingAnimations();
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
    }

    dragRef.current = {
      active: true,
      source: 'header',
      locked: !startedOnControl,
      hasMoved: false,
      startedOnGrabber,
      startedOnControl,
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
    if (!d.hasMoved && Math.hypot(rawDx, fingerDy) < HEADER_DRAG_DISTANCE_PX) return;

    if (!d.hasMoved) {
      // Yield horizontal swipes inside scrollable header tabs/chips so they never get hijacked
      if (isHorizontalHeaderDrag(rawDx, fingerDy)) {
        d.active = false;
        d.source = null;
        d.locked = false;
        d.pointerId = null;
        return;
      }
      if (d.startedOnControl) {
        const el = sheetRef.current;
        if (!el) return;
        clearPendingAnimations();
        el.style.animation = 'none';
        el.style.transition = 'none';
        el.style.willChange = 'transform';
        if (d.baseY !== 0) {
          el.style.transform = `translate3d(0, ${d.baseY}px, 0)`;
        }
        setHasSheetInteracted(true);
        d.locked = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic events without active pointer capture
        }
      }
    }

    d.hasMoved = true;
    d.fingerDy = fingerDy;

    const rawY = d.baseY + fingerDy;
    const nextY = expandableDragY(rawY, d.maxUpPx, sheetStateRef.current);

    d.dy = nextY;
    scheduleExpandableDragY(nextY);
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
    const startedOnControl = d.startedOnControl;
    const dy = d.dy;
    const fingerDy = d.fingerDy;
    const endTime = performance.now();

    d.active = false;
    d.source = null;
    d.locked = false;
    d.pointerId = null;

    // A drag can synthesize a click on release; only an actual tap may toggle/trigger controls.
    if (startedOnGrabber) lastPointerToggleAtRef.current = Date.now();
    if (wasMoved && startedOnControl) {
      suppressNextHeaderClickRef.current = Date.now();
    }

    if (cancelled) {
      if (wasMoved || !startedOnControl) snapBackToRest();
      return;
    }

    if (startedOnGrabber && !wasMoved) {
      transitionSheetState(sheetStateRef.current === 'default' ? 'fullscreen' : 'default', 0);
      return;
    }

    if (!wasMoved) {
      if (!startedOnControl) snapBackToRest();
      return;
    }

    const height = sheetRef.current?.getBoundingClientRect().height ?? 0;
    const action = resolveExpandableSheetAction(
      sheetStateRef.current,
      dy,
      fingerDy,
      swipeVelocity(fingerDy, d.startTime, endTime),
      resolveDefaultCloseThresholdPx(height),
      resolveFullscreenDirectClosePx(height)
    );
    if (action === 'expand') transitionSheetState('fullscreen', dy);
    else if (action === 'collapse') transitionSheetState('default', dy);
    else if (action === 'close') animateClose();
    else snapBackToRest();
  };

  const handleGrabberClick = () => {
    if (Date.now() - lastPointerToggleAtRef.current < 250) return;
    transitionSheetState(sheetStateRef.current === 'default' ? 'fullscreen' : 'default', 0);
  };

  const beginBodyDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (isClosingRef.current || dragRef.current.active) return;
    if ((target as HTMLElement | null)?.closest('input, textarea, select, [data-no-sheet-drag]')) return;
    if (headerDragZoneRef.current?.contains(target as Node)) return;
    if (isInsideScrollableHorizontal(target)) return;
    if (!isNestedScrollAtTop(target)) return;

    dragRef.current = {
      active: true,
      source: 'body',
      locked: false,
      hasMoved: false,
      startedOnGrabber: false,
      startedOnControl: false,
      pointerId: null,
      sx: clientX,
      sy: clientY,
      baseY: 0,
      dy: 0,
      fingerDy: 0,
      startTime: performance.now(),
      maxUpPx: DEFAULT_MAX_UP_PX,
    };
  };

  const moveBodyDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    const d = dragRef.current;
    const el = sheetRef.current;
    if (!el || !d.active || d.source !== 'body') return;

    const rawDx = clientX - d.sx;
    const rawDy = clientY - d.sy;

    if (!d.locked) {
      if (Math.hypot(rawDx, rawDy) < SWIPE_LOCK_DISTANCE_PX) return;
      const scroller = scrollRef.current;
      const bodyCanExpandUp =
        sheetStateRef.current === 'default' &&
        isUpwardSheetDrag(rawDx, rawDy) &&
        (!scroller || scroller.scrollHeight <= scroller.clientHeight + BODY_EXPAND_SCROLL_TOLERANCE_PX);
      const bodyCanPullDown =
        isNestedScrollAtTop(target) && isVerticalSheetDrag(rawDx, rawDy);
      if (bodyCanExpandUp || bodyCanPullDown) {
        const baseY =
          snapTimerRef.current !== null || rafRef.current !== null ? getCurrentTranslateY(el) : 0;
        clearPendingAnimations();
        const overlayH =
          overlayRef.current?.getBoundingClientRect().height ??
          (typeof window !== 'undefined' ? window.innerHeight : 800);
        d.maxUpPx = resolveMaxUpPx(overlayH, el.getBoundingClientRect().height);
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

    const rawY = d.baseY + rawDy;
    const nextY = expandableDragY(rawY, d.maxUpPx, sheetStateRef.current);
    d.fingerDy = rawDy;
    d.dy = nextY;
    scheduleExpandableDragY(nextY);
  };

  bodyTouchRef.current = {
    start: (event) => {
      beginBodyDrag(event.touches[0].clientX, event.touches[0].clientY, event.target);
      return dragRef.current.active && dragRef.current.source === 'body';
    },
    move: (event) => moveBodyDrag(event.touches[0].clientX, event.touches[0].clientY, event.target),
  };

  const finishBodyDrag = () => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'body') return;

    const wasLocked = d.locked;
    const dy = d.dy;
    const fingerDy = d.fingerDy;
    const endTime = performance.now();

    d.active = false;
    d.source = null;
    d.locked = false;

    if (!wasLocked) return;

    const height = sheetRef.current?.getBoundingClientRect().height ?? 0;
    const action = resolveExpandableSheetAction(
      sheetStateRef.current,
      dy,
      fingerDy,
      swipeVelocity(fingerDy, d.startTime, endTime),
      resolveDefaultCloseThresholdPx(height),
      resolveFullscreenDirectClosePx(height)
    );
    if (action === 'expand') transitionSheetState('fullscreen', dy);
    else if (action === 'collapse') transitionSheetState('default', dy);
    else if (action === 'close') animateClose();
    else snapBackToRest();
  };

  return {
    sheetState,
    isFullscreen: sheetState === 'fullscreen',
    hasSheetInteracted,
    overlayRef,
    sheetRef: setSheetRef,
    headerDragZoneRef,
    scrollRef: setScrollRef,
    animateClose,
    toggleFullscreen: () =>
      transitionSheetState(sheetStateRef.current === 'default' ? 'fullscreen' : 'default', 0),
    headerHandlers: {
      onPointerDown: handleHeaderPointerDown,
      onPointerMove: handleHeaderPointerMove,
      onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => finishHeaderDrag(e, false),
      onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => finishHeaderDrag(e, true),
      onLostPointerCapture: (e: React.PointerEvent<HTMLDivElement>) => finishHeaderDrag(e, true),
      onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => {
        if (Date.now() - suppressNextHeaderClickRef.current < 320) {
          suppressNextHeaderClickRef.current = 0;
          e.preventDefault();
          e.stopPropagation();
        }
      },
      onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => { if (!(e.target as Element).closest('[data-map-provider]')) e.stopPropagation(); },
      onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => { if (!(e.target as Element).closest('[data-map-provider]')) e.stopPropagation(); },
      onTouchEnd: (e: React.TouchEvent<HTMLDivElement>) => { if (!(e.target as Element).closest('[data-map-provider]')) e.stopPropagation(); },
      onTouchCancel: (e: React.TouchEvent<HTMLDivElement>) => { if (!(e.target as Element).closest('[data-map-provider]')) e.stopPropagation(); },
      style: { touchAction: 'none' } as React.CSSProperties,
    },
    grabberProps: {
      type: 'button' as const,
      'data-sheet-grabber': 'true',
      'aria-expanded': sheetState === 'fullscreen',
      onClick: handleGrabberClick,
      'aria-label':
        sheetState === 'fullscreen' ? 'シートを通常サイズに戻す' : 'シートを全画面に拡大',
    },
    bodyHandlers: {
      onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => {
        if (e.touches.length !== 1) return;
        const t = e.target as HTMLElement;
        if (t.closest('input, textarea, select') || isInsideScrollableHorizontal(t)) return;
        beginBodyDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
      },
      onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => {
        if (nativeBodyMoves.current.has(e.nativeEvent)) return;
        if (e.touches.length !== 1) {
          cancelBodyDrag();
          return;
        }
        moveBodyDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
      },
      onTouchEnd: finishBodyDrag,
      onTouchCancel: cancelBodyDrag,
      onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        const t = e.target as HTMLElement;
        if (t.closest('button, input, textarea, select, a, label') || isInsideScrollableHorizontal(t)) return;
        beginBodyDrag(e.clientX, e.clientY, e.target);
      },
      onMouseMove: (e: React.MouseEvent<HTMLDivElement>) => {
        if (dragRef.current.active && dragRef.current.source === 'body') {
          moveBodyDrag(e.clientX, e.clientY, e.target);
        }
      },
      onMouseUp: finishBodyDrag,
      onMouseLeave: finishBodyDrag,
    },
  };
}
