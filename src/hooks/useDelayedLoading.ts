'use client';

import { useEffect, useState } from 'react';

/** Avoid flashing loading UI for requests that settle almost immediately. */
export function useDelayedLoading(isLoading: boolean, delayMs = 200) {
  const [shouldShow, setShouldShow] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setShouldShow(false);
      return;
    }

    const timer = window.setTimeout(() => setShouldShow(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, isLoading]);

  return isLoading && shouldShow;
}
