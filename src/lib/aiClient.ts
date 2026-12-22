import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { extractCoursesArrayFromJsonText } from './timetableMatcherCore';
import {
  classifyQualityTier,
  evaluateCacheWriteGuard,
  extractEdgeFunctionError,
  type BillingSource,
  type QualityTier,
} from '@/lib/aiModelPolicy';
import { buildGuestAiHeaders } from './guestSession';
import { callUserByokAi } from './aiClientByok';
export { callUserByokAi } from './aiClientByok';
import type { ByokAiProvider } from '@/types/komanavi';
import {
  COURSE_TIPS_CACHE_KEY,
  buildStructuredFallbackEightTips,
} from './aiClientConstants';
import type {
  LiveCourseAiTipsResponse,
  PersistedCourseAiTipEntry,
} from './aiClientConstants';

export { GEMINI_FREE_KEY_URL } from './aiClientConstants';
export type {
  ByokAiCapabilityItem,
  ByokMediaAttachment,
  LiveCourseAiTipsResponse,
  PersistedCourseAiTipEntry,
  ByokExclusiveToolId,
  ByokExclusiveToolDef,
  ExamPlannerCourseInput,
} from './aiClientConstants';

export function detectByokProviderFromKey(key: string): ByokAiProvider | null {
  const k = key.trim();
  if (!k) return null;
  if (k.startsWith('sk-')) return 'openai';
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return 'gemini';
  return null;
}

export function readCachedByokApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.localStorage.getItem('komanavi_byok_api_key')?.trim() ||
      window.localStorage.getItem('komanavi_byok_gemini_key')?.trim() ||
      ''
    );
  } catch {
    return '';
  }
}

export function readCachedByokProvider(): ByokAiProvider | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('komanavi_byok_provider')?.trim();
    return raw === 'gemini' || raw === 'openai' ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Hybrid AI Generation Routing:
 * 1) If user has registered their own Gemini or ChatGPT API key -> generate & publish via USER key.
 * 2) Otherwise -> generate & publish via App Default Gemini API / Supabase `crawl-syllabus-tips`.
 */
export async function generateWithPreferredAi(params: {
  userProvider?: ByokAiProvider;
  userApiKey?: string;
  userKey?: string;
  forceAppBuiltIn?: boolean;
  systemPrompt: string;
  userPrompt: string;
  fastTier?: boolean;
  maxOutputTokens?: number;
}): Promise<{
  ok: boolean;
  text?: string;
  source: 'user-byok' | 'app-gemini' | 'local-fallback';
  attributionLabel: string;
  error?: string;
}> {
  const userKey = params.forceAppBuiltIn ? '' : (params.userApiKey ?? params.userKey ?? '').trim();
  let byokError: string | undefined;

  // 1) User BYOK API key first
  if (userKey) {
    const provider = params.userProvider ?? detectByokProviderFromKey(userKey) ?? 'gemini';
    const res = await callUserByokAi({
      provider,
      apiKey: userKey,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      fastTier: params.fastTier,
      maxOutputTokens: params.maxOutputTokens,
    });
    if (res.ok && res.text) {
      return {
        ok: true,
        text: res.text,
        source: 'user-byok',
        attributionLabel: `${provider === 'openai' ? 'ユーザー登録ChatGPT' : 'ユーザー登録Gemini'} API`,
      };
    }
    // Never silently fall back to server billing when user explicitly provided a BYOK key
    return {
      ok: false,
      source: 'local-fallback',
      attributionLabel: 'APIキーエラー',
      error: res.error ?? 'ご自身のAPIキーでのAI呼び出しに失敗しました（運営サーバー枠への切替は行われません）',
    };
  }

  // Supabase Edge Function (`course-ai-tips` mode: tutor_prompt) for authenticated members AND guests
  if (isSupabaseConfigured && supabase) {
    try {
      const guestHeaders = await buildGuestAiHeaders({ client: supabase, requireTurnstile: true });
      const invokePromise = supabase.functions.invoke('course-ai-tips', {
        body: {
          mode: 'tutor_prompt',
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          fastTier: Boolean(params.fastTier),
          maxOutputTokens: params.maxOutputTokens,
        },
        ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
      });
      const timeoutMs = params.fastTier ? 4_500 : 25_000;
      const edgeRes =
        typeof setTimeout === 'function'
          ? await (() => {
              let timer: ReturnType<typeof setTimeout> | undefined;
              return Promise.race([
                invokePromise,
                new Promise<{ data: null; error: Error }>((resolve) => {
                  timer = setTimeout(
                    () => resolve({ data: null, error: new Error(params.fastTier ? 'FAST_EDGE_TIMEOUT' : 'EDGE_TIMEOUT') }),
                    timeoutMs
                  );
                }),
              ]).finally(() => {
                if (timer !== undefined && typeof clearTimeout === 'function') clearTimeout(timer);
              });
            })()
          : await invokePromise;
      const { data, error } = edgeRes;
      const payload = data as { ok?: boolean; text?: string; error?: string } | null;
      if (!error && payload?.ok && payload.text) {
        return {
          ok: true,
          text: payload.text,
          source: 'app-gemini',
          attributionLabel: byokError ? 'Gemini API（自動切替）' : 'Gemini API',
        };
      }
      if (payload?.error) {
        byokError = payload.error;
      }
    } catch {
      // continue to local fallback
    }
  }

  return {
    ok: false,
    source: 'local-fallback',
    attributionLabel: '講義データ要約',
    error: byokError,
  };
}

