'use client';

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  formatCompactPushPreview,
  parsePushNavigatePayload,
  queuePendingPushNavigation,
  shouldSuppressForegroundBanner,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';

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
let pushRuntimeListenersBound = false;
let academicNoticePushEnabled = true;

/** Updates client-side foreground gate for the unified university academic notice toggle. */
export function setAcademicNoticePushPreference(enabled: boolean): void {
  academicNoticePushEnabled = Boolean(enabled);
}

function computeForegroundPushId(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 10_000 + ((hash >>> 0) % 9_500);
}

/** Checks OS notification permission directly so JS state drift cannot suppress push setup. */
export async function resolveNativePushPermissionGranted(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    if (Capacitor.isPluginAvailable('PushNotifications')) {
      const perm = await PushNotifications.checkPermissions();
      if (perm?.receive === 'granted') return true;
    }
    if (Capacitor.isPluginAvailable('LocalNotifications')) {
      const localPerm = await LocalNotifications.checkPermissions();
      if (localPerm?.display === 'granted') return true;
    }
  } catch {
    // Ignore permission probe errors
  }
  return false;
}

/** Ensures Android high-priority notification channel exists on native startup/resume. */
export function ensureNativePushChannel(): void {
  if (!Capacitor.isNativePlatform()) return;
  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
  ensureNativePushRuntimeListeners(platform);
}

function dispatchPushNavigationEvent(payload: PushNavigatePayload): void {
  queuePendingPushNavigation(payload);
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PushNavigatePayload>('komanavi-push-navigate', {
      detail: payload,
    })
  );
}

function buildLocalNotificationExtra(payload: PushNavigatePayload): Record<string, string> {
  const extra: Record<string, string> = {
    kind: payload.kind,
    type: payload.type,
  };
  if (typeof payload.targetTab === 'number') extra.targetTab = String(payload.targetTab);
  if (payload.roomId) extra.roomId = payload.roomId;
  if (payload.threadId) extra.threadId = payload.threadId;
  if (payload.groupId) extra.groupId = payload.groupId;
  if (payload.postId) extra.postId = payload.postId;
  if (payload.ticketId) extra.ticketId = payload.ticketId;
  if (payload.profileId) extra.profileId = payload.profileId;
  if (payload.courseKey) extra.courseKey = payload.courseKey;
  if (payload.taskId) extra.taskId = payload.taskId;
  if (payload.status) extra.status = payload.status;
  if (payload.sourceRef) extra.sourceRef = payload.sourceRef;
  return extra;
}

function ensureNativePushRuntimeListeners(platform: 'ios' | 'android'): void {
  if (pushRuntimeListenersBound || !Capacitor.isNativePlatform()) return;
  pushRuntimeListenersBound = true;

  if (Capacitor.isPluginAvailable('LocalNotifications')) {
    void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const notif = action?.notification;
      const payload = parsePushNavigatePayload(notif?.extra, notif?.title, notif?.body);
      dispatchPushNavigationEvent(payload);
    }).catch(() => undefined);
  }

  if (!Capacitor.isPluginAvailable('PushNotifications')) return;

  if (platform === 'android' && typeof PushNotifications.createChannel === 'function') {
    void PushNotifications.createChannel({
      id: 'komanavi_default',
      name: 'コマナビ通知',
      description: '休講・交通・コマ友メッセージ・リマインド通知',
      importance: 4,
      visibility: 1,
    }).catch(() => undefined);
  }

  void PushNotifications.addListener('pushNotificationReceived', (notification) => {
    const compact = formatCompactPushPreview(notification?.title, notification?.body);
    const payload = parsePushNavigatePayload(
      notification?.data,
      compact.title,
      compact.body
    );

    if (shouldSuppressForegroundBanner(payload)) {
      return;
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<PushNavigatePayload>('komanavi-foreground-push', {
          detail: payload,
        })
      );
    }

    // Android/iOS do not auto-display FCM banners in foreground; surface an OS local banner when permitted.
    const isAcademicPush = payload.type === 'academic_notice' || payload.type === 'cancel_notice';
    if (
      Capacitor.isNativePlatform() &&
      Capacitor.isPluginAvailable('LocalNotifications') &&
      (!isAcademicPush || academicNoticePushEnabled) &&
      (compact.title || compact.body)
    ) {
      const seed = `${notification?.id ?? ''}:${payload.type}:${compact.title}:${compact.body}`;
      const extra = buildLocalNotificationExtra(payload);
      void LocalNotifications.checkPermissions()
        .then((perm) => {
          if (perm?.display !== 'granted') return;
          return LocalNotifications.schedule({
            notifications: [
              {
                id: computeForegroundPushId(seed),
                title: compact.title,
                body: compact.body || '新しい通知があります',
                channelId: 'komanavi_default',
                schedule: { at: new Date(Date.now() + 250), allowWhileIdle: true },
                extra,
              },
            ],
          });
        })
        .catch(() => undefined);
    }
  }).catch(() => undefined);

  void PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const notif = action?.notification;
    const payload = parsePushNavigatePayload(notif?.data, notif?.title, notif?.body);
    dispatchPushNavigationEvent(payload);
  }).catch(() => undefined);
}

