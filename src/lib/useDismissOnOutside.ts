'use client';

import { useEffect, useRef } from 'react';
import type React from 'react';

interface UseDismissOnOutsideOptions {
  /** Container/trigger refs whose descendants should NOT trigger dismissal. */
  ignoreRefs?: Array<React.RefObject<HTMLElement | null>>;
  /** CSS selectors whose matching ancestors should NOT trigger dismissal. */
  ignoreSelectors?: string[];
  /** Close on Escape key press (default: true). */
  dismissOnEscape?: boolean;
  /** Close when scrolling outside ignored containers (default: false). */
  dismissOnScroll?: boolean;
}

/**
 * Dismisses floating popovers, pickers, and context menus when the user taps,
 * clicks, presses Escape, or scrolls anywhere outside the allowed elements.
 */
export function useDismissOnOutside(
  active: boolean,
  onDismiss: () => void,
  options: UseDismissOnOutsideOptions = {}
) {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const ignoreRefsRef = useRef(options.ignoreRefs);
  ignoreRefsRef.current = options.ignoreRefs;

  const ignoreSelectorsKey = (options.ignoreSelectors ?? []).join(',');
  const dismissOnEscape = options.dismissOnEscape ?? true;
  const dismissOnScroll = options.dismissOnScroll ?? false;

  useEffect(() => {
    if (!active || typeof document === 'undefined') return;

    const ignoreSelectors = ignoreSelectorsKey ? ignoreSelectorsKey.split(',') : [];

    const isTargetIgnored = (target: EventTarget | null): boolean => {
      if (!(target instanceof Node)) return false;
      const refs = ignoreRefsRef.current ?? [];
      for (const ref of refs) {
        if (ref.current && ref.current.contains(target)) return true;
      }
      if (ignoreSelectors.length > 0 && target instanceof Element) {
        for (const sel of ignoreSelectors) {
          if (sel && target.closest(sel)) return true;
        }
      }
      return false;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (isTargetIgnored(e.target)) return;
      onDismissRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (dismissOnEscape && e.key === 'Escape') {
        onDismissRef.current();
      }
    };

    const handleScroll = (e: Event) => {
      if (!dismissOnScroll) return;
      if (isTargetIgnored(e.target)) return;
      onDismissRef.current();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    if (dismissOnEscape) {
      document.addEventListener('keydown', handleKeyDown, true);
    }
    if (dismissOnScroll) {
      document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    }

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      if (dismissOnEscape) {
        document.removeEventListener('keydown', handleKeyDown, true);
      }
      if (dismissOnScroll) {
        document.removeEventListener('scroll', handleScroll, true);
      }
    };
  }, [active, dismissOnEscape, dismissOnScroll, ignoreSelectorsKey]);
}
