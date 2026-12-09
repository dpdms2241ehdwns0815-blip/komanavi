/**
 * Supabase JWKS (ECC P-256 / ES256) JWT Verifier for Cloudflare Workers
 *
 * - Fetches & caches JWKS from `SUPABASE_JWKS_URL` in memory (5 min TTL + kid miss refresh)
 * - Verifies ES256 signature via Web Crypto (`crypto.subtle`)
 * - Strictly checks `exp`, `iss`, `aud` (`authenticated`), and non-empty `sub`
 */

export interface VerifiedJwtClaims {
  sub: string;
  aud: string | string[];
  iss: string;
  exp: number;
  role?: string;
  email?: string;
}

interface JwkEntry {
  kty: string;
  crv?: string;
  kid?: string;
  alg?: string;
  use?: string;
  x?: string;
  y?: string;
}

interface JwksCacheEntry {
  keys: JwkEntry[];
  fetchedAt: number;
}

const JWKS_TTL_MS = 5 * 60 * 1000;
const jwksCache = new Map<string, JwksCacheEntry>();

function base64UrlToUint8Array(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const raw = atob(normalized + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

async function fetchJwks(
  jwksUrl: string,
  fetcher: typeof fetch,
  forceRefresh = false
): Promise<JwkEntry[]> {
  const now = Date.now();
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && now - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys;
  }
  const resp = await fetcher(jwksUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`JWKS_FETCH_FAILED:${resp.status}`);
  }
  const body = (await resp.json()) as { keys?: JwkEntry[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache.set(jwksUrl, { keys, fetchedAt: now });
  return keys;
}

export function clearJwksCacheForTests(): void {
  jwksCache.clear();
}

export async function verifySupabaseJwt(params: {
  token: string;
  jwksUrl: string;
  expectedIssuer: string;
  expectedAudience?: string;
  fetcher?: typeof fetch;
  nowSec?: number;
}): Promise<{ ok: true; claims: VerifiedJwtClaims } | { ok: false; error: string }> {
  const fetcher = params.fetcher ?? fetch;
  const parts = params.token.trim().split('.');
  if (parts.length !== 3) {
    return { ok: false, error: 'JWT_MALFORMED' };
  }

  let header: { alg?: string; kid?: string; typ?: string };
  let payload: VerifiedJwtClaims;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    return { ok: false, error: 'JWT_DECODE_ERROR' };
  }
  if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') {
    return { ok: false, error: 'JWT_DECODE_ERROR' };
  }

  if (header.alg !== 'ES256') {
    return { ok: false, error: 'JWT_UNSUPPORTED_ALG' };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 15) {
    return { ok: false, error: 'JWT_EXPIRED' };
  }

  const expectedIss = params.expectedIssuer.replace(/\/+$/, '');
  const actualIss = (payload.iss || '').replace(/\/+$/, '');
  if (!actualIss || actualIss !== expectedIss) {
    return { ok: false, error: 'JWT_INVALID_ISSUER' };
  }

  const expectedAud = params.expectedAudience ?? 'authenticated';
  const audValid = Array.isArray(payload.aud)
    ? payload.aud.includes(expectedAud)
    : payload.aud === expectedAud;
  if (!audValid) {
    return { ok: false, error: 'JWT_INVALID_AUDIENCE' };
  }

  if (!payload.sub || typeof payload.sub !== 'string') {
    return { ok: false, error: 'JWT_MISSING_SUB' };
  }

  try {
    let keys = await fetchJwks(params.jwksUrl, fetcher, false);
    let jwk = keys.find(
      (k) =>
        k.kty === 'EC' &&
        k.crv === 'P-256' &&
        (!header.kid || !k.kid || k.kid === header.kid)
    );
    if (!jwk) {
      keys = await fetchJwks(params.jwksUrl, fetcher, true);
      jwk = keys.find(
        (k) =>
          k.kty === 'EC' &&
          k.crv === 'P-256' &&
          (!header.kid || !k.kid || k.kid === header.kid)
      );
    }
    if (!jwk) {
      return { ok: false, error: 'JWT_KEY_NOT_FOUND' };
    }

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk as JsonWebKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signatureBytes = base64UrlToUint8Array(parts[2]);

    const sigBuf = new Uint8Array(signatureBytes.byteLength);
    sigBuf.set(signatureBytes);
    const inputBuf = new Uint8Array(signingInput.byteLength);
    inputBuf.set(signingInput);

    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      sigBuf,
      inputBuf
    );
    if (!valid) {
      return { ok: false, error: 'JWT_INVALID_SIGNATURE' };
    }
    return { ok: true, claims: payload };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'JWT_VERIFY_ERROR',
    };
  }
}
