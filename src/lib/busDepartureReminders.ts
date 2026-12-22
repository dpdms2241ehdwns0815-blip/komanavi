import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { ShuttleDirection, ShuttleScheduleAccuracy } from '@/lib/campusShuttleTimetable';
import { requestTransitNotificationPermission } from '@/lib/taskNotifications';

export type BusReminderLeadMinutes = 5 | 10 | 15;
export type DailyBusLeadMinutes = 0 | 5 | 10 | 15;

export const BUS_NOTIF_ID_MIN = 10_000;
export const BUS_NOTIF_ID_RANGE = 9_000;
export const DAILY_BUS_NOTIF_ID_MIN = 19_000;
export const DAILY_BUS_NOTIF_ID_RANGE = 1_000;
const BUS_REMINDERS_STORAGE_KEY = 'kn.busReminders.v1';
const DAILY_BUS_FOLLOWS_STORAGE_KEY = 'kn.dailyBusFollows.v1';
const MAX_STORED_BUS_REMINDERS = 8;
const MAX_DAILY_BUS_FOLLOWS = 20;

export interface ScheduledBusReminder {
  id: string;
  notifId: number;
  routeId: string;
  routeName: string;
  direction: ShuttleDirection;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr: string;
  leadMinutes: BusReminderLeadMinutes;
  scheduleAccuracy: ShuttleScheduleAccuracy;
  triggerAtMs: number;
  depAtMs: number;
}

export interface ScheduleBusReminderResult {
  ok: boolean;
  reason?: 'too_soon' | 'passed' | 'permission_denied' | 'unsupported';
  reminder?: ScheduledBusReminder;
}

export interface DailyBusFollow {
  id: string;
  notifId: number;
  routeId: string;
  routeName: string;
  direction: ShuttleDirection;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr: string;
  leadMinutes: DailyBusLeadMinutes;
  triggerHour: number;
  triggerMinute: number;
  scheduleAccuracy: ShuttleScheduleAccuracy;
  createdAtMs: number;
}

export interface DailyBusFollowResult {
  ok: boolean;
  reason?: 'invalid' | 'permission_denied' | 'unsupported';
  follow?: DailyBusFollow;
}

const webTimers = new Map<string, ReturnType<typeof setTimeout>>();
const dailyWebTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Builds a deterministic reminder key for one route/direction/departure slot. */
export function buildBusReminderKey(
  routeId: string,
  direction: ShuttleDirection,
  depTimeStr: string
): string {
  return `${routeId}:${direction}:${depTimeStr}`;
}

/**
 * Maps a bus reminder key to a stable ID inside [10_000, 18_999],
 * keeping it strictly separated from 101, notices (20k+), attendance (50k+), and tasks (100k+).
 */
export function computeBusDepartureNotificationId(
  routeId: string,
  direction: ShuttleDirection,
  depTimeStr: string
): number {
  const key = buildBusReminderKey(routeId, direction, depTimeStr);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return BUS_NOTIF_ID_MIN + ((hash >>> 0) % BUS_NOTIF_ID_RANGE);
}

/**
 * Computes the JST departure and reminder trigger timestamps for a given `HH:MM` departure string.
 * Assumes `depTimeStr` belongs to the current JST service day returned by `getNextShuttleDeparturesForUniversity`.
 */
export function computeBusDepartureTimingJst(params: {
  depTimeStr: string;
  leadMinutes: BusReminderLeadMinutes;
  nowMs?: number;
}): { depAtMs: number; triggerAtMs: number } | { error: 'invalid' | 'passed' | 'too_soon' } {
  const nowMs = params.nowMs ?? Date.now();
  const match = /^(\d{1,2}):(\d{2})$/.exec(params.depTimeStr.trim());
  if (!match) return { error: 'invalid' };
  const depH = Number.parseInt(match[1], 10);
  const depM = Number.parseInt(match[2], 10);
  if (!Number.isInteger(depH) || !Number.isInteger(depM) || depH < 0 || depH > 23 || depM < 0 || depM > 59) {
    return { error: 'invalid' };
  }

  const jstNow = new Date(nowMs + 9 * 3600_000);
  const depAtMs = Date.UTC(
    jstNow.getUTCFullYear(),
    jstNow.getUTCMonth(),
    jstNow.getUTCDate(),
    depH - 9,
    depM,
    0,
    0
  );
  if (depAtMs <= nowMs) {
    return { error: 'passed' };
  }
  const triggerAtMs = depAtMs - params.leadMinutes * 60_000;
  if (triggerAtMs <= nowMs + 3_000) {
    return { error: 'too_soon' };
  }
  return { depAtMs, triggerAtMs };
}

