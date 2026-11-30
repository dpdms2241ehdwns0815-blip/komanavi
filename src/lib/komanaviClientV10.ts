// =============================================================================
// KomaNavi v10.0 — Production App SDK (Drop-in for Antigravity React/Capacitor)
//   1. searchCoursesV10(): 0.03s Rakutan/Online/No-Exam/Timetable search via v9 RPC
//   2. getCourseAiTipsV10(): On-demand Gemini 4 Neon AI tips (Storage 100% raw text)
//   3. generateExamPlanV10(): D-3 Exam Survival Planner
// =============================================================================

import { SupabaseClient } from "@supabase/supabase-js";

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
    p_university_id: filters.universityId,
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

export async function getCourseAiTipsV10(supabase: SupabaseClient, courseId: string, forceRefresh = false) {
  const { data, error } = await supabase.functions.invoke("course-ai-tips", {
    body: { courseId, forceRefresh },
  });
  if (error) throw error;
  return data;
}

export async function generateExamPlanV10(supabase: SupabaseClient, courseIds: string[], daysLeft = 3) {
  const { data, error } = await supabase.functions.invoke("course-ai-tips", {
    body: { mode: "exam_planner", courseIds, daysLeft },
  });
  if (error) throw error;
  return data;
}
