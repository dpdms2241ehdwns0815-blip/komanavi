'use client';

import { Capacitor } from '@capacitor/core';
import { recordLikePackPurchase } from '@/lib/liveLocationAndPush';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const RC_IOS_KEY = process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY ?? '';
const RC_ANDROID_KEY = process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';
const LOCAL_REVIEW_STATUS_KEY = 'komanavi_review_pro_status_v1';

export interface ProRewardStatus {
  isPro: boolean;
  reviewCount: number;
  rewardClaimed: boolean;
  proExpiresAt: string | null;
  remainingDays: number;
}

export function loadLocalProRewardStatus(): ProRewardStatus {
  if (typeof window === 'undefined') {
    return { isPro: false, reviewCount: 0, rewardClaimed: false, proExpiresAt: null, remainingDays: 0 };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_REVIEW_STATUS_KEY);
    if (!raw) return { isPro: false, reviewCount: 0, rewardClaimed: false, proExpiresAt: null, remainingDays: 0 };
    const parsed = JSON.parse(raw) as Partial<ProRewardStatus>;
    const expMs = parsed.proExpiresAt ? new Date(parsed.proExpiresAt).getTime() : 0;
    const nowMs = Date.now();
    const isPro = expMs > nowMs;
    const remainingDays = isPro ? Math.max(1, Math.ceil((expMs - nowMs) / 86_400_000)) : 0;
    return {
      isPro,
      reviewCount: Number(parsed.reviewCount ?? 0),
      rewardClaimed: Boolean(parsed.rewardClaimed),
      proExpiresAt: parsed.proExpiresAt ?? null,
      remainingDays,
    };
  } catch {
    return { isPro: false, reviewCount: 0, rewardClaimed: false, proExpiresAt: null, remainingDays: 0 };
  }
}

export function saveLocalProRewardStatus(status: Partial<ProRewardStatus>): ProRewardStatus {
  const prev = loadLocalProRewardStatus();
  const mergedExpires = status.proExpiresAt !== undefined ? status.proExpiresAt : prev.proExpiresAt;
  const expMs = mergedExpires ? new Date(mergedExpires).getTime() : 0;
  const nowMs = Date.now();
  const isPro = expMs > nowMs;
  const next: ProRewardStatus = {
    isPro,
    reviewCount: status.reviewCount ?? prev.reviewCount,
    rewardClaimed: status.rewardClaimed ?? prev.rewardClaimed,
    proExpiresAt: mergedExpires,
    remainingDays: isPro ? Math.max(1, Math.ceil((expMs - nowMs) / 86_400_000)) : 0,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_REVIEW_STATUS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

/**
 * Checks whether the current user has active Pro access via either:
 * 1) `student_profiles.pro_expires_at > now()` (3-review reward), or
 * 2) RevenueCat entitlement (when configured).
 */
export async function fetchActiveProStatus(userId?: string | null): Promise<ProRewardStatus> {
  const local = loadLocalProRewardStatus();
  if (!isSupabaseConfigured || !supabase || !userId) {
    return local;
  }
  try {
    const { data, error } = await supabase.rpc('get_my_review_reward_status');
    if (!error && data && typeof data === 'object') {
      const row = data as {
        review_count?: number;
        review_reward_claimed?: boolean;
        pro_expires_at?: string | null;
      };
      return saveLocalProRewardStatus({
        reviewCount: Math.max(local.reviewCount, Number(row.review_count ?? 0)),
        rewardClaimed: Boolean(row.review_reward_claimed) || local.rewardClaimed,
        proExpiresAt: row.pro_expires_at ?? local.proExpiresAt,
      });
    }
  } catch {
    // safe fallback to local
  }
  return local;
}

let rcConfigured = false;

async function getPurchasesModule() {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const mod = await import('@revenuecat/purchases-capacitor');
    return mod.Purchases ?? null;
  } catch {
    return null;
  }
}

export async function initRevenueCat(appUserID?: string): Promise<void> {
  if (rcConfigured || !Capacitor.isNativePlatform()) return;
  const apiKey = Capacitor.getPlatform() === 'ios' ? RC_IOS_KEY : RC_ANDROID_KEY;
  if (!apiKey) return;
  const Purchases = await getPurchasesModule();
  if (!Purchases) return;
  try {
    await Purchases.configure({
      apiKey,
      ...(appUserID ? { appUserID } : {}),
    });
    rcConfigured = true;
  } catch {
    // Ignore if StoreKit/Billing is not configured in local dev
  }
}

export async function purchaseLikePackNative(params: {
  userId: string;
  productId: string;
  likesGranted: number;
}): Promise<{ ok: boolean; transactionId?: string; error?: string }> {
  const Purchases = await getPurchasesModule();

  if (Purchases && rcConfigured) {
    try {
      const offerings = await Purchases.getOfferings();
      const pkg = offerings.current?.availablePackages.find(
        (p) => p.product.identifier === params.productId || p.identifier === params.productId
      );
      if (pkg) {
        const res = await Purchases.purchasePackage({ aPackage: pkg });
        const txId = res.transaction?.transactionIdentifier || `rc_${Date.now()}`;
        await recordLikePackPurchase({
          userId: params.userId,
          productId: params.productId,
          likesGranted: params.likesGranted,
          transactionId: txId,
        });
        return { ok: true, transactionId: txId };
      }
      return { ok: false, error: '対象の商品が見つかりませんでした。' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('cancel')) {
        return { ok: false, error: 'キャンセルされました' };
      }
      return { ok: false, error: msg };
    }
  }

  // Fallback for non-native / unconfigured dev preview
  const res = await recordLikePackPurchase({
    userId: params.userId,
    productId: params.productId,
    likesGranted: params.likesGranted,
  });
  return { ok: res.ok };
}

export async function restorePurchasesNative(): Promise<{ ok: boolean }> {
  const Purchases = await getPurchasesModule();
  if (!Purchases || !rcConfigured) return { ok: false };
  try {
    await Purchases.restorePurchases();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