/**
 * Dedicated server tutor invocation ONLY for verified master email accounts when
 * no personal BYOK API key is registered. Never used for regular users.
 */
export async function callMasterTutorServerFallback(params: {
  systemPrompt: string;
  userPrompt: string;
  fastTier?: boolean;
  maxOutputTokens?: number;
}): Promise<{ ok: boolean; text?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false };
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (process.env.NEXT_PUBLIC_DISABLE_ADMIN === 'true' || !sess.session?.access_token || sess.session.user?.app_metadata?.role !== 'admin') {
      return { ok: false };
    }
    const { data, error } = await supabase.functions.invoke('course-ai-tips', {
      body: {
        mode: 'tutor_prompt',
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        fastTier: Boolean(params.fastTier),
        maxOutputTokens: params.maxOutputTokens,
      },
    });
    const payload = data as { ok?: boolean; text?: string } | null;
    if (!error && payload?.ok && payload.text) {
      return { ok: true, text: payload.text };
    }
  } catch {
    // caller falls back locally
  }
  return { ok: false };
}

export function splitAiTipHeading(tip: string): { heading: string | null; body: string } {
  const m = tip.match(/^([①-⑧1-8][.)]?\s*【[^】]+】)\s*([\s\S]*)$/);
  if (m) return { heading: m[1].trim(), body: m[2].trim() };
  const m2 = tip.match(/^([①-⑧1-8][.)]?\s*\[[^\]]+\])\s*([\s\S]*)$/);
  if (m2) return { heading: m2[1].trim(), body: m2[2].trim() };
  return { heading: null, body: tip };
}

export function buildCourseAiCacheKey(universityName: string, courseCode: string): string {
  return `${universityName.trim()}::${courseCode.trim()}`;
}

