/**
 * KomaNavi Application Release Mode Switch
 *
 * - MVP Mode (`commercialEnabled: false`):
 *   Hides all ads (Web AdMob preview & Native AdMob SDK), hides iOS ATT tracking prompt,
 *   disables/hides paid like packs (IAP / RevenueCat), and hides commercial review-boost reward banners.
 *
 * - Commercial Mode (`commercialEnabled: true` or `NEXT_PUBLIC_COMMERCIAL_MODE=true`):
 *   Enables code paths for a separately reviewed future paid release. The first release
 *   keeps the non-profit default and does not activate AdMob, IAP, or ATT automatically.
 */
export const APP_COMMERCIAL_CONFIG = {
  commercialEnabled: false,
  nonProfitDefault: true,
} as const;

/** First-release capability gate. Keep disabled capabilities in the codebase so they can be re-enabled deliberately. */
export const FIRST_RELEASE_FEATURE_FLAGS = {
  enableRealtimeLocation: true,
  enableKomaPersonalRequests: true,
  enableVoiceFeatures: true,
  enableCampusSocialFeed: true,
  enableFleaMarket: true,
} as const;

export type FirstReleaseFeature = keyof typeof FIRST_RELEASE_FEATURE_FLAGS;

export function isFirstReleaseFeatureEnabled(feature: FirstReleaseFeature): boolean {
  return FIRST_RELEASE_FEATURE_FLAGS[feature];
}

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

export function getJstAcademicSemester(now = new Date()): string {
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Tokyo', year: 'numeric' }).format(now));
  const month = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Tokyo', month: 'numeric' }).format(now));
  // Align with R2 catalog March 1 release rollover: Jan-Feb belong to prior academic year, Mar-Sep=spring, Oct-Feb=fall.
  const academicYear = month < 3 ? year - 1 : year;
  return `${academicYear}-${month >= 3 && month <= 9 ? 'spring' : 'fall'}`;
}

export const DEFAULT_CURRENT_SEMESTER = getJstAcademicSemester();

export function getCurrentSemester(): string {
  const raw = (process.env.NEXT_PUBLIC_CURRENT_SEMESTER ?? '').trim();
  return raw || getJstAcademicSemester();
}

export function isReviewBoostEnabled(): boolean {
  return isCommercialMode();
}
