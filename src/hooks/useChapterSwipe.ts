'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  SPRING_CURVE,
  classifySwipeVector,
  computeEdgeRubberBand,
  computeSpringSnapDuration,
  prefersReducedMotion,
} from '@/lib/gesturePhysics';
import { setNativeMapChapterSliding } from '@/lib/nativeGoogleMaps';
import { isOverlaySwipeBlocked } from '@/lib/overlayNavigation';

interface UseChapterSwipeOptions {
  activeChapter: number;
  setActiveChapter: React.Dispatch<React.SetStateAction<number>>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  reloadLocalReadPreferences: () => void;
  overlayBlocked: boolean;
}

interface SwipeGestureState {
  mode: 'idle' | 'pending' | 'horizontal' | 'vertical';
  sx: number;
  sy: number;
  dx: number;
  t0: number;
  pointerId: number | null;
  source: 'touch' | 'pointer' | null;
  frameW: number;
  mapEdge?: boolean;
  hScrollEl?: HTMLElement | null;
  hScrollCanLeft?: boolean;
  hScrollCanRight?: boolean;
}

const IDLE_SWIPE_STATE: SwipeGestureState = {
  mode: 'idle',
  sx: 0,
  sy: 0,
  dx: 0,
  t0: 0,
  pointerId: null,
  source: null,
  frameW: 360,
  mapEdge: false,
  hScrollEl: null,
  hScrollCanLeft: false,
  hScrollCanRight: false,
};

const STRICT_NO_SWIPE_SELECTOR =
  'input, textarea, select, option, [data-no-chapter-swipe="strict"], .leaflet-container, .gm-style';

const INNER_SCROLLER_EDGE_TOLERANCE_PX = 6;

function findInnerHorizontalScroller(target: HTMLElement | null, isMapEdge: boolean): HTMLElement | null {
  if (!target || isMapEdge) return null;
  const el = target.closest('[data-no-chapter-swipe], .overflow-x-auto') as HTMLElement | null;
  if (!el) return null;
  return el.scrollWidth > el.clientWidth + 2 ? el : null;
}

function getInnerScrollerMoveFlags(el: HTMLElement | null | undefined): { canLeft: boolean; canRight: boolean } {
  if (!el) return { canLeft: false, canRight: false };
  return {
    canLeft: el.scrollLeft > INNER_SCROLLER_EDGE_TOLERANCE_PX,
    canRight: el.scrollLeft + el.clientWidth < el.scrollWidth - INNER_SCROLLER_EDGE_TOLERANCE_PX,
  };
}

function shouldYieldToInnerScroller(el: HTMLElement | null | undefined, deltaX: number): boolean {
  if (!el) return false;
  const { canLeft, canRight } = getInnerScrollerMoveFlags(el);
  if (deltaX < 0) return canRight;
  if (deltaX > 0) return canLeft;
  return false;
}

