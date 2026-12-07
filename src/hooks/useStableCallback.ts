'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

type AnyCallback = (...args: any[]) => any;

/**
 * Returns a referentially stable callback that always invokes the latest function implementation.
 * Prevents inline arrow props from invalidating React.memo boundaries without stale closures.
 */
export function useStableCallback<T extends AnyCallback>(fn: T): T {
  const fnRef = useRef<T>(fn);
  useIsomorphicLayoutEffect(() => {
    fnRef.current = fn;
  });
  return useCallback(
    ((...args: Parameters<T>) => fnRef.current(...args)) as T,
    []
  );
}

/**
 * Wraps a heavy chapter component so inline `on*` arrow callbacks passed from a large parent
 * preserve referential stability across renders without stale closures, enabling React.memo
 * to skip sub-tree re-renders whenever non-callback data props are unchanged.
 */
export function memoWithStableCallbacks<P extends object>(
  Component: React.ComponentType<P>
): React.ComponentType<P> {
  const MemoInner = React.memo(Component);

  function StableCallbackBoundary(props: P) {
    const latestFnsRef = useRef<Record<string, AnyCallback>>({});
    const stableProxiesRef = useRef<Record<string, AnyCallback>>({});

    const currentFns: Record<string, AnyCallback> = {};
    const forwarded = {} as Record<string, unknown>;

    for (const [key, value] of Object.entries(props as Record<string, unknown>)) {
      if (typeof value === 'function') {
        const fn = value as AnyCallback;
        currentFns[key] = fn;
        if (!stableProxiesRef.current[key]) {
          latestFnsRef.current[key] = fn;
          stableProxiesRef.current[key] = (...args: unknown[]) => latestFnsRef.current[key]?.(...args);
        }
        forwarded[key] = stableProxiesRef.current[key];
      } else {
        forwarded[key] = value;
      }
    }

    useIsomorphicLayoutEffect(() => {
      latestFnsRef.current = currentFns;
    });

    return React.createElement(MemoInner, forwarded as P);
  }

  StableCallbackBoundary.displayName = `MemoStable(${Component.displayName || Component.name || 'Component'})`;
  return StableCallbackBoundary;
}
