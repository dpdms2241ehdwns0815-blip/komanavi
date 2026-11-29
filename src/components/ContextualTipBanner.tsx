'use client';

import React from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';

interface ContextualTipBannerProps {
  doodleIdx: number;
  customPhotoUrl: string | null;
  badge: string;
  text: string;
  onDismiss: () => void;
}

/**
 * One-time chapter modal guide popup. Once dismissed via OK, permanently recorded and never shown again.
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
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
        <div className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px] anim-fade" />
        <div className="relative w-full max-w-[360px] rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] p-5 shadow-xl anim-pop space-y-3.5 text-center">
          <div className="flex items-center justify-center gap-2">
            <span className="font-num text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF]">
              ガイド · {badge}
            </span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-14 h-14" />
            <span className="text-[11px] font-bold text-[#71717A]">{mascot.name}からのご案内</span>
          </div>
          <p className="text-[12px] text-[#111111] leading-[1.72] tracking-[0.015em] whitespace-pre-line">{text}</p>
          <button
            type="button"
            onClick={onDismiss}
            className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
          >
            OK · 次回から表示しない
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