/** Manages horizontal chapter carousel snapping and touch/pointer/wheel swipe navigation. */
export function useChapterSwipe({
  activeChapter,
  setActiveChapter,
  tutorialLiveRef,
  reloadLocalReadPreferences,
  overlayBlocked,
}: UseChapterSwipeOptions) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const swipeState = useRef<SwipeGestureState>({ ...IDLE_SWIPE_STATE });
  const suppressClickUntilRef = useRef(0);
  const moveRafRef = useRef<number | null>(null);
  const pendingTrackXRef = useRef<number | null>(null);
  const slideIdleTimerRef = useRef<number | null>(null);
  const wheelSwipeRef = useRef<{ dx: number; lastTs: number; cooldownUntil: number }>({
    dx: 0,
    lastTs: 0,
    cooldownUntil: 0,
  });

  const cancelPendingMoveRaf = useCallback(() => {
    if (moveRafRef.current !== null) {
      window.cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    pendingTrackXRef.current = null;
  }, []);

  const beginChapterSlide = useCallback((clearAfterMs?: number) => {
    if (slideIdleTimerRef.current !== null) {
      window.clearTimeout(slideIdleTimerRef.current);
      slideIdleTimerRef.current = null;
    }
    setNativeMapChapterSliding(true);
    if (typeof clearAfterMs === 'number') {
      slideIdleTimerRef.current = window.setTimeout(() => {
        slideIdleTimerRef.current = null;
        setNativeMapChapterSliding(false);
      }, Math.max(0, clearAfterMs));
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingMoveRaf();
      if (slideIdleTimerRef.current !== null) {
        window.clearTimeout(slideIdleTimerRef.current);
        slideIdleTimerRef.current = null;
      }
      setNativeMapChapterSliding(false);
    };
  }, [cancelPendingMoveRaf]);

  const scheduleTrackTranslate = useCallback((pct: number) => {
    pendingTrackXRef.current = pct;
    if (moveRafRef.current !== null) return;
    moveRafRef.current = window.requestAnimationFrame(() => {
      moveRafRef.current = null;
      const targetPct = pendingTrackXRef.current;
      pendingTrackXRef.current = null;
      if (targetPct !== null && trackRef.current) {
        trackRef.current.style.transform = `translate3d(${targetPct}%, 0, 0)`;
      }
    });
  }, []);

  const snapTrack = useCallback((idx: number, animate = true, durationMs = 210) => {
    cancelPendingMoveRaf();
    const track = trackRef.current;
    if (!track) return;
    const shouldAnimate = animate && !prefersReducedMotion();
    const safeDur = Math.max(150, Math.min(420, Math.round(durationMs)));
    if (shouldAnimate) {
      beginChapterSlide(safeDur + 30);
    } else {
      if (slideIdleTimerRef.current !== null) {
        window.clearTimeout(slideIdleTimerRef.current);
        slideIdleTimerRef.current = null;
      }
      setNativeMapChapterSliding(false);
    }
    track.style.willChange = shouldAnimate ? 'transform' : '';
    track.style.transition = shouldAnimate ? `transform ${safeDur}ms ${SPRING_CURVE}` : 'none';
    track.style.transform = `translate3d(${-idx * 20}%, 0, 0)`;
    if (shouldAnimate) {
      window.setTimeout(() => {
        if (trackRef.current && swipeState.current.mode === 'idle') {
          trackRef.current.style.willChange = '';
        }
      }, safeDur + 40);
    }
  }, [beginChapterSlide, cancelPendingMoveRaf]);

  const resetSwipeGesture = useCallback(
    (fallbackChapter: number) => {
      suppressClickUntilRef.current = 0;
      if (swipeState.current.mode !== 'idle') {
        swipeState.current = { ...IDLE_SWIPE_STATE };
        snapTrack(fallbackChapter, true);
      }
    },
    [snapTrack]
  );

  // Guarantee interrupted swipes (overlay opened, app backgrounded, window focus lost) never leave
  // clicks suppressed or the chapter track wedged mid-drag.
  useEffect(() => {
    if (overlayBlocked) {
      resetSwipeGesture(activeChapter);
    }
  }, [overlayBlocked, activeChapter, resetSwipeGesture]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const handleInterrupt = () => {
      resetSwipeGesture(activeChapter);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        resetSwipeGesture(activeChapter);
      }
    };
    window.addEventListener('blur', handleInterrupt);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', handleInterrupt);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeChapter, resetSwipeGesture]);

  const switchChapter = useCallback(
    (idx: number, snapDurationMs = 310) => {
      const clamped = Math.max(0, Math.min(4, idx));
      setActiveChapter(clamped);
      const effectiveDur = tutorialLiveRef.current ? Math.max(340, snapDurationMs) : snapDurationMs;
      snapTrack(clamped, true, effectiveDur);
      if (!tutorialLiveRef.current) reloadLocalReadPreferences();
    },
    [setActiveChapter, snapTrack, tutorialLiveRef, reloadLocalReadPreferences]
  );

  const chapterViewportProps = useMemo(
    () => ({
      onScroll: (e: React.UIEvent<HTMLElement>) => {
        if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
      },
      onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
        if (suppressClickUntilRef.current > 0) {
          const active = Date.now() < suppressClickUntilRef.current;
          suppressClickUntilRef.current = 0;
          if (active) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },
      onWheel: (e: React.WheelEvent<HTMLElement>) => {
        if (overlayBlocked || isOverlaySwipeBlocked()) return;
        const target = e.target as HTMLElement;
        const allowChapterSwipe = Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
        if (!allowChapterSwipe && target.closest(STRICT_NO_SWIPE_SELECTOR)) return;
        const hScroll = findInnerHorizontalScroller(target, false);
        if (hScroll && shouldYieldToInnerScroller(hScroll, -e.deltaX)) return;
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.25 || Math.abs(e.deltaX) < 6) return;
        const now = Date.now();
        const w = wheelSwipeRef.current;
        if (now < w.cooldownUntil) return;
        if (now - w.lastTs > 260) w.dx = 0;
        w.lastTs = now;
        w.dx += e.deltaX;
        if (Math.abs(w.dx) >= 48) {
          const dir = w.dx > 0 ? 1 : -1;
          w.dx = 0;
          w.cooldownUntil = now + 420;
          switchChapter(activeChapter + dir);
        }
      },
      onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
        suppressClickUntilRef.current = 0;
        if (e.touches.length !== 1 || overlayBlocked || isOverlaySwipeBlocked()) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.touches[0].clientX - rect.left;
        const target = e.target as HTMLElement;
        const isMapEdge = Boolean(target.closest('[data-map-edge-swipe]'));
        // Guard screen left/right 10px edges for OS back gesture (except intentional map edge rail inside viewport)
        if (!isMapEdge && (relX < 10 || relX > rect.width - 10)) return;
        const allowChapterSwipe = isMapEdge || Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
        if (!allowChapterSwipe && target.closest(STRICT_NO_SWIPE_SELECTOR)) return;
        const hScrollEl = allowChapterSwipe ? null : findInnerHorizontalScroller(target, isMapEdge);
        const hScrollFlags = getInnerScrollerMoveFlags(hScrollEl);
        if (hScrollEl && !hScrollFlags.canRight) {
          const maxScroll = Math.max(0, hScrollEl.scrollWidth - hScrollEl.clientWidth);
          if (hScrollEl.scrollLeft < maxScroll) {
            hScrollEl.scrollLeft = maxScroll;
          }
        }
        swipeState.current = {
          mode: 'pending',
          sx: e.touches[0].clientX,
          sy: e.touches[0].clientY,
          dx: 0,
          t0: Date.now(),
          pointerId: null,
          source: 'touch',
          frameW: rect.width || viewportRef.current?.clientWidth || 360,
          mapEdge: isMapEdge,
          hScrollEl,
          hScrollCanLeft: hScrollFlags.canLeft,
          hScrollCanRight: hScrollFlags.canRight,
        };
      },
      onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
        if (isOverlaySwipeBlocked()) {
          if (swipeState.current.mode !== 'idle') {
            swipeState.current = { ...IDLE_SWIPE_STATE };
            suppressClickUntilRef.current = 0;
            snapTrack(activeChapter, true);
          }
          return;
        }
        const st = swipeState.current;
        if (st.source !== 'touch' || st.mode === 'idle' || st.mode === 'vertical') return;
        if (e.touches.length !== 1) {
          if (st.mode === 'horizontal') {
            swipeState.current = { ...IDLE_SWIPE_STATE };
            suppressClickUntilRef.current = 0;
            snapTrack(activeChapter, true);
          }
          return;
        }
        const deltaX = e.touches[0].clientX - st.sx;
        const deltaY = e.touches[0].clientY - st.sy;
        if (st.mode === 'pending') {
          const axis = classifySwipeVector(deltaX, deltaY, st.mapEdge ? 8 : 12);
          if (axis === 'pending') return;
          if (axis === 'horizontal') {
            if ((deltaX < 0 && st.hScrollCanRight) || (deltaX > 0 && st.hScrollCanLeft)) {
              st.mode = 'vertical';
              st.hScrollEl = null;
              st.hScrollCanLeft = false;
              st.hScrollCanRight = false;
              return;
            }
            st.mode = 'horizontal';
            beginChapterSlide();
            suppressClickUntilRef.current = Date.now() + 260;
            if (trackRef.current) {
              trackRef.current.style.transition = 'none';
              trackRef.current.style.willChange = 'transform';
            }
          } else {
            st.mode = 'vertical';
            st.hScrollEl = null;
            return;
          }
        }
        if (st.mode === 'horizontal' && trackRef.current) {
          suppressClickUntilRef.current = Date.now() + 260;
          const rawDx = e.touches[0].clientX - st.sx;
          const isEdge = (activeChapter === 0 && rawDx > 0) || (activeChapter === 4 && rawDx < 0);
          st.dx = isEdge ? computeEdgeRubberBand(rawDx, 68) : rawDx;
          const offsetPct = (st.dx / (st.frameW || 360)) * 20;
          scheduleTrackTranslate(-activeChapter * 20 + offsetPct);
        }
      },
      onTouchEnd: () => {
        const st = swipeState.current;
        if (st.source !== 'touch') {
          suppressClickUntilRef.current = 0;
          return;
        }
        st.hScrollEl = null;
        st.hScrollCanLeft = false;
        st.hScrollCanRight = false;
        if (st.mode !== 'horizontal') {
          st.mode = 'idle';
          st.source = null;
          suppressClickUntilRef.current = 0;
          return;
        }
        st.mode = 'idle';
        st.source = null;
        const frameW = st.frameW || 360;
        const threshold = st.mapEdge ? Math.max(56, frameW * 0.17) : Math.max(44, frameW * 0.14);
        const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
        const fastFlick = Math.abs(st.dx) >= (st.mapEdge ? 24 : 20) && velocity >= (st.mapEdge ? 0.22 : 0.25);
        const remainingPx = Math.max(60, frameW - Math.abs(st.dx));
        const snapMs = computeSpringSnapDuration(remainingPx, velocity, 200, 340);
        if ((st.dx < -threshold || (st.dx < 0 && fastFlick)) && activeChapter < 4) {
          switchChapter(activeChapter + 1, snapMs);
        } else if ((st.dx > threshold || (st.dx > 0 && fastFlick)) && activeChapter > 0) {
          switchChapter(activeChapter - 1, snapMs);
        } else {
          switchChapter(activeChapter, snapMs);
        }
        st.mapEdge = false;
        suppressClickUntilRef.current = Date.now() + 100;
      },
      onTouchCancel: () => {
        const st = swipeState.current;
        suppressClickUntilRef.current = 0;
        if (st.source !== 'touch') return;
        st.mode = 'idle';
        st.source = null;
        st.mapEdge = false;
        st.hScrollEl = null;
        st.hScrollCanLeft = false;
        st.hScrollCanRight = false;
        switchChapter(activeChapter);
      },
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        suppressClickUntilRef.current = 0;
        if (e.pointerType === 'touch' || e.button !== 0 || overlayBlocked || isOverlaySwipeBlocked()) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        const target = e.target as HTMLElement;
        const isMapEdge = Boolean(target.closest('[data-map-edge-swipe]'));
        if (!isMapEdge && (relX < 10 || relX > rect.width - 10)) return;
        const allowChapterSwipe = isMapEdge || Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
        if (!allowChapterSwipe && target.closest(STRICT_NO_SWIPE_SELECTOR)) return;
        const hScrollEl = allowChapterSwipe ? null : findInnerHorizontalScroller(target, isMapEdge);
        const hScrollFlags = getInnerScrollerMoveFlags(hScrollEl);
        swipeState.current = {
          mode: 'pending',
          sx: e.clientX,
          sy: e.clientY,
          dx: 0,
          t0: Date.now(),
          pointerId: e.pointerId,
          source: 'pointer',
          frameW: rect.width || viewportRef.current?.clientWidth || 360,
          mapEdge: isMapEdge,
          hScrollEl,
          hScrollCanLeft: hScrollFlags.canLeft,
          hScrollCanRight: hScrollFlags.canRight,
        };
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (isOverlaySwipeBlocked()) {
          if (swipeState.current.mode !== 'idle') {
            swipeState.current = { ...IDLE_SWIPE_STATE };
            suppressClickUntilRef.current = 0;
            snapTrack(activeChapter, true);
          }
          return;
        }
        const st = swipeState.current;
        if (st.source !== 'pointer' || st.pointerId !== e.pointerId || st.mode === 'idle' || st.mode === 'vertical') {
          return;
        }
        const deltaX = e.clientX - st.sx;
        const deltaY = e.clientY - st.sy;
        if (st.mode === 'pending') {
          const axis = classifySwipeVector(deltaX, deltaY, st.mapEdge ? 8 : 12);
          if (axis === 'pending') return;
          if (axis === 'horizontal') {
            if ((deltaX < 0 && st.hScrollCanRight) || (deltaX > 0 && st.hScrollCanLeft)) {
              st.mode = 'vertical';
              st.hScrollEl = null;
              st.hScrollCanLeft = false;
              st.hScrollCanRight = false;
              return;
            }
            st.mode = 'horizontal';
            beginChapterSlide();
            suppressClickUntilRef.current = Date.now() + 260;
            if (trackRef.current) {
              trackRef.current.style.transition = 'none';
              trackRef.current.style.willChange = 'transform';
            }
          } else {
            st.mode = 'vertical';
            st.hScrollEl = null;
            return;
          }
        }
        if (st.mode === 'horizontal' && trackRef.current) {
          suppressClickUntilRef.current = Date.now() + 260;
          const rawDx = e.clientX - st.sx;
          const isEdge = (activeChapter === 0 && rawDx > 0) || (activeChapter === 4 && rawDx < 0);
          st.dx = isEdge ? computeEdgeRubberBand(rawDx, 68) : rawDx;
          const offsetPct = (st.dx / (st.frameW || 360)) * 20;
          scheduleTrackTranslate(-activeChapter * 20 + offsetPct);
        }
      },
      onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
        const st = swipeState.current;
        if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
        const wasHorizontal = st.mode === 'horizontal';
        st.mode = 'idle';
        st.pointerId = null;
        st.source = null;
        st.hScrollEl = null;
        st.hScrollCanLeft = false;
        st.hScrollCanRight = false;
        if (!wasHorizontal) {
          suppressClickUntilRef.current = 0;
          return;
        }
        suppressClickUntilRef.current = Date.now() + 100;
        const frameW = st.frameW || 360;
        const threshold = st.mapEdge ? Math.max(56, frameW * 0.17) : Math.max(44, frameW * 0.14);
        const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
        const fastFlick = Math.abs(st.dx) >= (st.mapEdge ? 24 : 20) && velocity >= (st.mapEdge ? 0.22 : 0.25);
        const remainingPx = Math.max(60, frameW - Math.abs(st.dx));
        const snapMs = computeSpringSnapDuration(remainingPx, velocity, 200, 340);
        if ((st.dx < -threshold || (st.dx < 0 && fastFlick)) && activeChapter < 4) {
          switchChapter(activeChapter + 1, snapMs);
        } else if ((st.dx > threshold || (st.dx > 0 && fastFlick)) && activeChapter > 0) {
          switchChapter(activeChapter - 1, snapMs);
        } else {
          switchChapter(activeChapter, snapMs);
        }
        st.mapEdge = false;
      },
      onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
        const st = swipeState.current;
        if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
        st.mode = 'idle';
        st.pointerId = null;
        st.source = null;
        st.hScrollEl = null;
        st.hScrollCanLeft = false;
        st.hScrollCanRight = false;
        suppressClickUntilRef.current = 0;
        switchChapter(activeChapter);
      },
    }),
    [activeChapter, beginChapterSlide, overlayBlocked, scheduleTrackTranslate, snapTrack, switchChapter]
  );

  return {
    viewportRef,
    trackRef,
    snapTrack,
    switchChapter,
    resetSwipeGesture,
    chapterViewportProps,
  };
}
