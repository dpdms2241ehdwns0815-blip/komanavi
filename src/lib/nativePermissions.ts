import { Camera } from '@capacitor/camera';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';

export type OsPermissionKey =
  | 'location'
  | 'push'
  | 'storage'
  | 'camera'
  | 'microphone'
  | 'clipboard'
  | 'calendar';
export type OsPermissionState = 'granted' | 'denied' | 'prompt';

type NativeAppPermKey = 'push' | 'storage' | 'location' | 'camera' | 'microphone';

export interface AppPermissionsPlugin {
  checkAll(): Promise<Partial<Record<NativeAppPermKey, OsPermissionState>>>;
  requestAll(): Promise<Partial<Record<NativeAppPermKey, OsPermissionState>>>;
  requestPermission(options: { permission: NativeAppPermKey }): Promise<Partial<Record<NativeAppPermKey, OsPermissionState>>>;
  openAppSettings(): Promise<void>;
  setSystemBarsTheme?(options: { dark: boolean; topColor?: string; bottomColor?: string }): Promise<void>;
  setBadgeCount?(options: { count: number }): Promise<void>;
}

export const AppPermissions = registerPlugin<AppPermissionsPlugin>('AppPermissions');

function hasAndroidAppPermissionsPlugin(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('AppPermissions')
  );
}

function normalizePermState(raw: unknown, fallback: OsPermissionState): OsPermissionState {
  return raw === 'granted' || raw === 'denied' || raw === 'prompt' ? raw : fallback;
}

const DENIED_PERMISSION_MESSAGES: Record<OsPermissionKey, string> = {
  push: '端末の通知設定から通知を許可してください',
  storage: '端末の設定から写真・ストレージへのアクセスを許可してください',
  location: '端末の設定から位置情報を許可してください',
  camera: '端末の設定からカメラを許可してください',
  microphone: '端末の設定からマイクを許可してください',
  clipboard: '貼り付けを許可してください',
  calendar: '',
};

/**
 * Checks real OS / browser permission state without triggering any UI popup.
 */
