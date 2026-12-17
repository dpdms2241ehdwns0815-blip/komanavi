'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type ProgressiveDirection = 'forward' | 'reverse';

export interface VirtualWindowParams {
  totalCount: number;
  itemHeights?: readonly number[];
  estimatedHeight?: number;
  scrollTop: number;
  viewportHeight: number;
  overscanPx?: number;
  minItemsToVirtualize?: number;
}

export interface VirtualWindowRange {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  totalHeightPx: number;
  isVirtualized: boolean;
}

/**
 * Pure binary-search virtual range calculator for long variable-height lists.
 * Below `minItemsToVirtualize`, returns the full range with zero spacers.
 */
export function computeVirtualWindow({
  totalCount,
  itemHeights,
  estimatedHeight = 96,
  scrollTop,
  viewportHeight,
  overscanPx = 720,
  minItemsToVirtualize = 45,
}: VirtualWindowParams): VirtualWindowRange {
  if (totalCount <= 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      totalHeightPx: 0,
      isVirtualized: false,
    };
  }
  if (totalCount <= minItemsToVirtualize) {
    return {
      startIndex: 0,
      endIndex: totalCount,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      totalHeightPx: totalCount * estimatedHeight,
      isVirtualized: false,
    };
  }

  const safeEst = Math.max(24, estimatedHeight);
  const offsets = new Float64Array(totalCount + 1);
  for (let i = 0; i < totalCount; i++) {
    const h = itemHeights && itemHeights[i] && itemHeights[i] > 0 ? itemHeights[i] : safeEst;
    offsets[i + 1] = offsets[i] + h;
  }
  const totalHeightPx = offsets[totalCount];
  const minY = Math.max(0, scrollTop - overscanPx);
  const maxY = Math.max(0, scrollTop + Math.max(320, viewportHeight) + overscanPx);

  // Lower-bound binary search for first visible item
  let lo = 0;
  let hi = totalCount - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1] < minY) lo = mid + 1;
    else hi = mid;
  }
  const startIndex = lo;

  // Binary search for last visible item
  let rLo = startIndex;
  let rHi = totalCount - 1;
  while (rLo < rHi) {
    const mid = (rLo + rHi + 1) >>> 1;
    if (offsets[mid] <= maxY) rLo = mid;
    else rHi = mid - 1;
  }
  const endIndex = Math.min(totalCount, rLo + 1);

  return {
    startIndex,
    endIndex,
    topSpacerPx: Math.round(offsets[startIndex]),
    bottomSpacerPx: Math.max(0, Math.round(totalHeightPx - offsets[endIndex])),
    totalHeightPx: Math.round(totalHeightPx),
    isVirtualized: true,
  };
}

