'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { AppPermissions, checkRealOsPermissions } from '@/lib/nativePermissions';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { logSafeError } from '@/lib/safeLogger';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { doesTransitMatchKeywordList, isCommuteWindowJst } from '@/lib/transitFollowService';
import {
  formatCompactPushPreview,
  parsePushNavigatePayload,
  queuePendingPushNavigation,
  shouldSuppressForegroundBanner,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';
import {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  normalizeConveniencePushPrefs,
  type CampusConveniencePushPrefs,
} from '@/types/komanavi';
import {
  normalizeCafeteriaUserPrefs,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';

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
const FirebaseRuntime = registerPlugin<{ isInitialized(): Promise<{ initialized: boolean }> }>('FirebaseRuntime');

let lastSyncedNativeBadgeCount: number | null = null;

/** Synchronizes the native OS app icon badge count (APNs/iOS & supported launchers) and clears delivered notifications at 0. */
export async function syncNativeAppBadge(count: number): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const clamped = Number.isFinite(count) ? Math.max(0, Math.min(99, Math.floor(count))) : 0;
  if (lastSyncedNativeBadgeCount === clamped) return;
  lastSyncedNativeBadgeCount = clamped;
  try {
    if (Capacitor.isPluginAvailable('AppPermissions') && typeof AppPermissions.setBadgeCount === 'function') {
      await AppPermissions.setBadgeCount({ count: clamped });
    }
    if (clamped === 0 && Capacitor.isPluginAvailable('PushNotifications')) {
      await PushNotifications.removeAllDeliveredNotifications();
    }
  } catch {
    // Badge APIs are best-effort across OS versions
  }
}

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
  if (
    !FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation ||
    !isSupabaseConfigured ||
    !supabase ||
    !UUID_RE.test(params.userId)
  ) return;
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
  if (!FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation || !isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return;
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
  if (!FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation || !isSupabaseConfigured || !supabase || !universityId) return [];
  try {
    const { data, error } = await supabase.rpc('get_coarsened_live_campus_pings', {
      p_campus_name: campusName,
      p_limit: 50,
    });
    if (error || !data) return [];
    return data as LiveLocationPingRow[];
  } catch {
    return [];
  }
}

interface ActivePushConfig {
  userId: string;
  universityId: string;
  firstPeriodEnabled: boolean;
  academicNoticeEnabled: boolean;
  conveniencePushPrefs: CampusConveniencePushPrefs;
  pushEnabled: boolean;
}

let inFlightPushRegistration: Promise<void> | null = null;
let registeredPushSignature: string | null = null;
let cachedNativePushToken: string | null = null;
let activePushConfig: ActivePushConfig | null = null;
let pushRuntimeListenersBound = false;
let academicNoticePushEnabled = true;
let conveniencePushPrefsEnabled: CampusConveniencePushPrefs = {
  ...DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
};
let pushNotificationsEnabled = true;

/** Updates client-side foreground gate for the unified university academic notice toggle. */
export function setAcademicNoticePushPreference(enabled: boolean): void {
  academicNoticePushEnabled = Boolean(enabled);
}

/** Updates client-side foreground gate for per-category campus convenience push toggles. */
export function setConveniencePushPreferences(prefs: Partial<CampusConveniencePushPrefs> | null | undefined): void {
  conveniencePushPrefsEnabled = normalizeConveniencePushPrefs(prefs);
}

function isConvenienceNativePushAllowed(pushType: string, prefs: CampusConveniencePushPrefs): boolean {
  if (pushType === 'cafeteria_notice') return prefs.cafeteria !== false;
  if (pushType === 'calendar_notice') return prefs.academicCalendar !== false;
  if (pushType === 'shuttle_notice') return prefs.shuttle !== false;
  if (pushType === 'campus_life_notice') return prefs.campusLife !== false;
  return true;
}

function isMissingConveniencePushColumn(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '');
  return (
    (code === '42703' || code === 'PGRST204' || /column .* does not exist/i.test(msg)) &&
    /(?:convenience_push_prefs|cafeteria_prefs)/i.test(msg)
  );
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
  if (payload.adminTab) extra.adminTab = payload.adminTab;
  if (payload.verificationId) extra.verificationId = payload.verificationId;
  if (payload.reportId) extra.reportId = payload.reportId;
  if (payload.roomId) extra.roomId = payload.roomId;
  if (payload.threadId) extra.threadId = payload.threadId;
  if (payload.groupId) extra.groupId = payload.groupId;
  if (payload.postId) extra.postId = payload.postId;
  if (payload.ticketId) extra.ticketId = payload.ticketId;
  if (payload.profileId) extra.profileId = payload.profileId;
  if (payload.courseKey) extra.courseKey = payload.courseKey;
  if (payload.courseName) extra.courseName = payload.courseName;
  if (payload.taskId) extra.taskId = payload.taskId;
  if (payload.status) extra.status = payload.status;
  if (payload.sourceRef) extra.sourceRef = payload.sourceRef;
  if (payload.noticeKind) extra.noticeKind = payload.noticeKind;
  if (payload.lineName) extra.lineName = payload.lineName;
  return extra;
}

