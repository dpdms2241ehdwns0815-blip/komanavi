'use client';

import { Capacitor } from '@capacitor/core';
import { isAdsEnabled } from '@/config/appMode';

/**
 * Native-only Google AdMob + iOS ATT (App Tracking Transparency) controller.
 * Uses Capacitor runtime plugin bridge (`@capacitor-community/admob`) so web/dev builds
 * never crash when native SDKs aren't installed yet.
 */

const ATT_PROMPTED_KEY = 'komanavi_ios_att_prompted_v1';

// Official Google AdMob test banner unit IDs used safely in dev or when env vars are unset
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

export function shouldShowIosAttPrePrompt(): boolean {
  if (!isAdsEnabled() || typeof window === 'undefined') return false;
  if (!isNativeIos()) return false;
  return window.localStorage.getItem(ATT_PROMPTED_KEY) !== '1';
}

export function markIosAttPrompted(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ATT_PROMPTED_KEY, '1');
}

/**
 * Triggers Apple's App Tracking Transparency dialog via AdMob plugin, then initializes AdMob.
 */
export async function requestIosAttAndInitAdMob(): Promise<{ ok: boolean }> {
  if (!isAdsEnabled()) return { ok: false };
  markIosAttPrompted();
  const admob = getAdMobPlugin();
  if (!admob) return { ok: false };

  try {
    await admob.initialize?.({
      initializeForTesting: process.env.NODE_ENV !== 'production' || !process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID,
    });
    if (isNativeIos() && admob.requestTrackingAuthorization) {
      await admob.requestTrackingAuthorization();
    }
    await showNativeBannerAd();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function initializeNativeAdMob(): Promise<void> {
  if (!isAdsEnabled() || !isNativeMobile()) return;
  if (isNativeIos() && shouldShowIosAttPrePrompt()) return;
  const admob = getAdMobPlugin();
  if (!admob) return;
  try {
    await admob.initialize?.({
      initializeForTesting:
        process.env.NODE_ENV !== 'production' ||
        (!process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID && !process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID),
    });
    await showNativeBannerAd();
  } catch {
    // Ignore when plugin is not linked yet
  }
}

export async function showNativeBannerAd(): Promise<void> {
  if (!isAdsEnabled() || !isNativeMobile()) return;
  const admob = getAdMobPlugin();
  if (!admob?.showBanner) return;
  const isDev = process.env.NODE_ENV !== 'production';
  const adId = isDev
    ? isNativeIos()
      ? 'ca-app-pub-3940256099942544/2934735716'
      : 'ca-app-pub-3940256099942544/6300978111'
    : isNativeIos()
      ? IOS_BANNER_AD_UNIT
      : ANDROID_BANNER_AD_UNIT;
  try {
    await admob.showBanner({
      adId,
      adSize: 'ADAPTIVE_BANNER',
      position: 'BOTTOM_CENTER',
      margin: 60,
      isTesting: isDev || (!process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID && !process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID),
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