function findNearestScrollContainer(el: HTMLElement | null): HTMLElement | null {
  if (typeof window === 'undefined') return null;
  let cur = el?.parentElement ?? null;
  while (cur && cur !== document.body) {
    const style = window.getComputedStyle(cur);
    if (/(auto|scroll)/.test(style.overflowY)) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

interface UseVirtualListWindowOptions<T = unknown> {
  estimatedHeight?: number;
  overscanPx?: number;
  minItemsToVirtualize?: number;
  resetKey?: string | number | null;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  getItemKey?: (item: T, index: number) => string | number;
}

/**
 * Bidirectional DOM virtualization hook that mounts only visible rows + overscan
 * when item count exceeds `minItemsToVirtualize`, keeping node count flat for 500+ items.
 */
export function useVirtualListWindow<T>(
  items: readonly T[],
  {
    estimatedHeight = 96,
    overscanPx = 720,
    minItemsToVirtualize = 45,
    resetKey = null,
    scrollContainerRef,
    getItemKey,
  }: UseVirtualListWindowOptions<T> = {}
) {
  const listWrapperRef = useRef<HTMLDivElement | null>(null);
  const measuredHeightsByKeyRef = useRef<Map<string, number>>(new Map());
  const itemKeysRef = useRef<string[]>([]);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const rowNodeKeyMapRef = useRef<WeakMap<Element, string>>(new WeakMap());
  const [viewportMetrics, setViewportMetrics] = useState({ scrollTop: 0, viewportHeight: 844 });
  const [measureVersion, setMeasureVersion] = useState(0);

  const prevWindowResetKeyRef = useRef(resetKey);

  const itemKeys = useMemo(
    () =>
      items.map((item, idx) =>
        getItemKey ? String(getItemKey(item, idx)) : `__idx_${idx}`
      ),
    [items, getItemKey]
  );
  itemKeysRef.current = itemKeys;

  useEffect(() => {
    if (prevWindowResetKeyRef.current !== resetKey) {
      prevWindowResetKeyRef.current = resetKey;
      measuredHeightsByKeyRef.current.clear();
      setViewportMetrics((prev) => ({ ...prev, scrollTop: 0 }));
    }
  }, [resetKey]);

  useEffect(() => {
    const scroller = scrollContainerRef?.current ?? findNearestScrollContainer(listWrapperRef.current);
    if (!scroller) return;

    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const wrapper = listWrapperRef.current;
      const scrollerRect = scroller.getBoundingClientRect();
      const wrapperOffsetTop = wrapper
        ? wrapper.getBoundingClientRect().top - scrollerRect.top + scroller.scrollTop
        : 0;
      const nextScrollTop = Math.max(0, scroller.scrollTop - wrapperOffsetTop);
      const nextViewportHeight = scroller.clientHeight || 844;
      setViewportMetrics((prev) =>
        Math.abs(prev.scrollTop - nextScrollTop) < 28 && Math.abs(prev.viewportHeight - nextViewportHeight) < 8
          ? prev
          : { scrollTop: nextScrollTop, viewportHeight: nextViewportHeight }
      );
    };

    const scheduleMeasure = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    scroller.addEventListener('scroll', scheduleMeasure, { passive: true });
    let containerObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      containerObserver = new ResizeObserver(scheduleMeasure);
      containerObserver.observe(scroller);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scroller.removeEventListener('scroll', scheduleMeasure);
      containerObserver?.disconnect();
    };
  }, [scrollContainerRef, items.length, resetKey]);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let dirtyRaf = 0;
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const key = rowNodeKeyMapRef.current.get(entry.target);
        if (!key) continue;
        const nextH = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
        const prevH = measuredHeightsByKeyRef.current.get(key) ?? 0;
        if (nextH > 0 && Math.abs(prevH - nextH) > 2) {
          measuredHeightsByKeyRef.current.set(key, nextH);
          changed = true;
        }
      }
      if (changed && !dirtyRaf) {
        dirtyRaf = window.requestAnimationFrame(() => {
          dirtyRaf = 0;
          setMeasureVersion((v) => v + 1);
        });
      }
    });
    resizeObserverRef.current = ro;
    return () => {
      if (dirtyRaf) window.cancelAnimationFrame(dirtyRaf);
      ro.disconnect();
      resizeObserverRef.current = null;
    };
  }, []);

  const measureRowRef = useCallback(
    (absoluteIndex: number) => (node: HTMLElement | null) => {
      const ro = resizeObserverRef.current;
      if (!node) return;
      const key = itemKeysRef.current[absoluteIndex];
      if (!key) return;
      rowNodeKeyMapRef.current.set(node, key);
      const h = Math.round(node.getBoundingClientRect().height);
      if (h > 0 && Math.abs((measuredHeightsByKeyRef.current.get(key) ?? 0) - h) > 2) {
        measuredHeightsByKeyRef.current.set(key, h);
      }
      ro?.observe(node);
    },
    []
  );

  const windowRange = useMemo(() => {
    void measureVersion;
    const heights = itemKeys.map((key) => measuredHeightsByKeyRef.current.get(key) ?? 0);
    return computeVirtualWindow({
      totalCount: items.length,
      itemHeights: heights,
      estimatedHeight,
      scrollTop: viewportMetrics.scrollTop,
      viewportHeight: viewportMetrics.viewportHeight,
      overscanPx,
      minItemsToVirtualize,
    });
  }, [
    measureVersion,
    items.length,
    itemKeys,
    estimatedHeight,
    viewportMetrics.scrollTop,
    viewportMetrics.viewportHeight,
    overscanPx,
    minItemsToVirtualize,
  ]);

  const virtualItems = useMemo(
    () =>
      windowRange.isVirtualized
        ? items.slice(windowRange.startIndex, windowRange.endIndex)
        : (items as T[]),
    [items, windowRange.isVirtualized, windowRange.startIndex, windowRange.endIndex]
  );

  return {
    listWrapperRef,
    virtualItems,
    startIndex: windowRange.startIndex,
    endIndex: windowRange.endIndex,
    topSpacerPx: windowRange.topSpacerPx,
    bottomSpacerPx: windowRange.bottomSpacerPx,
    isVirtualized: windowRange.isVirtualized,
    measureRowRef,
  };
}

