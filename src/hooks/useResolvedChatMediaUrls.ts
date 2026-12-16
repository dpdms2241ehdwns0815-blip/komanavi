'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getChatMediaCachedUrlSync, getChatMediaSignedUrl } from '@/lib/chatMediaService';
import { isPrivateChatMediaExpired } from '@/lib/media/mediaUploadClient';

export function isDirectPlayableMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:');
}

/**
 * Resolves persisted `r2chat:...` keys and Supabase Storage paths into temporary
 * playable/displayable URLs (LRU blob URLs or signed URLs) keyed by the canonical ref.
 *
 * - Frame-1 sync hydration from in-memory cache (`getChatMediaCachedUrlSync`) so already
 *   cached / pre-warmed / just-sent photos paint at 0ms without a blank frame.
 * - Independent per-ref resolution so fast IndexedDB hits render immediately (~5ms)
 *   without waiting for slower uncached network images in the same room.
 */
export function useResolvedChatMediaState(
  rawRefs: ReadonlyArray<string | null | undefined>,
  options?: { preferThumb?: boolean; userId?: string | null }
): {
  resolvedMap: Record<string, string>;
  progressMap: Record<string, number>;
  failedMap: Record<string, boolean>;
  expiredMap: Record<string, boolean>;
  retryRef: (ref: string) => void;
} {
  const preferThumb = options?.preferThumb ?? true;
  const userId = options?.userId ?? null;
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [failedMap, setFailedMap] = useState<Record<string, boolean>>({});
  const [expiredMap, setExpiredMap] = useState<Record<string, boolean>>({});
  const [retryTick, setRetryTick] = useState(0);
  const inFlightRef = useRef<Set<string>>(new Set());
  const failedAtRef = useRef<Map<string, number>>(new Map());
  const mountedRef = useRef(true);

  const retryRef = useCallback((ref: string) => {
    if (!ref) return;
    failedAtRef.current.delete(ref);
    setFailedMap((prev) => {
      if (!prev[ref]) return prev;
      const next = { ...prev };
      delete next[ref];
      return next;
    });
    setProgressMap((prev) => ({ ...prev, [ref]: 5 }));
    setRetryTick((t) => t + 1);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const rawRefsSignature = rawRefs.filter((r): r is string => Boolean(r)).join('\0');
  const stableRefs = useMemo(
    () => (rawRefsSignature ? rawRefsSignature.split('\0') : []),
    [rawRefsSignature]
  );

  const syncResolved = useMemo(() => {
    const hits: Record<string, string> = {};
    for (const ref of stableRefs) {
      if (!ref || isDirectPlayableMediaUrl(ref)) continue;
      const cached = getChatMediaCachedUrlSync(ref, { preferThumb });
      if (cached && isDirectPlayableMediaUrl(cached)) {
        hits[ref] = cached;
      }
    }
    return hits;
  }, [stableRefs, preferThumb]);

  const mergedMap = useMemo(() => {
    if (Object.keys(syncResolved).length === 0) return resolvedMap;
    return { ...syncResolved, ...resolvedMap };
  }, [syncResolved, resolvedMap]);

  const pendingRefs = useMemo(() => {
    const unique = new Set<string>();
    for (const ref of stableRefs) {
      if (!ref || isDirectPlayableMediaUrl(ref)) continue;
      if (mergedMap[ref]) continue;
      unique.add(ref);
    }
    return Array.from(unique);
  }, [stableRefs, mergedMap]);

  useEffect(() => {
    const now = Date.now();
    const toFetch = pendingRefs.filter((ref) => {
      if (inFlightRef.current.has(ref)) return false;
      const failedAt = failedAtRef.current.get(ref);
      return !(failedAt && now - failedAt < 15_000);
    });
    if (toFetch.length === 0) return;

    toFetch.forEach((ref) => {
      inFlightRef.current.add(ref);
      let settled = false;
      // Delay revealing the spinner briefly so fast IndexedDB disk hits (~2-20ms) paint silently with 0 flash.
      const spinnerTimer =
        typeof window !== 'undefined'
          ? window.setTimeout(() => {
              if (!settled && mountedRef.current) {
                setProgressMap((prev) => (prev[ref] !== undefined ? prev : { ...prev, [ref]: 5 }));
              }
            }, 90)
          : null;
      void getChatMediaSignedUrl(ref, {
        preferThumb,
        userId,
        onProgress: (pct) => {
          if (!mountedRef.current) return;
          const clamped = Math.max(0, Math.min(100, Math.round(pct)));
          setProgressMap((prev) => ((prev[ref] ?? 0) >= clamped ? prev : { ...prev, [ref]: clamped }));
        },
      })
        .then((url) => {
          settled = true;
          if (spinnerTimer !== null) window.clearTimeout(spinnerTimer);
          if (!mountedRef.current) return;
          if (!isDirectPlayableMediaUrl(url)) {
            if (isPrivateChatMediaExpired(ref)) {
              setExpiredMap((prev) => (prev[ref] ? prev : { ...prev, [ref]: true }));
              setFailedMap((prev) => (prev[ref] ? prev : { ...prev, [ref]: true }));
              return;
            }
            failedAtRef.current.set(ref, Date.now());
            setFailedMap((prev) => (prev[ref] ? prev : { ...prev, [ref]: true }));
            return;
          }
          failedAtRef.current.delete(ref);
          setFailedMap((prev) => {
            if (!prev[ref]) return prev;
            const next = { ...prev };
            delete next[ref];
            return next;
          });
          setProgressMap((prev) => (prev[ref] === 100 ? prev : { ...prev, [ref]: 100 }));
          setResolvedMap((prev) => (prev[ref] === url ? prev : { ...prev, [ref]: url }));
        })
        .catch(() => {
          settled = true;
          if (spinnerTimer !== null) window.clearTimeout(spinnerTimer);
          failedAtRef.current.set(ref, Date.now());
          if (mountedRef.current) {
            setFailedMap((prev) => (prev[ref] ? prev : { ...prev, [ref]: true }));
          }
        })
        .finally(() => {
          settled = true;
          if (spinnerTimer !== null) window.clearTimeout(spinnerTimer);
          inFlightRef.current.delete(ref);
        });
    });
  }, [pendingRefs, preferThumb, userId, retryTick]);

  return { resolvedMap: mergedMap, progressMap, failedMap, expiredMap, retryRef };
}

export function useResolvedChatMediaUrls(
  rawRefs: ReadonlyArray<string | null | undefined>,
  options?: { preferThumb?: boolean }
) {
  return useResolvedChatMediaState(rawRefs, options).resolvedMap;
}

export function resolveChatMediaDisplayUrl(
  rawRef: string | null | undefined,
  resolvedMap: Record<string, string>
): string | undefined {
  if (!rawRef) return undefined;
  if (isDirectPlayableMediaUrl(rawRef)) return rawRef;
  return resolvedMap[rawRef];
}
