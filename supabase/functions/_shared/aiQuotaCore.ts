export type AiQuotaRejectionCode =
  | 'MONTHLY_CAP_REACHED'
  | 'DAILY_BURST_CAP_REACHED'
  | 'GUEST_DAILY_LIMIT_REACHED'
  | 'MEMBER_DAILY_LIMIT_REACHED'
  | 'IP_RATE_LIMIT_REACHED'
  | 'INVALID_ACTOR_KEY';

export interface AiQuotaCaps {
  monthlyMax: number;
  dailyBurstMax: number;
  memberDailyLimit: number;
  guestDailyLimit: number;
  guestIpDailyLimit: number;
}

export const DEFAULT_AI_QUOTA_CAPS: AiQuotaCaps = {
  monthlyMax: 10000,
  dailyBurstMax: 1200,
  memberDailyLimit: 10,
  guestDailyLimit: 5,
  guestIpDailyLimit: 100,
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw ?? '');
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : fallback;
}

export function resolveAiQuotaCaps(
  getEnv: (key: string) => string | undefined
): AiQuotaCaps {
  return {
    monthlyMax: parsePositiveInt(getEnv('AI_MONTHLY_MAX_CALLS'), DEFAULT_AI_QUOTA_CAPS.monthlyMax),
    dailyBurstMax: parsePositiveInt(getEnv('AI_DAILY_MAX_CALLS'), DEFAULT_AI_QUOTA_CAPS.dailyBurstMax),
    memberDailyLimit: parsePositiveInt(getEnv('AI_MEMBER_DAILY_LIMIT'), DEFAULT_AI_QUOTA_CAPS.memberDailyLimit),
    guestDailyLimit: parsePositiveInt(getEnv('AI_GUEST_DAILY_LIMIT'), DEFAULT_AI_QUOTA_CAPS.guestDailyLimit),
    guestIpDailyLimit: parsePositiveInt(getEnv('AI_GUEST_IP_DAILY_LIMIT'), DEFAULT_AI_QUOTA_CAPS.guestIpDailyLimit),
  };
}

export function isValidGuestDeviceId(raw: string | null | undefined): boolean {
  const trimmed = (raw ?? '').trim();
  return trimmed.length >= 12 && trimmed.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(trimmed);
}

export async function hmacGuestIpHash(ip: string, secret: string): Promise<string | null> {
  if (!secret.trim()) return null;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`komanavi-ai-guest-ip:${ip}`));
    return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export interface ReserveAiQuotaRpcResult {
  allowed?: boolean;
  code?: string;
  actor_type?: 'member' | 'guest';
  feature?: string;
  used?: number;
  limit?: number;
  remaining?: number;
  daily_used?: number;
  daily_limit?: number;
  monthly_used?: number;
  monthly_limit?: number;
  ip_used?: number | null;
  ip_limit?: number | null;
}

export function mapAiQuotaRejection(
  res: ReserveAiQuotaRpcResult,
  caps: AiQuotaCaps
): {
  httpStatus: number;
  payload: Record<string, unknown>;
} {
  const code = (res.code || 'DAILY_BURST_CAP_REACHED') as AiQuotaRejectionCode;
  const remaining = typeof res.remaining === 'number' ? res.remaining : 0;

  switch (code) {
    case 'MONTHLY_CAP_REACHED':
      return {
        httpStatus: 429,
        payload: {
          ok: false,
          code,
          errorCode: code,
          limit: res.monthly_limit ?? caps.monthlyMax,
          remaining: 0,
          error: '今月のサービス全体のAI生成上限に達しました。自分の無料Geminiキーを設定すると回数制限なしで利用できます。',
        },
      };
    case 'DAILY_BURST_CAP_REACHED':
      return {
        httpStatus: 429,
        payload: {
          ok: false,
          code,
          errorCode: code,
          limit: res.daily_limit ?? caps.dailyBurstMax,
          remaining: 0,
          error: '本日のサービス全体のAI利用上限に達しました。明日再試行するか、自分の無料Geminiキーを設定してください。',
        },
      };
    case 'IP_RATE_LIMIT_REACHED':
      return {
        httpStatus: 429,
        payload: {
          ok: false,
          code,
          errorCode: code,
          limit: res.ip_limit ?? caps.guestIpDailyLimit,
          remaining: 0,
          error: '同一ネットワークからの本日のゲストAI利用上限に達しました。大学メール（.ac.jp）で登録すると引き続き利用できます。',
        },
      };
    case 'GUEST_DAILY_LIMIT_REACHED':
      return {
        httpStatus: 429,
        payload: {
          ok: false,
          code,
          errorCode: code,
          limit: res.limit ?? caps.guestDailyLimit,
          remaining,
          error: `本日のゲストAI上限（1日${res.limit ?? caps.guestDailyLimit}回）に達しました。30秒の大学メール（.ac.jp）認証で1日${caps.memberDailyLimit}回まで利用できます。`,
        },
      };
    case 'MEMBER_DAILY_LIMIT_REACHED':
      return {
        httpStatus: 429,
        payload: {
          ok: false,
          code,
          errorCode: code,
          limit: res.limit ?? caps.memberDailyLimit,
          remaining,
          error: `本日の無料AI上限（1日${res.limit ?? caps.memberDailyLimit}回）に達しました。自分の無料Geminiキーを設定すると回数制限なしで利用できます。`,
        },
      };
    default:
      return {
        httpStatus: 400,
        payload: {
          ok: false,
          code,
          errorCode: code,
          error: 'AI利用枠の確認に失敗しました。',
        },
      };
  }
}

