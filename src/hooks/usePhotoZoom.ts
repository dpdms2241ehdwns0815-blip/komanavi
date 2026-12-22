'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export const PHOTO_ZOOM_MIN_SCALE = 1;
export const PHOTO_ZOOM_MAX_SCALE = 4;
export const PHOTO_DOUBLE_TAP_SCALE = 2.5;

export function clampZoomValue(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getTouchPairDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

export interface UsePhotoZoomOptions {
  /** Reset scale and offset automatically when this key changes (e.g. slide index). */
  resetKey?: string | number;
  /** Optional external notification whenever scale crosses 1x <-> zoomed. */
  disabled?: boolean;
  /** Called on unzoomed horizontal swipe (left/right). */
  onHorizontalSwipe?: (direction: 'next' | 'prev') => void;
  onHorizontalSwipeMove?: (offsetX: number | null) => void;
  /** Called on unzoomed downward swipe progress (for pull-to-dismiss UI). */
  onVerticalDismissMove?: (offsetY: number) => void;
  /** Called on unzoomed downward swipe release (`dy > 95`). Return true if dismissed. */
  onVerticalDismissEnd?: (offsetY: number) => void;
}

/**
 * Shared pinch, wheel, mouse-pan, and focal double-click / double-tap zoom state.
 * Dedupes mobile double-tap `touchend` against synthetic `dblclick` events.
 */
export function usePhotoZoom(options: UsePhotoZoomOptions = {}) {
  const {
    resetKey,
    disabled = false,
    onHorizontalSwipe,
    onHorizontalSwipeMove,
    onVerticalDismissMove,
    onVerticalDismissEnd,
  } = options;

  const [scale, setScaleState] = useState(1);
  const [offset, setOffsetState] = useState({ x: 0, y: 0 });
  const [isAnimating, setIsAnimating] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastDoubleToggleAtRef = useRef(0);
  const suppressClickAfterPanRef = useRef(false);

  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan' | 'swipe';
    startDist: number;
    startScale: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    startTime: number;
    swipeAxis?: 'x' | 'y';
    moved: boolean;
  }>({
    mode: 'none',
    startDist: 0,
    startScale: 1,
    startX: 0,
    startY: 0,
    startOffsetX: 0,
    startOffsetY: 0,
    startTime: 0,
    moved: false,
  });

  const mousePanRef = useRef<{
    active: boolean;
    mode: 'pan' | 'swipe';
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    startTime: number;
    lastDx: number;
    swipeAxis?: 'x' | 'y';
    moved: boolean;
  }>({
    active: false,
    mode: 'pan',
    startX: 0,
    startY: 0,
    startOffsetX: 0,
    startOffsetY: 0,
    startTime: 0,
    lastDx: 0,
    moved: false,
  });

  const setScale = useCallback((next: number) => {
    scaleRef.current = next;
    setScaleState(next);
  }, []);

  const setOffset = useCallback((next: { x: number; y: number }) => {
    offsetRef.current = next;
    setOffsetState(next);
  }, []);

  const clampOffset = useCallback((x: number, y: number, nextScale: number) => {
    if (nextScale <= 1.01) return { x: 0, y: 0 };
    const rect = stageRef.current?.getBoundingClientRect();
    const maxX = rect ? (rect.width * (nextScale - 1)) / 2 : 300;
    const maxY = rect ? (rect.height * (nextScale - 1)) / 2 : 300;
    return {
      x: clampZoomValue(x, -maxX, maxX),
      y: clampZoomValue(y, -maxY, maxY),
    };
  }, []);

  const resetZoom = useCallback(
    (animate = true) => {
      setIsAnimating(animate);
      setScale(1);
      setOffset({ x: 0, y: 0 });
      gestureRef.current.mode = 'none';
      mousePanRef.current.active = false;
    },
    [setOffset, setScale]
  );

  const applyZoomStep = useCallback(
    (targetScale: number, focalClientX?: number, focalClientY?: number) => {
      if (disabled) return;
      const prevScale = scaleRef.current;
      const prevOffset = offsetRef.current;
      const next = clampZoomValue(
        Number(targetScale.toFixed(2)),
        PHOTO_ZOOM_MIN_SCALE,
        PHOTO_ZOOM_MAX_SCALE
      );

      let rawOffsetX = prevOffset.x;
      let rawOffsetY = prevOffset.y;
      const rect = stageRef.current?.getBoundingClientRect();
      if (
        rect &&
        typeof focalClientX === 'number' &&
        typeof focalClientY === 'number' &&
        next > 1.01
      ) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const tapRelX = focalClientX - cx;
        const tapRelY = focalClientY - cy;
        rawOffsetX = tapRelX - ((tapRelX - prevOffset.x) / prevScale) * next;
        rawOffsetY = tapRelY - ((tapRelY - prevOffset.y) / prevScale) * next;
      }

      setIsAnimating(true);
      setScale(next);
      setOffset(clampOffset(rawOffsetX, rawOffsetY, next));
    },
    [clampOffset, disabled, setOffset, setScale]
  );

  const toggleZoomAtPoint = useCallback(
    (clientX?: number, clientY?: number) => {
      if (disabled) return;
      lastDoubleToggleAtRef.current = Date.now();
      if (scaleRef.current > 1.1) {
        resetZoom(true);
      } else {
        applyZoomStep(PHOTO_DOUBLE_TAP_SCALE, clientX, clientY);
      }
    },
    [applyZoomStep, disabled, resetZoom]
  );

  // Auto-reset when slide/image changes
  useEffect(() => {
    resetZoom(false);
    lastTapRef.current = null;
  }, [resetKey, resetZoom]);

  // Prevent browser pinch-zoom and handle desktop wheel zoom without passive-listener warnings
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const preventNativeZoom = (e: Event) => {
      e.preventDefault();
    };
    const onNativeWheel = (e: WheelEvent) => {
      if (disabled) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.35 : -0.35;
      applyZoomStep(scaleRef.current + delta, e.clientX, e.clientY);
    };
    stage.addEventListener('gesturestart', preventNativeZoom, { passive: false });
    stage.addEventListener('gesturechange', preventNativeZoom, { passive: false });
    stage.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      stage.removeEventListener('gesturestart', preventNativeZoom);
      stage.removeEventListener('gesturechange', preventNativeZoom);
      stage.removeEventListener('wheel', onNativeWheel);
    };
  }, [applyZoomStep, disabled]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (disabled) return;
      setIsAnimating(false);
      if (e.touches.length >= 2) {
        onHorizontalSwipeMove?.(null);
        onVerticalDismissMove?.(0);
        lastTapRef.current = null;
        gestureRef.current = {
          mode: 'pinch',
          startDist: getTouchPairDistance(e.touches[0], e.touches[1]),
          startScale: scaleRef.current,
          startX: (e.touches[0].clientX + e.touches[1].clientX) / 2,
          startY: (e.touches[0].clientY + e.touches[1].clientY) / 2,
          startOffsetX: offsetRef.current.x,
          startOffsetY: offsetRef.current.y,
          startTime: Date.now(),
          moved: true,
        };
        return;
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0];
        gestureRef.current = {
          mode: scaleRef.current > 1.02 ? 'pan' : 'swipe',
          startDist: 0,
          startScale: scaleRef.current,
          startX: touch.clientX,
          startY: touch.clientY,
          startOffsetX: offsetRef.current.x,
          startOffsetY: offsetRef.current.y,
          startTime: Date.now(),
          moved: false,
        };
      }
    },
    [disabled, onHorizontalSwipeMove, onVerticalDismissMove]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (disabled) return;
      const g = gestureRef.current;
      if (g.mode === 'pinch' && e.touches.length >= 2) {
        const dist = getTouchPairDistance(e.touches[0], e.touches[1]);
        if (g.startDist > 0) {
          const nextScale = clampZoomValue(
            g.startScale * (dist / g.startDist),
            PHOTO_ZOOM_MIN_SCALE,
            PHOTO_ZOOM_MAX_SCALE
          );
          const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
          const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
          setScale(nextScale);
          setOffset(
            clampOffset(
              g.startOffsetX + (midX - g.startX),
              g.startOffsetY + (midY - g.startY),
              nextScale
            )
          );
        }
        return;
      }

      if (e.touches.length !== 1 || g.mode === 'none') return;
      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;
      if (Math.hypot(dx, dy) > 10) {
        g.moved = true;
        lastTapRef.current = null;
      }

      if (g.mode === 'pan') {
        setOffset(clampOffset(g.startOffsetX + dx, g.startOffsetY + dy, scaleRef.current));
      } else if (g.mode === 'swipe' && g.moved) {
        g.swipeAxis ??= Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (g.swipeAxis === 'x') onHorizontalSwipeMove?.(dx);
        else onVerticalDismissMove?.(Math.max(0, Math.min(220, dy)));
      }
    },
    [clampOffset, disabled, onHorizontalSwipeMove, onVerticalDismissMove, setOffset, setScale]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (disabled) return;
      const g = gestureRef.current;

      if (g.mode === 'pinch') {
        if (scaleRef.current < 1.05) {
          resetZoom(true);
        }
        g.mode = 'none';
        return;
      }

      const touch = e.changedTouches[0];
      if (touch && !g.moved && Date.now() - g.startTime < 280) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.time < 320 &&
          Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 48
        ) {
          lastTapRef.current = null;
          g.mode = 'none';
          onVerticalDismissMove?.(0);
          toggleZoomAtPoint(touch.clientX, touch.clientY);
          return;
        }
        lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
      }

      if (g.mode === 'swipe' && touch) {
        const dx = touch.clientX - g.startX;
        const dy = touch.clientY - g.startY;
        const elapsedMs = Math.max(1, Date.now() - g.startTime);
        const velocityX = Math.abs(dx) / elapsedMs;
        const velocityY = dy / elapsedMs;
        if (g.moved) {
          suppressClickAfterPanRef.current = true;
          window.setTimeout(() => {
            suppressClickAfterPanRef.current = false;
          }, 160);
        }
        if (
          (dy > 95 || (dy > 52 && velocityY > 0.45)) &&
          (g.swipeAxis === 'y' || (!g.swipeAxis && dy > Math.abs(dx))) &&
          onVerticalDismissEnd
        ) {
          onVerticalDismissEnd(dy);
          g.mode = 'none';
          return;
        }
        if (
          (Math.abs(dx) > 48 || (Math.abs(dx) > 22 && velocityX > 0.32)) &&
          (g.swipeAxis === 'x' || (!g.swipeAxis && Math.abs(dx) > Math.abs(dy))) &&
          onHorizontalSwipe
        ) {
          onHorizontalSwipe(dx < 0 ? 'next' : 'prev');
          onVerticalDismissMove?.(0);
          g.mode = 'none';
          return;
        }
        setIsAnimating(true);
        onHorizontalSwipeMove?.(null);
        onVerticalDismissMove?.(0);
      }

      g.mode = 'none';
    },
    [
      disabled,
      onHorizontalSwipe,
      onHorizontalSwipeMove,
      onVerticalDismissEnd,
      onVerticalDismissMove,
      resetZoom,
      toggleZoomAtPoint,
    ]
  );

  const handleTouchCancel = useCallback(() => {
    gestureRef.current.mode = 'none';
    setIsAnimating(true);
    onHorizontalSwipeMove?.(null);
    onVerticalDismissMove?.(0);
  }, [onHorizontalSwipeMove, onVerticalDismissMove]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (disabled || e.button !== 0) return;
      const isPan = scaleRef.current > 1.02;
      if (!isPan && !onHorizontalSwipe) return;
      setIsAnimating(false);
      mousePanRef.current = {
        active: true,
        mode: isPan ? 'pan' : 'swipe',
        startX: e.clientX,
        startY: e.clientY,
        startOffsetX: offsetRef.current.x,
        startOffsetY: offsetRef.current.y,
        startTime: Date.now(),
        lastDx: 0,
        swipeAxis: undefined,
        moved: false,
      };
    },
    [disabled, onHorizontalSwipe]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const m = mousePanRef.current;
      if (!m.active) return;
      const dx = e.clientX - m.startX;
      const dy = e.clientY - m.startY;
      if (Math.hypot(dx, dy) > 6) {
        m.moved = true;
      }
      if (m.mode === 'pan') {
        if (scaleRef.current <= 1.02) return;
        setOffset(clampOffset(m.startOffsetX + dx, m.startOffsetY + dy, scaleRef.current));
        return;
      }
      if (!m.moved) return;
      m.swipeAxis ??= Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      if (m.swipeAxis === 'x') {
        m.lastDx = dx;
        onHorizontalSwipeMove?.(dx);
      }
    },
    [clampOffset, onHorizontalSwipeMove, setOffset]
  );

  const handleMouseUp = useCallback(
    (e?: React.MouseEvent<HTMLElement>) => {
      const m = mousePanRef.current;
      if (!m.active) return;
      m.active = false;
      if (m.moved) {
        suppressClickAfterPanRef.current = true;
        window.setTimeout(() => {
          suppressClickAfterPanRef.current = false;
        }, 160);
      }
      if (m.mode === 'swipe' && m.moved && m.swipeAxis === 'x') {
        const dx = typeof e?.clientX === 'number' ? e.clientX - m.startX : m.lastDx;
        const elapsedMs = Math.max(1, Date.now() - m.startTime);
        const velocityX = Math.abs(dx) / elapsedMs;
        if ((Math.abs(dx) > 48 || (Math.abs(dx) > 22 && velocityX > 0.32)) && onHorizontalSwipe) {
          onHorizontalSwipe(dx < 0 ? 'next' : 'prev');
          return;
        }
        onHorizontalSwipeMove?.(null);
      }
    },
    [onHorizontalSwipe, onHorizontalSwipeMove]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (disabled) return;
      e.stopPropagation();
      // Skip synthetic browser dblclick right after touch double-tap already toggled zoom
      if (Date.now() - lastDoubleToggleAtRef.current < 450) return;
      toggleZoomAtPoint(e.clientX, e.clientY);
    },
    [disabled, toggleZoomAtPoint]
  );

  const consumeSuppressedClick = useCallback((): boolean => {
    if (!suppressClickAfterPanRef.current) return false;
    suppressClickAfterPanRef.current = false;
    return true;
  }, []);

  return {
    stageRef,
    scale,
    offset,
    isAnimating,
    isZoomed: scale > 1.02,
    resetZoom,
    applyZoomStep,
    toggleZoomAtPoint,
    consumeSuppressedClick,
    handlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: handleTouchCancel,
      onMouseDown: handleMouseDown,
      onMouseMove: handleMouseMove,
      onMouseUp: handleMouseUp,
      onMouseLeave: handleMouseUp,
      onDoubleClick: handleDoubleClick,
    },
  };
}
