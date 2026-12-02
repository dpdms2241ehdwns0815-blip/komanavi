'use client';

import { Capacitor } from '@capacitor/core';
import { isIapEnabled } from '@/config/appMode';
import { recordLikePackPurchase } from '@/lib/liveLocationAndPush';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const RC_IOS_KEY = process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY ?? '';
const RC_ANDROID_KEY = process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';
const LOCAL_REVIEW_STATUS_KEY = 'komanavi_review_iine_reward_v2';
const LOCAL_IINE_LEDGER_KEY = 'komanavi_iine_balance_v2';

export const DAILY_FREE_IINE_LIMIT = 5;
export const MVP_DAILY_FREE_IINE_LIMIT = 20;
export const SUPER_IINE_COST = 3;
export const NORMAL_IINE_COST = 1;

export function getActiveDailyFreeLikeLimit(): number {
  return isIapEnabled() ? DAILY_FREE_IINE_LIMIT : MVP_DAILY_FREE_IINE_LIMIT;
}

export function getJstResetCountdownLabel(now = new Date()): string {
  const jstStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  const [hh, mm, ss] = jstStr.split(':').map(Number);
  const elapsedSec = (hh || 0) * 3600 + (mm || 0) * 60 + (ss || 0);
  const leftSec = Math.max(0, 86400 - elapsedSec);
  const hLeft = Math.floor(leftSec / 3600);
  const mLeft = Math.floor((leftSec % 3600) / 60);
  return `毎日0:00リセット · あと${hLeft}時間${String(mLeft).padStart(2, '0')}分`;
}

export interface LikePackItem {
  productId: string;
  count: number;
  priceLabel: string;
  tag: string;
  welcomeOnly?: boolean;
}

export const LIKE_PACK_CATALOG: LikePackItem[] = [
  {
    productId: 'komanavi_iine_welcome_15',
    count: 15,
    priceLabel: '¥160',
    tag: '初回限定・1.5倍',
    welcomeOnly: true,
  },
  {
    productId: 'komanavi_iine_10',
    count: 10,
    priceLabel: '¥160',
    tag: 'ライト',
  },
  {
    productId: 'komanavi_iine_30',
    count: 30,
    priceLabel: '¥380',
    tag: '人気・20%お得',
  },
  {
    productId: 'komanavi_iine_100',
    count: 100,
    priceLabel: '¥980',
    tag: 'まとめ買い・39%お得',
  },
];

export interface ReviewRewardStatus {
  reviewCount: number;
  rewardClaimed: boolean;
  paidIineStock: number;
}

