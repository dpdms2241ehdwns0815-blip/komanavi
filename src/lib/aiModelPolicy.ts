export type QualityTier = 'standard' | 'high';
export type InternalQualityTier = 'TIER_1' | 'TIER_2';
export type BillingSource = 'cache' | 'server' | 'byok';

export const SERVER_FLASH_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

export const BYOK_GEMINI_UPGRADE_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

export const BYOK_DAILY_LIMIT_GUIDANCE_JP =
  '自分の無料Geminiキーを設定すると回数制限なし・高精度分析が利用できます';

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

export function classifyQualityTier(modelName?: string | null): QualityTier {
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

export function evaluateCacheWriteGuard(input: CacheWriteDecisionInput): CacheWriteDecision {
  if (input.existingStatus !== 'ready') {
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

export function isGeminiByokKeyLike(key?: string | null): boolean {
  const trimmed = (key ?? '').trim();
  return trimmed.length >= 20 && /^(?:AIza[0-9A-Za-z_-]+|AQ\.[0-9A-Za-z_.-]+)$/.test(trimmed);
}

export function readLocalByokGeminiKey(
  storage?: Pick<Storage, 'getItem'> | null
): string {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!targetStorage) return '';
  try {
    const primary = targetStorage.getItem('komanavi_byok_api_key')?.trim() ?? '';
    if (isGeminiByokKeyLike(primary)) return primary;
    const legacy = targetStorage.getItem('komanavi_byok_gemini_key')?.trim() ?? '';
    if (isGeminiByokKeyLike(legacy)) return legacy;
    return '';
  } catch {
    return '';
  }
}

export function buildCourseAiTipsInvokeHeaders(
  byokGeminiKey?: string | null
): Record<string, string> {
  const trimmed = (byokGeminiKey ?? '').trim();
  if (!isGeminiByokKeyLike(trimmed)) return {};
  return { 'x-byok-gemini-key': trimmed };
}

export async function extractEdgeFunctionError(
  error: unknown,
  data: unknown
): Promise<{ errorCode?: string; error: string }> {
  const dataObj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  if (dataObj && (typeof dataObj.error === 'string' || typeof dataObj.errorCode === 'string' || typeof dataObj.code === 'string')) {
    const rawCode =
      typeof dataObj.errorCode === 'string'
        ? dataObj.errorCode
        : typeof dataObj.code === 'string'
          ? dataObj.code
          : undefined;
    const rawMsg = typeof dataObj.error === 'string' ? dataObj.error : '';
    return formatAiErrorResult(rawCode, rawMsg);
  }

  if (error && typeof error === 'object') {
    const errObj = error as { message?: string; context?: unknown };
    const ctx = errObj.context as { json?: () => Promise<unknown>; clone?: () => { json: () => Promise<unknown> } } | undefined;
    try {
      const target = ctx && typeof ctx.clone === 'function' ? ctx.clone() : ctx;
      if (target && typeof target.json === 'function') {
        const parsed = (await target.json()) as Record<string, unknown> | null;
        if (parsed && typeof parsed === 'object') {
          const code =
            typeof parsed.errorCode === 'string'
              ? parsed.errorCode
              : typeof parsed.code === 'string'
                ? parsed.code
                : undefined;
          const msg = typeof parsed.error === 'string' ? parsed.error : errObj.message ?? '';
          return formatAiErrorResult(code, msg);
        }
      }
    } catch {
      // ignore non-JSON context
    }
    if (typeof errObj.message === 'string' && errObj.message) {
      return { error: errObj.message };
    }
  }

  return { error: 'AI分析の呼び出しに失敗しました' };
}

export function formatAiErrorResult(
  rawCode?: string,
  rawMessage?: string
): { errorCode?: string; error: string } {
  if (rawCode === 'BYOK_INVALID_KEY') {
    return {
      errorCode: 'BYOK_INVALID_KEY',
      error:
        rawMessage ||
        '設定されたGemini APIキーが無効または権限不足です。設定画面でキーを再確認してください。',
    };
  }
  if (rawCode === 'BYOK_QUOTA_EXCEEDED') {
    return {
      errorCode: 'BYOK_QUOTA_EXCEEDED',
      error:
        rawMessage ||
        '自分のGemini APIキーの無料枠・レート上限に達しました。時間をおいて再試行するか設定画面を確認してください。',
    };
  }
  if (rawCode === 'DAILY_LIMIT_EXCEEDED') {
    return {
      errorCode: 'DAILY_LIMIT_EXCEEDED',
      error: `本日の無料AI上限に達しました。${BYOK_DAILY_LIMIT_GUIDANCE_JP}`,
    };
  }
  return {
    ...(rawCode ? { errorCode: rawCode } : {}),
    error: rawMessage || 'AI分析の呼び出しに失敗しました',
  };
}
