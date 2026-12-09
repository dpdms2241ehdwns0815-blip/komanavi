'use client';

import type { Dispatch, SetStateAction } from 'react';
import { useSyncExternalStore } from 'react';

export interface ExternalStore<T extends Record<string, unknown>> {
  getState: () => T;
  setState: (updater: Partial<T> | ((prev: T) => T)) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Lightweight zero-dependency `useSyncExternalStore` container so domain state
 * lives outside `page.tsx`'s React Fiber hook tree and supports fine-grained selectors.
 */
export function createExternalStore<T extends Record<string, unknown>>(initialState: T): ExternalStore<T> {
  let state = initialState;
  const listeners = new Set<() => void>();

  return {
    getState: () => state,
    setState: (updater) => {
      const next = typeof updater === 'function' ? updater(state) : { ...state, ...updater };
      if (Object.is(next, state)) return;
      if (typeof updater !== 'function') {
        let changed = false;
        for (const k of Object.keys(updater) as Array<keyof T>) {
          if (!Object.is(state[k], next[k])) {
            changed = true;
            break;
          }
        }
        if (!changed) return;
      }
      state = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function createFieldSetter<T extends Record<string, unknown>, K extends keyof T>(
  store: ExternalStore<T>,
  key: K
): Dispatch<SetStateAction<T[K]>> {
  return (action) => {
    store.setState((prev) => {
      const nextVal = typeof action === 'function' ? (action as (p: T[K]) => T[K])(prev[key]) : action;
      if (Object.is(nextVal, prev[key])) return prev;
      return { ...prev, [key]: nextVal };
    });
  };
}

export function useStoreSnapshot<T extends Record<string, unknown>>(store: ExternalStore<T>): T {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export function useStoreSelector<T extends Record<string, unknown>, S>(
  store: ExternalStore<T>,
  selector: (state: T) => S
): S {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState())
  );
}
