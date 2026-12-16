'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getCachedPublicImageUrlSync,
  invalidateCachedPublicImage,
  isCacheablePublicImageUrl,
  resolveCachedPublicImageUrl,
} from '@/lib/media/publicImageCache';

/**
 * Resolves a public/CDN image URL against L1 memory + L2 IndexedDB cache.
 * - On L1 hit, returns the local `blob:` ObjectURL synchronously on frame 1 (0ms).
 * - On L2 disk hit, promotes immediately to `blob:` without touching the network,
 *   unless the HTTP URL already finished painting on the active `<img>` (avoiding mid-flight swap blink).
 * - On cold cache miss, keeps `rawUrl` rendering directly while persisting the Blob
 *   in the background for instant 0ms rendering on every future view or restart.
 */
export function useCachedImageSrc(rawUrl?: string | null): {
  src: string;
  isCachedSync: boolean;
  onImageLoad: () => void;
  onImageError: () => void;
} {
  const cleanUrl = rawUrl?.trim() || '';
  const syncHit = cleanUrl ? getCachedPublicImageUrlSync(cleanUrl) : null;
  const paintedRawUrlRef = useRef<string | null>(null);

  const [overrideState, setOverrideState] = useState<{
    raw: string;
    resolved: string | null;
  } | null>(null);

  useEffect(() => {
    if (!cleanUrl || !isCacheablePublicImageUrl(cleanUrl) || syncHit) return;
    let active = true;
    void resolveCachedPublicImageUrl(cleanUrl).then((res) => {
      if (!active || !res) return;
      // If the raw HTTP URL already painted on screen during this mount, keep it stable
      // to avoid a mid-flight `src` swap blink; L1/L2 will serve 0ms on the next mount.
      if (res.fromDisk && paintedRawUrlRef.current !== cleanUrl) {
        setOverrideState({ raw: cleanUrl, resolved: res.url });
      }
    });
    return () => {
      active = false;
    };
  }, [cleanUrl, syncHit]);

  const effectiveSrc =
    syncHit ||
    (overrideState && overrideState.raw === cleanUrl && overrideState.resolved
      ? overrideState.resolved
      : '') ||
    cleanUrl;

  const onImageLoad = useCallback(() => {
    if (cleanUrl && effectiveSrc === cleanUrl) {
      paintedRawUrlRef.current = cleanUrl;
    }
  }, [cleanUrl, effectiveSrc]);

  const onImageError = useCallback(() => {
    if (effectiveSrc.startsWith('blob:') && cleanUrl) {
      invalidateCachedPublicImage(cleanUrl);
      setOverrideState({ raw: cleanUrl, resolved: cleanUrl });
    }
  }, [cleanUrl, effectiveSrc]);

  return {
    src: effectiveSrc,
    isCachedSync: Boolean(syncHit),
    onImageLoad,
    onImageError,
  };
}