export async function checkRealOsPermissions(): Promise<Record<OsPermissionKey, OsPermissionState>> {
  const isNative = Capacitor.isNativePlatform();
  const result: Record<OsPermissionKey, OsPermissionState> = {
    location: 'prompt',
    push: 'prompt',
    storage: isNative ? 'prompt' : 'granted',
    camera: isNative ? 'prompt' : 'granted',
    microphone: isNative ? 'prompt' : 'granted',
    clipboard: 'prompt',
    calendar: 'granted',
  };

  if (isNative) {
    if (hasAndroidAppPermissionsPlugin()) {
      try {
        const nativeStates = await AppPermissions.checkAll();
        result.push = normalizePermState(nativeStates.push, result.push);
        result.storage = normalizePermState(nativeStates.storage, result.storage);
        result.location = normalizePermState(nativeStates.location, result.location);
        result.camera = normalizePermState(nativeStates.camera, result.camera);
        result.microphone = normalizePermState(nativeStates.microphone, result.microphone);
        return result;
      } catch {
        // Fall through to per-plugin checks
      }
    }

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
      if (cam.camera === 'granted') result.camera = 'granted';
      else if (cam.camera === 'denied') result.camera = 'denied';

      if (Capacitor.getPlatform() === 'ios') {
        const photosState = cam.photos as string | undefined;
        if (photosState === 'granted' || photosState === 'limited') result.storage = 'granted';
        else if (photosState === 'denied') result.storage = 'denied';
      }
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
    try {
      const micStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      result.microphone = micStatus.state === 'granted' ? 'granted' : micStatus.state === 'denied' ? 'denied' : 'prompt';
    } catch {
      // ignore
    }
    try {
      const camStatus = await navigator.permissions.query({ name: 'camera' as PermissionName });
      result.camera = camStatus.state === 'granted' ? 'granted' : camStatus.state === 'denied' ? 'denied' : 'prompt';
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
  if (key === 'location') {
    // An existing grant doesn't require a fresh GPS fix.
    try {
      if (Capacitor.isNativePlatform()) {
        const status = await Geolocation.checkPermissions();
        if (status.location === 'granted' || status.coarseLocation === 'granted') return { granted: true, state: 'granted' };
      } else if ((await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'granted') {
        return { granted: true, state: 'granted' };
      }
    } catch { /* Some browsers only support the permission prompt. */ }
  }

  if (key === 'calendar') {
    return { granted: true, state: 'granted' };
  }

  if (
    hasAndroidAppPermissionsPlugin() &&
    (key === 'push' || key === 'storage' || key === 'location' || key === 'camera' || key === 'microphone')
  ) {
    try {
      const states = await AppPermissions.requestPermission({ permission: key });
      const nextState = normalizePermState(states[key], 'prompt');
      const ok = nextState === 'granted';
      return {
        granted: ok,
        state: nextState,
        message: ok ? undefined : DENIED_PERMISSION_MESSAGES[key],
      };
    } catch {
      // Fall back to standard Capacitor / Web handlers below
    }
  }

  if (key === 'location') {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await Geolocation.requestPermissions();
        const ok = res.location === 'granted' || res.coarseLocation === 'granted';
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : DENIED_PERMISSION_MESSAGES.location,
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
        const localPerm = await LocalNotifications.requestPermissions().catch(() => null);
        let pushGranted = false;
        if (Capacitor.isPluginAvailable('PushNotifications')) {
          const pushPerm = await PushNotifications.requestPermissions().catch(() => null);
          pushGranted = pushPerm?.receive === 'granted';
        }
        const ok = localPerm?.display === 'granted' || pushGranted;
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : DENIED_PERMISSION_MESSAGES.push,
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

  if (key === 'storage') {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await Camera.requestPermissions({ permissions: ['photos'] });
        const photosState = res.photos as string | undefined;
        const ok = photosState === 'granted' || photosState === 'limited';
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : DENIED_PERMISSION_MESSAGES.storage,
        };
      } catch {
        return { granted: false, state: 'denied', message: 'ストレージ・写真権限のリクエストに失敗しました' };
      }
    }
    return { granted: true, state: 'granted' };
  }

  if (key === 'camera') {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await Camera.requestPermissions({ permissions: ['camera'] });
        const ok = res.camera === 'granted';
        return {
          granted: ok,
          state: ok ? 'granted' : 'denied',
          message: ok ? undefined : DENIED_PERMISSION_MESSAGES.camera,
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

  if (key === 'microphone') {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return { granted: false, state: 'prompt', message: 'この端末ではマイクを利用できません' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return { granted: true, state: 'granted' };
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      return { granted: false, state: denied ? 'denied' : 'prompt', message: DENIED_PERMISSION_MESSAGES.microphone };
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

/**
 * Automatically requests all genuinely needed signup permissions that are currently promptable.
 */
export async function requestAllSignupPermissions(): Promise<Record<OsPermissionKey, OsPermissionState>> {
  const states = await checkRealOsPermissions();

  if (hasAndroidAppPermissionsPlugin()) {
    const needsNativePrompt = (['push', 'storage', 'location', 'camera', 'microphone'] as const).some(
      (k) => states[k] === 'prompt'
    );
    if (needsNativePrompt) {
      try {
        const nativeStates = await AppPermissions.requestAll();
        return {
          ...states,
          push: normalizePermState(nativeStates.push, states.push),
          storage: normalizePermState(nativeStates.storage, states.storage),
          location: normalizePermState(nativeStates.location, states.location),
          camera: normalizePermState(nativeStates.camera, states.camera),
          microphone: normalizePermState(nativeStates.microphone, states.microphone),
        };
      } catch {
        // Fallback below
      }
    }
    return states;
  }

  if (Capacitor.isNativePlatform()) {
    for (const k of ['push', 'storage', 'location', 'camera', 'microphone'] as const) {
      if (states[k] === 'prompt') {
        const res = await requestRealOsPermission(k);
        states[k] = res.state;
      }
    }
    return states;
  }

  if (states.push === 'prompt' && typeof Notification !== 'undefined') {
    const res = await requestRealOsPermission('push');
    states.push = res.state;
  }
  if (states.location === 'prompt' && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    const res = await requestRealOsPermission('location');
    states.location = res.state;
  }
  if (states.camera === 'prompt' && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)) {
    const res = await requestRealOsPermission('camera');
    states.camera = res.state;
  }
  if (states.microphone === 'prompt' && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)) {
    const res = await requestRealOsPermission('microphone');
    states.microphone = res.state;
  }
  return states;
}

/** Opens the OS app settings screen so permanently denied permissions can be re-enabled (Android & iOS). */
export async function openNativeAppSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AppPermissions')) {
    return false;
  }
  try {
    await AppPermissions.openAppSettings();
    return true;
  } catch {
    return false;
  }
}

export interface SystemBarsThemeOptions {
  dark: boolean;
  topColor?: string;
  bottomColor?: string;
}

/**
 * Syncs native Android/iOS status bar & navigation bar colors and icon contrast
 * with the active theme/chapter so system bars blend seamlessly edge-to-edge.
 */
export function syncSystemBarsTheme(input: boolean | SystemBarsThemeOptions): void {
  const dark = typeof input === 'boolean' ? input : input.dark;
  const topColor =
    typeof input === 'object' && input.topColor
      ? input.topColor
      : dark
        ? '#141720'
        : '#F2F4F6';
  const bottomColor =
    typeof input === 'object' && input.bottomColor
      ? input.bottomColor
      : dark
        ? '#181C26'
        : '#FFFFFF';

  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--kn-system-top-bg', topColor);
    document.documentElement.style.setProperty('--kn-system-bottom-bg', bottomColor);
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', topColor);
  }

  if (hasAndroidAppPermissionsPlugin()) {
    void AppPermissions.setSystemBarsTheme?.({ dark, topColor, bottomColor }).catch(() => undefined);
    return;
  }

  if (typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') {
    try {
      const webkit = (
        window as unknown as { webkit?: { messageHandlers?: { komaSystemBars?: { postMessage: (v: unknown) => void } } } }
      ).webkit;
      webkit?.messageHandlers?.komaSystemBars?.postMessage({ dark, topColor, bottomColor });
    } catch {
      // Ignore if iOS bridge handler is absent
    }
  }
}
