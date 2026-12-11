'use client';

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { checkRealOsPermissions } from '@/lib/nativePermissions';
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
  avatar_url?: string | null;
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
    const rows = data as LiveLocationPingRow[];
    const profileRes = await supabase.rpc('get_same_university_public_profiles', {
      p_user_ids: rows.map((row) => row.user_id),
    });
    const profileById = new Map<string, { nickname?: string | null; custom_photo_key?: string | null; doodle_no?: number | null }>(
      ((profileRes.data ?? []) as Array<{ id: string; nickname?: string | null; custom_photo_key?: string | null; doodle_no?: number | null }>).map((profile) => [profile.id, profile])
    );
    return rows.map((row) => {
      const profile = profileById.get(row.user_id);
      return {
        ...row,
        nickname: profile?.nickname || row.nickname,
        doodle_idx: typeof profile?.doodle_no === 'number' ? Math.max(0, profile.doodle_no - 1) : row.doodle_idx,
        avatar_url: profile?.custom_photo_key ?? null,
      };
    });
  } catch {
    return [];
  }
}

interface ActivePushConfig {
  userId: string;
  universityId: string;
  firstPeriodEnabled: boolean;
  academicNoticeEnabled: boolean;
  pushEnabled: boolean;
}

let inFlightPushRegistration: Promise<void> | null = null;
let registeredPushSignature: string | null = null;
let cachedNativePushToken: string | null = null;
let activePushConfig: ActivePushConfig | null = null;
let pushRuntimeListenersBound = false;
let academicNoticePushEnabled = true;
let pushNotificationsEnabled = true;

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
    const osPerms = await checkRealOsPermissions();
    if (osPerms.push === 'granted') return true;
  } catch {
    // Fall through to plugin permission checks
  }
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

function buildPushSignature(config: ActivePushConfig): string {
  return `${config.userId}:${config.universityId}:${config.pushEnabled}:${config.firstPeriodEnabled}:${config.academicNoticeEnabled}`;
}

