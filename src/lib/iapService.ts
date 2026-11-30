'use client';

import { Capacitor } from '@capacitor/core';
import { recordLikePackPurchase } from '@/lib/liveLocationAndPush';

const RC_IOS_KEY = process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY ?? '';
const RC_ANDROID_KEY = process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';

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
