'use client';

import { Capacitor } from '@capacitor/core';
import { isIapEnabled } from '@/config/appMode';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const RC_IOS_KEY = process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY ?? '';
const RC_ANDROID_KEY = process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';
const LOCAL_REVIEW_STATUS_KEY = 'komanavi_review_request_reward_v2';
const LEGACY_LOCAL_REVIEW_STATUS_KEY = 'komanavi_review_iine_reward_v2';
const LOCAL_REQUEST_LEDGER_KEY = 'komanavi_request_balance_v2';
const LEGACY_LOCAL_REQUEST_LEDGER_KEY = 'komanavi_iine_balance_v2';

export const DAILY_FREE_TALK_REQUEST_LIMIT = 10;
export const MVP_DAILY_FREE_TALK_REQUEST_LIMIT = 10;
export const TALK_REQUEST_COST = 1;

const TOKYO_CLOCK_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tokyo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const TOKYO_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getActiveDailyFreeRequestLimit(): number {
  return isIapEnabled() ? DAILY_FREE_TALK_REQUEST_LIMIT : MVP_DAILY_FREE_TALK_REQUEST_LIMIT;
}

export function getJstResetCountdownLabel(now = new Date()): string {
  const jstStr = TOKYO_CLOCK_FORMATTER.format(now);
  const [hh, mm, ss] = jstStr.split(':').map(Number);
  const elapsedSec = (hh || 0) * 3600 + (mm || 0) * 60 + (ss || 0);
  const leftSec = Math.max(0, 86400 - elapsedSec);
  const hLeft = Math.floor(leftSec / 3600);
  const mLeft = Math.floor((leftSec % 3600) / 60);
  return `毎日0:00リセット · あと${hLeft}時間${String(mLeft).padStart(2, '0')}分`;
}

export interface ReviewRewardStatus {
  reviewCount: number;
  rewardClaimed: boolean;
  bonusRequestStock: number;
}

export function getTokyoDateStr(now = new Date()): string {
  return TOKYO_DATE_FORMATTER.format(now);
}

function scopedStorageKey(baseKey: string, userId?: string | null): string {
  const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `${baseKey}_${clean}` : baseKey;
}

export function loadLocalReviewRewardStatus(userId?: string | null): ReviewRewardStatus {
  if (typeof window === 'undefined') {
    return { reviewCount: 0, rewardClaimed: false, bonusRequestStock: 0 };
  }
  const key = scopedStorageKey(LOCAL_REVIEW_STATUS_KEY, userId);
  const legacyKey = scopedStorageKey(LEGACY_LOCAL_REVIEW_STATUS_KEY, userId);
  type LegacyRewardShape = Partial<ReviewRewardStatus> & { paidIineStock?: number };
  const parsed =
    readCachedJson<LegacyRewardShape | null>(key, null) ??
    readCachedJson<LegacyRewardShape | null>(legacyKey, null) ??
    (userId
      ? readCachedJson<LegacyRewardShape | null>(LOCAL_REVIEW_STATUS_KEY, null) ??
        readCachedJson<LegacyRewardShape | null>(LEGACY_LOCAL_REVIEW_STATUS_KEY, null)
      : null);
  if (!parsed) return { reviewCount: 0, rewardClaimed: false, bonusRequestStock: 0 };
  return {
    reviewCount: Number(parsed.reviewCount ?? 0),
    rewardClaimed: Boolean(parsed.rewardClaimed),
    bonusRequestStock: Number(parsed.bonusRequestStock ?? parsed.paidIineStock ?? 0),
  };
}

export function saveLocalReviewRewardStatus(
  status: Partial<ReviewRewardStatus>,
  userId?: string | null
): ReviewRewardStatus {
  const prev = loadLocalReviewRewardStatus(userId);
  const next: ReviewRewardStatus = {
    reviewCount: status.reviewCount ?? prev.reviewCount,
    rewardClaimed: status.rewardClaimed ?? prev.rewardClaimed,
    bonusRequestStock: status.bonusRequestStock ?? prev.bonusRequestStock,
  };
  writeCachedJson(scopedStorageKey(LOCAL_REVIEW_STATUS_KEY, userId), next);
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
          bonusRequestStock: Number(row.paid_iine_stock ?? local.bonusRequestStock),
        },
        userId
      );
    }
  } catch {
    // safe fallback
  }
  return local;
}

export interface TalkRequestBalanceSnapshot {
  dailyFreeUsed: number;
  dailyFreeDate: string;
  bonusRequestStock: number;
}

