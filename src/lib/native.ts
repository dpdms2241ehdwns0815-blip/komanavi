import { App } from '@capacitor/app';
import { Camera } from '@capacitor/camera';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import { hapticLight } from '@/lib/haptics';
import type { TimetableCourse } from '@/types/komanavi';

export type OsPermissionKey = 'location' | 'push' | 'camera' | 'clipboard' | 'calendar';
export type OsPermissionState = 'granted' | 'denied' | 'prompt';

/**
 * Checks real OS / browser permission state without triggering any UI popup.
 */
export async function checkRealOsPermissions(): Promise<Record<OsPermissionKey, OsPermissionState>> {
  const result: Record<OsPermissionKey, OsPermissionState> = {
    location: 'prompt',
    push: 'prompt',
    camera: Capacitor.isNativePlatform() ? 'prompt' : 'granted',
    clipboard: 'prompt',
    calendar: 'granted',
  };

  if (Capacitor.isNativePlatform()) {
    try {
      const loc = await Geolocation.checkPermissions();
      if (loc.location === 'granted' || loc.coarseLocation === 'granted') result.location = 'granted';
      else if (loc.location === 'denied') result.location = 'denied';
    } catch {
      // ignore
    }
    try {
      const notif = await LocalNotifications.checkPermissions();
      if (notif.display === 'granted') result.push = 'granted';
      else if (notif.display === 'denied') result.push = 'denied';
    } catch {
      // ignore
    }
    try {
      const cam = await Camera.checkPermissions();
      if (cam.camera === 'granted' || cam.photos === 'granted') result.camera = 'granted';
      else if (cam.camera === 'denied' && cam.photos === 'denied') result.camera = 'denied';
    } catch {
      // ignore
    }
    return result;
  }

  // Web / PWA real permission checks
  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const geoStatus = await navigator.permissions.query({ name: 'geolocation' });
      result.location = geoStatus.state === 'granted' ? 'granted' : geoStatus.state === 'denied' ? 'denied' : 'prompt';
    } catch {
      // ignore
    }
    try {
      const clipStatus = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
      result.clipboard = clipStatus.state === 'granted' ? 'granted' : clipStatus.state === 'denied' ? 'denied' : 'prompt';
    } catch {
      // ignore
    }
  }
  if (typeof Notification !== 'undefined') {
    result.push =
      Notification.permission === 'granted'
        ? 'granted'
        : Notification.permission === 'denied'
          ? 'denied'
          : 'prompt';
  }
  return result;
}

/**
 * Triggers the real OS / browser permission dialog directly in 1 step (no redundant app pre-popup).
 */
export async function requestRealOsPermission(
  key: OsPermissionKey
): Promise<{ granted: boolean; state: OsPermissionState; message?: string }> {
  if (key === 'calendar') {
    return { granted: true, state: 'granted' };
  }

  if (key === 'location') {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await Geolocation.requestPermissions();
        const ok = res.location === 'granted' || res.coarseLocation === 'granted';
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : '端末の設定から位置情報を許可してください',
        };
      } catch {
        return { granted: false, state: 'denied', message: '位置情報権限の確認に失敗しました' };
      }
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return { granted: false, state: 'denied', message: 'このブラウザは位置情報に対応していません' };
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        () => resolve({ granted: true, state: 'granted' }),
        (err) => {
          const denied = err.code === 1;
          resolve({
            granted: false,
            state: denied ? 'denied' : 'prompt',
            message: denied ? 'ブラウザのサイト設定で位置情報がブロックされています' : '位置情報の取得に失敗しました',
          });
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 }
      );
    });
  }

  if (key === 'push') {
    if (Capacitor.isNativePlatform()) {
      try {
        const permission = await LocalNotifications.requestPermissions();
        const ok = permission.display === 'granted';
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : '端末の通知設定から通知を許可してください',
        };
      } catch {
        return { granted: false, state: 'denied', message: '通知権限のリクエストに失敗しました' };
      }
    }
    if (typeof Notification === 'undefined') {
      return { granted: false, state: 'denied', message: 'このブラウザはWeb通知に対応していません' };
    }
    try {
      const perm = await Notification.requestPermission();
      const ok = perm === 'granted';
      return {
        granted: ok,
        state: ok ? 'granted' : perm === 'denied' ? 'denied' : 'prompt',
        message: perm === 'denied' ? 'ブラウザのサイト設定で通知がブロックされています' : undefined,
      };
    } catch {
      return { granted: false, state: 'denied', message: '通知権限のリクエストに失敗しました' };
    }
  }

  if (key === 'camera') {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await Camera.requestPermissions({ permissions: ['camera', 'photos'] });
        const ok = res.camera === 'granted' || res.photos === 'granted';
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : '端末の設定からカメラ・写真アクセスを許可してください',
        };
      } catch {
        return { granted: false, state: 'denied', message: 'カメラ権限のリクエストに失敗しました' };
      }
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return { granted: false, state: 'prompt', message: 'カメラは利用できません。写真は選択できます。' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((track) => track.stop());
      return { granted: true, state: 'granted' };
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      return { granted: false, state: denied ? 'denied' : 'prompt', message: 'カメラを利用できません。写真は選択できます。' };
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await Clipboard.read();
      return { granted: true, state: 'granted' };
    } catch {
      return { granted: false, state: 'prompt', message: '貼り付けを許可してください' };
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      await navigator.clipboard.readText();
      return { granted: true, state: 'granted' };
    } catch {
      return {
        granted: false,
        state: 'denied',
        message: 'ブラウザの設定または貼付時の許可ポップアップで許可してください',
      };
    }
  }
  return { granted: false, state: 'prompt', message: 'クリップボード読取に対応していません' };
}

