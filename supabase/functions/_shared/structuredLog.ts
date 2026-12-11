type LogLevel = 'info' | 'warn' | 'error';

const SAFE_TOKEN = /^[a-z0-9_.:-]{1,64}$/i;
const SAFE_FIELDS = new Set([
  'requestType', 'httpStatus', 'errorCode', 'durationMs', 'version', 'outcome',
  'count', 'failureCount', 'maxWaitMs', 'lastSuccessAt', 'rateLimitHmac', 'provider',
]);

export function logStructured(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
): void {
  if (!/^[a-z][a-z0-9_.-]{0,63}$/i.test(event)) return;
  const payload: Record<string, string | number> = { event };
  for (const [key, value] of Object.entries(fields)) {
    if (!SAFE_FIELDS.has(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      if (key === 'httpStatus' && (!Number.isInteger(value) || value < 100 || value > 599)) continue;
      if (key !== 'httpStatus' && value < 0) continue;
      payload[key] = key === 'durationMs' || key === 'maxWaitMs' ? Math.round(value) : value;
      continue;
    }
    if (typeof value === 'string' && SAFE_TOKEN.test(value)) payload[key] = value;
  }
  try {
    console[level](JSON.stringify(payload));
  } catch {
    // Logging must not change request behavior.
  }
}

export async function hmacLogIdentifier(value: string): Promise<string | undefined> {
  const secret = (Deno.env.get('LOG_HMAC_SECRET') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (!secret) return undefined;
  try {
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}
