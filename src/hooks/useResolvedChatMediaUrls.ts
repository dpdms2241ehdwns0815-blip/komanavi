'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getChatMediaSignedUrl } from '@/lib/chatMediaService';

export function isDirectPlayableMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:');
}

/**
 * Resolves persisted `r2chat:...` keys and Supabase Storage paths into temporary
 * playable/displayable URLs (LRU blob URLs or signed URLs) keyed by the canonical ref.
 */
export function useResolvedChatMediaUrls(
  rawRefs: ReadonlyArray<string | null | undefined>,
  options?: { preferThumb?: boolean }
) {
  const preferThumb = options?.preferThumb ?? true;
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});
  const inFlightRef = useRef<Set<string>>(new Set());

  const pendingRefs = useMemo(() => {
    const unique = new Set<string>();
    for (const ref of rawRefs) {
      if (!ref || isDirectPlayableMediaUrl(ref)) continue;
      if (resolvedMap[ref]) continue;
      unique.add(ref);
    }
    return Array.from(unique);
  }, [rawRefs, resolvedMap]);

  useEffect(() => {
    const toFetch = pendingRefs.filter((ref) => !inFlightRef.current.has(ref));
    if (toFetch.length === 0) return;

    let cancelled = false;
    toFetch.forEach((ref) => inFlightRef.current.add(ref));

    void Promise.all(
      toFetch.map(async (ref) => {
        try {
          const url = await getChatMediaSignedUrl(ref, { preferThumb });
          return [ref, isDirectPlayableMediaUrl(url) ? url : ''] as const;
        } catch {
          return [ref, ''] as const;
        } finally {
          inFlightRef.current.delete(ref);
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const updates: Array<readonly [string, string]> = [];
      for (const [ref, url] of entries) {
        if (url) updates.push([ref, url]);
      }
      if (updates.length === 0) return;
      setResolvedMap((prev) => {
        const next = { ...prev };
        for (const [ref, url] of updates) {
          next[ref] = url;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [pendingRefs, preferThumb]);

  return resolvedMap;
}

export function resolveChatMediaDisplayUrl(
  rawRef: string | null | undefined,
  resolvedMap: Record<string, string>
): string | undefined {
  if (!rawRef) return undefined;
  if (isDirectPlayableMediaUrl(rawRef)) return rawRef;
  return resolvedMap[rawRef];
}