export function loadSavedCourseAiTipsCache(): Record<string, PersistedCourseAiTipEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COURSE_TIPS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PersistedCourseAiTipEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCourseAiTipToLocalCache(
  universityName: string,
  courseCode: string,
  entry: PersistedCourseAiTipEntry
): void {
  if (typeof window === 'undefined' || !courseCode.trim()) return;
  try {
    const map = loadSavedCourseAiTipsCache();
    const cacheKey = buildCourseAiCacheKey(universityName, courseCode);
    const existing = map[cacheKey];
    const resolvedQualityTier = entry.qualityTier ?? classifyQualityTier(entry.modelName);
    const guard = evaluateCacheWriteGuard({
      existingStatus: existing ? 'ready' : null,
      existingModelName: existing?.modelName ?? (existing?.qualityTier === 'high' ? 'gemini-4-hydrogen' : undefined),
      newModelName: entry.modelName ?? (resolvedQualityTier === 'high' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite'),
    });
    if (!guard.allowWrite) return;
    map[cacheKey] = {
      ...entry,
      qualityTier: resolvedQualityTier,
    };
    window.localStorage.setItem(COURSE_TIPS_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchLiveCourseAiTips(
  courseId?: string,
  forceRefreshOrOptions:
    | boolean
    | { forceRefresh?: boolean; upgrade?: boolean; byokGeminiKey?: string } = false,
  userKey?: string,
  courseLookup?: {
    universityId?: string;
    courseCode?: string;
    courseMeta?: {
      universityName: string;
      courseTitle: string;
      professor: string;
      evalBreakdown: string;
      examInfo?: string;
      attendancePolicy?: string;
    };
  }
): Promise<LiveCourseAiTipsResponse> {
  if (!isSupabaseConfigured || !supabase || (!courseId && !courseLookup?.courseCode && !courseLookup?.courseMeta)) {
    return { ok: false, error: 'Supabase設定または講義識別情報が不足しています' };
  }

  const opts =
    typeof forceRefreshOrOptions === 'boolean'
      ? { forceRefresh: forceRefreshOrOptions, upgrade: false }
      : forceRefreshOrOptions;
  // Shared course AI summaries/tips strictly use the Application Built-in API (never personal BYOK keys).
  void userKey;

  let needGuestTurnstile = Boolean(opts.forceRefresh);
  for (let attempt = 0; attempt < 3; attempt++) {
    const guestHeaders = await buildGuestAiHeaders({
      client: supabase,
      requireTurnstile: needGuestTurnstile,
    });
    const { data, error } = await supabase.functions.invoke('course-ai-tips', {
      body: {
        courseId,
        universityId: courseLookup?.universityId,
        courseCode: courseLookup?.courseCode,
        courseMeta: courseLookup?.courseMeta,
        forceRefresh: Boolean(opts.forceRefresh) && attempt === 0,
        upgrade: false,
      },
      ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
    });

    if (error) {
      const parsedErr = await extractEdgeFunctionError(error, data);
      if (
        !needGuestTurnstile &&
        attempt === 0 &&
        (parsedErr.errorCode === 'TURNSTILE_TOKEN_MISSING' ||
          parsedErr.errorCode === 'TURNSTILE_VERIFICATION_FAILED')
      ) {
        needGuestTurnstile = true;
        continue;
      }
      return { ok: false, ...parsedErr };
    }

    const payload = data as {
      source?: LiveCourseAiTipsResponse['source'];
      modelUsed?: string;
      qualityTier?: QualityTier;
      cached?: boolean;
      upgraded?: boolean;
      billingSource?: BillingSource;
      alreadyUpgraded?: boolean;
      errorCode?: string;
      error?: string;
      data?: {
        summary_jp?: string;
        tags?: string[];
        ai_study_tips?: string[];
        sample_review?: string | null;
        model_name?: string;
        copyright_safe_notice?: string;
        last_ai_synced_at?: string;
      };
    } | null;

    if (payload?.errorCode || payload?.error) {
      return {
        ok: false,
        ...(await extractEdgeFunctionError(null, payload)),
      };
    }

    if (payload?.source === 'pending') {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }

    const tips = payload?.data?.ai_study_tips;
    if (Array.isArray(tips) && tips.length > 0) {
      const resolvedModel = payload?.modelUsed ?? payload?.data?.model_name ?? 'gemini-3.1-flash-lite';
      const qualityTier = payload?.qualityTier ?? classifyQualityTier(resolvedModel);
      return {
        ok: true,
        source: payload?.source ?? 'cache',
        modelUsed: resolvedModel,
        qualityTier,
        cached: payload?.cached ?? payload?.source === 'cache',
        upgraded: Boolean(payload?.upgraded),
        billingSource: payload?.billingSource ?? (payload?.source === 'cache' ? 'cache' : 'server'),
        alreadyUpgraded: payload?.alreadyUpgraded,
        summaryJp: payload?.data?.summary_jp,
        tags: Array.isArray(payload?.data?.tags) ? payload.data.tags : undefined,
        aiStudyTips: tips,
        sampleReview: payload?.data?.sample_review ?? undefined,
        copyrightSafeNotice: payload?.data?.copyright_safe_notice,
        lastAiSyncedAt: payload?.data?.last_ai_synced_at,
      };
    }

    return { ok: false, error: payload?.error ?? 'AI対策データが空で返却されました' };
  }

  return { ok: false, source: 'pending', error: '別リクエストがAI対策を生成中です。数秒後に再度お試しください。' };
}

export async function generateAndPublishCourseTips(params: {
  courseId?: string;
  universityId?: string;
  courseCode?: string;
  forceRefresh?: boolean;
  upgrade?: boolean;
  universityName: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  examInfo?: string;
  attendancePolicy?: string;
  tags?: string[];
  summaryJp?: string;
  userProvider?: ByokAiProvider;
  userApiKey?: string;
}): Promise<{
  tips: string[];
  attribution: string;
  source: 'user-byok' | 'app-gemini' | 'local-fallback';
  summaryJp?: string;
  tags?: string[];
  sampleReview?: string;
  modelName?: string;
  qualityTier?: QualityTier;
  cached?: boolean;
  upgraded?: boolean;
  billingSource?: BillingSource;
  alreadyUpgraded?: boolean;
  cacheSource?: string;
  errorCode?: string;
  error?: string;
}> {
  const codeKey = params.courseCode ?? params.courseTitle;

  // 0) Local cache hit (skip on explicit refresh)
  if (!params.forceRefresh) {
    const cachedMap = loadSavedCourseAiTipsCache();
    const cached = cachedMap[buildCourseAiCacheKey(params.universityName, codeKey)];
    if (cached && Array.isArray(cached.aiStudyTips) && cached.aiStudyTips.length === 8) {
      return {
        tips: cached.aiStudyTips,
        attribution: cached.attribution,
        source: cached.source,
        summaryJp: cached.summaryJp,
        tags: cached.tags,
        sampleReview: cached.sampleReview,
        modelName: cached.modelName,
        qualityTier: cached.qualityTier ?? classifyQualityTier(cached.modelName),
        cached: true,
        upgraded: false,
        billingSource: 'cache',
        cacheSource: 'local-permanent-cache',
      };
    }
  }

  // 1) Official Supabase Edge Function (`course-ai-tips`) — supports both members (10/day) & guests (cache free / 5/day live)
  if (
    isSupabaseConfigured &&
    supabase &&
    (params.courseId || params.courseCode || params.courseTitle)
  ) {
    {
      const live = await fetchLiveCourseAiTips(
        params.courseId,
        {
          forceRefresh: Boolean(params.forceRefresh),
          upgrade: false,
        },
        undefined,
        {
          universityId: params.universityId,
          courseCode: params.courseCode,
          courseMeta: {
            universityName: params.universityName,
            courseTitle: params.courseTitle,
            professor: params.professor,
            evalBreakdown: params.evalBreakdown,
            examInfo: params.examInfo,
            attendancePolicy: params.attendancePolicy,
          },
        }
      );

      if (live.ok && live.aiStudyTips && live.aiStudyTips.length >= 8) {
        const cacheLabel = live.cached ? 'キャッシュ取得' : 'AI生成';
        const attribution = `公式シラバスAI分析 · ${cacheLabel} (${live.aiStudyTips.length}項目)`;
        saveCourseAiTipToLocalCache(params.universityName, codeKey, {
          summaryJp: live.summaryJp ?? params.summaryJp ?? '',
          tags: live.tags ?? params.tags ?? [],
          aiStudyTips: live.aiStudyTips,
          sampleReview: live.sampleReview,
          attribution,
          source: 'app-gemini',
          modelName: live.modelUsed,
          qualityTier: live.qualityTier ?? classifyQualityTier(live.modelUsed),
          updatedAt: new Date().toISOString(),
        });
        return {
          tips: live.aiStudyTips,
          attribution,
          source: 'app-gemini',
          summaryJp: live.summaryJp,
          tags: live.tags,
          sampleReview: live.sampleReview,
          modelName: live.modelUsed,
          qualityTier: live.qualityTier ?? classifyQualityTier(live.modelUsed),
          cached: live.cached,
          upgraded: false,
          billingSource: live.billingSource ?? (live.cached ? 'cache' : 'server'),
          alreadyUpgraded: live.alreadyUpgraded,
          cacheSource: live.source,
        };
      }

      if (live.errorCode === 'DAILY_LIMIT_EXCEEDED') {
        return {
          tips: buildStructuredFallbackEightTips(params),
          attribution: live.error ?? 'AI呼び出しエラー',
          source: 'local-fallback',
          errorCode: live.errorCode,
          error: live.error,
        };
      }
    }
  }

  // Structured 8-item syllabus fallback (never drops below 8 items; does not overwrite permanent AI cache)
  return {
    tips: buildStructuredFallbackEightTips(params),
    attribution: '公開シラバス8項目構成サマリー',
    source: 'local-fallback',
  };
}

export { extractCoursesArrayFromJsonText };

/**
 * Generates an all-course exam countdown plan via user BYOK key,
 * Supabase Edge Function `course-ai-tips` (mode: 'exam_planner'), or local structured fallback.
 */