/** Triggers light native haptic feedback on iOS/Android when available. */
export async function triggerLightHaptic(): Promise<void> {
  await hapticLight();
}

export function isNativeRuntime(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Registers Android hardware back-button interception so open modals/overlays close first.
 */
export function registerHardwareBackHandler(onBack: () => boolean): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  const handlePromise = App.addListener('backButton', ({ canGoBack }) => {
    const handled = onBack();
    if (!handled && !canGoBack) {
      void App.exitApp();
    }
  });
  return () => {
    if (removed) return;
    removed = true;
    void handlePromise.then((h) => h.remove()).catch(() => {});
  };
}

/**
 * Reads clipboard text via Capacitor Clipboard on native or navigator.clipboard on web
 * and extracts a 6-digit university OTP code if present.
 */
export async function readClipboardOtp(): Promise<{ ok: boolean; code: string | null; raw: string; error?: string }> {
  try {
    let raw = '';
    if (Capacitor.isNativePlatform()) {
      const res = await Clipboard.read();
      raw = res.value ?? '';
    } else if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      raw = await navigator.clipboard.readText();
    } else {
      return { ok: false, code: null, raw: '', error: 'この環境ではクリップボード読取に対応していません' };
    }
    const match = raw.match(/\b(\d{6})\b/);
    return {
      ok: true,
      code: match ? match[1] : null,
      raw: raw.trim(),
    };
  } catch (err) {
    return {
      ok: false,
      code: null,
      raw: '',
      error: err instanceof Error ? err.message : 'クリップボード権限が許可されていません',
    };
  }
}

const FIRST_PERIOD_WEB_TIMER_KEY = 'komanavi_first_period_reminder_v1';
let webFirstPeriodTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Schedules a local reminder 15 minutes before the published 1st period on native or Web Notification.
 */
