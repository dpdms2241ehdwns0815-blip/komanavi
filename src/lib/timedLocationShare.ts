import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type TimedLocationDurationMinutes = 30 | 60 | 180;

export const TIMED_LOCATION_DURATION_OPTIONS: ReadonlyArray<{
  minutes: TimedLocationDurationMinutes;
  label: string;
}> = [
  { minutes: 30, label: '30分' },
  { minutes: 60, label: '1時間' },
  { minutes: 180, label: '3時間' },
];

export interface TimedLocationShareStatus {
  active: boolean;
  expiresAtMs: number;
  remainingMs: number;
  durationMinutes: number;
  campusName: string;
  userId?: string;
  nativeService: boolean;
  reason?: string;
}

export interface StartTimedLocationParams {
  userId: string;
  universityId: string;
  campusName: string;
  nickname: string;
  doodleIdx: number;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  durationMinutes: TimedLocationDurationMinutes;
}

export interface UpdateTimedLocationParams {
  campusName?: string;
  nickname?: string;
  doodleIdx?: number;
  centerLat?: number;
  centerLng?: number;
  radiusMeters?: number;
  accessToken?: string;
  durationMinutes?: TimedLocationDurationMinutes;
}

interface NativeTimedLocationPlugin {
  start(options: {
    userId: string;
    universityId: string;
    campusName: string;
    nickname: string;
    doodleIdx: number;
    centerLat: number;
    centerLng: number;
    radiusMeters: number;
    durationMinutes: number;
    supabaseUrl: string;
    supabaseAnonKey: string;
    accessToken: string;
  }): Promise<{
    active: boolean;
    expiresAtMs: number;
    durationMinutes: number;
    campusName: string;
  }>;
  updateConfig(options: UpdateTimedLocationParams): Promise<{
    active: boolean;
    expiresAtMs?: number;
    remainingMs?: number;
    durationMinutes?: number;
    campusName?: string;
  }>;
  stop(options?: { reason?: string }): Promise<{ active: boolean }>;
  getStatus(): Promise<{
    active: boolean;
    expiresAtMs: number;
    remainingMs: number;
    durationMinutes: number;
    campusName: string;
    userId?: string;
  }>;
  addListener(
    eventName: 'stateChanged',
    listenerFunc: (event: {
      active: boolean;
      expiresAtMs: number;
      durationMinutes: number;
      campusName: string;
      reason?: string;
    }) => void
  ): Promise<PluginListenerHandle>;
}

const TimedLocationShare = registerPlugin<NativeTimedLocationPlugin>('TimedLocationShare');
const WEB_STATE_KEY = 'kn.timedLocation.state.v1';
const DISCLOSURE_KEY_PREFIX = 'kn.timedLocation.disclosure.v1.';

export function clampTimedLocationDuration(minutes: number): TimedLocationDurationMinutes {
  if (minutes <= 45) return 30;
  if (minutes <= 120) return 60;
  return 180;
}

export function computeTimedLocationRemainingMs(
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!expiresAtMs || !Number.isFinite(expiresAtMs)) return 0;
  return Math.max(0, expiresAtMs - nowMs);
}

export function formatTimedLocationRemaining(
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now()
): string {
  const remainingMs = computeTimedLocationRemainingMs(expiresAtMs, nowMs);
  if (remainingMs <= 0) return '終了';
  const totalMin = Math.ceil(remainingMs / 60_000);
  if (totalMin >= 60) {
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return mins > 0 ? `残り${hrs}時間${mins}分` : `残り${hrs}時間`;
  }
  return `残り${totalMin}分`;
}

export function isTimedLocationActive(
  status: Pick<TimedLocationShareStatus, 'active' | 'expiresAtMs'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!status || !status.active) return false;
  return computeTimedLocationRemainingMs(status.expiresAtMs, nowMs) > 0;
}

export function isNativeTimedLocationSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function hasAcceptedTimedLocationDisclosure(userId: string | null | undefined): boolean {
  if (typeof window === 'undefined' || !userId) return false;
  try {
    return window.localStorage.getItem(DISCLOSURE_KEY_PREFIX + userId) === '1';
  } catch {
    return false;
  }
}

export function markTimedLocationDisclosureAccepted(userId: string | null | undefined): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(DISCLOSURE_KEY_PREFIX + userId, '1');
  } catch {
    // Ignore storage quota errors
  }
}

function readWebTimedState(): TimedLocationShareStatus | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WEB_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TimedLocationShareStatus>;
    const now = Date.now();
    const expiresAtMs = typeof parsed.expiresAtMs === 'number' ? parsed.expiresAtMs : 0;
    if (!parsed.active || expiresAtMs <= now) {
      window.localStorage.removeItem(WEB_STATE_KEY);
      return null;
    }
    return {
      active: true,
      expiresAtMs,
      remainingMs: Math.max(0, expiresAtMs - now),
      durationMinutes: typeof parsed.durationMinutes === 'number' ? parsed.durationMinutes : 60,
      campusName: typeof parsed.campusName === 'string' ? parsed.campusName : '',
      userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
      nativeService: false,
    };
  } catch {
    return null;
  }
}

function writeWebTimedState(status: TimedLocationShareStatus | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!status || !status.active) {
      window.localStorage.removeItem(WEB_STATE_KEY);
      return;
    }
    window.localStorage.setItem(WEB_STATE_KEY, JSON.stringify(status));
  } catch {
    // Ignore storage quota errors
  }
}

