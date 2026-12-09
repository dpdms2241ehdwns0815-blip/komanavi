import { readCachedJson, writeCachedJson } from './localJsonCache';

export type AppAuthMode = 'guest' | 'authenticated' | 'none';

export const GUEST_UNIQUE_POST_LIMIT = 4;
export const GUEST_SESSION_STORAGE_KEY = 'komanavi_guest_session_v1';
export const GUEST_DEVICE_ID_STORAGE_KEY = 'komanavi_guest_device_id_v1';

export interface GuestSessionState {
  isGuest: boolean;
  universityId: string;
  admissionYear: number;
  grade: string;
  viewedPostIds: string[];
  hasCompletedGuestTutorial: boolean;
  hasDismissedPostTutorialPopup: boolean;
  entryPopupSeen: boolean;
}

export const DEFAULT_GUEST_SESSION_STATE: GuestSessionState = {
  isGuest: false,
  universityId: 'ritsumei',
  admissionYear: 2026,
  grade: '1回生',
  viewedPostIds: [],
  hasCompletedGuestTutorial: false,
  hasDismissedPostTutorialPopup: false,
  entryPopupSeen: false,
};

export function resolveAppAuthMode(params: {
  isGuest: boolean;
  hasAuthenticatedSession: boolean;
}): AppAuthMode {
  if (params.hasAuthenticatedSession) return 'authenticated';
  if (params.isGuest) return 'guest';
  return 'none';
}

function generateFallbackUuid(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function isValidDeviceId(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 16 && trimmed.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(trimmed);
}

/**
 * Persistent device identifier for anonymous guests.
 * Kept even if guest exits/resets so server quotas and the 4-post read limit stay intact.
 */
export function getOrCreateGuestDeviceId(): string {
  if (typeof window !== 'undefined') {
    try {
      const existing = window.localStorage.getItem(GUEST_DEVICE_ID_STORAGE_KEY)?.trim() ?? '';
      if (isValidDeviceId(existing)) return existing;
    } catch {
      // ignore storage errors
    }
  }
  const fresh =
    typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function'
      ? `guest-${globalThis.crypto.randomUUID()}`
      : `guest-${generateFallbackUuid()}`;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GUEST_DEVICE_ID_STORAGE_KEY, fresh);
    } catch {
      // ignore storage errors
    }
  }
  return fresh;
}

/**
 * Pure deterministic hex digest fallback when WebCrypto is unavailable (e.g., insecure HTTP LAN).
 * Produces >= 32 lowercase hex characters so PostgreSQL `get_guest_post_detail` length >= 16 holds.
 */
function deterministicFallbackHex48(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31 + i), 0xc2b2ae35) >>> 0;
  }
  return [
    h1.toString(16).padStart(8, '0'),
    h2.toString(16).padStart(8, '0'),
    h3.toString(16).padStart(8, '0'),
    ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0'),
    ((h2 ^ h3) >>> 0).toString(16).padStart(8, '0'),
    ((h1 + h3) >>> 0).toString(16).padStart(8, '0'),
  ].join('');
}

/**
 * Returns lowercase hex SHA-256 digest matching Phase 1 backend (`komanavi-guest:${deviceId}`).
 */
export async function getGuestDeviceHashHex(deviceId = getOrCreateGuestDeviceId()): Promise<string> {
  const preimage = `komanavi-guest:${deviceId.trim()}`;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
      const encoded = new TextEncoder().encode(preimage);
      const buf = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback below
  }
  return deterministicFallbackHex48(preimage);
}

export function normalizeGuestSessionState(raw: Partial<GuestSessionState> | null | undefined): GuestSessionState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GUEST_SESSION_STATE };
  }
  const viewedSet = new Set<string>();
  if (Array.isArray(raw.viewedPostIds)) {
    for (const id of raw.viewedPostIds) {
      if (typeof id === 'string' && id.trim()) {
        viewedSet.add(id.trim());
      }
    }
  }
  const yearNum = Number(raw.admissionYear);
  return {
    isGuest: Boolean(raw.isGuest),
    universityId:
      typeof raw.universityId === 'string' && raw.universityId.trim()
        ? raw.universityId.trim()
        : DEFAULT_GUEST_SESSION_STATE.universityId,
    admissionYear: Number.isInteger(yearNum) && yearNum >= 2015 && yearNum <= 2035 ? yearNum : 2026,
    grade: typeof raw.grade === 'string' && raw.grade.trim() ? raw.grade.trim() : '1回生',
    viewedPostIds: Array.from(viewedSet).slice(0, 64),
    hasCompletedGuestTutorial: Boolean(raw.hasCompletedGuestTutorial),
    hasDismissedPostTutorialPopup: Boolean(raw.hasDismissedPostTutorialPopup),
    entryPopupSeen: Boolean(raw.entryPopupSeen),
  };
}

export function loadGuestSessionState(): GuestSessionState {
  if (typeof window === 'undefined') return { ...DEFAULT_GUEST_SESSION_STATE };
  const raw = readCachedJson<Partial<GuestSessionState> | null>(GUEST_SESSION_STORAGE_KEY, null);
  return normalizeGuestSessionState(raw);
}