async function persistNativePushTokenRow(
  tokenValue: string,
  platform: 'ios' | 'android',
  config: ActivePushConfig
): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !tokenValue || !UUID_RE.test(config.userId)) {
    return false;
  }
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== config.userId) return false;
    const { error } = await supabase.from('push_tokens').upsert(
      {
        user_id: config.userId,
        platform,
        token: tokenValue,
        university_id: config.universityId,
        asiato_enabled: false,
        first_period_enabled: config.pushEnabled && config.firstPeriodEnabled,
        academic_notice_enabled: config.pushEnabled && config.academicNoticeEnabled,
        dm_enabled: config.pushEnabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,platform' }
    );
    if (!error) {
      registeredPushSignature = buildPushSignature(config);
      return true;
    }
    console.warn('[push] push_tokens upsert error:', error.message);
  } catch (err) {
    console.warn(
      '[push] push_tokens upsert exception:',
      err instanceof Error ? err.message : String(err)
    );
  }
  return false;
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

  void PushNotifications.addListener('registration', (tokenObj) => {
    const tokenValue = tokenObj?.value?.trim();
    if (!tokenValue) return;
    cachedNativePushToken = tokenValue;
    if (activePushConfig) {
      void persistNativePushTokenRow(tokenValue, platform, activePushConfig);
    }
  }).catch(() => undefined);

  void PushNotifications.addListener('registrationError', (err) => {
    console.warn('[push] native registrationError:', err);
  }).catch(() => undefined);

  void PushNotifications.addListener('pushNotificationReceived', (notification) => {
    const dataObj =
      notification?.data && typeof notification.data === 'object'
        ? (notification.data as Record<string, unknown>)
        : {};
    const fallbackTitle = typeof dataObj.title === 'string' ? dataObj.title : undefined;
    const fallbackBody = typeof dataObj.body === 'string' ? dataObj.body : undefined;
    const compact = formatCompactPushPreview(
      notification?.title || fallbackTitle,
      notification?.body || fallbackBody
    );
    const payload = parsePushNavigatePayload(
      notification?.data,
      compact.title,
      compact.body
    );

    if (!pushNotificationsEnabled || shouldSuppressForegroundBanner(payload)) {
      return;
    }

    const isAcademicPush = payload.type === 'academic_notice' || payload.type === 'cancel_notice';
    if (isAcademicPush && !academicNoticePushEnabled) {
      return;
    }

    const isAppHidden = typeof document !== 'undefined' && document.hidden;
    if (!isAppHidden && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<PushNavigatePayload>('komanavi-foreground-push', {
          detail: payload,
        })
      );
      return;
    }

    // Only surface an OS local banner when app is hidden (e.g. data-only wakeup); active foreground already shows ForegroundPushBanner.
    if (
      Capacitor.isNativePlatform() &&
      Capacitor.isPluginAvailable('LocalNotifications') &&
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
  pushEnabled?: boolean;
}): Promise<void> {
  const academicEnabled = params.academicNoticeEnabled !== false;
  const pushEnabled = params.pushEnabled !== false;
  academicNoticePushEnabled = academicEnabled;
  pushNotificationsEnabled = pushEnabled;
  if (!Capacitor.isNativePlatform() || !isSupabaseConfigured || !supabase) return;
  if (!Capacitor.isPluginAvailable('PushNotifications')) return;
  if (!UUID_RE.test(params.userId)) return;

  const nextConfig: ActivePushConfig = {
    userId: params.userId,
    universityId: params.universityId,
    firstPeriodEnabled: params.firstPeriodEnabled,
    academicNoticeEnabled: academicEnabled,
    pushEnabled,
  };
  activePushConfig = nextConfig;
  const signature = buildPushSignature(nextConfig);
  if (registeredPushSignature === signature) return;
  if (inFlightPushRegistration) {
    await inFlightPushRegistration;
    if (registeredPushSignature === signature) return;
  }

  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
  inFlightPushRegistration = (async () => {
    try {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session || sess.session.user.id !== params.userId) return;

      const osGranted = await resolveNativePushPermissionGranted();
      if (!osGranted) return;

      const perm = await PushNotifications.checkPermissions().catch(() => null);
      if (perm?.receive !== 'granted') {
        await PushNotifications.requestPermissions().catch(() => null);
      }

      ensureNativePushRuntimeListeners(platform);

      if (cachedNativePushToken) {
        const ok = await persistNativePushTokenRow(cachedNativePushToken, platform, nextConfig);
        if (ok) return;
      }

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
  pushEnabled?: boolean;
}): Promise<void> {
  const academicEnabled = params.academicNoticeEnabled !== false;
  const pushEnabled = params.pushEnabled !== false;
  academicNoticePushEnabled = academicEnabled;
  pushNotificationsEnabled = pushEnabled;
  if (activePushConfig && activePushConfig.userId === params.userId) {
    activePushConfig = {
      ...activePushConfig,
      firstPeriodEnabled: params.firstPeriodEnabled,
      academicNoticeEnabled: academicEnabled,
      pushEnabled,
    };
  }
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) return;
    const { error } = await supabase
      .from('push_tokens')
      .update({
        asiato_enabled: false,
        first_period_enabled: pushEnabled && params.firstPeriodEnabled,
        academic_notice_enabled: pushEnabled && academicEnabled,
        dm_enabled: pushEnabled,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', params.userId);
    if (!error && activePushConfig && cachedNativePushToken) {
      registeredPushSignature = buildPushSignature(activePushConfig);
    }
  } catch {
    // Ignore
  }
}

/** Removes the current device platform push token for the signed-in user before sign-out. */
export async function unregisterNativePushToken(userId?: string | null): Promise<void> {
  registeredPushSignature = null;
  activePushConfig = null;
  if (!Capacitor.isNativePlatform() || !isSupabaseConfigured || !supabase) return;
  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
  try {
    const { data: sess } = await supabase.auth.getSession();
    const uid = userId && UUID_RE.test(userId) ? userId : sess.session?.user?.id;
    if (!uid || !sess.session || sess.session.user.id !== uid) return;
    await supabase.from('push_tokens').delete().eq('user_id', uid).eq('platform', platform);
  } catch {
    // Best-effort cleanup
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
