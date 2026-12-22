'use client';

import { useEffect, useState } from 'react';
import {
  DEFAULT_VIEWPORT_MODE,
  TABLET_LANDSCAPE_MIN_PX,
  TABLET_PORTRAIT_MIN_PX,
  resolveViewportMode,
  type ViewportMode,
} from '@/lib/viewportMode';

export type { ViewportMode };

function isSameViewportMode(a: ViewportMode, b: ViewportMode): boolean {
  return (
    a.isMobile === b.isMobile &&
    a.isTabletPortrait === b.isTabletPortrait &&
    a.isTabletLandscape === b.isTabletLandscape &&
    a.isTablet === b.isTablet
  );
}

/**
 * Tracks viewport breakpoint flags safely for static export (`output: 'export'`).
 * Starts in mobile mode on SSR/first client render to avoid hydration mismatches,
 * then syncs immediately via `matchMedia` listeners on mount/resize/rotation.
 */
export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(DEFAULT_VIEWPORT_MODE);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const update = () => {
      const next = resolveViewportMode(window.innerWidth);
      setMode((prev) => (isSameViewportMode(prev, next) ? prev : next));
    };

    update();

    const tabletPortraitMq = window.matchMedia?.(`(min-width: ${TABLET_PORTRAIT_MIN_PX}px)`);
    const tabletLandscapeMq = window.matchMedia?.(`(min-width: ${TABLET_LANDSCAPE_MIN_PX}px)`);

    const attach = (mq: MediaQueryList | undefined) => {
      if (!mq) return;
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', update);
      else mq.addListener?.(update);
    };
    const detach = (mq: MediaQueryList | undefined) => {
      if (!mq) return;
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', update);
      else mq.removeListener?.(update);
    };

    attach(tabletPortraitMq);
    attach(tabletLandscapeMq);
    window.addEventListener('resize', update);

    return () => {
      detach(tabletPortraitMq);
      detach(tabletLandscapeMq);
      window.removeEventListener('resize', update);
    };
  }, []);

  return mode;
}