/** Pure slicing helper shared by forward feeds and reverse chat message lists. */
export function sliceProgressiveWindow<T>(
  items: readonly T[],
  visibleCount: number,
  direction: ProgressiveDirection = 'forward'
): { visibleItems: T[]; hiddenCount: number; hasMore: boolean } {
  const safeLimit = Math.max(1, Math.floor(visibleCount));
  if (items.length <= safeLimit) {
    return {
      visibleItems: items as T[],
      hiddenCount: 0,
      hasMore: false,
    };
  }
  const visibleItems =
    direction === 'reverse'
      ? items.slice(items.length - safeLimit)
      : items.slice(0, safeLimit);
  return {
    visibleItems,
    hiddenCount: items.length - visibleItems.length,
    hasMore: true,
  };
}

interface UseProgressiveListOptions {
  initialCount?: number;
  step?: number;
  direction?: ProgressiveDirection;
  resetKey?: string | number | null;
}

/**
 * Progressively expands long lists (feeds, boards, chats) using IntersectionObserver
 * to keep initial DOM node counts bounded on mobile WebViews.
 */
export function useProgressiveList<T>(
  items: readonly T[],
  {
    initialCount = 30,
    step = 25,
    direction = 'forward',
    resetKey = null,
  }: UseProgressiveListOptions = {}
) {
  const [activeResetKey, setActiveResetKey] = useState(resetKey);
  const [visibleCount, setVisibleCount] = useState(initialCount);
  const [reverseBaselineLen, setReverseBaselineLen] = useState(() =>
    direction === 'reverse' ? items.length : 0
  );
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeResetKey !== resetKey) {
      setActiveResetKey(resetKey);
      setVisibleCount(initialCount);
      setReverseBaselineLen(direction === 'reverse' ? items.length : 0);
      return;
    }
    const prevLen = reverseBaselineLen;
    if (direction === 'reverse' && prevLen !== items.length) {
      // For reverse chat lists, sending or receiving new messages must grow the window
      // instead of pushing older currently-visible messages out of the top of the thread.
      if (direction === 'reverse' && prevLen > 0 && items.length > prevLen) {
        const delta = items.length - prevLen;
        if (delta <= 20) {
          setVisibleCount((prev) => Math.min(items.length, prev + delta));
        }
      }
      setReverseBaselineLen(items.length);
    }
  }, [activeResetKey, resetKey, initialCount, direction, items.length, reverseBaselineLen]);

  const loadMore = useCallback(() => {
    setVisibleCount((prev) => Math.min(items.length, prev + step));
  }, [items.length, step]);

  const ensureVisibleCount = useCallback(
    (minCount: number) => {
      setVisibleCount((prev) => Math.min(items.length, Math.max(prev, minCount)));
    },
    [items.length]
  );

  // Reflect reverse chat additions on the exact same render frame so the oldest
  // visible message never flashes out of view even for 1 frame.
  const liveReverseDelta =
    direction === 'reverse' &&
    activeResetKey === resetKey &&
    reverseBaselineLen > 0 &&
    items.length > reverseBaselineLen &&
    items.length - reverseBaselineLen <= 20
      ? items.length - reverseBaselineLen
      : 0;
  const effectiveVisibleCount =
    (activeResetKey !== resetKey ? initialCount : visibleCount) + liveReverseDelta;

  const windowSlice = useMemo(
    () => sliceProgressiveWindow(items, effectiveVisibleCount, direction),
    [items, effectiveVisibleCount, direction]
  );

  // Auto-load next batch for forward-scrolling lists when sentinel approaches viewport
  useEffect(() => {
    if (direction !== 'forward' || !windowSlice.hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(items.length, prev + step));
        }
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [direction, windowSlice.hasMore, items.length, step]);

  return {
    visibleItems: windowSlice.visibleItems,
    hiddenCount: windowSlice.hiddenCount,
    hasMore: windowSlice.hasMore,
    loadMore,
    ensureVisibleCount,
    sentinelRef,
  };
}