export interface InMemoryReserveQuotaState {
  monthlyCount: number;
  dailyCount: number;
  actorCounts: Map<string, number>;
  ipCounts: Map<string, number>;
}

/**
 * Pure reference evaluator matching `public.reserve_ai_quota` SQL semantics
 * for unit verification without requiring a live Postgres process.
 */
export function evaluateReserveAiQuotaInMemory(
  state: InMemoryReserveQuotaState,
  params: {
    actorType: 'member' | 'guest';
    actorKey: string;
    ipHash?: string | null;
    feature?: string;
    caps?: AiQuotaCaps;
    bypassPersonal?: boolean;
  }
): ReserveAiQuotaRpcResult {
  const caps = params.caps ?? DEFAULT_AI_QUOTA_CAPS;
  const actorLimit = params.actorType === 'member' ? caps.memberDailyLimit : caps.guestDailyLimit;
  const actorUsed = state.actorCounts.get(params.actorKey) ?? 0;
  const ipKey = params.actorType === 'guest' && params.ipHash ? `ip:${params.ipHash}` : null;
  const ipUsed = ipKey ? state.ipCounts.get(ipKey) ?? 0 : 0;

  if (state.monthlyCount >= caps.monthlyMax) {
    return {
      allowed: false,
      code: 'MONTHLY_CAP_REACHED',
      actor_type: params.actorType,
      monthly_used: state.monthlyCount,
      monthly_limit: caps.monthlyMax,
      used: actorUsed,
      limit: actorLimit,
      remaining: Math.max(0, actorLimit - actorUsed),
    };
  }

  if (state.dailyCount >= caps.dailyBurstMax) {
    return {
      allowed: false,
      code: 'DAILY_BURST_CAP_REACHED',
      actor_type: params.actorType,
      daily_used: state.dailyCount,
      daily_limit: caps.dailyBurstMax,
      used: actorUsed,
      limit: actorLimit,
      remaining: Math.max(0, actorLimit - actorUsed),
    };
  }

  if (ipKey && ipUsed >= caps.guestIpDailyLimit) {
    return {
      allowed: false,
      code: 'IP_RATE_LIMIT_REACHED',
      actor_type: params.actorType,
      ip_used: ipUsed,
      ip_limit: caps.guestIpDailyLimit,
      used: actorUsed,
      limit: actorLimit,
      remaining: Math.max(0, actorLimit - actorUsed),
    };
  }

  if (!params.bypassPersonal && actorUsed >= actorLimit) {
    return {
      allowed: false,
      code: params.actorType === 'guest' ? 'GUEST_DAILY_LIMIT_REACHED' : 'MEMBER_DAILY_LIMIT_REACHED',
      actor_type: params.actorType,
      used: actorUsed,
      limit: actorLimit,
      remaining: 0,
    };
  }

  state.monthlyCount += 1;
  state.dailyCount += 1;
  state.actorCounts.set(params.actorKey, actorUsed + 1);
  if (ipKey) state.ipCounts.set(ipKey, ipUsed + 1);

  return {
    allowed: true,
    code: 'OK',
    actor_type: params.actorType,
    feature: params.feature ?? 'general',
    used: actorUsed + 1,
    limit: actorLimit,
    remaining: params.bypassPersonal ? actorLimit : Math.max(0, actorLimit - (actorUsed + 1)),
    daily_used: state.dailyCount,
    daily_limit: caps.dailyBurstMax,
    monthly_used: state.monthlyCount,
    monthly_limit: caps.monthlyMax,
    ip_used: ipKey ? ipUsed + 1 : null,
    ip_limit: ipKey ? caps.guestIpDailyLimit : null,
  };
}