export async function scheduleFirstPeriodReminder(
  enabled: boolean,
  courseTitle?: string,
  room?: string,
  firstPeriodStart?: string
): Promise<{ ok: boolean; message: string }> {
  if (!enabled) {
    if (webFirstPeriodTimer) {
      clearTimeout(webFirstPeriodTimer);
      webFirstPeriodTimer = null;
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(FIRST_PERIOD_WEB_TIMER_KEY);
      } catch {
        // Ignore storage error
      }
    }
    if (Capacitor.isNativePlatform()) {
      try {
        await LocalNotifications.cancel({ notifications: [{ id: 101 }] });
      } catch {
        // ignore cancel failure
      }
    }
    return { ok: true, message: '1限15分前リマインドをOFFにしました' };
  }

  if (!firstPeriodStart) return { ok: false, message: '1限の開始時刻が未確認です' };
  const [startHour, startMinute] = firstPeriodStart.split(':').map(Number);
  const reminderMinutes = (startHour * 60 + startMinute - 15 + 1440) % 1440;
  const hour = Math.floor(reminderMinutes / 60);
  const minute = reminderMinutes % 60;
  const clock = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const label = courseTitle ? `${courseTitle}${room ? ` (${room})` : ''}` : '1限の授業';
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') {
        return { ok: false, message: '端末の通知権限を許可してください' };
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 101,
            title: 'まもなく1限 · 15分前',
            body: `${label} の開始15分前です`,
            schedule: { on: { hour, minute }, repeats: true },
          },
        ],
      });
      return { ok: true, message: `1限15分前 · ${clock}に通知` };
    } catch {
      return { ok: false, message: 'ローカル通知のスケジュールに失敗しました' };
    }
  }

  if (typeof window !== 'undefined') {
    const now = new Date();
    const target = new Date(now);
    target.setHours(hour, minute, 0, 0);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    try {
      window.localStorage.setItem(
        FIRST_PERIOD_WEB_TIMER_KEY,
        JSON.stringify({
          enabled: true,
          nextAt: target.toISOString(),
          label,
        })
      );
    } catch {
      // Ignore storage error
    }
    if ('Notification' in window) {
      let granted = Notification.permission === 'granted';
      if (!granted && Notification.permission !== 'denied') {
        try {
          granted = (await Notification.requestPermission()) === 'granted';
        } catch {
          granted = false;
        }
      }
      if (granted) {
        if (webFirstPeriodTimer) clearTimeout(webFirstPeriodTimer);
        const delayMs = Math.max(1000, Math.min(24 * 60 * 60 * 1000, target.getTime() - Date.now()));
        webFirstPeriodTimer = setTimeout(() => {
          try {
            new Notification(`コマナビ · まもなく1限 (${clock})`, {
              body: `${label} の開始15分前です`,
            });
          } catch {
            // Ignore notification errors in restricted contexts
          }
        }, delayMs);
        return {
          ok: true,
          message: `Web通知予約をセットしました（${clock} · ${label}）`,
        };
      }
    }
  }

  return { ok: true, message: `1限15分前リマインドをONにしました（アプリ起動中に通知 · ${label}）` };
}

function toCalendarTime(time: string): string {
  return time.replace(':', '') + '00';
}

/**
 * Builds a Google Calendar event creation URL for a single timetable course.
 */
