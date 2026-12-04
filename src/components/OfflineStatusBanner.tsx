'use client';

import React, { useEffect, useState } from 'react';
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
      className="px-3.5 py-1.5 bg-[#111111] text-[#FFFFFF] text-[10.5px] font-semibold flex items-center justify-between gap-2 shrink-0"
    >
      <span className="truncate">
        {readOnly
          ? '閲覧専用モード：時間割・オフライン講義検索は引き続きご利用いただけます'
          : 'オフライン中：時間割と0ms講義検索は利用可能です'}
      </span>
      {pendingSyncCount > 0 && (
        <span className="font-num text-[9.5px] px-2 py-0.5 rounded-full bg-[#FFFFFF]/15 shrink-0">
          同期待ち {pendingSyncCount}
        </span>
      )}
    </div>
  );
}
