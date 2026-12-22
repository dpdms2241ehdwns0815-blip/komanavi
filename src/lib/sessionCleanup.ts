'use client';

/**
 * Unified Account Exit Cleanup Routine (Patch 1)
 *
 * Ensures that manual logout, session-expiry forced logout, and account deletion
 * all purge the exact same 4 residual device layers so a subsequent account never
 * sees the previous user's timetable, profile, widget snapshot, or chat media:
 * 1) Persistent storage (`clearPersistedState` + user-scoped localStorage keys)
 * 2) IndexedDB & chat Blob / signed-URL memory caches
 * 3) Android home widget snapshot (`clearTimetableWidgetSnapshot`)
 * 4) React in-memory authenticated state (via `onResetState`)
 */

import { clearAllBusDepartureReminders } from '@/lib/busDepartureReminders';
import { clearChatDeviceAnchor } from '@/lib/chatReinstallPolicy';
import { clearChatMediaSignedUrlCache } from '@/lib/chatMediaService';
import { clearDeviceIndexedDbCaches, clearPersistedState } from '@/lib/komanaviService';
import { clearLocalChatStore } from '@/lib/localChatStore';
import { clearPrivateChatMediaUrlCache } from '@/lib/media/mediaUploadClient';
import { clearTimetableWidgetSnapshot } from '@/lib/native';
import { clearRecentChatFiles } from '@/lib/recentChatFiles';

export interface AccountExitCleanupDeps {
  clearPersistedState: () => void;
  clearPrivateChatMediaUrlCache: () => void;
  clearChatMediaSignedUrlCache: () => void;
  clearRecentChatFiles: () => void;
  clearDeviceIndexedDbCaches: () => Promise<void>;
  clearTimetableWidgetSnapshot: () => Promise<void>;
  removeStorageItem?: (key: string) => void;
}

export interface RunAccountExitCleanupOptions {
  prevUserId?: string | null;
  reason: 'logout' | 'session_expired' | 'delete_account';
  onResetState?: () => void;
  deps?: Partial<AccountExitCleanupDeps>;
}

const DEFAULT_DEPS: AccountExitCleanupDeps = {
  clearPersistedState,
  clearPrivateChatMediaUrlCache,
  clearChatMediaSignedUrlCache,
  clearRecentChatFiles,
  clearDeviceIndexedDbCaches,
  clearTimetableWidgetSnapshot,
  removeStorageItem: (key: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore restricted storage environments
    }
  },
};

export async function runAccountExitCleanup(
  options: RunAccountExitCleanupOptions
): Promise<void> {
  const deps: AccountExitCleanupDeps = { ...DEFAULT_DEPS, ...(options.deps ?? {}) };

  // 1) Immediate React memory reset
  options.onResetState?.();

  // 2) Synchronous memory & localStorage cleanup
  if (options.prevUserId) {
    deps.removeStorageItem?.(`kn.location.optIn.${options.prevUserId}`);
    clearChatDeviceAnchor(options.prevUserId, {
      getItem: () => null,
      setItem: () => {},
      removeItem: (key) => deps.removeStorageItem?.(key),
    });
  }
  deps.removeStorageItem?.('komanavi_widget_timetable_snapshot_v1');
  deps.clearPersistedState();
  deps.clearPrivateChatMediaUrlCache();
  deps.clearChatMediaSignedUrlCache();
  deps.clearRecentChatFiles();

  // 3) Async IndexedDB & Android home widget snapshot cleanup (safe no-op on Web)
  await Promise.allSettled([
    clearAllBusDepartureReminders(),
    clearLocalChatStore(),
    deps.clearDeviceIndexedDbCaches(),
    deps.clearTimetableWidgetSnapshot(),
  ]);
}