export function formatBusReminderNotificationCopy(params: {
  routeName: string;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr: string;
  leadMinutes: BusReminderLeadMinutes;
  scheduleAccuracy: ShuttleScheduleAccuracy;
}): { title: string; body: string } {
  const cleanRoute = params.routeName.replace(/（[^）]*）/g, '').trim();
  const isOfficial = params.scheduleAccuracy === 'official';
  const title = isOfficial
    ? `🚌 まもなく発車（${params.leadMinutes}分前）`
    : `🚌 まもなく発車予定（${params.leadMinutes}分前目安）`;
  const depLabel = isOfficial ? `${params.depTimeStr}発` : `${params.depTimeStr}頃発`;
  const body = `${depLabel}（${params.arrivalTimeStr}頃着）· ${cleanRoute}（${params.origin} → ${params.destination}）`;
  return {
    title: title.slice(0, 120),
    body: body.slice(0, 240),
  };
}

function isNativeLocalNotificationAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');
  } catch {
    return false;
  }
}

function readStoredReminders(nowMs: number = Date.now()): ScheduledBusReminder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BUS_REMINDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const active = parsed.filter(
      (item): item is ScheduledBusReminder =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.notifId === 'number' &&
        typeof item.depAtMs === 'number' &&
        typeof item.triggerAtMs === 'number' &&
        item.depAtMs > nowMs
    );
    if (active.length !== parsed.length) {
      window.localStorage.setItem(BUS_REMINDERS_STORAGE_KEY, JSON.stringify(active));
    }
    return active;
  } catch {
    return [];
  }
}

function writeStoredReminders(list: ScheduledBusReminder[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      BUS_REMINDERS_STORAGE_KEY,
      JSON.stringify(list.slice(-MAX_STORED_BUS_REMINDERS))
    );
  } catch {
    // Ignore quota / storage errors
  }
}

function clearWebTimer(id: string): void {
  const existing = webTimers.get(id);
  if (existing !== undefined) {
    clearTimeout(existing);
    webTimers.delete(id);
  }
}

function armWebTimer(reminder: ScheduledBusReminder): void {
  if (typeof window === 'undefined') return;
  clearWebTimer(reminder.id);
  const delayMs = reminder.triggerAtMs - Date.now();
  if (delayMs <= 0) return;

  const copy = formatBusReminderNotificationCopy(reminder);
  const handle = setTimeout(() => {
    webTimers.delete(reminder.id);
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(copy.title, { body: copy.body });
      } catch {
        // Ignore browser Notification runtime issues
      }
    }
    try {
      window.dispatchEvent(
        new CustomEvent('komanavi-foreground-push', {
          detail: {
            kind: 'shuttle_notice',
            type: 'shuttle_notice',
            noticeKind: 'shuttle',
            targetTab: 0,
            title: copy.title,
            body: copy.body,
          },
        })
      );
    } catch {
      // Ignore event dispatch errors
    }
  }, delayMs);
  webTimers.set(reminder.id, handle);
}

/** Returns currently armed, non-expired bus departure reminders. */
export function getScheduledBusReminders(nowMs: number = Date.now()): ScheduledBusReminder[] {
  return readStoredReminders(nowMs);
}

/** Re-arms in-memory Web fallback timers for any unexpired reminders & daily follows after a page reload. */
export function reconcileBusDepartureTimers(): void {
  if (isNativeLocalNotificationAvailable()) return;
  const active = readStoredReminders();
  for (const r of active) {
    if (!webTimers.has(r.id) && r.triggerAtMs > Date.now()) {
      armWebTimer(r);
    }
  }
  const follows = readStoredDailyFollows();
  for (const f of follows) {
    if (!dailyWebTimers.has(f.id)) {
      armDailyWebTimer(f);
    }
  }
}

/**
 * Arms a local OS notification (or Web timer + Notification fallback) N minutes before bus departure.
 */
