'use client';

import { Capacitor } from '@capacitor/core';

/**
 * Native-only Google AdMob + iOS ATT (App Tracking Transparency) controller.
 * Uses Capacitor runtime plugin bridge (`@capacitor-community/admob`) so web/dev builds
 * never crash when native SDKs aren't installed yet.
 */

const ATT_PROMPTED_KEY = 'komanavi_ios_att_prompted_v1';

// Official Google AdMob test banner unit IDs used safely until production unit IDs are set in .env.local
const IOS_BANNER_AD_UNIT =
  process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID || 'ca-app-pub-3940256099942544/2934735716';
const ANDROID_BANNER_AD_UNIT =
  process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID || 'ca-app-pub-3940256099942544/6300978111';

interface AdMobPluginBridge {
  initialize?: (opts?: Record<string, unknown>) => Promise<void>;
  trackingAuthorizationStatus?: () => Promise<{ status: string }>;
  requestTrackingAuthorization?: () => Promise<void>;
  showBanner?: (opts: Record<string, unknown>) => Promise<void>;
  hideBanner?: () => Promise<void>;
  removeBanner?: () => Promise<void>;
}

function getAdMobPlugin(): AdMobPluginBridge | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { AdMob?: AdMobPluginBridge } } }).Capacitor;
  return cap?.Plugins?.AdMob ?? null;
}

export function isNativeIos(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export function isNativeMobile(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Determines whether to show the minimalist pre-prompt before Apple's system ATT dialog.
 */
export function shouldShowIosAttPrePrompt(): boolean {
  if (typeof window === 'undefined') return false;
  if (!isNativeIos()) return false;
  return window.localStorage.getItem(ATT_PROMPTED_KEY) !== '1';
}

export function markIosAttPrompted(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ATT_PROMPTED_KEY, '1');
}

/**
 * Triggers Apple's official App Tracking Transparency dialog via AdMob plugin, then initializes AdMob.
 */
export async function requestIosAttAndInitAdMob(adFree: boolean): Promise<{ ok: boolean }> {
  markIosAttPrompted();
  const admob = getAdMobPlugin();
  if (!admob) return { ok: false };

  try {
    await admob.initialize?.({
      initializeForTesting: !process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID,
    });
    if (isNativeIos() && admob.requestTrackingAuthorization) {
      await admob.requestTrackingAuthorization();
    }
    if (!adFree) {
      await showNativeBannerAd();
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function initializeNativeAdMob(adFree: boolean): Promise<void> {
  if (!isNativeMobile()) return;
  const admob = getAdMobPlugin();
  if (!admob) return;
  try {
    await admob.initialize?.({
      initializeForTesting:
        !process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID && !process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID,
    });
    if (adFree) {
      await admob.removeBanner?.();
    } else {
      await showNativeBannerAd();
    }
  } catch {
    // Ignore when plugin is not linked yet
  }
}

export async function showNativeBannerAd(): Promise<void> {
  if (!isNativeMobile()) return;
  const admob = getAdMobPlugin();
  if (!admob?.showBanner) return;
  const adId = isNativeIos() ? IOS_BANNER_AD_UNIT : ANDROID_BANNER_AD_UNIT;
  try {
    await admob.showBanner({
      adId,
      adSize: 'ADAPTIVE_BANNER',
      position: 'BOTTOM_CENTER',
      margin: 60,
      isTesting: !process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID && !process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID,
    });
  } catch {
    // Ignore
  }
}

export async function hideNativeBannerAd(): Promise<void> {
  if (!isNativeMobile()) return;
  const admob = getAdMobPlugin();
  try {
    await admob?.removeBanner?.();
  } catch {
    // Ignore
  }
}
