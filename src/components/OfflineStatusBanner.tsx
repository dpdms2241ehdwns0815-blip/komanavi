'use client';

import React, { useEffect, useState } from 'react';
import { TickerText } from '@/components/ui/TickerText';
import { isEmergencyReadOnlyMode } from '@/config/appMode';

interface OfflineStatusBannerProps {
  pendingSyncCount?: number;
}

/**
 * Slim monochrome status strip shown ONLY when offline or in Emergency Read-Only Mode.
 * Confirms that Timetable & 0ms IndexedDB Offline Course Search remain available.
 */
export function OfflineStatusBanner({ pendingSyncCount = 0 }: OfflineStatusBannerProps) {
  const [offline, setOffline] = useState(false);
  const readOnly = isEmergencyReadOnlyMode();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  if (!offline && !readOnly) return null;

  return (
    <div
      role="status"
      className="px-4 py-1.5 bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-semibold flex items-center justify-between gap-2 shrink-0"
    >
      <TickerText
        text={
          readOnly
            ? '閲覧専用モード：時間割・講義検索のみ使えます'
            : 'オフライン中：時間割・講義検索は使えます'
        }
        className="min-w-0 flex-1"
        speedPxPerSec={44}
        initialDelayMs={1000}
        loop
      />
      {pendingSyncCount > 0 && (
        <span className="font-num tabular-nums px-2 py-0.5 rounded-full bg-white/15 text-[11px] leading-[1.35] font-semibold whitespace-nowrap shrink-0">
          同期待ち {pendingSyncCount}
        </span>
      )}
    </div>
  );
}