export async function scheduleBusDepartureReminder(params: {
  routeId: string;
  routeName: string;
  direction: ShuttleDirection;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr: string;
  leadMinutes: BusReminderLeadMinutes;
  scheduleAccuracy: ShuttleScheduleAccuracy;
  nowMs?: number;
}): Promise<ScheduleBusReminderResult> {
  const nowMs = params.nowMs ?? Date.now();
  const timing = computeBusDepartureTimingJst({
    depTimeStr: params.depTimeStr,
    leadMinutes: params.leadMinutes,
    nowMs,
  });
  if ('error' in timing) {
    return { ok: false, reason: timing.error === 'too_soon' ? 'too_soon' : 'passed' };
  }

  const permitted = await requestTransitNotificationPermission();
  if (!permitted && isNativeLocalNotificationAvailable()) {
    return { ok: false, reason: 'permission_denied' };
  }
  if (
    !permitted &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'denied'
  ) {
    return { ok: false, reason: 'permission_denied' };
  }

  const id = buildBusReminderKey(params.routeId, params.direction, params.depTimeStr);
  const notifId = computeBusDepartureNotificationId(
    params.routeId,
    params.direction,
    params.depTimeStr
  );
  const reminder: ScheduledBusReminder = {
    id,
    notifId,
    routeId: params.routeId,
    routeName: params.routeName,
    direction: params.direction,
    origin: params.origin,
    destination: params.destination,
    depTimeStr: params.depTimeStr,
    arrivalTimeStr: params.arrivalTimeStr,
    leadMinutes: params.leadMinutes,
    scheduleAccuracy: params.scheduleAccuracy,
    triggerAtMs: timing.triggerAtMs,
    depAtMs: timing.depAtMs,
  };

  if (isNativeLocalNotificationAvailable()) {
    try {
      await LocalNotifications.cancel({ notifications: [{ id: notifId }] }).catch(() => {});
      const copy = formatBusReminderNotificationCopy(reminder);
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title: copy.title,
            body: copy.body,
            channelId: 'komanavi_default',
            schedule: { at: new Date(timing.triggerAtMs), allowWhileIdle: true },
            extra: {
              type: 'shuttle_notice',
              noticeKind: 'shuttle',
              targetTab: '0',
              routeId: params.routeId,
            },
          },
        ],
      });
    } catch {
      return { ok: false, reason: 'unsupported' };
    }
  } else {
    armWebTimer(reminder);
  }

  const next = readStoredReminders(nowMs).filter((item) => item.id !== id);
  next.push(reminder);
  if (next.length > MAX_STORED_BUS_REMINDERS) {
    const evicted = next.slice(0, next.length - MAX_STORED_BUS_REMINDERS);
    for (const old of evicted) {
      clearWebTimer(old.id);
    }
    if (isNativeLocalNotificationAvailable() && evicted.length > 0) {
      await LocalNotifications.cancel({
        notifications: evicted.map((old) => ({ id: old.notifId })),
      }).catch(() => {});
    }
  }
  writeStoredReminders(next);
  return { ok: true, reminder };
}

/** Cancels an existing scheduled bus departure reminder cleanly. */
export async function cancelBusDepartureReminder(id: string): Promise<void> {
  const existing = readStoredReminders();
  const target = existing.find((item) => item.id === id);
  const remaining = existing.filter((item) => item.id !== id);
  writeStoredReminders(remaining);
  clearWebTimer(id);

  if (target && isNativeLocalNotificationAvailable()) {
    await LocalNotifications.cancel({ notifications: [{ id: target.notifId }] }).catch(() => {});
  }
}

/** Builds a deterministic storage key for a daily followed bus departure time. */
export function buildDailyBusFollowKey(
  routeId: string,
  direction: ShuttleDirection,
  depTimeStr: string
): string {
  return `daily:${routeId}:${direction}:${depTimeStr}`;
}

/**
 * Maps a daily bus follow key to a stable ID inside [19_000, 19_999],
 * strictly isolated from one-off bus reminders [10_000..18_999] and notices [20_000+].
 */
export function computeDailyBusFollowNotificationId(
  routeId: string,
  direction: ShuttleDirection,
  depTimeStr: string
): number {
  const key = buildDailyBusFollowKey(routeId, direction, depTimeStr);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return DAILY_BUS_NOTIF_ID_MIN + ((hash >>> 0) % DAILY_BUS_NOTIF_ID_RANGE);
}

/** Computes the daily notification clock (`hour`, `minute`, `HH:MM`) for a bus time minus leadMinutes. */
export function computeDailyBusTriggerClock(
  depTimeStr: string,
  leadMinutes: DailyBusLeadMinutes = 0
): { hour: number; minute: number; triggerTimeStr: string } | { error: 'invalid' } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(depTimeStr.trim());
  if (!match) return { error: 'invalid' };
  const depH = Number.parseInt(match[1], 10);
  const depM = Number.parseInt(match[2], 10);
  if (!Number.isInteger(depH) || !Number.isInteger(depM) || depH < 0 || depH > 23 || depM < 0 || depM > 59) {
    return { error: 'invalid' };
  }
  const totalMins = (((depH * 60 + depM - leadMinutes) % 1440) + 1440) % 1440;
  const hour = Math.floor(totalMins / 60);
  const minute = totalMins % 60;
  const triggerTimeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { hour, minute, triggerTimeStr };
}

