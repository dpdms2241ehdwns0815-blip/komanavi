'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type ProgressiveDirection = 'forward' | 'reverse';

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
  const [visibleCount, setVisibleCount] = useState(initialCount);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const prevResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setVisibleCount(initialCount);
    }
  }, [resetKey, initialCount]);

  const loadMore = useCallback(() => {
    setVisibleCount((prev) => Math.min(items.length, prev + step));
  }, [items.length, step]);

  const windowSlice = useMemo(
    () => sliceProgressiveWindow(items, visibleCount, direction),
    [items, visibleCount, direction]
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
    sentinelRef,
  };
}