function buildPushSignature(config: ActivePushConfig): string {
  const c = config.conveniencePushPrefs;
  return `${config.userId}:${config.universityId}:${config.pushEnabled}:${config.firstPeriodEnabled}:${config.academicNoticeEnabled}:${c.cafeteria}:${c.academicCalendar}:${c.shuttle}:${c.campusLife}`;
}

const latestTransitFavoritesByUser = new Map<string, { stations: string[]; lines: string[] }>();
const latestCafeteriaPrefsByUser = new Map<string, CafeteriaUserPrefs>();

function readCachedTransitFavoritesForUser(userId: string): { stations: string[]; lines: string[] } | null {
  const mem = latestTransitFavoritesByUser.get(userId);
  if (mem) return mem;
  if (typeof window === 'undefined') return null;
  try {
    const scope = userId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const raw = window.localStorage.getItem(`komanavi_transit_follow_v1_${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { favoriteStations?: unknown; favoriteLines?: unknown } | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const stations = Array.isArray(parsed.favoriteStations)
      ? Array.from(new Set(parsed.favoriteStations.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim()))).slice(0, 30)
      : [];
    const lines = Array.isArray(parsed.favoriteLines)
      ? Array.from(new Set(parsed.favoriteLines.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((l) => l.trim()))).slice(0, 30)
      : [];
    return { stations, lines };
  } catch {
    return null;
  }
}

/** Ensures incoming transit delay push notifications only surface for the user's favorited stations/lines. */
export function isFavoriteTransitPushAllowed(
  payload: Pick<PushNavigatePayload, 'type' | 'kind' | 'lineName' | 'title' | 'body'>,
  userId?: string | null
): boolean {
  const eventKind = payload.type || payload.kind;
  if (eventKind !== 'transit_notice') return true;
  if (!userId) return false;
  const favs = readCachedTransitFavoritesForUser(userId);
  const keywords = favs ? [...favs.stations, ...favs.lines] : [];
  if (keywords.length === 0) return false;
  if (typeof doesTransitMatchKeywordList !== 'function') return false;
  const lineTarget = (payload.lineName || payload.title || '').trim();
  const detailTarget = `${payload.title || ''} ${payload.body || ''}`.trim();
  return doesTransitMatchKeywordList(lineTarget, detailTarget, keywords);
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
    const favs = readCachedTransitFavoritesForUser(config.userId);
    const cafPrefs = latestCafeteriaPrefsByUser.get(config.userId);
    const baseRow = {
      user_id: config.userId,
      platform,
      token: tokenValue,
      university_id: config.universityId,
      asiato_enabled: false,
      first_period_enabled: config.pushEnabled && config.firstPeriodEnabled,
      academic_notice_enabled: config.pushEnabled && config.academicNoticeEnabled,
      dm_enabled: config.pushEnabled,
      ...(favs ? { favorite_stations: favs.stations, favorite_lines: favs.lines } : {}),
      updated_at: new Date().toISOString(),
    };
    let { error } = await supabase
      .from('push_tokens')
      .upsert(
        {
          ...baseRow,
          convenience_push_prefs: config.conveniencePushPrefs,
          ...(cafPrefs ? { cafeteria_prefs: { hallIds: cafPrefs.hallIds, favoriteKeywords: cafPrefs.favoriteKeywords } } : {}),
        },
        { onConflict: 'user_id,platform' }
      );
    if (error && isMissingConveniencePushColumn(error)) {
      const retry = await supabase.from('push_tokens').upsert(baseRow, { onConflict: 'user_id,platform' });
      error = retry.error;
    }
    if (!error) {
      registeredPushSignature = buildPushSignature(config);
      return true;
    }
    logSafeError('push_token_upsert_failed', error);
  } catch (err) {
    logSafeError('push_token_upsert_failed', err);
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
    logSafeError('native_push_registration_failed', err);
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
    if (!isConvenienceNativePushAllowed(payload.type, conveniencePushPrefsEnabled)) {
      return;
    }
    if (payload.type === 'transit_notice') {
      if (!isCommuteWindowJst() || !isFavoriteTransitPushAllowed(payload, activePushConfig?.userId)) {
        return;
      }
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
  | 'group_approved'
  | 'group_event'
  | 'post_like'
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
  conveniencePushPrefs?: Partial<CampusConveniencePushPrefs>;
  pushEnabled?: boolean;
}): Promise<void> {
  const academicEnabled = params.academicNoticeEnabled !== false;
  const resolvedConveniencePrefs = params.conveniencePushPrefs
    ? normalizeConveniencePushPrefs(params.conveniencePushPrefs)
    : conveniencePushPrefsEnabled;
  const pushEnabled = params.pushEnabled !== false;
  academicNoticePushEnabled = academicEnabled;
  conveniencePushPrefsEnabled = resolvedConveniencePrefs;
  pushNotificationsEnabled = pushEnabled;
  if (!Capacitor.isNativePlatform() || !isSupabaseConfigured || !supabase) return;
  if (!Capacitor.isPluginAvailable('PushNotifications')) return;
  if (!UUID_RE.test(params.userId)) return;

  const nextConfig: ActivePushConfig = {
    userId: params.userId,
    universityId: params.universityId,
    firstPeriodEnabled: params.firstPeriodEnabled,
    academicNoticeEnabled: academicEnabled,
    conveniencePushPrefs: resolvedConveniencePrefs,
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

      if (platform === 'android') {
        if (!Capacitor.isPluginAvailable('FirebaseRuntime')) {
          registeredPushSignature = signature;
          logSafeError('native_push_firebase_guard_unavailable', new Error('Firebase runtime guard unavailable'));
          return;
        }
        const firebaseState = await FirebaseRuntime.isInitialized().catch(() => ({ initialized: false }));
        if (!firebaseState.initialized) {
          registeredPushSignature = signature;
          logSafeError('native_push_firebase_uninitialized', new Error('Firebase is not initialized'));
          return;
        }
      }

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
      logSafeError('native_push_register_failed', err);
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
  conveniencePushPrefs?: Partial<CampusConveniencePushPrefs>;
  pushEnabled?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const previousAcademicEnabled = academicNoticePushEnabled;
  const previousConveniencePrefs = conveniencePushPrefsEnabled;
  const previousPushEnabled = pushNotificationsEnabled;
  const previousConfig = activePushConfig ? { ...activePushConfig } : null;
  const academicEnabled = params.academicNoticeEnabled !== false;
  const resolvedConveniencePrefs = params.conveniencePushPrefs
    ? normalizeConveniencePushPrefs(params.conveniencePushPrefs)
    : conveniencePushPrefsEnabled;
  const pushEnabled = params.pushEnabled !== false;
  academicNoticePushEnabled = academicEnabled;
  conveniencePushPrefsEnabled = resolvedConveniencePrefs;
  pushNotificationsEnabled = pushEnabled;
  if (activePushConfig && activePushConfig.userId === params.userId) {
    activePushConfig = {
      ...activePushConfig,
      firstPeriodEnabled: params.firstPeriodEnabled,
      academicNoticeEnabled: academicEnabled,
      conveniencePushPrefs: resolvedConveniencePrefs,
      pushEnabled,
    };
  }
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return { ok: false, error: '通知設定を保存できません。ログイン状態を確認してください。' };
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) {
      academicNoticePushEnabled = previousAcademicEnabled;
      conveniencePushPrefsEnabled = previousConveniencePrefs;
      pushNotificationsEnabled = previousPushEnabled;
      activePushConfig = previousConfig;
      return { ok: false, error: 'ログイン状態を確認できません。再ログインしてください。' };
    }
    const baseUpdate = {
      asiato_enabled: false,
      first_period_enabled: pushEnabled && params.firstPeriodEnabled,
      academic_notice_enabled: pushEnabled && academicEnabled,
      dm_enabled: pushEnabled,
      updated_at: new Date().toISOString(),
    };
    let { error } = await supabase
      .from('push_tokens')
      .update({
        ...baseUpdate,
        convenience_push_prefs: resolvedConveniencePrefs,
      })
      .eq('user_id', params.userId);
    if (error && isMissingConveniencePushColumn(error)) {
      const retry = await supabase
        .from('push_tokens')
        .update(baseUpdate)
        .eq('user_id', params.userId);
      error = retry.error;
    }
    if (error) {
      academicNoticePushEnabled = previousAcademicEnabled;
      conveniencePushPrefsEnabled = previousConveniencePrefs;
      pushNotificationsEnabled = previousPushEnabled;
      activePushConfig = previousConfig;
      return { ok: false, error: error.message || '通知設定を保存できませんでした。' };
    }
    if (activePushConfig) {
      registeredPushSignature = cachedNativePushToken ? buildPushSignature(activePushConfig) : null;
    }
    return { ok: true };
  } catch (error) {
    academicNoticePushEnabled = previousAcademicEnabled;
    conveniencePushPrefsEnabled = previousConveniencePrefs;
    pushNotificationsEnabled = previousPushEnabled;
    activePushConfig = previousConfig;
    return { ok: false, error: error instanceof Error ? error.message : '通知設定を保存できませんでした。' };
  }
}

/** Syncs user's favorite transit stations/lines to `push_tokens` so server cron only pushes for favorites. */
export async function syncTransitFavoritesToPushTokens(params: {
  userId: string;
  favoriteStations: string[];
  favoriteLines: string[];
}): Promise<void> {
  if (!UUID_RE.test(params.userId)) return;
  const stations = Array.from(new Set(params.favoriteStations.map((s) => s.trim()).filter(Boolean))).slice(0, 30);
  const lines = Array.from(new Set(params.favoriteLines.map((l) => l.trim()).filter(Boolean))).slice(0, 30);
  latestTransitFavoritesByUser.set(params.userId, { stations, lines });

  if (!isSupabaseConfigured || !supabase) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) return;
    const { data: updatedRows, error: updateErr } = await supabase
      .from('push_tokens')
      .update({
        favorite_stations: stations,
        favorite_lines: lines,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', params.userId)
      .select('user_id');

    // Race fix: if push token arrived/is cached before push_tokens row existed, atomically upsert the row with favorites
    if (
      !updateErr &&
      (!updatedRows || updatedRows.length === 0) &&
      Capacitor.isNativePlatform() &&
      cachedNativePushToken &&
      activePushConfig?.userId === params.userId
    ) {
      const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';
      await persistNativePushTokenRow(cachedNativePushToken, platform, activePushConfig);
    }
  } catch {
    // Non-blocking best-effort sync; persistNativePushTokenRow will replay latestTransitFavoritesByUser on registration
  }
}

/** Syncs user's selected dining halls & favorite menu keywords to `push_tokens`. */
export async function syncCafeteriaPrefsToPushTokens(params: {
  userId: string;
  cafeteriaPrefs: CafeteriaUserPrefs;
}): Promise<void> {
  if (!UUID_RE.test(params.userId)) return;
  const normalized = normalizeCafeteriaUserPrefs(params.cafeteriaPrefs);
  latestCafeteriaPrefsByUser.set(params.userId, normalized);
  if (!isSupabaseConfigured || !supabase) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session || sess.session.user.id !== params.userId) return;
    await supabase
      .from('push_tokens')
      .update({
        cafeteria_prefs: {
          hallIds: normalized.hallIds,
          favoriteKeywords: normalized.favoriteKeywords,
        },
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', params.userId);
  } catch {
    // Non-blocking best-effort sync
  }
}

/** Removes the current device platform push token for the signed-in user before sign-out. */
export async function unregisterNativePushToken(userId?: string | null): Promise<void> {
  if (userId) {
    latestTransitFavoritesByUser.delete(userId);
  } else {
    latestTransitFavoritesByUser.clear();
  }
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

export function subscribeCampusLocationPings(
  universityId: string,
  campusName: string,
  onChanged: () => void
): () => void {
  if (!isSupabaseConfigured || !supabase || !universityId) return () => {};
  const client = supabase;
  const channel = client
    .channel(`komanavi-loc-${universityId}-${campusName}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'location_ping_events',
        filter: `university_id=eq.${universityId}`,
      },
      (payload) => {
        const row = (payload.new ?? payload.old) as { campus_name?: string } | null;
        if (!row?.campus_name || row.campus_name === campusName) onChanged();
      }
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}