async function resolveCurrentAccessToken(): Promise<string> {
  if (!isSupabaseConfigured || !supabase) return '';
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? '';
  } catch {
    return '';
  }
}

export async function startTimedLocationShare(
  params: StartTimedLocationParams
): Promise<{ ok: true; status: TimedLocationShareStatus } | { ok: false; error: string }> {
  const durationMinutes = clampTimedLocationDuration(params.durationMinutes);
  const now = Date.now();
  const expiresAtMs = now + durationMinutes * 60_000;

  if (isNativeTimedLocationSupported()) {
    try {
      const accessToken = await resolveCurrentAccessToken();
      const res = await TimedLocationShare.start({
        userId: params.userId,
        universityId: params.universityId,
        campusName: params.campusName,
        nickname: params.nickname || '学生',
        doodleIdx: params.doodleIdx,
        centerLat: params.centerLat,
        centerLng: params.centerLng,
        radiusMeters: params.radiusMeters,
        durationMinutes,
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
        supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
        accessToken,
      });
      const status: TimedLocationShareStatus = {
        active: Boolean(res.active),
        expiresAtMs: res.expiresAtMs || expiresAtMs,
        remainingMs: computeTimedLocationRemainingMs(res.expiresAtMs || expiresAtMs),
        durationMinutes: res.durationMinutes || durationMinutes,
        campusName: res.campusName || params.campusName,
        userId: params.userId,
        nativeService: true,
      };
      return { ok: true, status };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg || 'FGS_START_FAILED' };
    }
  }

  const webStatus: TimedLocationShareStatus = {
    active: true,
    expiresAtMs,
    remainingMs: durationMinutes * 60_000,
    durationMinutes,
    campusName: params.campusName,
    userId: params.userId,
    nativeService: false,
  };
  writeWebTimedState(webStatus);
  return { ok: true, status: webStatus };
}

export async function updateTimedLocationShareConfig(
  params: UpdateTimedLocationParams
): Promise<TimedLocationShareStatus | null> {
  if (isNativeTimedLocationSupported()) {
    try {
      const res = await TimedLocationShare.updateConfig(params);
      if (!res.active) return null;
      const expiresAtMs = res.expiresAtMs ?? 0;
      return {
        active: true,
        expiresAtMs,
        remainingMs: computeTimedLocationRemainingMs(expiresAtMs),
        durationMinutes: res.durationMinutes ?? 60,
        campusName: res.campusName ?? '',
        nativeService: true,
      };
    } catch {
      return null;
    }
  }

  const cur = readWebTimedState();
  if (!cur) return null;
  const nextDuration = params.durationMinutes
    ? clampTimedLocationDuration(params.durationMinutes)
    : cur.durationMinutes;
  const nextExpires = params.durationMinutes
    ? Date.now() + nextDuration * 60_000
    : cur.expiresAtMs;
  const updated: TimedLocationShareStatus = {
    ...cur,
    campusName: params.campusName ?? cur.campusName,
    durationMinutes: nextDuration,
    expiresAtMs: nextExpires,
    remainingMs: computeTimedLocationRemainingMs(nextExpires),
  };
  writeWebTimedState(updated);
  return updated;
}

export async function stopTimedLocationShare(reason = 'user_stopped'): Promise<void> {
  writeWebTimedState(null);
  if (!isNativeTimedLocationSupported()) return;
  try {
    await TimedLocationShare.stop({ reason });
  } catch {
    // Ignore if already stopped
  }
}

export async function getTimedLocationShareStatus(
  expectedUserId?: string | null
): Promise<TimedLocationShareStatus> {
  const inactive: TimedLocationShareStatus = {
    active: false,
    expiresAtMs: 0,
    remainingMs: 0,
    durationMinutes: 0,
    campusName: '',
    nativeService: isNativeTimedLocationSupported(),
  };

  if (isNativeTimedLocationSupported()) {
    try {
      const res = await TimedLocationShare.getStatus();
      if (!res.active || (expectedUserId && res.userId && res.userId !== expectedUserId)) {
        return inactive;
      }
      const remainingMs = computeTimedLocationRemainingMs(res.expiresAtMs);
      if (remainingMs <= 0) return inactive;
      return {
        active: true,
        expiresAtMs: res.expiresAtMs,
        remainingMs,
        durationMinutes: res.durationMinutes,
        campusName: res.campusName,
        userId: res.userId,
        nativeService: true,
      };
    } catch {
      return inactive;
    }
  }

  const web = readWebTimedState();
  if (!web || (expectedUserId && web.userId && web.userId !== expectedUserId)) {
    return inactive;
  }
  return web;
}

export function subscribeTimedLocationShareState(
  onChange: (status: TimedLocationShareStatus) => void
): () => void {
  if (!isNativeTimedLocationSupported()) {
    return () => {};
  }
  let handle: PluginListenerHandle | null = null;
  let disposed = false;
  void TimedLocationShare.addListener('stateChanged', (event) => {
    if (disposed) return;
    onChange({
      active: Boolean(event.active),
      expiresAtMs: event.expiresAtMs ?? 0,
      remainingMs: computeTimedLocationRemainingMs(event.expiresAtMs),
      durationMinutes: event.durationMinutes ?? 0,
      campusName: event.campusName ?? '',
      nativeService: true,
      reason: event.reason,
    });
  }).then((listener) => {
    if (disposed) {
      void listener.remove();
    } else {
      handle = listener;
    }
  }).catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}
