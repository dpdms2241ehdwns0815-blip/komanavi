/**
 * Phase A3: Cloudflare Turnstile Token Verifier for Edge Workers (`workers/media-api`)
 */

export interface WorkerTurnstileResult {
  ok: boolean;
  bypassed?: boolean;
  error?: string;
  hostname?: string;
  action?: string;
}

export const DEFAULT_TURNSTILE_ALLOWED_HOSTNAMES = ['komanavi.app', 'www.komanavi.app'] as const;

export function resolveTurnstileAllowedHostnames(raw?: string | null): string[] {
  const hosts = (raw ?? '').split(',').map((host) => host.trim().toLowerCase().replace(/\.$/, '')).filter(Boolean);
  return hosts.length ? [...new Set(hosts)] : [...DEFAULT_TURNSTILE_ALLOWED_HOSTNAMES];
}

export async function verifyTurnstileToken(params: {
  token?: string | null;
  secretKey?: string | null;
  remoteIp?: string;
  expectedAction?: string;
  allowedHostnames?: readonly string[];
  allowBypass?: boolean;
  fetcher?: typeof fetch;
}): Promise<WorkerTurnstileResult> {
  const secret = (params.secretKey ?? '').trim();
  if (!secret) {
    return params.allowBypass === true ? { ok: true, bypassed: true } : { ok: false, error: 'TURNSTILE_SECRET_MISSING' };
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
      return { ok: false, error: 'TURNSTILE_HTTP_ERROR' };
    }

    const data = (await resp.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
      'error-codes'?: string[];
    };

    if (!data.success) {
      return { ok: false, error: 'TURNSTILE_VERIFICATION_FAILED' };
    }

    if (params.expectedAction !== undefined && (!params.expectedAction.trim() || !data.action || data.action !== params.expectedAction.trim())) {
      return { ok: false, error: 'TURNSTILE_ACTION_MISMATCH' };
    }

    if (params.allowedHostnames !== undefined) {
      const normalize = (host: string) => host.trim().toLowerCase().replace(/\.$/, '');
      if (!data.hostname || !params.allowedHostnames.map(normalize).includes(normalize(data.hostname))) {
        return { ok: false, error: 'TURNSTILE_HOSTNAME_MISMATCH' };
      }
    }
    return {
      ok: true,
      hostname: data.hostname,
      action: data.action,
    };
  } catch {
    return {
      ok: false,
      error: 'TURNSTILE_NETWORK_ERROR',
    };
  }
}
