'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  getCachedPublicImageUrlSync,
  invalidateCachedPublicImage,
  isCacheablePublicImageUrl,
  resolveCachedPublicImageUrl,
} from '@/lib/media/publicImageCache';

/**
 * Resolves a public/CDN image URL against L1 memory + L2 IndexedDB cache.
 * - On L1 hit, returns the local `blob:` ObjectURL synchronously on frame 1 (0ms).
 * - On L2 disk hit, promotes immediately to `blob:` without touching the network.
 * - On cold cache miss, keeps `rawUrl` rendering directly while persisting the Blob
 *   in the background for instant 0ms rendering on every future view or restart.
 */
export function useCachedImageSrc(rawUrl?: string | null): {
  src: string;
  isCachedSync: boolean;
  onImageError: () => void;
} {
  const cleanUrl = rawUrl?.trim() || '';
  const syncHit = cleanUrl ? getCachedPublicImageUrlSync(cleanUrl) : null;

  const [overrideState, setOverrideState] = useState<{
    raw: string;
    resolved: string | null;
  } | null>(null);

  useEffect(() => {
    if (!cleanUrl || !isCacheablePublicImageUrl(cleanUrl) || syncHit) return;
    let active = true;
    void resolveCachedPublicImageUrl(cleanUrl).then((res) => {
      if (!active || !res) return;
      // Only swap active <img> src mid-flight if loaded straight from IndexedDB;
      // if fetched fresh from network, keep the already-loading rawUrl stable and rely on L1/L2 next mount.
      if (res.fromDisk) {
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

  const onImageError = useCallback(() => {
    if (effectiveSrc.startsWith('blob:') && cleanUrl) {
      invalidateCachedPublicImage(cleanUrl);
      setOverrideState({ raw: cleanUrl, resolved: cleanUrl });
    }
  }, [cleanUrl, effectiveSrc]);

  return {
    src: effectiveSrc,
    isCachedSync: Boolean(syncHit),
    onImageError,
  };
}
