'use client';

import React from 'react';
import { isReviewBoostEnabled } from '@/config/appMode';
import type { ReviewRewardStatus } from '@/lib/iapService';

interface ReviewBoostBannerProps {
  status: ReviewRewardStatus;
  onOpenWrite?: () => void;
}

export function ReviewBoostBanner({ status, onOpenWrite }: ReviewBoostBannerProps) {
  const filledCount = Math.min(3, Math.max(0, status.reviewCount));
  const remainingNeeded = Math.max(0, 3 - filledCount);

  if (!isReviewBoostEnabled() || status.rewardClaimed || remainingNeeded === 0) {
    return null;
  }

  return (
    <div
      data-tutorial-target="tutorial-review-reward"
      className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2.5"
    >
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
          <span className="text-[11px] font-bold text-[#111111] leading-snug">
            {`あと${remainingNeeded}件で「コマ友 +10いいね」獲得（初回1回限定）`}
          </span>
        </div>
        <div className="text-[9.5px] text-[#71717A]">
          50文字以上の実体験レビュー3件で初回1回のみ自動付与（コマ友設定前でも加算）
        </div>
      </div>
      {onOpenWrite && (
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
