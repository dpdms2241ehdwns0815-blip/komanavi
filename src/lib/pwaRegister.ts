'use client';

import { Capacitor } from '@capacitor/core';

let registered = false;

/**
 * Registers the Phase A4 offline shell Service Worker ONLY in production web browsers.
 * Skips localhost dev (prevents HMR staleness) and native Capacitor iOS/Android WebViews.
 */
export function registerKomaNaviServiceWorker(): void {
  if (registered || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (process.env.NODE_ENV !== 'production') return;
  if (Capacitor.isNativePlatform()) return;
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') return;

  registered = true;
  window.addEventListener(
    'load',
    () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    },
    { once: true }
  );
}
