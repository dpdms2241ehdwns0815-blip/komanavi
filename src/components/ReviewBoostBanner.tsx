'use client';

import type { ReviewRewardStatus } from '@/lib/iapService';

export interface ReviewBoostBannerProps {
  status: ReviewRewardStatus;
  onOpenWrite?: () => void;
}

// Non-profit application: zero commercial / like-boost reward banners
export function ReviewBoostBanner(_props: ReviewBoostBannerProps) {
  return null;
}
