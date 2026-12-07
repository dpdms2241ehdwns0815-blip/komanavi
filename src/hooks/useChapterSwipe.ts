'use client';

import type React from 'react';
import { useCallback, useMemo, useRef } from 'react';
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
  mapEdge?: boolean;
  hScrollEl?: HTMLElement | null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

const CHAPTER_TRANSITION = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';

const IDLE_SWIPE_STATE: SwipeGestureState = {
  mode: 'idle',
  sx: 0,
  sy: 0,
  dx: 0,
  t0: 0,
  pointerId: null,
  source: null,
  mapEdge: false,
  hScrollEl: null,
};

const STRICT_NO_SWIPE_SELECTOR =
  'input, textarea, select, option, [data-no-chapter-swipe="strict"], .leaflet-container, .gm-style';

function findInnerHorizontalScroller(target: HTMLElement | null, isMapEdge: boolean): HTMLElement | null {
  if (!target || isMapEdge) return null;
  const el = target.closest('[data-no-chapter-swipe], .overflow-x-auto') as HTMLElement | null;
  if (!el) return null;
  return el.scrollWidth > el.clientWidth + 2 ? el : null;
}

function shouldYieldToInnerScroller(el: HTMLElement | null | undefined, deltaX: number): boolean {
  if (!el) return false;
  if (deltaX < 0) {
    return el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
  }
  if (deltaX > 0) {
    return el.scrollLeft > 2;
  }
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
  const didSwipeDragRef = useRef(false);
  const wheelSwipeRef = useRef<{ dx: number; lastTs: number; cooldownUntil: number }>({
    dx: 0,
    lastTs: 0,
    cooldownUntil: 0,
  });

  const snapTrack = useCallback((idx: number, animate = true) => {
    const track = trackRef.current;
    if (!track) return;
    const shouldAnimate = animate && !prefersReducedMotion();
    track.style.willChange = shouldAnimate ? 'transform' : '';
    track.style.transition = shouldAnimate ? CHAPTER_TRANSITION : 'none';
    track.style.transform = `translate3d(${-idx * 20}%, 0, 0)`;
    if (shouldAnimate) {
      window.setTimeout(() => {
        if (trackRef.current && swipeState.current.mode === 'idle') {
          trackRef.current.style.willChange = '';
        }
      }, 360);
    }
  }, []);

  const resetSwipeGesture = useCallback(
    (fallbackChapter: number) => {
      if (swipeState.current.mode !== 'idle') {
        swipeState.current = { ...IDLE_SWIPE_STATE };
        didSwipeDragRef.current = false;
        snapTrack(fallbackChapter, true);
      }
    },
    [snapTrack]
  );

  const switchChapter = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(4, idx));
      setActiveChapter(clamped);
      snapTrack(clamped, !tutorialLiveRef.current);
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
        if (didSwipeDragRef.current) {
          e.preventDefault();
          e.stopPropagation();
          didSwipeDragRef.current = false;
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
        swipeState.current = {
          mode: 'pending',
          sx: e.touches[0].clientX,
          sy: e.touches[0].clientY,
          dx: 0,
          t0: Date.now(),
          pointerId: null,
          source: 'touch',
          mapEdge: isMapEdge,
          hScrollEl,
        };
      },
      onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
        if (isOverlaySwipeBlocked()) {
          if (swipeState.current.mode !== 'idle') {
            swipeState.current.mode = 'idle';
            swipeState.current.source = null;
            swipeState.current.hScrollEl = null;
            snapTrack(activeChapter, true);
          }
          return;
        }
        const st = swipeState.current;
        if (st.source !== 'touch' || st.mode === 'idle' || st.mode === 'vertical' || e.touches.length !== 1) return;
        const deltaX = e.touches[0].clientX - st.sx;
        const deltaY = e.touches[0].clientY - st.sy;
        if (st.mode === 'pending') {
          if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) return;
          if (Math.abs(deltaY) > Math.abs(deltaX) * 1.15) {
            st.mode = 'vertical';
            st.hScrollEl = null;
            return;
          }
          if (Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
            if (shouldYieldToInnerScroller(st.hScrollEl, deltaX)) {
              st.mode = 'vertical';
              st.hScrollEl = null;
              return;
            }
            st.mode = 'horizontal';
            st.sx = e.touches[0].clientX;
            st.t0 = Date.now();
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
        if (st.mode === 'horizontal' && trackRef.current && viewportRef.current) {
          const rawDx = e.touches[0].clientX - st.sx;
          st.dx = (activeChapter === 0 && rawDx > 0) || (activeChapter === 4 && rawDx < 0) ? rawDx * 0.28 : rawDx;
          const frameW = viewportRef.current.clientWidth || 360;
          const offsetPct = (st.dx / frameW) * 20;
          trackRef.current.style.transform = `translate3d(${-activeChapter * 20 + offsetPct}%, 0, 0)`;
        }
      },
      onTouchEnd: () => {
        const st = swipeState.current;
        if (st.source !== 'touch') return;
        st.hScrollEl = null;
        if (st.mode !== 'horizontal') {
          st.mode = 'idle';
          st.source = null;
          return;
        }
        st.mode = 'idle';
        st.source = null;
        const frameW = viewportRef.current?.clientWidth || 360;
        const threshold = st.mapEdge ? Math.max(120, frameW * 0.42) : Math.max(48, frameW * 0.14);
        const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
        const fastFlick = Math.abs(st.dx) >= (st.mapEdge ? 52 : 22) && velocity >= 0.28;
        if ((st.dx < -threshold || (st.dx < 0 && fastFlick)) && activeChapter < 4) {
          switchChapter(activeChapter + 1);
        } else if ((st.dx > threshold || (st.dx > 0 && fastFlick)) && activeChapter > 0) {
          switchChapter(activeChapter - 1);
        } else {
          switchChapter(activeChapter);
        }
        st.mapEdge = false;
      },
      onTouchCancel: () => {
        const st = swipeState.current;
        if (st.source !== 'touch') return;
        st.mode = 'idle';
        st.source = null;
        st.mapEdge = false;
        st.hScrollEl = null;
        switchChapter(activeChapter);
      },
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.pointerType === 'touch' || e.button !== 0 || overlayBlocked || isOverlaySwipeBlocked()) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        const target = e.target as HTMLElement;
        const isMapEdge = Boolean(target.closest('[data-map-edge-swipe]'));
        if (!isMapEdge && (relX < 10 || relX > rect.width - 10)) return;
        const allowChapterSwipe = isMapEdge || Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
        if (!allowChapterSwipe && target.closest(STRICT_NO_SWIPE_SELECTOR)) return;
        const hScrollEl = allowChapterSwipe ? null : findInnerHorizontalScroller(target, isMapEdge);
        swipeState.current = {
          mode: 'pending',
          sx: e.clientX,
          sy: e.clientY,
          dx: 0,
          t0: Date.now(),
          pointerId: e.pointerId,
          source: 'pointer',
          mapEdge: isMapEdge,
          hScrollEl,
        };
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (isOverlaySwipeBlocked()) {
          if (swipeState.current.mode !== 'idle') {
            swipeState.current.mode = 'idle';
            swipeState.current.pointerId = null;
            swipeState.current.source = null;
            swipeState.current.hScrollEl = null;
            didSwipeDragRef.current = false;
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
          if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) return;
          if (Math.abs(deltaY) > Math.abs(deltaX) * 1.15) {
            st.mode = 'vertical';
            st.hScrollEl = null;
            return;
          }
          if (Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
            if (shouldYieldToInnerScroller(st.hScrollEl, deltaX)) {
              st.mode = 'vertical';
              st.hScrollEl = null;
              return;
            }
            st.mode = 'horizontal';
            st.sx = e.clientX;
            st.t0 = Date.now();
            didSwipeDragRef.current = true;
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
        if (st.mode === 'horizontal' && trackRef.current && viewportRef.current) {
          const rawDx = e.clientX - st.sx;
          st.dx = (activeChapter === 0 && rawDx > 0) || (activeChapter === 4 && rawDx < 0) ? rawDx * 0.28 : rawDx;
          const frameW = viewportRef.current.clientWidth || 360;
          const offsetPct = (st.dx / frameW) * 20;
          trackRef.current.style.transform = `translate3d(${-activeChapter * 20 + offsetPct}%, 0, 0)`;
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
        if (!wasHorizontal) {
          didSwipeDragRef.current = false;
          return;
        }
        setTimeout(() => {
          didSwipeDragRef.current = false;
        }, 80);
        const frameW = viewportRef.current?.clientWidth || 360;
        const threshold = st.mapEdge ? Math.max(120, frameW * 0.42) : Math.max(48, frameW * 0.14);
        const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
        const fastFlick = Math.abs(st.dx) >= (st.mapEdge ? 52 : 22) && velocity >= 0.28;
        if ((st.dx < -threshold || (st.dx < 0 && fastFlick)) && activeChapter < 4) {
          switchChapter(activeChapter + 1);
        } else if ((st.dx > threshold || (st.dx > 0 && fastFlick)) && activeChapter > 0) {
          switchChapter(activeChapter - 1);
        } else {
          switchChapter(activeChapter);
        }
        st.mapEdge = false;
      },
      onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
        const st = swipeState.current;
        if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
        st.mode = 'idle';
        st.pointerId = null;
        st.source = null;
        didSwipeDragRef.current = false;
        switchChapter(activeChapter);
      },
    }),
    [activeChapter, overlayBlocked, snapTrack, switchChapter]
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
