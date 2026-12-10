import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  AiQuotaCaps,
  ReserveAiQuotaRpcResult,
  isValidGuestDeviceId,
  mapAiQuotaRejection,
  resolveAiQuotaCaps,
} from './aiQuotaCore.ts';
import {
  extractBearerToken,
  getClientIp,
  isMasterUniversityEmail,
  jsonResponse,
  sha256Hex,
  timingSafeEqualStr,
  verifyInternalAdminAuth,
} from './security.ts';
import { resolveTurnstileAllowedHostnames, verifyTurnstileToken } from './turnstile.ts';
import { isNonAcJpDevBypassAllowed } from './devBypass.ts';

export type ResolvedAiCaller =
  | {
      ok: true;
      actorType: 'member';
      userId: string;
      email: string;
      actorKey: string;
      ipHash: string;
      clientIp: string;
      isInternalAdmin: boolean;
      isMaster: boolean;
      isPrivileged: boolean;
    }
  | {
      ok: true;
      actorType: 'guest';
      guestDeviceId: string;
      deviceHash: string;
      actorKey: string;
      ipHash: string;
      clientIp: string;
      turnstileToken: string;
      isInternalAdmin: false;
      isMaster: false;
      isPrivileged: false;
    }
  | {
      ok: false;
      response: Response;
    };

export function getEdgeQuotaCaps(): AiQuotaCaps {
  return resolveAiQuotaCaps((k) => Deno.env.get(k));
}

/**
 * Resolves either an authenticated member (strict JWT verification) or an explicit
 * guest caller (`x-guest-device-id`). Invalid/expired user JWTs still fail with 401
 * instead of silently downgrading to guest.
 */
export async function resolveAiCallerContext(
  req: Request,
  admin: SupabaseClient
): Promise<ResolvedAiCaller> {
  const clientIp = getClientIp(req);
  const ipHash = (await sha256Hex(`komanavi-ip:${clientIp}`)).slice(0, 32);

  const internalAuth = await verifyInternalAdminAuth(req);
  if (internalAuth.ok) {
    return {
      ok: true,
      actorType: 'member',
      userId: `internal:${internalAuth.via}`,
      email: '',
      actorKey: `user:internal:${internalAuth.via}`,
      ipHash,
      clientIp,
      isInternalAdmin: true,
      isMaster: false,
      isPrivileged: true,
    };
  }

  const bearer = extractBearerToken(req);
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();
  const hasUserJwt = Boolean(bearer && !(anonKey && (await timingSafeEqualStr(bearer, anonKey))));

  if (hasUserJwt) {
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
    const email = (data.user.email ?? '').trim().toLowerCase();
    const isMaster = isMasterUniversityEmail(email);
    return {
      ok: true,
      actorType: 'member',
      userId: data.user.id,
      email,
      actorKey: `user:${data.user.id}`,
      ipHash,
      clientIp,
      isInternalAdmin: false,
      isMaster,
      isPrivileged: isMaster,
    };
  }

  const guestDeviceId = (req.headers.get('x-guest-device-id') ?? '').trim();
  if (!isValidGuestDeviceId(guestDeviceId)) {
    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          code: 'GUEST_DEVICE_ID_REQUIRED',
          error: 'ゲスト識別IDが不足しています。画面を再読み込みして再度お試しください。',
        },
        401
      ),
    };
  }

  const deviceHash = (await sha256Hex(`komanavi-guest:${guestDeviceId}`)).slice(0, 48);
  const turnstileToken = (req.headers.get('x-turnstile-token') ?? '').trim();
  return {
    ok: true,
    actorType: 'guest',
    guestDeviceId,
    deviceHash,
    actorKey: `guest:${deviceHash}`,
    ipHash,
    clientIp,
    turnstileToken,
    isInternalAdmin: false,
    isMaster: false,
    isPrivileged: false,
  };
}

/**
 * Verifies Cloudflare Turnstile for guest live-AI invocations. Missing server
 * configuration fails closed except for explicit local development mode.
 */
export async function enforceGuestTurnstile(
  caller: Extract<ResolvedAiCaller, { ok: true }>
): Promise<Response | null> {
  if (caller.actorType !== 'guest') return null;

  const secretKey = (Deno.env.get('TURNSTILE_SECRET_KEY') ?? '').trim();
  const result = await verifyTurnstileToken({
    token: caller.turnstileToken,
    secretKey,
    remoteIp: caller.clientIp === 'unknown' ? undefined : caller.clientIp,
    expectedAction: 'guest_ai',
    allowedHostnames: resolveTurnstileAllowedHostnames(Deno.env.get('TURNSTILE_ALLOWED_HOSTNAMES')),
    allowBypass: isNonAcJpDevBypassAllowed(
      Deno.env.get('ALLOW_NON_AC_JP') === 'true',
      Deno.env.get('SUPABASE_URL')
    ),
  });

  if (!result.ok) {
    return jsonResponse(
      {
        ok: false,
        code: 'TURNSTILE_VERIFICATION_FAILED',
        errorCode: result.error ?? 'TURNSTILE_VERIFICATION_FAILED',
        error: 'セキュリティ確認（Turnstile）を完了してから再度お試しください。',
      },
      result.error === 'TURNSTILE_SECRET_MISSING' ? 503 : 403
    );
  }
  return null;
}

export async function reserveAiQuotaOrReject(
  admin: SupabaseClient,
  caller: Extract<ResolvedAiCaller, { ok: true }>,
  feature: string,
  caps: AiQuotaCaps = getEdgeQuotaCaps()
): Promise<
  | { ok: true; quota: ReserveAiQuotaRpcResult }
  | { ok: false; response: Response }
> {
  const actorDailyLimit = caller.actorType === 'member' ? caps.memberDailyLimit : caps.guestDailyLimit;
  const { data, error } = await admin.rpc('reserve_ai_quota', {
    p_actor_type: caller.actorType,
    p_actor_key: caller.actorKey,
    p_ip_hash: caller.actorType === 'guest' ? caller.ipHash : null,
    p_feature: feature,
    p_monthly_max: caps.monthlyMax,
    p_daily_burst_max: caps.dailyBurstMax,
    p_actor_daily_limit: actorDailyLimit,
    p_guest_ip_daily_limit: caps.guestIpDailyLimit,
    p_bypass_personal: caller.isPrivileged,
  });

  if (error || !data || typeof (data as ReserveAiQuotaRpcResult).allowed !== 'boolean') {
    console.error('[reserve_ai_quota error]', feature, error?.code ?? 'INVALID_RESPONSE');
    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          code: 'QUOTA_UNAVAILABLE',
          error: 'AIの利用状況を確認できませんでした。少し待ってから再度お試しください。',
        },
        503
      ),
    };
  }

  const quota = data as ReserveAiQuotaRpcResult;
  if (!quota.allowed) {
    const rejected = mapAiQuotaRejection(quota, caps);
    return {
      ok: false,
      response: jsonResponse(rejected.payload, rejected.httpStatus),
    };
  }

  return { ok: true, quota };
}
