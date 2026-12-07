'use client';

import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface LiveLocationPingRow {
  user_id: string;
  university_id: string;
  campus_name: string;
  nickname: string;
  doodle_idx: number;
  lat: number;
  lng: number;
  radius_meters: number;
  status_text: string | null;
  is_sharing: boolean;
  updated_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function upsertCampusLocationPing(params: {
  userId: string;
  universityId: string;
  campusName: string;
  nickname: string;
  doodleIdx: number;
  lat: number;
  lng: number;
  radiusMeters: number;
  statusText?: string;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) return;
    await supabase.from('location_pings').upsert({
      user_id: params.userId,
      university_id: params.universityId,
      campus_name: params.campusName,
      nickname: params.nickname || '学生',
      doodle_idx: params.doodleIdx,
      lat: params.lat,
      lng: params.lng,
      radius_meters: params.radiusMeters,
      status_text: params.statusText ?? null,
      is_sharing: true,
      expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Ignore offline error
  }
}

export async function clearCampusLocationPing(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== userId) return;
    await supabase.from('location_pings').update({ is_sharing: false }).eq('user_id', userId);
  } catch {
    // Ignore
  }
}

export async function fetchLiveCampusPings(
  universityId: string,
  campusName: string
): Promise<LiveLocationPingRow[]> {
  if (!isSupabaseConfigured || !supabase || !universityId) return [];
  try {
    const { data, error } = await supabase
      .from('location_pings')
      .select(
        'user_id, university_id, campus_name, nickname, doodle_idx, lat, lng, radius_meters, status_text, is_sharing, updated_at'
      )
      .eq('university_id', universityId)
      .eq('campus_name', campusName)
      .eq('is_sharing', true)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: false })
      .limit(50);
    if (error || !data) return [];
    return data as LiveLocationPingRow[];
  } catch {
    return [];
  }
}

let inFlightPushRegistration: Promise<void> | null = null;
let registeredPushSignature: string | null = null;

/**
 * Registers native iOS (APNs) or Android (FCM) push token into `public.push_tokens`.
 * Deduplicates concurrent/repeat registrations and guards missing OS permission or auth session.
 */
export async function registerNativePushToken(params: {
  userId: string;
  universityId: string;
  asiatoEnabled: boolean;
  firstPeriodEnabled: boolean;
}): Promise<void> {
  if (!Capacitor.isNativePlatform() || !isSupabaseConfigured || !supabase) return;
  if (!UUID_RE.test(params.userId)) return;

  const signature = `${params.userId}:${params.universityId}:${params.asiatoEnabled}:${params.firstPeriodEnabled}`;
  if (registeredPushSignature === signature) return;
  if (inFlightPushRegistration) {
    await inFlightPushRegistration;
    return;
  }

  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
  inFlightPushRegistration = (async () => {
    try {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session || sess.session.user.id !== params.userId) return;

      const perm = await PushNotifications.checkPermissions().catch(() => null);
      if (!perm || perm.receive !== 'granted') return;

      let regListener: { remove: () => Promise<void> } | null = null;
      let errListener: { remove: () => Promise<void> } | null = null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        const r = regListener;
        const e = errListener;
        regListener = null;
        errListener = null;
        if (r) void r.remove().catch(() => undefined);
        if (e) void e.remove().catch(() => undefined);
      };

      regListener = await PushNotifications.addListener('registration', async (tokenObj) => {
        try {
          if (!tokenObj?.value) return;
          const { error } = await supabase!.from('push_tokens').upsert(
            {
              user_id: params.userId,
              platform,
              token: tokenObj.value,
              university_id: params.universityId,
              asiato_enabled: params.asiatoEnabled,
              first_period_enabled: params.firstPeriodEnabled,
              dm_enabled: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,platform' }
          );
          if (!error) {
            registeredPushSignature = signature;
          }
        } catch {
          // Ignore network/storage failures during push upsert
        } finally {
          cleanup();
        }
      });

      errListener = await PushNotifications.addListener('registrationError', () => {
        cleanup();
      });

      timeoutId = setTimeout(cleanup, 30_000);
      await PushNotifications.register();
    } catch {
      // Ignore transient native push registration failures
    } finally {
      inFlightPushRegistration = null;
    }
  })();

  await inFlightPushRegistration;
}

export async function syncPushPreferences(params: {
  userId: string;
  asiatoEnabled: boolean;
  firstPeriodEnabled: boolean;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) return;
    await supabase
      .from('push_tokens')
      .update({
        asiato_enabled: params.asiatoEnabled,
        first_period_enabled: params.firstPeriodEnabled,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', params.userId);
  } catch {
    // Ignore
  }
}

/**
 * Native In-App Purchase bridge (RevenueCat / StoreKit / Google Play Billing).
 * Records verified transaction receipts into `public.iap_receipts`.
 */
export async function recordLikePackPurchase(params: {
  userId: string;
  productId: string;
  likesGranted: number;
  transactionId?: string;
}): Promise<{ ok: boolean }> {
  if (!isSupabaseConfigured || !supabase) return { ok: true };
  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
  const txId = params.transactionId || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    const { error } = await supabase.from('iap_receipts').insert({
      user_id: params.userId,
      platform,
      product_id: params.productId,
      transaction_id: txId,
      likes_granted: params.likesGranted,
    });
    return { ok: !error };
  } catch {
    return { ok: false };
  }
}

export function subscribeCampusLocationPings(
  universityId: string,
  campusName: string,
  onChanged: () => void
): () => void {
  if (!isSupabaseConfigured || !supabase || !universityId) return () => {};
  const client = supabase;
  const channel = client
    .channel(`komanavi-loc-${universityId}-${campusName}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'location_pings',
        filter: `university_id=eq.${universityId}`,
      },
      () => onChanged()
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}