export function loadLocalTalkRequestBalance(userId?: string | null): TalkRequestBalanceSnapshot {
  const today = getTokyoDateStr();
  if (typeof window === 'undefined') {
    return { dailyFreeUsed: 0, dailyFreeDate: today, bonusRequestStock: 0 };
  }
  const key = scopedStorageKey(LOCAL_REQUEST_LEDGER_KEY, userId);
  const legacyKey = scopedStorageKey(LEGACY_LOCAL_REQUEST_LEDGER_KEY, userId);
  type LegacyBalanceShape = Partial<TalkRequestBalanceSnapshot> & { paidIineStock?: number };
  const parsed =
    readCachedJson<LegacyBalanceShape | null>(key, null) ??
    readCachedJson<LegacyBalanceShape | null>(legacyKey, null) ??
    (userId
      ? readCachedJson<LegacyBalanceShape | null>(LOCAL_REQUEST_LEDGER_KEY, null) ??
        readCachedJson<LegacyBalanceShape | null>(LEGACY_LOCAL_REQUEST_LEDGER_KEY, null)
      : null);
  if (!parsed) return { dailyFreeUsed: 0, dailyFreeDate: today, bonusRequestStock: 0 };
  const isSameDay = parsed.dailyFreeDate === today;
  return {
    dailyFreeUsed: isSameDay ? Number(parsed.dailyFreeUsed ?? 0) : 0,
    dailyFreeDate: today,
    bonusRequestStock: Math.max(0, Number(parsed.bonusRequestStock ?? parsed.paidIineStock ?? 0)),
  };
}

export function saveLocalTalkRequestBalance(
  snap: Partial<TalkRequestBalanceSnapshot>,
  userId?: string | null
): TalkRequestBalanceSnapshot {
  const prev = loadLocalTalkRequestBalance(userId);
  const next: TalkRequestBalanceSnapshot = {
    dailyFreeUsed: Math.max(0, snap.dailyFreeUsed ?? prev.dailyFreeUsed),
    dailyFreeDate: getTokyoDateStr(),
    bonusRequestStock: Math.max(0, snap.bonusRequestStock ?? prev.bonusRequestStock),
  };
  writeCachedJson(scopedStorageKey(LOCAL_REQUEST_LEDGER_KEY, userId), next);
  return next;
}

export async function consumeTalkRequestAtomic(params: {
  targetUserId: string;
  message?: string;
  currentFreeUsed: number;
  currentBonusStock: number;
}): Promise<{
  ok: boolean;
  needPack?: boolean;
  dailyFreeUsed: number;
  bonusRequestStock: number;
  cost: number;
}> {
  const cost = TALK_REQUEST_COST;

  if (isSupabaseConfigured && supabase) {
    try {
      // Always pass p_message: null so DB quota deducts uniform 1 unit per talk request
      const { data, error } = await supabase.rpc('consume_iine_v10', {
        p_target_user_id: params.targetUserId,
        p_message: null,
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
            bonusRequestStock: Number(res.paid_iine_stock ?? params.currentBonusStock),
            cost,
          };
        }
        const nextSnap = saveLocalTalkRequestBalance({
          dailyFreeUsed: Number(res.daily_free_iine_used ?? params.currentFreeUsed),
          bonusRequestStock: Number(res.paid_iine_stock ?? params.currentBonusStock),
        });
        return {
          ok: true,
          dailyFreeUsed: nextSnap.dailyFreeUsed,
          bonusRequestStock: nextSnap.bonusRequestStock,
          cost,
        };
      }
    } catch {
      // Fall through to local atomic computation
    }
  }

  const freeLeft = Math.max(0, getActiveDailyFreeRequestLimit() - params.currentFreeUsed);
  if (freeLeft + params.currentBonusStock < cost) {
    return {
      ok: false,
      needPack: isIapEnabled(),
      dailyFreeUsed: params.currentFreeUsed,
      bonusRequestStock: params.currentBonusStock,
      cost,
    };
  }
  const freeConsumed = Math.min(freeLeft, cost);
  const stockConsumed = cost - freeConsumed;
  const nextFreeUsed = params.currentFreeUsed + freeConsumed;
  const nextBonusStock = params.currentBonusStock - stockConsumed;
  saveLocalTalkRequestBalance({ dailyFreeUsed: nextFreeUsed, bonusRequestStock: nextBonusStock });
  return {
    ok: true,
    dailyFreeUsed: nextFreeUsed,
    bonusRequestStock: nextBonusStock,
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
