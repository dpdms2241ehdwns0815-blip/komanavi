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
  nonProfitDefault: true,
} as const;

let emergencyReadOnlyRuntimeOverride: boolean | null = null;

export function isNonProfitMode(): boolean {
  if (process.env.NEXT_PUBLIC_NONPROFIT_MODE === 'false') return false;
  return APP_COMMERCIAL_CONFIG.nonProfitDefault;
}

export function isEmergencyReadOnlyMode(): boolean {
  if (emergencyReadOnlyRuntimeOverride !== null) return emergencyReadOnlyRuntimeOverride;
  return process.env.NEXT_PUBLIC_EMERGENCY_READONLY_MODE === 'true';
}

export function setEmergencyReadOnlyOverride(enabled: boolean | null): void {
  emergencyReadOnlyRuntimeOverride = enabled;
}

export function isCommercialMode(): boolean {
  if (isNonProfitMode()) return false;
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

export const DEFAULT_CURRENT_SEMESTER = '2026-spring';

export function getCurrentSemester(): string {
  const raw = (process.env.NEXT_PUBLIC_CURRENT_SEMESTER ?? '').trim();
  return raw || DEFAULT_CURRENT_SEMESTER;
}

export function getConfiguredAcademicYearFromSemester(): number | null {
  const raw = (process.env.NEXT_PUBLIC_CURRENT_SEMESTER ?? '').trim();
  const match = /^(\d{4})\b/.exec(raw);
  return match ? Number(match[1]) : null;
}

export function isReviewBoostEnabled(): boolean {
  return isCommercialMode();
}