export type SocialPushEventType =
  | 'dm'
  | 'koma_dm'
  | 'group_chat'
  | 'talk_request'
  | 'koma_match'
  | 'post_comment'
  | 'feed_comment'
  | 'group_join'
  | 'group_event'
  | 'post_like'
  | 'koma_id_result'
  | 'support_reply';

/**
 * Triggers verified social push delivery via `dispatch-social-push` Edge Function.
 * Fire-and-forget; requires active user JWT and fails silently on network/guest errors.
 */
export async function dispatchSocialPushEvent(params: {
  eventType: SocialPushEventType;
  roomId?: string;
  threadId?: string;
  groupId?: string;
  postId?: string;
  ticketId?: string;
  verificationId?: string;
  status?: string;
  targetUserId?: string;
  previewText?: string;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/$/, '');
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  if (!supabaseUrl || !anonKey) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) return;
    await fetch(`${supabaseUrl}/functions/v1/dispatch-social-push`, {
      method: 'POST',
      signal: AbortSignal.timeout(6_000),
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-blocking best-effort remote push notification
  }
}

/**
 * Registers native iOS (APNs) or Android (FCM) push token into `public.push_tokens`.
 * Deduplicates concurrent/repeat registrations and guards missing OS permission, plugin availability, or auth session.
 */
export async function registerNativePushToken(params: {
  userId: string;
  universityId: string;
  firstPeriodEnabled: boolean;
  academicNoticeEnabled?: boolean;
}): Promise<void> {
  const academicEnabled = params.academicNoticeEnabled !== false;
  academicNoticePushEnabled = academicEnabled;
  if (!Capacitor.isNativePlatform() || !isSupabaseConfigured || !supabase) return;
  if (!Capacitor.isPluginAvailable('PushNotifications')) return;
  if (!UUID_RE.test(params.userId)) return;

  const signature = `${params.userId}:${params.universityId}:${params.firstPeriodEnabled}:${academicEnabled}`;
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

      ensureNativePushRuntimeListeners(platform);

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
              asiato_enabled: false,
              first_period_enabled: params.firstPeriodEnabled,
              academic_notice_enabled: academicEnabled,
              dm_enabled: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,platform' }
          );
          if (!error) {
            registeredPushSignature = signature;
          } else {
            console.warn('[push] push_tokens upsert error:', error.message);
          }
        } catch (err) {
          console.warn('[push] push_tokens upsert exception:', err instanceof Error ? err.message : String(err));
        } finally {
          cleanup();
        }
      });

      errListener = await PushNotifications.addListener('registrationError', (err) => {
        console.warn('[push] native registrationError:', err);
        cleanup();
      });

      timeoutId = setTimeout(cleanup, 30_000);
      await PushNotifications.register();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('FirebaseApp') || msg.includes('IllegalStateException')) {
        // Android build without google-services.json: prevent repeated crash attempts
        registeredPushSignature = signature;
      }
      console.warn('[push] PushNotifications.register skipped/failed:', msg);
    } finally {
      inFlightPushRegistration = null;
    }
  })();

  await inFlightPushRegistration;
}

export async function syncPushPreferences(params: {
  userId: string;
  firstPeriodEnabled: boolean;
  academicNoticeEnabled?: boolean;
}): Promise<void> {
  const academicEnabled = params.academicNoticeEnabled !== false;
  academicNoticePushEnabled = academicEnabled;
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) return;
    await supabase
      .from('push_tokens')
      .update({
        asiato_enabled: false,
        first_period_enabled: params.firstPeriodEnabled,
        academic_notice_enabled: academicEnabled,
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