/** Computes the next upcoming JST occurrence timestamp (UTC ms) for a daily `hour:minute` schedule. */
export function computeNextDailyTriggerMsJst(params: {
  hour: number;
  minute: number;
  nowMs?: number;
}): number {
  const nowMs = params.nowMs ?? Date.now();
  const jstNow = new Date(nowMs + 9 * 3600_000);
  let targetMs = Date.UTC(
    jstNow.getUTCFullYear(),
    jstNow.getUTCMonth(),
    jstNow.getUTCDate(),
    params.hour - 9,
    params.minute,
    0,
    0
  );
  if (targetMs <= nowMs + 3_000) {
    targetMs += 24 * 3600_000;
  }
  return targetMs;
}

export function formatDailyBusFollowNotificationCopy(params: {
  routeName: string;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr?: string;
  leadMinutes: DailyBusLeadMinutes;
  scheduleAccuracy: ShuttleScheduleAccuracy;
}): { title: string; body: string } {
  const cleanRoute = params.routeName.replace(/（[^）]*）/g, '').trim();
  const isOfficial = params.scheduleAccuracy === 'official';
  const title =
    params.leadMinutes === 0
      ? isOfficial
        ? `🚌 発車時刻です（${params.depTimeStr}発）`
        : `🚌 まもなく発車時刻（${params.depTimeStr}頃発）`
      : isOfficial
        ? `🚌 フォロー中のバス（${params.leadMinutes}分前）`
        : `🚌 フォロー中のバス（${params.leadMinutes}分前目安）`;
  const depLabel = isOfficial ? `${params.depTimeStr}発` : `${params.depTimeStr}頃発`;
  const arrClause =
    params.arrivalTimeStr && params.arrivalTimeStr !== params.depTimeStr
      ? `（${params.arrivalTimeStr}頃着）`
      : '';
  const body = `${depLabel}${arrClause} · ${cleanRoute}（${params.origin} → ${params.destination}）`;
  return {
    title: title.slice(0, 120),
    body: body.slice(0, 240),
  };
}

function readStoredDailyFollows(): DailyBusFollow[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DAILY_BUS_FOLLOWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DailyBusFollow =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.notifId === 'number' &&
        typeof item.routeId === 'string' &&
        typeof item.depTimeStr === 'string' &&
        typeof item.triggerHour === 'number' &&
        typeof item.triggerMinute === 'number'
    );
  } catch {
    return [];
  }
}

function writeStoredDailyFollows(list: DailyBusFollow[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DAILY_BUS_FOLLOWS_STORAGE_KEY,
      JSON.stringify(list.slice(-MAX_DAILY_BUS_FOLLOWS))
    );
  } catch {
    // Ignore quota / storage errors
  }
}

function clearDailyWebTimer(id: string): void {
  const existing = dailyWebTimers.get(id);
  if (existing !== undefined) {
    clearTimeout(existing);
    dailyWebTimers.delete(id);
  }
}

function armDailyWebTimer(follow: DailyBusFollow): void {
  if (typeof window === 'undefined') return;
  clearDailyWebTimer(follow.id);
  const nextMs = computeNextDailyTriggerMsJst({
    hour: follow.triggerHour,
    minute: follow.triggerMinute,
  });
  const delayMs = Math.max(1_000, nextMs - Date.now());
  // Clamp to safe 32-bit timer max just in case; nextMs is always <= 24h (~86_400_000ms)
  const copy = formatDailyBusFollowNotificationCopy(follow);
  const handle = setTimeout(() => {
    dailyWebTimers.delete(follow.id);
    // Verify the follow is still active before firing
    const stillActive = readStoredDailyFollows().find((item) => item.id === follow.id);
    if (!stillActive) return;

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(copy.title, { body: copy.body, tag: stillActive.id });
      } catch {
        // Ignore browser Notification runtime issues
      }
    }
    try {
      window.dispatchEvent(
        new CustomEvent('komanavi-foreground-push', {
          detail: {
            kind: 'shuttle_notice',
            type: 'shuttle_notice',
            noticeKind: 'shuttle',
            targetTab: 0,
            title: copy.title,
            body: copy.body,
          },
        })
      );
    } catch {
      // Ignore event dispatch errors
    }
    // Re-arm automatically for the next day
    armDailyWebTimer(stillActive);
  }, delayMs);
  dailyWebTimers.set(follow.id, handle);
}

/** Returns all daily followed bus departure times persisted on this device. */
export function getDailyBusFollows(): DailyBusFollow[] {
  return readStoredDailyFollows();
}