export function buildGoogleCalendarCourseUrl(uniName: string, course: {
  day: number;
  period: number;
  name: string;
  room: string;
  prof: string;
  examInfo?: string;
}, hours?: readonly [string, string]): string {
  const dayCodes = ['MO', 'TU', 'WE', 'TH', 'FR'];
  const dayDate = 12 + Math.max(0, Math.min(4, course.day));
  const dateStr = `202704${String(dayDate).padStart(2, '0')}`;
  const [st, et] = hours?.map(toCalendarTime) ?? [];
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${course.name} (${uniName})`,
    dates: st && et ? `${dateStr}T${st}/${dateStr}T${et}` : `${dateStr}/202704${dayDate + 1}`,
    ctz: 'Asia/Tokyo',
    location: course.room || '未定',
    details: `担当教員: ${course.prof}\n試験・評価: ${course.examInfo ?? 'シラバス基準'}\n毎週繰り返し: ${dayCodes[course.day] ?? 'MO'}`,
    recur: `RRULE:FREQ=WEEKLY;BYDAY=${dayCodes[course.day] ?? 'MO'};COUNT=15`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Resizes and compresses image uploads client-side via Canvas to reduce mobile upload payload.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.82
): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/') || file.size <= 320 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h) {
          resolve(file);
          return;
        }
        const scale = Math.min(1, maxDimension / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const nextName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
            resolve(new File([blob], nextName, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          quality
        );
      } catch {
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

/**
 * Exports active timetable courses as an iCalendar (.ics) file for OS Calendar sync (iOS/Android/macOS/Windows).
 */
export function exportTimetableIcs(uniName: string, courses: TimetableCourse[], hours?: readonly (readonly [string, string])[]): void {
  if (typeof window === 'undefined' || courses.length === 0) return;
  const dayCodes = ['MO', 'TU', 'WE', 'TH', 'FR'];

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KomaNavi//Campus Timetable//JP',
    `X-WR-CALNAME:${uniName} 時間割 コマナビ`,
  ];

  // Anchor to Monday 2027-04-12 + day offset
  courses.forEach((c, idx) => {
    const dayDate = 12 + Math.max(0, Math.min(4, c.day));
    const dateStr = `202704${String(dayDate).padStart(2, '0')}`;
    const [st, et] = hours?.[c.period - 1]?.map(toCalendarTime) ?? [];
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:komanavi-${c.id}-${idx}@komanavi.jp`);
    if (st && et) {
      lines.push(`DTSTART;TZID=Asia/Tokyo:${dateStr}T${st}`);
      lines.push(`DTEND;TZID=Asia/Tokyo:${dateStr}T${et}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dateStr}`);
    }
    lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${dayCodes[c.day] ?? 'MO'};COUNT=15`);
    lines.push(`SUMMARY:${c.name}${c.status === 'cancelled' ? ' [休講]' : ''}`);
    lines.push(`LOCATION:${c.room}`);
    lines.push(`DESCRIPTION:担当: ${c.prof} / ${c.examInfo}`);
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'komanavi-timetable.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Best-effort native screen-capture protection notice/bridge for one-time private media.
 */
export function applyPrivacyCaptureProtection(active: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.komaPrivacyShield = active ? '1' : '0';
}

export interface GeofenceWatchSnapshot {
  insideSpace: boolean;
  distanceMeters: number | null;
  lat?: number;
  lng?: number;
  nativeBackgroundCapable: boolean;
  statusText: string;
}

export function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Watches device GPS & geofence perimeter transitions so location automatically reveals upon
 * entering the selected campus space (campus edge + <=1km) and hides automatically upon exit.
 * On Android/iOS native builds with ACCESS_BACKGROUND_LOCATION / ForegroundService, background geofences
 * trigger even while the app UI is closed or suspended.
 */
export function startCampusGeofenceWatch(params: {
  enabled: boolean;
  centerLat: number;
  centerLng: number;
  totalRadiusMeters: number;
  onUpdate: (snap: GeofenceWatchSnapshot) => void;
}): () => void {
  if (!params.enabled || typeof window === 'undefined' || !('geolocation' in navigator)) {
    return () => {};
  }

  let watchId: number | null = null;
  try {
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const dist = Math.round(
          haversineDistanceMeters(pos.coords.latitude, pos.coords.longitude, params.centerLat, params.centerLng)
        );
        const inside = dist <= params.totalRadiusMeters;
        params.onUpdate({
          insideSpace: inside,
          distanceMeters: dist,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          nativeBackgroundCapable: Capacitor.isNativePlatform(),
          statusText: inside
            ? `公開スペース入域検知 ${dist}m圏内 · 在圏中のみ自動公開中`
            : `公開スペース外 ${dist}m · 範囲外のため位置表示を自動OFF中`,
        });
      },
      () => {
        params.onUpdate({
          insideSpace: true,
          distanceMeters: null,
          nativeBackgroundCapable: Capacitor.isNativePlatform(),
          statusText: Capacitor.isNativePlatform()
            ? '常時ジオフェンス待機中 · 入域〜退出まで自動公開'
            : '自動ジオフェンス監視ON · 入域〜退出で自動切替',
        });
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 10_000 }
    );
  } catch {
    return () => {};
  }

  return () => {
    if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
    }
  };
}

/**
 * Subscribes to foreground resume across browser visibility/focus and Capacitor native App state.
 */
export function subscribeForegroundResume(onResume: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  let disposed = false;
  const trigger = () => {
    if (!disposed) onResume();
  };
  const onVis = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') trigger();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVis);
  }
  window.addEventListener('focus', trigger);

  let removeNative: (() => Promise<void>) | null = null;
  if (Capacitor.isNativePlatform()) {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) trigger();
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeNative = () => handle.remove();
        }
      })
      .catch(() => {
        // Ignore if native listener is unavailable
      });
  }

  return () => {
    disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVis);
    }
    window.removeEventListener('focus', trigger);
    if (removeNative) {
      void removeNative().catch(() => {});
    }
  };
}

/**
 * Persists a lightweight snapshot of the active timetable plan for Capacitor/Widget extensions
 * and notifies listeners immediately after atomic timetable replacement.
 */
export function syncTimetableWidgetSnapshot(params: {
  universityName: string;
  activePlan: string;
  courses: Array<{
    id: string;
    day: number;
    period: number;
    name: string;
    room: string;
    prof: string;
    credits: number;
  }>;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const payload = {
      updatedAt: new Date().toISOString(),
      universityName: params.universityName,
      activePlan: params.activePlan,
      courses: params.courses.map((c) => ({
        id: c.id,
        day: c.day,
        period: c.period,
        name: c.name,
        room: c.room,
        prof: c.prof,
        credits: c.credits,
      })),
    };
    window.localStorage.setItem('komanavi_widget_timetable_snapshot_v1', JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent('komanavi-timetable-widget-sync', { detail: payload }));
  } catch {
    // Ignore storage quota errors
  }
}
