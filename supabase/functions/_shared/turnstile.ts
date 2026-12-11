import { logStructured } from './structuredLog.ts';

/**
 * Phase A3: Cloudflare Turnstile Server-Side Token Verifier (Supabase Edge Functions)
 *
 * - Fail-closed by default when `TURNSTILE_SECRET_KEY` is missing
 * - Local bypass is permitted only when explicitly enabled by the server
 */

export interface TurnstileVerifyResult {
  ok: boolean;
  bypassed?: boolean;
  error?:
    | 'TURNSTILE_SECRET_MISSING'
    | 'TURNSTILE_TOKEN_MISSING'
    | 'TURNSTILE_HTTP_ERROR'
    | 'TURNSTILE_VERIFICATION_FAILED'
    | 'TURNSTILE_ACTION_MISMATCH'
    | 'TURNSTILE_HOSTNAME_MISMATCH'
    | 'TURNSTILE_NETWORK_ERROR';
  hostname?: string;
  action?: string;
}

export const DEFAULT_TURNSTILE_ALLOWED_HOSTNAMES = [
  'komanavi.app',
  'www.komanavi.app',
] as const;

export function resolveTurnstileAllowedHostnames(raw?: string | null): string[] {
  const configured = (raw ?? '').split(',').map((host) => host.trim().toLowerCase().replace(/\.$/, '')).filter(Boolean);
  return configured.length > 0 ? [...new Set(configured)] : [...DEFAULT_TURNSTILE_ALLOWED_HOSTNAMES];
}

function normalizeHostname(hostname?: string | null): string {
  return (hostname ?? '').trim().toLowerCase().replace(/\.$/, '');
}

export async function verifyTurnstileToken(params: {
  token?: string | null;
  secretKey?: string | null;
  remoteIp?: string;
  expectedAction?: string;
  allowedHostnames?: readonly string[];
  allowBypass?: boolean;
  fetcher?: typeof fetch;
}): Promise<TurnstileVerifyResult> {
  const secret = (params.secretKey ?? '').trim();
  if (!secret) {
    return params.allowBypass === true
      ? { ok: true, bypassed: true }
      : { ok: false, error: 'TURNSTILE_SECRET_MISSING' };
  }

  const token = (params.token ?? '').trim();
  if (!token) {
    return { ok: false, error: 'TURNSTILE_TOKEN_MISSING' };
  }

  const fetcher = params.fetcher ?? fetch;
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (params.remoteIp) form.set('remoteip', params.remoteIp);

    const resp = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!resp.ok) {
      logStructured('warn', 'turnstile_provider_http_error', {
        requestType: 'turnstile',
        httpStatus: resp.status,
        errorCode: 'TURNSTILE_HTTP_ERROR',
        outcome: 'rejected',
        count: 1,
      });
      return { ok: false, error: 'TURNSTILE_HTTP_ERROR' };
    }

    const data = (await resp.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
      'error-codes'?: string[];
    };

    if (!data.success) {
      logStructured('info', 'turnstile_provider_rejected', {
        requestType: 'turnstile',
        errorCode: 'TURNSTILE_VERIFICATION_FAILED',
        outcome: 'rejected',
        count: 1,
      });
      return { ok: false, error: 'TURNSTILE_VERIFICATION_FAILED' };
    }

    if (params.expectedAction !== undefined) {
      const expectedAction = params.expectedAction.trim();
      if (!expectedAction || !data.action || data.action !== expectedAction) {
        return { ok: false, error: 'TURNSTILE_ACTION_MISMATCH' };
      }
    }

    if (params.allowedHostnames !== undefined) {
      const hostname = normalizeHostname(data.hostname);
      const allowed = new Set(params.allowedHostnames.map(normalizeHostname).filter(Boolean));
      if (!hostname || !allowed.has(hostname)) {
        return { ok: false, error: 'TURNSTILE_HOSTNAME_MISMATCH' };
      }
    }

    return {
      ok: true,
      hostname: data.hostname,
      action: data.action,
    };
  } catch {
    logStructured('warn', 'turnstile_provider_request_failed', {
      requestType: 'turnstile',
      errorCode: 'TURNSTILE_NETWORK_ERROR',
      outcome: 'unavailable',
      count: 1,
    });
    return {
      ok: false,
      error: 'TURNSTILE_NETWORK_ERROR',
    };
  }
}
