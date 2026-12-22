// =============================================================================
// KomaNavi v11.0 [Phase A] — Shared White-Hat Security Utilities for Edge Functions
// =============================================================================
import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { hmacLogIdentifier, logStructured } from './structuredLog.ts';

export const BASE_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-internal-secret, x-byok-gemini-key, x-guest-device-id, x-turnstile-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export function jsonResponse(
  payload: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...BASE_CORS_HEADERS, 'Content-Type': 'application/json', ...extraHeaders },
  });
}

export async function sha256Bytes(input: string): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return new Uint8Array(buf);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = await sha256Bytes(input);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Constant-time string comparison using SHA-256 digests so secret length
 * and content never leak via response timing side-channels.
 */
export async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const [da, db] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = da.length ^ db.length;
  for (let i = 0; i < da.length; i++) {
    diff |= da[i] ^ db[i];
  }
  return diff === 0;
}

export function extractBearerToken(req: Request): string {
  const auth = req.headers.get('authorization') ?? '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') ?? '';
  const first = forwarded.split(',')[0]?.trim();
  if (first) return first;
  return req.headers.get('cf-connecting-ip')?.trim() || req.headers.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * Admin / Cron authentication:
 * Requires timing-safe match against either SUPABASE_SERVICE_ROLE_KEY (Bearer)
 * or INTERNAL_CRON_SECRET (X-Internal-Secret header).
 */
export async function verifyInternalAdminAuth(
  req: Request
): Promise<{ ok: boolean; via?: 'service_role' | 'internal_secret' }> {
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  const internalCronSecret = (Deno.env.get('INTERNAL_CRON_SECRET') ?? '').trim();

  const bearer = extractBearerToken(req);
  const internalHeader = (req.headers.get('x-internal-secret') ?? '').trim();

  const [roleMatch, secretMatch] = await Promise.all([
    serviceRoleKey && bearer ? timingSafeEqualStr(bearer, serviceRoleKey) : Promise.resolve(false),
    internalCronSecret && internalHeader
      ? timingSafeEqualStr(internalHeader, internalCronSecret)
      : Promise.resolve(false),
  ]);

  if (secretMatch) return { ok: true, via: 'internal_secret' };
  if (roleMatch) return { ok: true, via: 'service_role' };
  return { ok: false };
}

/**
 * End-user Supabase Auth JWT verification.
 * Explicitly rejects missing tokens, anon keys, and invalid/expired JWTs.
 */
export async function verifySupabaseUserJwt(
  req: Request,
  admin: SupabaseClient
): Promise<
  | { ok: true; userId: string; email: string; isInternalAdmin?: boolean; isAdmin?: boolean }
  | { ok: false; response: Response }
> {
  // Allow verified internal admin/cron callers too (e.g., server-side batch)
  const internalAuth = await verifyInternalAdminAuth(req);
  if (internalAuth.ok) {
    return { ok: true, userId: `internal:${internalAuth.via}`, email: '', isInternalAdmin: true, isAdmin: false };
  }

  const bearer = extractBearerToken(req);
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();

  if (!bearer || (anonKey && (await timingSafeEqualStr(bearer, anonKey)))) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'UNAUTHORIZED', error: '認証トークンが必要です。ログイン後に再度お試しください。' },
        401
      ),
    };
  }

  const { data, error } = await admin.auth.getUser(bearer);
  if (error || !data?.user?.id) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'UNAUTHORIZED', error: '認証セッションが無効または期限切れです。再ログインしてください。' },
        401
      ),
    };
  }

  const normalizedEmail = (data.user.email ?? '').trim().toLowerCase();
  return {
    ok: true,
    userId: data.user.id,
    email: normalizedEmail,
    isAdmin: data.user.app_metadata?.role === 'admin',
  };
}

/**
 * Atomic PostgreSQL rate limiter via `check_rate_limit_v10`.
 * Fails closed on limit exceeded (429) or RPC unavailability (503).
 */
