'use client';

import React, { useState } from 'react';
import { isAdsEnabled } from '@/config/appMode';
import { isNativeMobile } from '@/lib/admobService';

/**
 * Web-preview stand-in for Google AdMob 320x50 Standard Banner.
 * Hidden automatically in MVP mode (`!isAdsEnabled()`).
 * On native Android/iOS Capacitor builds in Commercial Mode, returns null so native AdMob SDK renders.
 */
export function AdMobBannerPreview({ className = '' }: { className?: string }) {
  const [hiddenInPreview, setHiddenInPreview] = useState(false);

  if (!isAdsEnabled() || isNativeMobile() || hiddenInPreview) {
    return null;
  }

  return (
    <div className={`w-full flex justify-center ${className}`}>
      <div
        role="region"
        aria-label="Google AdMob Test Banner (320×50)"
        className="relative w-[320px] h-[50px] bg-[#FFFFFF] border border-[#DADCE0] rounded-[4px] overflow-hidden flex items-center justify-center px-7 shadow-[0_1px_2px_rgba(0,0,0,0.04)] select-none shrink-0"
      >
        {/* Top-left Ad badge (Google AdMob standard) */}
        <span
          className="absolute top-[2px] left-[3px] px-1 py-[0.5px] rounded-[2px] bg-[#FBBC04] text-[#202124] font-sans text-[8.5px] font-bold leading-tight tracking-tight"
        >
          Ad
        </span>

        {/* Top-right AdChoices (i) & Close (x) controls */}
        <div className="absolute top-[2px] right-[3px] flex items-center gap-[2px] z-10">
          <span
            title="AdChoices · Google AdMob テスト広告"
            className="w-[14px] h-[14px] bg-[#F1F3F4] rounded-[2px] flex items-center justify-center text-[#00AECD]"
          >
            <svg className="w-[10px] h-[10px]" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <circle cx="8" cy="4.6" r="1" />
              <rect x="7.2" y="6.8" width="1.6" height="4.8" rx="0.8" />
            </svg>
          </span>
          <button
            type="button"
            onClick={() => setHiddenInPreview(true)}
            aria-label="広告プレビューを閉じる"
            className="w-[14px] h-[14px] bg-[#F1F3F4] hover:bg-[#E8EAED] rounded-[2px] flex items-center justify-center text-[#5F6368] text-[9.5px] leading-none"
          >
            ×
          </button>
        </div>

        {/* Center standard 320x50 Google AdMob Test Banner content */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-[4px] bg-[#E8F0FE] text-[#1A73E8] flex items-center justify-center text-[11px] font-bold shrink-0">
            G
          </div>
          <div className="min-w-0 text-left leading-tight">
            <div className="text-[11px] font-bold text-[#202124] truncate">
              Google AdMob Test Banner (320×50)
            </div>
            <div className="font-num text-[9px] text-[#5F6368] truncate">
              ca-app-pub-3940256099942544/6300978111
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
