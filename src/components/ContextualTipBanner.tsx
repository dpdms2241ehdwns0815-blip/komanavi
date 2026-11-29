'use client';

import React from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { UserAvatar } from '@/components/UserAvatar';

interface ContextualTipBannerProps {
  doodleIdx: number;
  customPhotoUrl: string | null;
  badge: string;
  text: string;
  onDismiss: () => void;
}

/**
 * One-time zero-point contextual reminder banner (permanently dismissed once acknowledged).
 */
export function ContextualTipBanner({
  doodleIdx,
  customPhotoUrl,
  badge,
  text,
  onDismiss,
}: ContextualTipBannerProps) {
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];

  return (
    <div className="mx-4 mt-2.5 mb-1 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center gap-3 anim-pop shadow-sm">
      <div className="shrink-0">
        <UserAvatar doodleIdx={mascotIdx} sizeClass="w-9 h-9" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-num text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
            案内 · {badge}
          </span>
          <span className="text-[10px] font-semibold text-[#71717A] truncate">
            {mascot.name}からの一度きり確認メモ
          </span>
        </div>
        <p className="text-[11.5px] text-[#111111] leading-[1.68] tracking-[0.015em] whitespace-pre-line">{text}</p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="px-2.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[10px] font-bold shrink-0 hover:border-[#111111] smooth-tap"
      >
        確認済 ✓
      </button>
    </div>
  );
}