/**
 * Follows a bus departure time so the user receives a daily notification at that time
 * (or leadMinutes before) via native repeating LocalNotifications or Web fallback timer.
 */
export async function followDailyBusTime(params: {
  routeId: string;
  routeName: string;
  direction: ShuttleDirection;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr: string;
  leadMinutes?: DailyBusLeadMinutes;
  scheduleAccuracy: ShuttleScheduleAccuracy;
}): Promise<DailyBusFollowResult> {
  const leadMinutes: DailyBusLeadMinutes = params.leadMinutes ?? 0;
  const clock = computeDailyBusTriggerClock(params.depTimeStr, leadMinutes);
  if ('error' in clock) {
    return { ok: false, reason: 'invalid' };
  }

  const permitted = await requestTransitNotificationPermission();
  if (!permitted && isNativeLocalNotificationAvailable()) {
    return { ok: false, reason: 'permission_denied' };
  }
  if (
    !permitted &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'denied'
  ) {
    return { ok: false, reason: 'permission_denied' };
  }

  const id = buildDailyBusFollowKey(params.routeId, params.direction, params.depTimeStr);
  const notifId = computeDailyBusFollowNotificationId(
    params.routeId,
    params.direction,
    params.depTimeStr
  );
  const follow: DailyBusFollow = {
    id,
    notifId,
    routeId: params.routeId,
    routeName: params.routeName,
    direction: params.direction,
    origin: params.origin,
    destination: params.destination,
    depTimeStr: params.depTimeStr,
    arrivalTimeStr: params.arrivalTimeStr,
    leadMinutes,
    triggerHour: clock.hour,
    triggerMinute: clock.minute,
    scheduleAccuracy: params.scheduleAccuracy,
    createdAtMs: Date.now(),
  };

  if (isNativeLocalNotificationAvailable()) {
    try {
      await LocalNotifications.cancel({ notifications: [{ id: notifId }] }).catch(() => {});
      const copy = formatDailyBusFollowNotificationCopy(follow);
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title: copy.title,
            body: copy.body,
            channelId: 'komanavi_default',
            schedule: {
              on: { hour: clock.hour, minute: clock.minute },
              repeats: true,
              allowWhileIdle: true,
            },
            extra: {
              type: 'shuttle_notice',
              noticeKind: 'shuttle',
              targetTab: '0',
              routeId: params.routeId,
              dailyBusFollowId: id,
            },
          },
        ],
      });
    } catch {
      return { ok: false, reason: 'unsupported' };
    }
  } else {
    armDailyWebTimer(follow);
  }

  const next = readStoredDailyFollows().filter((item) => item.id !== id);
  next.push(follow);
  if (next.length > MAX_DAILY_BUS_FOLLOWS) {
    const evicted = next.slice(0, next.length - MAX_DAILY_BUS_FOLLOWS);
    for (const old of evicted) {
      clearDailyWebTimer(old.id);
    }
    if (isNativeLocalNotificationAvailable() && evicted.length > 0) {
      await LocalNotifications.cancel({
        notifications: evicted.map((old) => ({ id: old.notifId })),
      }).catch(() => {});
    }
  }
  writeStoredDailyFollows(next);
  return { ok: true, follow };
}

/** Removes a daily followed bus departure time and cancels its repeating notification. */
export async function unfollowDailyBusTime(id: string): Promise<void> {
  const existing = readStoredDailyFollows();
  const target = existing.find((item) => item.id === id);
  const remaining = existing.filter((item) => item.id !== id);
  writeStoredDailyFollows(remaining);
  clearDailyWebTimer(id);

  if (target && isNativeLocalNotificationAvailable()) {
    await LocalNotifications.cancel({ notifications: [{ id: target.notifId }] }).catch(() => {});
  }
}

/** Clears all scheduled bus reminders & daily bus follows (timers, native notifications, storage) on account exit. */
export async function clearAllBusDepartureReminders(): Promise<void> {
  const reminders = readStoredReminders(0);
  const follows = readStoredDailyFollows();
  for (const id of Array.from(webTimers.keys())) {
    clearWebTimer(id);
  }
  for (const id of Array.from(dailyWebTimers.keys())) {
    clearDailyWebTimer(id);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(BUS_REMINDERS_STORAGE_KEY);
      window.localStorage.removeItem(DAILY_BUS_FOLLOWS_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup errors
    }
  }
  const notifIds = [
    ...reminders.map((r) => r.notifId),
    ...follows.map((f) => f.notifId),
  ];
  if (notifIds.length > 0 && isNativeLocalNotificationAvailable()) {
    await LocalNotifications.cancel({
      notifications: notifIds.map((id) => ({ id })),
    }).catch(() => {});
  }
}
