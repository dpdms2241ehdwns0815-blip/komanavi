'use client';

import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

interface OverlayEntry {
  id: number;
  close: () => void;
  blockSwipe: boolean;
  tag?: string;
}

let nextOverlayId = 1;
const overlayStack: OverlayEntry[] = [];
const listeners = new Set<() => void>();
let fallbackBackHandler: (() => boolean) | null = null;
let initialized = false;
let suppressNextPopCount = 0;
let sentinelSyncTimer: ReturnType<typeof setTimeout> | null = null;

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

/** Notifies subscribers when a ModalPortal mounts or unmounts in `#komanavi-modal-root`. */
export function notifyOverlayDomChange(): void {
  notifyListeners();
}

function syncWebHistorySentinel(): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;
  const hasAny = overlayStack.length > 0;
  const curState =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as Record<string, unknown>)
      : {};
  const isSentinelActive = Boolean(curState.__komanaviOverlay);

  if (hasAny && !isSentinelActive) {
    try {
      window.history.pushState({ ...curState, __komanaviOverlay: true }, '');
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

function scheduleWebHistorySentinelSync(): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;
  if (overlayStack.length > 0) {
    // Push sentinel synchronously when an overlay is open so immediate Back is always captured
    if (sentinelSyncTimer !== null) {
      clearTimeout(sentinelSyncTimer);
      sentinelSyncTimer = null;
    }
    syncWebHistorySentinel();
    return;
  }
  // Defer history.back() by a macrotask so overlay-to-overlay transitions never pop history prematurely
  if (sentinelSyncTimer !== null) return;
  sentinelSyncTimer = setTimeout(() => {
    sentinelSyncTimer = null;
    syncWebHistorySentinel();
  }, 0);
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

/**
 * Canonical z-index ladder so child sub-flows ALWAYS stack above their origin
 * without closing/destroying the screen the user started from.
 */
export const OVERLAY_Z_LAYERS = {
  inbox: 55,
  chatThread: 56,
  memberProfile: 65,
  profileEditor: 68,
  talkRequestSheet: 70,
  myPage: 74,
  myPageChild: 76,
  confirmDialog: 80,
  authGate: 80,
} as const;

interface ReturnActionEntry {
  action: () => void;
  tag?: string;
}

const returnActionStack: ReturnActionEntry[] = [];

/**
 * Registers a one-shot return action when a flow must temporarily jump from an
 * origin view into a different full-screen view (e.g. Profile -> 1:1 DM).
 * Pressing header Back or hardware Back consumes the matching action and
 * returns the user to the exact origin state.
 */
export function pushOverlayReturnAction(action: () => void, tag?: string): void {
  if (tag) {
    // Replace any existing entry with the same tag so stale origins never pile up.
    for (let i = returnActionStack.length - 1; i >= 0; i -= 1) {
      if (returnActionStack[i]?.tag === tag) {
        returnActionStack.splice(i, 1);
      }
    }
  }
  returnActionStack.push({ action, tag });
}

/** Executes and removes the most recent return action (optionally scoped by tag). */
export function consumeOverlayReturnAction(tag?: string): boolean {
  for (let i = returnActionStack.length - 1; i >= 0; i -= 1) {
    const entry = returnActionStack[i];
    if (!tag || entry?.tag === tag) {
      returnActionStack.splice(i, 1);
      entry?.action();
      return true;
    }
  }
  return false;
}

/** Clears pending return actions (optionally scoped by tag) on intentional tab/flow reset. */
export function clearOverlayReturnActions(tag?: string): void {
  if (!tag) {
    returnActionStack.length = 0;
    return;
  }
  for (let i = returnActionStack.length - 1; i >= 0; i -= 1) {
    if (returnActionStack[i]?.tag === tag) {
      returnActionStack.splice(i, 1);
    }
  }
}

export function getPendingReturnActionCount(): number {
  return returnActionStack.length;
}

let closingAllDepth = 0;

export function closeAllOverlays(options?: { excludeTags?: string[] }): void {
  if (closingAllDepth > 0) return;
  closingAllDepth += 1;
  try {
    clearOverlayReturnActions();
    const excluded = options?.excludeTags?.length ? new Set(options.excludeTags) : null;
    const snapshot = [...overlayStack].reverse();
    snapshot.forEach((entry) => {
      if (excluded && entry.tag && excluded.has(entry.tag)) return;
      try {
        entry.close();
      } catch {
        // Ignore close errors
      }
    });
  } finally {
    closingAllDepth -= 1;
  }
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
        if (overlayStack.length > 0) {
          scheduleWebHistorySentinelSync();
        }
        return;
      }
      if (overlayStack.length > 0) {
        const top = overlayStack[overlayStack.length - 1];
        if (top) top.close();
        setTimeout(() => {
          scheduleWebHistorySentinelSync();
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
  options?: { blockSwipe?: boolean; tag?: string }
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const blockSwipe = options?.blockSwipe ?? true;
  const tag = options?.tag;

  useEffect(() => {
    if (!isOpen) return;
    ensureGlobalBackListeners();
    const id = nextOverlayId++;
    const entry: OverlayEntry = {
      id,
      close: () => onCloseRef.current(),
      blockSwipe,
      tag,
    };
    overlayStack.push(entry);
    scheduleWebHistorySentinelSync();
    notifyListeners();

    return () => {
      const idx = overlayStack.findIndex((e) => e.id === id);
      if (idx !== -1) {
        overlayStack.splice(idx, 1);
      }
      scheduleWebHistorySentinelSync();
      notifyListeners();
    };
  }, [isOpen, blockSwipe, tag]);
}
