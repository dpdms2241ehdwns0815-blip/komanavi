/**
 * KomaNavi Application Release Mode Switch
 *
 * - MVP Mode (`commercialEnabled: false`):
 *   Hides all ads (Web AdMob preview & Native AdMob SDK), hides iOS ATT tracking prompt,
 *   disables/hides paid like packs (IAP / RevenueCat), and hides commercial review-boost reward banners.
 *
 * - Commercial Mode (`commercialEnabled: true` or `NEXT_PUBLIC_COMMERCIAL_MODE=true`):
 *   Restores full monetization immediately (AdMob 320x50 & Adaptive Banners, iOS ATT,
 *   RevenueCat / StoreKit / Google Play Billing IAP like packs, daily 5-like limit,
 *   and first-time 50-char review +10 like boost rewards).
 */
export const APP_COMMERCIAL_CONFIG = {
  commercialEnabled: false,
} as const;

export function isCommercialMode(): boolean {
  if (process.env.NEXT_PUBLIC_COMMERCIAL_MODE === 'true') {
    return true;
  }
  return APP_COMMERCIAL_CONFIG.commercialEnabled;
}

export function isAdsEnabled(): boolean {
  return isCommercialMode();
}

export function isIapEnabled(): boolean {
  return isCommercialMode();
}

export function isReviewBoostEnabled(): boolean {
  return isCommercialMode();
}
