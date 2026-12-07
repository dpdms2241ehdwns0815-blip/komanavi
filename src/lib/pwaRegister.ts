'use client';

import { Capacitor } from '@capacitor/core';

let registered = false;

/**
 * Registers the Phase A4 offline shell Service Worker ONLY in production web browsers.
 * Skips localhost dev (prevents HMR staleness) and native Capacitor iOS/Android WebViews.
 */
export function registerKomaNaviServiceWorker(): void {
  if (typeof window === 'undefined') return;

  // On native Capacitor WebViews or localhost dev, proactively purge any legacy Service Worker /
  // shell caches so updated APKs and dev servers never serve stale cached CSS/JS chunks.
  const isLocalDevHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (Capacitor.isNativePlatform() || process.env.NODE_ENV !== 'production' || isLocalDevHost) {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
    }
    if ('caches' in window) {
      void window.caches
        .keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith('komanavi-shell')).map((k) => window.caches.delete(k))))
        .catch(() => undefined);
    }
    return;
  }

  if (registered || !('serviceWorker' in navigator)) return;

  registered = true;
  window.addEventListener(
    'load',
    () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    },
    { once: true }
  );
}