export function saveGuestSessionState(patch: Partial<GuestSessionState>): GuestSessionState {
  const current = loadGuestSessionState();
  const next = normalizeGuestSessionState({ ...current, ...patch });
  if (typeof window !== 'undefined') {
    writeCachedJson(GUEST_SESSION_STORAGE_KEY, next, { debounceMs: 0 });
  }
  return next;
}

export function clearGuestSessionFlagsAfterAuth(): GuestSessionState {
  return saveGuestSessionState({
    isGuest: false,
    viewedPostIds: [],
    hasCompletedGuestTutorial: false,
    hasDismissedPostTutorialPopup: false,
  });
}

export interface GuestPostReadCheckResult {
  allowed: boolean;
  alreadyRead: boolean;
  used: number;
  remaining: number;
  limit: number;
}

export function checkGuestPostReadQuota(
  postId: string,
  viewedPostIds: readonly string[],
  limit = GUEST_UNIQUE_POST_LIMIT
): GuestPostReadCheckResult {
  const cleanId = postId.trim();
  const uniqueIds = Array.from(new Set(viewedPostIds.map((x) => x.trim()).filter(Boolean)));
  const alreadyRead = Boolean(cleanId && uniqueIds.includes(cleanId));
  const used = uniqueIds.length;
  const allowed = alreadyRead || used < limit;
  return {
    allowed,
    alreadyRead,
    used,
    remaining: Math.max(0, limit - used),
    limit,
  };
}

export function recordGuestViewedPost(postId: string): GuestSessionState {
  const cleanId = postId.trim();
  const current = loadGuestSessionState();
  if (!cleanId || current.viewedPostIds.includes(cleanId)) {
    return current;
  }
  return saveGuestSessionState({
    viewedPostIds: [...current.viewedPostIds, cleanId],
  });
}

export function markGuestReadLimitSaturated(): GuestSessionState {
  const current = loadGuestSessionState();
  const padded = [...current.viewedPostIds];
  while (padded.length < GUEST_UNIQUE_POST_LIMIT) {
    padded.push(`__limit_slot_${padded.length + 1}__`);
  }
  return saveGuestSessionState({ viewedPostIds: padded });
}

// ---------------------------------------------------------------------------
// Guest Cloudflare Turnstile Token Resolver & AI Invocation Header Builder
// ---------------------------------------------------------------------------
type TurnstileRequester = () => Promise<string | null>;

let activeTurnstileRequester: TurnstileRequester | null = null;
let cachedGuestTurnstileToken: { token: string; obtainedAt: number } | null = null;

export function isClientTurnstileConfigured(): boolean {
  return Boolean((process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim());
}

export function registerGuestTurnstileRequester(requester: TurnstileRequester | null): void {
  activeTurnstileRequester = requester;
}

export function primeGuestTurnstileToken(token: string | null): void {
  if (!token) {
    cachedGuestTurnstileToken = null;
    return;
  }
  cachedGuestTurnstileToken = { token, obtainedAt: Date.now() };
}

export async function resolveGuestTurnstileToken(): Promise<string> {
  if (!isClientTurnstileConfigured()) {
    return '';
  }
  if (
    cachedGuestTurnstileToken &&
    Date.now() - cachedGuestTurnstileToken.obtainedAt < 210_000
  ) {
    const token = cachedGuestTurnstileToken.token;
    // Consume single-use Turnstile token so subsequent live calls acquire a fresh one
    cachedGuestTurnstileToken = null;
    return token;
  }
  if (!activeTurnstileRequester) {
    return '';
  }
  try {
    const acquired = await activeTurnstileRequester();
    return (acquired ?? '').trim();
  } catch {
    return '';
  }
}

/**
 * Builds Edge Function invocation headers:
 * - Authenticated user JWT -> returns `{}` (supabase client already forwards Bearer JWT)
 * - Unauthenticated guest -> attaches `x-guest-device-id`, plus `x-turnstile-token`
 *   when `requireTurnstile` is true and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is configured.
 */
export async function buildGuestAiHeaders(options?: {
  requireTurnstile?: boolean;
  client?: { auth?: { getSession?: () => Promise<{ data?: { session?: { access_token?: string } | null } }> } } | null;
}): Promise<Record<string, string>> {
  if (options?.client?.auth?.getSession) {
    try {
      const res = await options.client.auth.getSession();
      if (res?.data?.session?.access_token) {
        return {};
      }
    } catch {
      // fall through as guest
    }
  }

  const deviceId = getOrCreateGuestDeviceId();
  const headers: Record<string, string> = {
    'x-guest-device-id': deviceId,
  };
  if (options?.requireTurnstile !== false) {
    const turnstileToken = await resolveGuestTurnstileToken();
    if (turnstileToken) {
      headers['x-turnstile-token'] = turnstileToken;
    }
  }
  return headers;
}