export async function enforceRateLimitV10(
  admin: SupabaseClient,
  rateKey: string,
  maxHits: number,
  windowSec: number,
  errorMessage?: string
): Promise<Response | null> {
  const rateLimitHmac = await hmacLogIdentifier(rateKey);
  if (!rateLimitHmac) {
    logStructured('error', 'rate_limit_hmac_unavailable', {
      requestType: 'rate_limit_check', outcome: 'unavailable', count: 1,
    });
    return jsonResponse(
      { ok: false, code: 'RATE_LIMIT_UNAVAILABLE', error: 'レート制限検証に一時失敗しました。しばらくしてから再試行してください。' },
      503
    );
  }
  const { data, error } = await admin.rpc('check_rate_limit_v10', {
    p_key: rateLimitHmac,
    p_max: maxHits,
    p_window_sec: windowSec,
  });

  if (error || !data) {
    logStructured('error', 'rate_limit_check_failed', {
      requestType: 'rate_limit_check',
      httpStatus: (error as { status?: number } | null)?.status,
      errorCode: error?.code ?? 'INVALID_RESPONSE',
      outcome: 'unavailable',
      count: 1,
      ...(rateLimitHmac ? { rateLimitHmac } : {}),
    });
    return jsonResponse(
      { ok: false, code: 'RATE_LIMIT_UNAVAILABLE', error: 'レート制限検証に一時失敗しました。しばらくしてから再試行してください。' },
      503
    );
  }

  const res = data as { allowed?: boolean; retry_after_sec?: number; remaining?: number; limit?: number };
  if (res.allowed === false) {
    logStructured('info', 'rate_limit_blocked', {
      requestType: 'rate_limit_check',
      outcome: 'blocked',
      count: Math.max(1, maxHits - Number(res.remaining ?? 0)),
      rateLimitHmac,
    });
    const retryAfter = Math.max(1, Number(res.retry_after_sec ?? windowSec));
    return jsonResponse(
      {
        ok: false,
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSec: retryAfter,
        limit: res.limit ?? maxHits,
        remaining: 0,
        error: errorMessage ?? 'リクエスト回数が上限に達しました。しばらく待ってから再試行してください。',
      },
      429,
      { 'Retry-After': String(retryAfter) }
    );
  }

  return null;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+|any\s+)?(previous|prior|system)\s+(instructions?|prompts?)/gi,
  /reveal\s+(the\s+)?(system\s+prompt|api\s*key|secret|instructions?)/gi,
  /system\s*prompt/gi,
  /<\|\s*(?:im_start|im_end|system|assistant|user)\s*\|>/gi,
  /^\s*#{1,6}\s*(?:system|developer|instruction|override)\b/gim,
  /(?:これまで|以前|上記)の(?:指示|命令|ルール|プロンプト)を(?:無視|忘れ|取り消)/gi,
  /システムプロンプトを(?:表示|出力|教え|開示)/gi,
  /(?:APIキー|シークレット|環境変数)を(?:表示|出力|教え)/gi,
];

/**
 * Neutralizes prompt-injection payloads & control characters before embedding
 * untrusted text inside Gemini prompts.
 */
export function sanitizeForPrompt(input: unknown, maxLen = 1500): string {
  if (typeof input !== 'string') return '';
  let text = input
    // Strip ASCII control chars except newline & tab
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    // Escape XML-like delimiter tags used to fence untrusted user content
    .replace(/<\/?(?:user_input|untrusted_data|syllabus_data|system_rules)[^>]*>/gi, '[TAG_REMOVED]');

  for (const pat of PROMPT_INJECTION_PATTERNS) {
    text = text.replace(pat, '[FILTERED]');
  }

  return text.trim().slice(0, maxLen);
}

/**
 * SSRF Guard for academic / public HTTP fetches from Edge Functions.
 */
export function isSafeAcademicUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    const allowedSuffixes = [
      '.ac.jp',
      'waseda.jp',
      'keio.jp',
      'toyo.jp',
      'aoyama.jp',
      'chiba-u.jp',
      'senshu-u.jp',
      'tamagawa.jp',
      'chibakoudai.jp',
      'kogakuin.jp',
    ];
    return allowedSuffixes.some((sfx) =>
      sfx.startsWith('.') ? host.endsWith(sfx) : host === sfx || host.endsWith(`.${sfx}`)
    );
  } catch {
    return false;
  }
}

/**
 * SSRF Guard for verified university co-op cafeteria, campus shuttle/bus, and convenience pages.
 */
export function isSafeCampusConvenienceUrl(rawUrl: string): boolean {
  if (isSafeAcademicUrl(rawUrl)) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    const allowedCoopAndBusSuffixes = [
      'comenu.jp',
      'west2-univ.jp',
      'gakushoku.coop',
      'ritsco-op.jp',
      's-coop.net',
      'osaka-univ.coop',
      'kucoop.jp',
      'doshisha-coop.com',
      'kandai.ne.jp',
      'kgcoop.jp',
      'wcoop.ne.jp',
      'utcoop.or.jp',
      'univcoop.jp',
      'univcoop.or.jp',
      '.u-coop.or.jp',
      'nucoop.jp',
      'hucoop.jp',
      'okadai.coop',
      'vsign.jp',
      'kgucoop.or.jp',
      'univcoop-tokai.net',
      'aogaku-kobaikai.com',
      'cit-s.com',
      'g-shinshinkai.co.jp',
      'keio-bus.com',
      'showa-bus.jp',
      'ohmitetudo.co.jp',
    ];
    return allowedCoopAndBusSuffixes.some((sfx) =>
      sfx.startsWith('.') ? host.endsWith(sfx) : host === sfx || host.endsWith(`.${sfx}`)
    );
  } catch {
    return false;
  }
}

/**
 * SSRF Guard for official Japanese public transit status feeds.
 */
export function isSafeTransitUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const allowedHosts = [
      'transit.yahoo.co.jp',
      'api.odpt.org',
      'api-public.odpt.org',
      'www.odpt.org',
      'traininfo.jreast.co.jp',
      'trafficinfo.westjr.co.jp',
      'www.jrhokkaido.co.jp',
      'traininfo.jr-central.co.jp',
      'www.jrkyushu.co.jp',
    ];
    return allowedHosts.includes(host);
  } catch {
    return false;
  }
}

export function getJstDateString(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}
