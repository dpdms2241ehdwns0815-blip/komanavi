/**
 * Phase A3: Cloudflare Turnstile Server-Side Token Verifier (Supabase Edge Functions)
 *
 * - Fail-closed by default when `TURNSTILE_SECRET_KEY` is missing
 * - Local bypass is permitted only when explicitly enabled by the server
 */

export interface TurnstileVerifyResult {
  ok: boolean;
  bypassed?: boolean;
  error?: string;
  hostname?: string;
  action?: string;
}

export async function verifyTurnstileToken(params: {
  token?: string | null;
  secretKey?: string | null;
  remoteIp?: string;
  expectedAction?: string;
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
      return { ok: false, error: `TURNSTILE_HTTP_${resp.status}` };
    }

    const data = (await resp.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
      'error-codes'?: string[];
    };

    if (!data.success) {
      const code = Array.isArray(data['error-codes']) && data['error-codes'][0]
        ? data['error-codes'][0]
        : 'TURNSTILE_VERIFICATION_FAILED';
      return { ok: false, error: code };
    }

    if (params.expectedAction && data.action && data.action !== params.expectedAction) {
      return { ok: false, error: 'TURNSTILE_ACTION_MISMATCH' };
    }

    return {
      ok: true,
      hostname: data.hostname,
      action: data.action,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'TURNSTILE_NETWORK_ERROR',
    };
  }
}
