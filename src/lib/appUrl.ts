export const DEFAULT_PUBLIC_APP_URL = 'https://komanavi.app';
export const KOMANAVI_DEEP_LINK_SCHEME = 'komanavi://';

function isDisallowedLocalOrigin(rawUrl: string): boolean {
  const lower = rawUrl.trim().toLowerCase();
  if (!lower) return true;
  if (lower.startsWith('capacitor://') || lower.startsWith('ionic://') || lower.startsWith('file://')) {
    return true;
  }
  try {
    const parsed = new URL(lower.startsWith('http://') || lower.startsWith('https://') ? lower : `https://${lower}`);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local')
    );
  } catch {
    return lower.includes('localhost') || lower.includes('127.0.0.1');
  }
}

function normalizeHttpOrigin(candidate?: string | null): string | null {
  const clean = (candidate ?? '').trim().replace(/\/+$/, '');
  if (!clean || isDisallowedLocalOrigin(clean)) return null;
  if (!/^https?:\/\//i.test(clean)) return null;
  return clean;
}

/**
 * Resolves the canonical public web origin for QR codes and share links.
 * Never emits localhost, 127.0.0.1, or Capacitor local origins.
 */
export function resolvePublicAppOrigin(explicitBaseUrl?: string | null): string {
  const envPrimary =
    typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_APP_URL : undefined;
  const envShare =
    typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_APP_SHARE_BASE_URL : undefined;

  return (
    normalizeHttpOrigin(explicitBaseUrl) ??
    normalizeHttpOrigin(envPrimary) ??
    normalizeHttpOrigin(envShare) ??
    DEFAULT_PUBLIC_APP_URL
  );
}

export interface QrFriendInvitePayload {
  name: string;
  doodleIdx?: number;
  uni?: string;
  faculty?: string;
  uid?: string;
}

export function buildFriendInviteToken(params: QrFriendInvitePayload): string {
  const cleanName = (params.name || 'コマナビ生').trim().slice(0, 24);
  const safeDoodle = Number.isFinite(params.doodleIdx)
    ? Math.max(0, Math.min(34, Math.floor(Number(params.doodleIdx))))
    : 0;
  const cleanFaculty = (params.faculty || '').trim().slice(0, 24);
  const cleanUni = (params.uni || '').trim().slice(0, 32);
  const segments = [
    encodeURIComponent(cleanName),
    String(safeDoodle),
    encodeURIComponent(cleanFaculty),
    encodeURIComponent(cleanUni),
  ];
  if (params.uid) {
    segments.push(encodeURIComponent(params.uid.trim().slice(0, 48)));
  }
  return segments.join('|');
}

export function buildFriendInviteUrl(
  params: QrFriendInvitePayload,
  explicitBaseUrl?: string | null
): string {
  const origin = resolvePublicAppOrigin(explicitBaseUrl);
  const token = buildFriendInviteToken(params);
  return `${origin}/?add_friend=${encodeURIComponent(token)}`;
}

export function parseFriendInvitePayload(rawText: string): QrFriendInvitePayload | null {
  const raw = rawText.trim();
  if (!raw) return null;

  const parseToken = (tokenRaw: string): QrFriendInvitePayload | null => {
    const cleanToken = tokenRaw.trim();
    if (!cleanToken) return null;
    const decodeSafe = (s: string) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    };
    const decoded = decodeSafe(cleanToken);
    const parts = decoded.split('|');
    const name = decodeSafe(parts[0] || '').trim().slice(0, 24);
    if (!name) return null;

    // Support current 4/5-part format (`name|doodleIdx|faculty|uni|uid`) AND legacy (`name|uni|faculty`)
    const secondPart = decodeSafe(parts[1] || '').trim();
    if (/^\d+$/.test(secondPart)) {
      const doodle = Math.max(0, Math.min(34, Math.floor(Number(secondPart))));
      const faculty = parts[2] ? decodeSafe(parts[2]).trim().slice(0, 24) : undefined;
      const uni = parts[3] ? decodeSafe(parts[3]).trim().slice(0, 32) : undefined;
      const uid = parts[4] ? decodeSafe(parts[4]).trim().slice(0, 48) : undefined;
      return { name, doodleIdx: doodle, faculty: faculty || undefined, uni: uni || undefined, uid: uid || undefined };
    }
    return {
      name,
      uni: secondPart || undefined,
      faculty: parts[2] ? decodeSafe(parts[2]).trim().slice(0, 24) || undefined : undefined,
    };
  };

  try {
    if (raw.includes('add_friend=')) {
      const normalized = raw.startsWith('http://') || raw.startsWith('https://')
        ? raw
        : raw.startsWith(KOMANAVI_DEEP_LINK_SCHEME)
          ? `https://komanavi.app/?${raw.slice(KOMANAVI_DEEP_LINK_SCHEME.length).replace(/^[^?]*\?/, '')}`
          : `https://komanavi.app/${raw.replace(/^\/+/, '')}`;
      const url = new URL(normalized);
      const token = url.searchParams.get('add_friend');
      if (token) return parseToken(token);
    }
  } catch {
    // Fall back to token parser below
  }

  const legacy = raw.match(/^KOMANAVI-FRIEND:([^:]+)(?::([^:]*))?(?::(.*))?$/i);
  if (legacy) {
    try {
      return {
        name: decodeURIComponent(legacy[1] || 'QR友だち'),
        uni: legacy[2] ? decodeURIComponent(legacy[2]) : undefined,
        faculty: legacy[3] ? decodeURIComponent(legacy[3]) : undefined,
      };
    } catch {
      return { name: legacy[1] || 'QR友だち' };
    }
  }

  return null;
}
