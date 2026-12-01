'use client';

import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

interface OverlayEntry {
  id: number;
  close: () => void;
  blockSwipe: boolean;
}

let nextOverlayId = 1;
const overlayStack: OverlayEntry[] = [];
const listeners = new Set<() => void>();
let fallbackBackHandler: (() => boolean) | null = null;
let initialized = false;
let suppressNextPopCount = 0;

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function hasPortalChildren(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.getElementById('komanavi-modal-root');
  if (root && root.childElementCount > 0) return true;
  return Boolean(document.querySelector('[data-komanavi-overlay="true"]'));
}

/** Returns true when any popup, sheet, room, or overlay is open and chapter horizontal swipe must be blocked. */
export function isOverlaySwipeBlocked(): boolean {
  return overlayStack.some((e) => e.blockSwipe) || hasPortalChildren();
}

export function getActiveOverlayCount(): number {
  return overlayStack.length;
}

export function subscribeOverlayChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function syncWebHistorySentinel(): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;
  const hasAny = overlayStack.length > 0;
  const isSentinelActive = Boolean(window.history.state && (window.history.state as { __komanaviOverlay?: boolean }).__komanaviOverlay);

  if (hasAny && !isSentinelActive) {
    try {
      window.history.pushState({ ...(window.history.state ?? {}), __komanaviOverlay: true }, '');
    } catch {
      // Ignore restricted history APIs
    }
  } else if (!hasAny && isSentinelActive) {
    suppressNextPopCount += 1;
    try {
      window.history.back();
    } catch {
      suppressNextPopCount = Math.max(0, suppressNextPopCount - 1);
    }
  }
}

export function handleUnifiedBackPress(): boolean {
  const top = overlayStack[overlayStack.length - 1];
  if (top) {
    top.close();
    return true;
  }
  if (fallbackBackHandler) {
    return fallbackBackHandler();
  }
  return false;
}

export function closeAllOverlays(): void {
  const snapshot = [...overlayStack].reverse();
  snapshot.forEach((entry) => {
    try {
      entry.close();
    } catch {
      // Ignore close errors
    }
  });
}

function ensureGlobalBackListeners(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (Capacitor.isNativePlatform()) {
    void App.addListener('backButton', ({ canGoBack }) => {
      const handled = handleUnifiedBackPress();
      if (!handled && !canGoBack) {
        void App.exitApp();
      }
    });
  } else {
    window.addEventListener('popstate', () => {
      if (suppressNextPopCount > 0) {
        suppressNextPopCount -= 1;
        return;
      }
      if (overlayStack.length > 0) {
        const top = overlayStack[overlayStack.length - 1];
        if (top) top.close();
        setTimeout(() => {
          if (overlayStack.length > 0) {
            syncWebHistorySentinel();
          }
        }, 0);
        return;
      }
      if (fallbackBackHandler) {
        fallbackBackHandler();
      }
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const top = overlayStack[overlayStack.length - 1];
    if (top) {
      e.preventDefault();
      top.close();
    }
  });
}

export function setRootBackFallback(handler: (() => boolean) | null): void {
  ensureGlobalBackListeners();
  fallbackBackHandler = handler;
}

/**
 * Registers an active modal/sheet/overlay onto the unified back-navigation stack
 * and blocks horizontal chapter swiping while open.
 */
export function useOverlayLock(
  isOpen: boolean,
  onClose: () => void,
  options?: { blockSwipe?: boolean }
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const blockSwipe = options?.blockSwipe ?? true;

  useEffect(() => {
    if (!isOpen) return;
    ensureGlobalBackListeners();
    const id = nextOverlayId++;
    const entry: OverlayEntry = {
      id,
      close: () => onCloseRef.current(),
      blockSwipe,
    };
    overlayStack.push(entry);
    syncWebHistorySentinel();
    notifyListeners();

    return () => {
      const idx = overlayStack.findIndex((e) => e.id === id);
      if (idx !== -1) {
        overlayStack.splice(idx, 1);
      }
      syncWebHistorySentinel();
      notifyListeners();
    };
  }, [isOpen, blockSwipe]);
}
