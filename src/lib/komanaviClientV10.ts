// =============================================================================
// KomaNavi v10.0 — Production App SDK (Drop-in for Antigravity React/Capacitor)
//   1. searchCoursesV10(): 0.03s Rakutan/Online/No-Exam/Timetable search via v9 RPC
//   2. getCourseAiTipsV10(): On-demand Gemini 4 Neon AI tips (Storage 100% raw text)
//   3. generateExamPlanV10(): D-3 Exam Survival Planner
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildCourseAiTipsInvokeHeaders,
  classifyQualityTier,
  extractEdgeFunctionError,
  type BillingSource,
  type QualityTier,
} from "@/lib/aiModelPolicy";
import { normalizeUniversityCatalogId } from "@/data/universities";
import { buildGuestAiHeaders } from "./guestSession";

export interface V10StructuredTags {
  exam_ratio?: number | null;
  report_ratio?: number | null;
  participation_ratio?: number | null;
  has_final_exam?: boolean;
  delivery_mode?: "対面" | "オンライン" | "ハイブリッド";
  attendance_required?: boolean;
  open_book_exam?: boolean;
  textbook_required?: boolean;
  rakutan_score?: number;
  language?: string;
}

export interface V10CourseSearchResult {
  id: string;
  course_code: string;
  title: string;
  faculty_name: string | null;
  campus_name: string | null;
  professor_name: string | null;
  semester: string;
  day: number | null;
  period: number | null;
  room: string | null;
  credits: number;
  category: string | null;
  eval_breakdown: string | null;
  syllabus_url: string | null;
  structured_tags: V10StructuredTags;
  rakutan_score: number;
  has_ai_tips: boolean;
}

export interface V10SearchFilters {
  universityId: string;
  year?: string;
  keyword?: string;
  semester?: string;
  day?: number;
  period?: number;
  campus?: string;
  category?: string;
  noFinalExam?: boolean;
  onlineOnly?: boolean;
  minRakutan?: number;
  sortBy?: "rakutan" | "rating" | "title";
  limit?: number;
  offset?: number;
}

export async function searchCoursesV10(
  supabase: SupabaseClient,
  filters: V10SearchFilters
): Promise<V10CourseSearchResult[]> {
  const { data, error } = await supabase.rpc("search_courses_v9", {
    p_university_id: normalizeUniversityCatalogId(filters.universityId),
    p_year: filters.year ?? "2026",
    p_keyword: filters.keyword ?? null,
    p_semester: filters.semester ?? null,
    p_day: filters.day ?? null,
    p_period: filters.period ?? null,
    p_campus: filters.campus ?? null,
    p_category: filters.category ?? null,
    p_no_final_exam: filters.noFinalExam ?? false,
    p_online_only: filters.onlineOnly ?? false,
    p_min_rakutan: filters.minRakutan ?? 0,
    p_sort_by: filters.sortBy ?? "rakutan",
    p_limit: filters.limit ?? 50,
    p_offset: filters.offset ?? 0,
  });
  if (error) throw error;
  return (data ?? []) as V10CourseSearchResult[];
}

export interface CourseAiTipsV10Result {
  ok: boolean;
  source?: string;
  modelUsed?: string;
  qualityTier?: QualityTier;
  cached?: boolean;
  upgraded?: boolean;
  billingSource?: BillingSource;
  alreadyUpgraded?: boolean;
  summaryJp?: string;
  tags?: string[];
  aiStudyTips?: string[];
  sampleReview?: string;
  copyrightSafeNotice?: string;
  lastAiSyncedAt?: string;
  errorCode?: string;
  error?: string;
}

export async function getCourseAiTipsV10(
  supabase: SupabaseClient,
  courseId: string,
  options: boolean | { forceRefresh?: boolean; upgrade?: boolean; byokGeminiKey?: string } = false
): Promise<CourseAiTipsV10Result> {
  const opts =
    typeof options === "boolean"
      ? { forceRefresh: options, upgrade: false, byokGeminiKey: undefined }
      : options;
  const guestHeaders = await buildGuestAiHeaders({
    client: supabase,
    requireTurnstile: Boolean(opts.forceRefresh || opts.upgrade),
  });
  const headers = { ...guestHeaders, ...buildCourseAiTipsInvokeHeaders(opts.byokGeminiKey) };
  const { data, error } = await supabase.functions.invoke("course-ai-tips", {
    body: {
      courseId,
      forceRefresh: Boolean(opts.forceRefresh),
      upgrade: Boolean(opts.upgrade),
    },
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  if (error) {
    const parsed = await extractEdgeFunctionError(error, data);
    return { ok: false, errorCode: parsed.errorCode, error: parsed.error };
  }
  const payload = data as {
    ok?: boolean;
    source?: string;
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

  const tips = payload?.data?.ai_study_tips;
  if (!payload || !Array.isArray(tips) || tips.length === 0) {
    return {
      ok: false,
      errorCode: payload?.errorCode,
      error: payload?.error ?? "AI対策データの取得に失敗しました",
    };
  }

  const modelUsed = payload.modelUsed ?? payload.data?.model_name ?? "gemini-3.1-flash-lite";
  return {
    ok: true,
    source: payload.source ?? "cache",
    modelUsed,
    qualityTier: payload.qualityTier ?? classifyQualityTier(modelUsed),
    cached: payload.cached ?? payload.source === "cache",
    upgraded: Boolean(payload.upgraded),
    billingSource: payload.billingSource ?? (payload.source === "cache" ? "cache" : "server"),
    alreadyUpgraded: payload.alreadyUpgraded,
    summaryJp: payload.data?.summary_jp,
    tags: Array.isArray(payload.data?.tags) ? payload.data.tags : undefined,
    aiStudyTips: tips,
    sampleReview: payload.data?.sample_review ?? undefined,
    copyrightSafeNotice: payload.data?.copyright_safe_notice,
    lastAiSyncedAt: payload.data?.last_ai_synced_at,
  };
}

export async function generateExamPlanV10(
  supabase: SupabaseClient,
  courseIds: string[],
  daysLeft = 3,
  byokGeminiKey?: string
) {
  const guestHeaders = await buildGuestAiHeaders({ client: supabase, requireTurnstile: true });
  const headers = { ...guestHeaders, ...buildCourseAiTipsInvokeHeaders(byokGeminiKey) };
  const { data, error } = await supabase.functions.invoke("course-ai-tips", {
    body: { mode: "exam_planner", courseIds, daysLeft },
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  });
  if (error) throw error;
  return data;
}
