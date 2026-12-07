'use client';

import { Capacitor } from '@capacitor/core';

/**
 * Ad-free runtime capability helpers.
 * All AdMob / ad-tracking SDK hooks remain intentionally disabled for non-profit operation.
 */

export function isNativeIos(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export function isNativeMobile(): boolean {
  return Capacitor.isNativePlatform();
}

export function shouldShowIosAttPrePrompt(): boolean {
  return false;
}

export function markIosAttPrompted(): void {
  // No-op: ad tracking is disabled.
}

export async function requestIosAttAndInitAdMob(): Promise<{ ok: boolean }> {
  return { ok: false };
}

export async function initializeNativeAdMob(): Promise<void> {
  // No-op: AdMob is removed.
}

export async function showNativeBannerAd(): Promise<void> {
  // No-op: AdMob is removed.
}

export async function hideNativeBannerAd(): Promise<void> {
  // No-op: AdMob is removed.
}
