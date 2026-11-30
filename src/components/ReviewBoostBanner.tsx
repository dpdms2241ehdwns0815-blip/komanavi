'use client';

import React from 'react';
import type { ProRewardStatus } from '@/lib/iapService';

interface ReviewBoostBannerProps {
  status: ProRewardStatus;
  onOpenWrite?: () => void;
}

export function ReviewBoostBanner({ status, onOpenWrite }: ReviewBoostBannerProps) {
  const filledCount = Math.min(3, Math.max(0, status.reviewCount));
  const remainingNeeded = Math.max(0, 3 - filledCount);

  return (
    <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2.5">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((idx) => (
            <span
              key={idx}
              className={`w-2.5 h-2.5 rounded-full border ${
                idx < filledCount
                  ? 'bg-[#10B981] border-[#10B981]'
                  : 'bg-[#FFFFFF] border-[#D4D4D8]'
              }`}
            />
          ))}
          <span className="text-[11px] font-bold text-[#111111] truncate">
            {status.isPro
              ? `Pro特典有効中 · 残り${status.remainingDays}日間無料`
              : remainingNeeded === 0
                ? 'Pro 30日間無料 達成済'
                : `あと${remainingNeeded}件でPro 30日間無料`}
          </span>
        </div>
        <div className="text-[9.5px] text-[#71717A]">
          {status.isPro
            ? 'AI試験対策・広告非表示が有効です'
            : '25文字以上の実体験レビューを3件投稿すると自動解放'}
        </div>
      </div>
      {onOpenWrite && !status.rewardClaimed && (
        <button
          type="button"
          onClick={onOpenWrite}
          className="px-2.5 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shrink-0 smooth-tap"
        >
          15秒で書く
        </button>
      )}
    </div>
  );
}
