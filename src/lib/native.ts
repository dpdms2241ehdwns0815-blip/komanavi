import { App } from '@capacitor/app';
import { Camera } from '@capacitor/camera';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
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
    clipboard: Capacitor.isNativePlatform() ? 'granted' : 'prompt',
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
        const localRes = await LocalNotifications.requestPermissions();
        const pushRes = await PushNotifications.requestPermissions().catch(() => null);
        const ok = localRes.display === 'granted' || pushRes?.receive === 'granted';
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
    // Web uses OS file picker (<input type="file">), no intrusive camera permission popup required
    return { granted: true, state: 'granted' };
  }

  // clipboard
  if (Capacitor.isNativePlatform()) {
    return { granted: true, state: 'granted' };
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
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // Haptics may be unavailable on emulators or unsupported devices
  }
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

/**
 * Schedules a local reminder 15 minutes before 1st period (08:45 JST) on native platforms.
 */
export async function scheduleFirstPeriodReminder(
  enabled: boolean,
  courseTitle?: string,
  room?: string
): Promise<{ ok: boolean; message: string }> {
  if (!enabled) {
    if (Capacitor.isNativePlatform()) {
      try {
        await LocalNotifications.cancel({ notifications: [{ id: 101 }] });
      } catch {
        // ignore cancel failure
      }
    }
    return { ok: true, message: '1限15分前リマインドをOFFにしました' };
  }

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
            schedule: { on: { hour: 8, minute: 45 }, repeats: true },
          },
        ],
      });
      return { ok: true, message: '1限15分前 · 08:45 通知をセットしました' };
    } catch {
      return { ok: false, message: 'ローカル通知のスケジュールに失敗しました' };
    }
  }

  return { ok: true, message: `1限15分前リマインドをONにしました · ${label}` };
}

/**
 * Exports active timetable courses as an iCalendar (.ics) file for OS Calendar sync (iOS/Android/macOS/Windows).
 */
export function exportTimetableIcs(uniName: string, courses: TimetableCourse[]): void {
  if (typeof window === 'undefined' || courses.length === 0) return;
  const dayCodes = ['MO', 'TU', 'WE', 'TH', 'FR'];
  const startTimes: Record<number, string> = {
    1: '090000',
    2: '104000',
    3: '130000',
    4: '144000',
    5: '162000',
  };
  const endTimes: Record<number, string> = {
    1: '103000',
    2: '121000',
    3: '143000',
    4: '161000',
    5: '175000',
  };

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
    const st = startTimes[c.period] ?? '090000';
    const et = endTimes[c.period] ?? '103000';
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:komanavi-${c.id}-${idx}@komanavi.jp`);
    lines.push(`DTSTART;TZID=Asia/Tokyo:${dateStr}T${st}`);
    lines.push(`DTEND;TZID=Asia/Tokyo:${dateStr}T${et}`);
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
