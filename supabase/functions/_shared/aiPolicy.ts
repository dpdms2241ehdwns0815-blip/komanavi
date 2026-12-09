export type QualityTier = 'standard' | 'high';
export type InternalQualityTier = 'TIER_1' | 'TIER_2';
export type BillingSource = 'cache' | 'server' | 'byok';

export const SERVER_DEFAULT_FLASH_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

export const BYOK_UPGRADE_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

const TIER_2_EXACT_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
]);

export function classifyInternalTier(modelName?: string | null): InternalQualityTier {
  const normalized = (modelName ?? '').trim().toLowerCase();
  if (!normalized) return 'TIER_1';
  if (TIER_2_EXACT_MODELS.has(normalized) || normalized.startsWith('gemini-3.1-pro')) {
    return 'TIER_2';
  }
  return 'TIER_1';
}

export function toPublicQualityTier(modelName?: string | null): QualityTier {
  return classifyInternalTier(modelName) === 'TIER_2' ? 'high' : 'standard';
}

export interface CacheWriteDecisionInput {
  existingStatus?: string | null;
  existingModelName?: string | null;
  newModelName: string;
  isFallbackResult?: boolean;
}

export interface CacheWriteDecision {
  allowWrite: boolean;
  reason:
    | 'no_ready_cache'
    | 'tier_upgrade_or_refresh'
    | 'no_downgrade_tier2_protected'
    | 'skip_tier1_fallback_overwrite';
}

/**
 * Enforces the No-Downgrade write guard:
 * - Never overwrite a TIER_2 (high) ready cache with a TIER_1 (standard) result.
 * - When a BYOK call falls back to TIER_1 (e.g. gemini-3.5-flash-lite),
 *   do not overwrite an existing ready cache of TIER_1 or higher.
 */
export function evaluateCacheWriteGuard(input: CacheWriteDecisionInput): CacheWriteDecision {
  const hasReadyCache = input.existingStatus === 'ready';
  if (!hasReadyCache) {
    return { allowWrite: true, reason: 'no_ready_cache' };
  }

  const existingTier = classifyInternalTier(input.existingModelName);
  const newTier = classifyInternalTier(input.newModelName);

  if (existingTier === 'TIER_2' && newTier === 'TIER_1') {
    return { allowWrite: false, reason: 'no_downgrade_tier2_protected' };
  }

  if (input.isFallbackResult && newTier === 'TIER_1') {
    return { allowWrite: false, reason: 'skip_tier1_fallback_overwrite' };
  }

  return { allowWrite: true, reason: 'tier_upgrade_or_refresh' };
}

export interface CourseTipsResponseMeta {
  modelUsed: string;
  qualityTier: QualityTier;
  cached: boolean;
  upgraded: boolean;
  billingSource: BillingSource;
  alreadyUpgraded?: boolean;
}

export function buildCourseTipsResponseMeta(params: {
  modelUsed: string;
  cached: boolean;
  upgraded: boolean;
  billingSource: BillingSource;
  alreadyUpgraded?: boolean;
}): CourseTipsResponseMeta {
  return {
    modelUsed: params.modelUsed,
    qualityTier: toPublicQualityTier(params.modelUsed),
    cached: params.cached,
    upgraded: params.upgraded,
    billingSource: params.billingSource,
    ...(params.alreadyUpgraded !== undefined ? { alreadyUpgraded: params.alreadyUpgraded } : {}),
  };
}

export type ByokErrorCode =
  | 'BYOK_INVALID_KEY'
  | 'BYOK_QUOTA_EXCEEDED'
  | 'BYOK_UPSTREAM_ERROR';

export function classifyByokGeminiError(
  status: number,
  errorText = ''
): {
  errorCode: ByokErrorCode;
  httpStatus: number;
  messageJp: string;
} {
  if (status === 429) {
    return {
      errorCode: 'BYOK_QUOTA_EXCEEDED',
      httpStatus: 429,
      messageJp:
        '自分のGemini APIキーの無料枠・レート上限に達しました。時間をおいて再試行するか、設定画面でキー状態を確認してください。',
    };
  }
  const looksLikeBadKey =
    status === 401 ||
    status === 403 ||
    (status === 400 &&
      /api[_\s-]?key|API_KEY_INVALID|invalid.*key|permission_denied|unauthenticated/i.test(errorText));
  if (looksLikeBadKey || status === 400) {
    if (looksLikeBadKey) {
      return {
        errorCode: 'BYOK_INVALID_KEY',
        httpStatus: 401,
        messageJp:
          '設定されたGemini APIキーが無効または権限不足です。設定画面でキーを再確認・再入力してください。',
      };
    }
  }
  return {
    errorCode: 'BYOK_UPSTREAM_ERROR',
    httpStatus: status >= 400 && status < 600 ? status : 502,
    messageJp:
      'ご自身のGemini APIキーでのAI分析呼び出しが一時的に失敗しました（運営サーバー枠への切替は行われません）。',
  };
}

export function isGeminiApiKeyLike(rawKey: string): boolean {
  const trimmed = rawKey.trim();
  return trimmed.length >= 20 && /^(?:AIza[0-9A-Za-z_-]+|AQ\.[0-9A-Za-z_.-]+)$/.test(trimmed);
}