export function getTokyoDateStr(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function scopedStorageKey(baseKey: string, userId?: string | null): string {
  const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `${baseKey}_${clean}` : baseKey;
}

export function loadLocalReviewRewardStatus(userId?: string | null): ReviewRewardStatus {
  if (typeof window === 'undefined') {
    return { reviewCount: 0, rewardClaimed: false, paidIineStock: 0 };
  }
  const key = scopedStorageKey(LOCAL_REVIEW_STATUS_KEY, userId);
  try {
    const raw = window.localStorage.getItem(key) ?? (userId ? window.localStorage.getItem(LOCAL_REVIEW_STATUS_KEY) : null);
    if (!raw) return { reviewCount: 0, rewardClaimed: false, paidIineStock: 0 };
    const parsed = JSON.parse(raw) as Partial<ReviewRewardStatus>;
    return {
      reviewCount: Number(parsed.reviewCount ?? 0),
      rewardClaimed: Boolean(parsed.rewardClaimed),
      paidIineStock: Number(parsed.paidIineStock ?? 0),
    };
  } catch {
    return { reviewCount: 0, rewardClaimed: false, paidIineStock: 0 };
  }
}

export function saveLocalReviewRewardStatus(
  status: Partial<ReviewRewardStatus>,
  userId?: string | null
): ReviewRewardStatus {
  const prev = loadLocalReviewRewardStatus(userId);
  const next: ReviewRewardStatus = {
    reviewCount: status.reviewCount ?? prev.reviewCount,
    rewardClaimed: status.rewardClaimed ?? prev.rewardClaimed,
    paidIineStock: status.paidIineStock ?? prev.paidIineStock,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(scopedStorageKey(LOCAL_REVIEW_STATUS_KEY, userId), JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export async function fetchReviewRewardStatus(userId?: string | null): Promise<ReviewRewardStatus> {
  const local = loadLocalReviewRewardStatus(userId);
  if (!isSupabaseConfigured || !supabase || !userId) {
    return local;
  }
  try {
    const { data, error } = await supabase.rpc('get_my_review_reward_status');
    if (!error && data && typeof data === 'object') {
      const row = data as {
        review_count?: number;
        review_reward_claimed?: boolean;
        paid_iine_stock?: number;
      };
      return saveLocalReviewRewardStatus(
        {
          reviewCount: Math.max(local.reviewCount, Number(row.review_count ?? 0)),
          rewardClaimed: Boolean(row.review_reward_claimed) || local.rewardClaimed,
          paidIineStock: Number(row.paid_iine_stock ?? local.paidIineStock),
        },
        userId
      );
    }
  } catch {
    // safe fallback
  }
  return local;
}

export interface IineBalanceSnapshot {
  dailyFreeUsed: number;
  dailyFreeDate: string;
  paidIineStock: number;
  welcomePackPurchased: boolean;
}

export function loadLocalIineBalance(userId?: string | null): IineBalanceSnapshot {
  const today = getTokyoDateStr();
  if (typeof window === 'undefined') {
    return { dailyFreeUsed: 0, dailyFreeDate: today, paidIineStock: 0, welcomePackPurchased: false };
  }
  const key = scopedStorageKey(LOCAL_IINE_LEDGER_KEY, userId);
  try {
    const raw = window.localStorage.getItem(key) ?? (userId ? window.localStorage.getItem(LOCAL_IINE_LEDGER_KEY) : null);
    if (!raw) return { dailyFreeUsed: 0, dailyFreeDate: today, paidIineStock: 0, welcomePackPurchased: false };
    const parsed = JSON.parse(raw) as Partial<IineBalanceSnapshot>;
    const isSameDay = parsed.dailyFreeDate === today;
    return {
      dailyFreeUsed: isSameDay ? Number(parsed.dailyFreeUsed ?? 0) : 0,
      dailyFreeDate: today,
      paidIineStock: Math.max(0, Number(parsed.paidIineStock ?? 0)),
      welcomePackPurchased: Boolean(parsed.welcomePackPurchased),
    };
  } catch {
    return { dailyFreeUsed: 0, dailyFreeDate: today, paidIineStock: 0, welcomePackPurchased: false };
  }
}

export function saveLocalIineBalance(
  snap: Partial<IineBalanceSnapshot>,
  userId?: string | null
): IineBalanceSnapshot {
  const prev = loadLocalIineBalance(userId);
  const next: IineBalanceSnapshot = {
    dailyFreeUsed: Math.max(0, snap.dailyFreeUsed ?? prev.dailyFreeUsed),
    dailyFreeDate: getTokyoDateStr(),
    paidIineStock: Math.max(0, snap.paidIineStock ?? prev.paidIineStock),
    welcomePackPurchased: snap.welcomePackPurchased ?? prev.welcomePackPurchased,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(scopedStorageKey(LOCAL_IINE_LEDGER_KEY, userId), JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export async function consumeIineAtomic(params: {
  targetUserId: string;
  message?: string;
  currentFreeUsed: number;
  currentPaidStock: number;
}): Promise<{
  ok: boolean;
  needPack?: boolean;
  dailyFreeUsed: number;
  paidIineStock: number;
  cost: number;
}> {
  const cleanMsg = (params.message ?? '').trim();
  const cost = cleanMsg.length > 0 ? SUPER_IINE_COST : NORMAL_IINE_COST;

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.rpc('consume_iine_v10', {
        p_target_user_id: params.targetUserId,
        p_message: cleanMsg || null,
      });
      if (!error && data && typeof data === 'object') {
        const res = data as {
          ok?: boolean;
          need_pack?: boolean;
          daily_free_iine_used?: number;
          paid_iine_stock?: number;
        };
        if (res.need_pack || res.ok === false) {
          return {
            ok: false,
            needPack: true,
            dailyFreeUsed: Number(res.daily_free_iine_used ?? params.currentFreeUsed),
            paidIineStock: Number(res.paid_iine_stock ?? params.currentPaidStock),
            cost,
          };
        }
        const nextSnap = saveLocalIineBalance({
          dailyFreeUsed: Number(res.daily_free_iine_used ?? params.currentFreeUsed),
          paidIineStock: Number(res.paid_iine_stock ?? params.currentPaidStock),
        });
        return {
          ok: true,
          dailyFreeUsed: nextSnap.dailyFreeUsed,
          paidIineStock: nextSnap.paidIineStock,
          cost,
        };
      }
    } catch {
      // Fall through to local atomic computation
    }
  }

  const freeLeft = Math.max(0, getActiveDailyFreeLikeLimit() - params.currentFreeUsed);
  if (freeLeft + params.currentPaidStock < cost) {
    return {
      ok: false,
      needPack: isIapEnabled(),
      dailyFreeUsed: params.currentFreeUsed,
      paidIineStock: params.currentPaidStock,
      cost,
    };
  }
  const freeConsumed = Math.min(freeLeft, cost);
  const stockConsumed = cost - freeConsumed;
  const nextFreeUsed = params.currentFreeUsed + freeConsumed;
  const nextPaidStock = params.currentPaidStock - stockConsumed;
  saveLocalIineBalance({ dailyFreeUsed: nextFreeUsed, paidIineStock: nextPaidStock });
  return {
    ok: true,
    dailyFreeUsed: nextFreeUsed,
    paidIineStock: nextPaidStock,
    cost,
  };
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
  if (!isIapEnabled() || rcConfigured || !Capacitor.isNativePlatform()) return;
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
    // Safe fallback when StoreKit/Billing is not configured
  }
}

export async function purchaseLikePackNative(params: {
  userId: string;
  productId: string;
  likesGranted: number;
}): Promise<{ ok: boolean; transactionId?: string; paidIineStock?: number; error?: string }> {
  if (!isIapEnabled()) {
    return { ok: false, error: '現在はMVP公開中のため課金機能は停止しています' };
  }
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
        let nextStock: number | undefined;
        if (isSupabaseConfigured && supabase) {
          const { data } = await supabase.rpc('grant_paid_iine_stock_v10', {
            p_product_id: params.productId,
            p_delta: params.likesGranted,
            p_reason: 'purchase',
            p_store_tx_id: txId,
          });
          if (data && typeof data === 'object' && 'paid_iine_stock' in data) {
            nextStock = Number((data as { paid_iine_stock?: number }).paid_iine_stock);
          }
        }
        await recordLikePackPurchase({
          userId: params.userId,
          productId: params.productId,
          likesGranted: params.likesGranted,
          transactionId: txId,
        });
        return { ok: true, transactionId: txId, paidIineStock: nextStock };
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

  // Safe fallback for non-native / unconfigured dev preview
  const txId = `dev_${params.productId}_${Date.now()}`;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.rpc('grant_paid_iine_stock_v10', {
        p_product_id: params.productId,
        p_delta: params.likesGranted,
        p_reason: 'purchase',
        p_store_tx_id: txId,
      });
      if (data && typeof data === 'object' && 'paid_iine_stock' in data) {
        return {
          ok: true,
          transactionId: txId,
          paidIineStock: Number((data as { paid_iine_stock?: number }).paid_iine_stock),
        };
      }
    } catch {
      // ignore and fall back to local
    }
  }

  const res = await recordLikePackPurchase({
    userId: params.userId,
    productId: params.productId,
    likesGranted: params.likesGranted,
    transactionId: txId,
  });
  return { ok: res.ok, transactionId: txId };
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
