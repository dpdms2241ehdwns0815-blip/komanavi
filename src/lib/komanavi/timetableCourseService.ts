import { withRequestTimeout } from '@/lib/requestTimeout';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { getSupportedUniversity, getUniversityCatalogAliasIds, UNIVERSITIES } from '@/data/universities';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { coerceCourseTextField } from '@/lib/textNormalize';
import { TT_COLORS } from '@/data/constants';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { classifyQualityTier } from '@/lib/aiModelPolicy';
import { getCurrentSemester } from '@/config/appMode';
import { getCourseCoveredPeriods } from '@/lib/timetableSpan';
import type { CourseCategory, CourseUserReview, PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';
import { formatSupabaseAuthErrorJa } from '@/lib/komanavi/authProfileService';
import { getUniversityId, isMissingColumnPostgrestError } from '@/lib/komanavi/shared';

const VALID_TARGET_GRADES = new Set(['A+', 'S', 'A', 'B', 'C', 'D', 'F', 'P']);

function sanitizeRemoteCoursePayload(course: TimetableCourse) {
  const rawDay = Number(course.day);
  const rawPeriod = Number(course.period);
  const rawCredits = Number(course.credits);
  const rawColor = Math.trunc(Number(course.colorIdx) || 0);
  const normalizedColor = ((rawColor % TT_COLORS.length) + TT_COLORS.length) % TT_COLORS.length;
  const rawAbsences = Math.trunc(Number(course.absences) || 0);
  const rawTargetGrade = typeof course.grade === 'string' ? course.grade.trim() : '';
  const rawActualGrade = typeof course.actualGrade === 'string' ? course.actualGrade.trim() : '';
  const validCategories: CourseCategory[] = ['教養', '外国語', '専門必修', '専門選択', '自由'];
  const normalizedCategory: CourseCategory = validCategories.includes(course.category as CourseCategory)
    ? (course.category as CourseCategory)
    : '専門選択';

  return {
    day_of_week: Number.isInteger(rawDay) ? Math.max(0, Math.min(5, rawDay)) : 0,
    period: Number.isInteger(rawPeriod) ? Math.max(1, Math.min(14, rawPeriod)) : 1,
    custom_title: String(course.name ?? '').trim() || '講義',
    custom_room: String(course.room ?? '').trim() || '未定',
    custom_prof: String(course.prof ?? '').trim() || '担当教員',
    credits: Number.isFinite(rawCredits) && rawCredits > 0 ? Math.min(12, rawCredits) : 2,
    color_idx: normalizedColor,
    color_locked: Boolean(course.colorLocked),
    target_grade: VALID_TARGET_GRADES.has(rawTargetGrade) ? rawTargetGrade : 'A+',
    actual_grade: rawActualGrade && VALID_TARGET_GRADES.has(rawActualGrade) ? rawActualGrade : null,
    category: normalizedCategory,
    pass_fail: Boolean(course.passFail),
    absences: Math.max(0, Math.min(15, rawAbsences)),
  };
}

export async function addRemoteTimetableCourse(
  planId: string,
  course: Omit<TimetableCourse, 'id'>
): Promise<{ id: string; remoteSlotIds?: string[] } | null> {
  if (!isSupabaseConfigured || !supabase || !planId) return null;
  const coveredPeriods = getCourseCoveredPeriods(course).filter((p) => p >= 1 && p <= 14);
  const periodsToSync = coveredPeriods.length > 0 ? coveredPeriods : [Math.max(1, Math.min(14, Math.trunc(course.period || 1)))];

  const slotIds: string[] = [];
  for (const period of periodsToSync) {
    const normalized = sanitizeRemoteCoursePayload({ ...course, period, id: 'temp' });
    const basePayload = {
      plan_id: planId,
      day_of_week: normalized.day_of_week,
      period: normalized.period,
      custom_title: normalized.custom_title,
      custom_room: normalized.custom_room,
      custom_prof: normalized.custom_prof,
      credits: normalized.credits,
      color_idx: normalized.color_idx,
      target_grade: normalized.target_grade,
      absences: normalized.absences,
    };
    const payload: Record<string, unknown> = {
      ...basePayload,
      category: normalized.category,
      pass_fail: normalized.pass_fail,
      color_locked: normalized.color_locked,
    };
    if (normalized.actual_grade) payload.actual_grade = normalized.actual_grade;
    if (course.status && course.status !== 'normal') payload.course_status = course.status;
    let { data, error } = await supabase
      .from('timetable_items')
      .upsert(payload, { onConflict: 'plan_id,day_of_week,period' })
      .select('id')
      .single();
    if (error) {
      const fallback = await supabase
        .from('timetable_items')
        .upsert(basePayload, { onConflict: 'plan_id,day_of_week,period' })
        .select('id')
        .single();
      data = fallback.data;
      error = fallback.error;
    }
    if (!error && data?.id) {
      slotIds.push(data.id);
    }
  }
  if (slotIds.length === 0) return null;
  return {
    id: slotIds[0],
    ...(slotIds.length > 1 ? { remoteSlotIds: slotIds } : {}),
  };
}

export async function updateRemoteTimetableCourse(
  itemIdOrIds: string | string[],
  patch: Partial<TimetableCourse>
): Promise<boolean> {
  const client = supabase;
  if (!isSupabaseConfigured || !client) return false;
  const targetIds = timetableItemIds(itemIdOrIds);
  if (targetIds.length === 0) return false;

  const dbPatch: Record<string, unknown> = {};
  if (patch.name !== undefined) dbPatch.custom_title = patch.name;
  if (patch.room !== undefined) dbPatch.custom_room = patch.room;
  if (patch.prof !== undefined) dbPatch.custom_prof = patch.prof;
  if (patch.credits !== undefined) dbPatch.credits = patch.credits;
  if (patch.colorIdx !== undefined) dbPatch.color_idx = patch.colorIdx;
  if (patch.colorLocked !== undefined) dbPatch.color_locked = Boolean(patch.colorLocked);
  if (patch.grade !== undefined) dbPatch.target_grade = patch.grade;
  if ('actualGrade' in patch) dbPatch.actual_grade = patch.actualGrade ?? null;
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.passFail !== undefined) dbPatch.pass_fail = Boolean(patch.passFail);
  if (patch.absences !== undefined) dbPatch.absences = patch.absences;
  if (patch.status !== undefined) dbPatch.course_status = patch.status;
  if (Object.keys(dbPatch).length === 0) return false;
  const update = (payload: Record<string, unknown>) => withRequestTimeout(10_000, (signal) =>
    client.from('timetable_items').update(payload).in('id', targetIds).select('id').abortSignal(signal)
  );
  try {
    const result = await update(dbPatch);
    if (!result.error) return confirmsTimetableItems(targetIds, result.data);
    if (!isMissingColumnPostgrestError(result.error)) return false;

    // Carry on with historical schemas only when omitted fields have their legacy defaults.
    const legacyDefaults: Record<string, unknown> = {
      actual_grade: null, course_status: 'normal', category: '専門選択', pass_fail: false, color_locked: false,
    };
    const legacyPatch = { ...dbPatch };
    for (const key of Object.keys(legacyDefaults)) {
      if (!(key in legacyPatch)) continue;
      if (legacyPatch[key] !== legacyDefaults[key]) return false;
      delete legacyPatch[key];
    }
    const columns = Object.keys(legacyPatch).length;
    if (columns === 0 || columns === Object.keys(dbPatch).length) return false;
    const retry = await update(legacyPatch);
    return !retry.error && confirmsTimetableItems(targetIds, retry.data);
  } catch {
    return false;
  }
}

function timetableItemIds(ids: string | string[]): string[] {
  return [...new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean))];
}

function confirmsTimetableItems(ids: string[], rows: { id: string }[] | null): boolean {
  const affected = new Set(rows?.map((row) => row.id));
  return ids.every((id) => affected.has(id));
}

export interface TimetableSlotFallback {
  planId: string;
  day: number;
  periods: number[];
}

export async function deleteRemoteTimetableCourseSlots(
  slot: TimetableSlotFallback
): Promise<boolean> {
  const client = supabase;
  if (!isSupabaseConfigured || !client || !slot.planId) return false;
  const periods = [...new Set(slot.periods.filter((p) => Number.isInteger(p) && p >= 1 && p <= 14))];
  if (periods.length === 0) return true;
  const day = Number.isInteger(slot.day) ? Math.max(0, Math.min(5, slot.day)) : -1;
  if (day < 0) return false;
  try {
    const { error } = await withRequestTimeout(10_000, (signal) =>
      client
        .from('timetable_items')
        .delete()
        .eq('plan_id', slot.planId)
        .eq('day_of_week', day)
        .in('period', periods)
        .abortSignal(signal)
    );
    return !error;
  } catch {
    return false;
  }
}

export async function deleteRemoteTimetableCourse(
  itemIdOrIds: string | string[],
  slotFallback?: TimetableSlotFallback
): Promise<boolean> {
  const client = supabase;
  if (!isSupabaseConfigured || !client) return false;
  const targetIds = timetableItemIds(itemIdOrIds);
  if (targetIds.length === 0) {
    return slotFallback ? deleteRemoteTimetableCourseSlots(slotFallback) : false;
  }
  try {
    const { data, error } = await withRequestTimeout(10_000, (signal) =>
      client.from('timetable_items').delete().in('id', targetIds).select('id').abortSignal(signal)
    );
    if (error) return false;
    if (confirmsTimetableItems(targetIds, data)) return true;
    // Some or all UUIDs may be stale after a slot swap or atomic plan replace; fall back to deleting by slot coords.
    if (slotFallback && slotFallback.planId && slotFallback.periods.length > 0) {
      return deleteRemoteTimetableCourseSlots(slotFallback);
    }
    return false;
  } catch {
    return false;
  }
}

export async function replaceRemoteTimetablePlanAtomic(params: {
  planId?: string;
  nextCourses: TimetableCourse[];
  userId?: string;
  uni?: UniversityName;
  planCode?: PlanCode;
  requireAtomic?: boolean;
}): Promise<{ ok: true; idBySlot: Map<string, string>; resolvedPlanId: string } | { ok: false; error: string }> {
  const { nextCourses, userId, uni, planCode } = params;
  const client = supabase;
  const errorMessage = 'サーバーに時間割を保存できませんでした。通信状況を確認して再試行してください。';
  if (!isSupabaseConfigured || !client) return { ok: false, error: errorMessage };

  let activePlanId = params.planId || '';
  if (!activePlanId && userId && uni && planCode) {
    activePlanId = (await ensureRemoteTimetablePlanId({ userId, uni, planCode })) ?? '';
  }
  if (!activePlanId) return { ok: false, error: errorMessage };

  const seenRemoteSlots = new Set<string>();
  const sanitizedCourses: ReturnType<typeof sanitizeRemoteCoursePayload>[] = [];
  for (const course of nextCourses) {
    const periods = getCourseCoveredPeriods(course).filter((p) => p >= 1 && p <= 14);
    for (const p of periods) {
      const slotKey = `${course.day}-${p}`;
      if (seenRemoteSlots.has(slotKey)) {
        if (params.requireAtomic) return { ok: false, error: errorMessage };
        continue;
      }
      seenRemoteSlots.add(slotKey);
      sanitizedCourses.push(sanitizeRemoteCoursePayload({ ...course, period: p }));
    }
  }

  const tryRpc = async (targetPlanId: string) => {
    return withRequestTimeout(15_000, (signal) =>
      client
        .rpc('replace_timetable_plan', {
          p_plan_id: targetPlanId,
          p_courses: sanitizedCourses,
        })
        .abortSignal(signal)
    );
  };

  try {
    let { data, error } = await tryRpc(activePlanId);
    if (error && userId && uni && planCode) {
      const refreshedId = await ensureRemoteTimetablePlanId({ userId, uni, planCode });
      if (refreshedId && refreshedId !== activePlanId) {
        activePlanId = refreshedId;
        const retry = await tryRpc(activePlanId);
        data = retry.data;
        error = retry.error;
      }
    }

    if (!error) {
      const rows = (data ?? []) as { id: string; day_of_week: number; period: number }[];
      const idBySlot = new Map(rows.map((row) => [`${row.day_of_week}-${row.period}`, row.id]));
      if (params.requireAtomic && [...seenRemoteSlots].some((slot) => !idBySlot.get(slot))) {
        return { ok: false, error: errorMessage };
      }
      return {
        ok: true,
        resolvedPlanId: activePlanId,
        idBySlot,
      };
    }

    if (params.requireAtomic) return { ok: false, error: errorMessage };

    // Fallback when RPC fails despite valid authenticated ownership (e.g., RPC not deployed or PostgREST quirk)
    const { error: delErr } = await client.from('timetable_items').delete().eq('plan_id', activePlanId);
    if (delErr) return { ok: false, error: errorMessage };
    if (sanitizedCourses.length === 0) {
      return { ok: true, resolvedPlanId: activePlanId, idBySlot: new Map() };
    }
    const insertRows = sanitizedCourses.map((c) => ({ ...c, plan_id: activePlanId }));
    let { data: inserted, error: insErr } = await client
      .from('timetable_items')
      .insert(insertRows)
      .select('id, day_of_week, period');
    if (insErr) {
      const baseInsertRows = sanitizedCourses.map((c) => ({
        plan_id: activePlanId,
        day_of_week: c.day_of_week,
        period: c.period,
        custom_title: c.custom_title,
        custom_room: c.custom_room,
        custom_prof: c.custom_prof,
        credits: c.credits,
        color_idx: c.color_idx,
        target_grade: c.target_grade,
        absences: c.absences,
      }));
      const retryInsert = await client
        .from('timetable_items')
        .insert(baseInsertRows)
        .select('id, day_of_week, period');
      inserted = retryInsert.data;
      insErr = retryInsert.error;
    }
    if (insErr) return { ok: false, error: errorMessage };

    const rows = (inserted ?? []) as { id: string; day_of_week: number; period: number }[];
    return {
      ok: true,
      resolvedPlanId: activePlanId,
      idBySlot: new Map(rows.map((row) => [`${row.day_of_week}-${row.period}`, row.id])),
    };
  } catch {
    return { ok: false, error: errorMessage };
  }
}

export async function ensureRemoteTimetablePlanId(params: {
  userId: string;
  uni: UniversityName;
  planCode: PlanCode;
}): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !params.userId) return null;
  const semester = getCurrentSemester();
  const uniId = getUniversityId(params.uni);
  try {
    const { data: existing } = await supabase
      .from('timetable_plans')
      .select('id')
      .eq('user_id', params.userId)
      .eq('semester', semester)
      .eq('plan_code', params.planCode)
      .maybeSingle();
    if (existing?.id) return String(existing.id);

    let { data: created, error } = await supabase
      .from('timetable_plans')
      .upsert(
        {
          user_id: params.userId,
          university_id: uniId,
          semester,
          plan_code: params.planCode,
          is_primary: params.planCode === 'A',
        },
        { onConflict: 'user_id,semester,plan_code' }
      )
      .select('id')
      .single();
    if (!error && created?.id) return String(created.id);

    // If public.users row wasn't provisioned yet (FK 23503), bootstrap profile then retry
    if (error && (error.code === '23503' || /foreign key|users/i.test(error.message ?? ''))) {
      const { error: profileError } = await supabase.rpc('upsert_my_profile', {
        p_university_id: uniId,
        p_nickname: 'コマナビ生',
        p_faculty: '未設定',
        // public.users.grade has a check constraint; an empty string makes this
        // recovery path fail and leaves timetable_plans blocked by its FK.
        p_grade: '1回生',
        p_doodle_no: 1,
        p_location_sharing: false,
        p_push_enabled: false,
      });
      if (profileError) return null;
      const retryUpsert = await supabase
        .from('timetable_plans')
        .upsert(
          {
            user_id: params.userId,
            university_id: uniId,
            semester,
            plan_code: params.planCode,
            is_primary: params.planCode === 'A',
          },
          { onConflict: 'user_id,semester,plan_code' }
        )
        .select('id')
        .single();
      created = retryUpsert.data;
      error = retryUpsert.error;
      if (!error && created?.id) return String(created.id);
    }

    const { data: retry } = await supabase
      .from('timetable_plans')
      .select('id')
      .eq('user_id', params.userId)
      .eq('semester', semester)
      .eq('plan_code', params.planCode)
      .maybeSingle();
    return retry?.id ? String(retry.id) : null;
  } catch {
    return null;
  }
}

export async function submitRemoteCourseReview(params: {
  uni: UniversityName;
  courseId?: string;
  userId: string;
  overall: number;
  easiness: number;
  fulfillment: number;
  workload: number;
  attendance: string;
  examFormat: string;
  comment: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !params.courseId) return { ok: true };
  const { error } = await supabase.from('course_reviews').insert({
    university_id: getUniversityId(params.uni),
    course_id: params.courseId,
    author_id: params.userId,
    overall_rating: params.overall,
    easiness_rating: params.easiness,
    fulfillment_rating: params.fulfillment,
    workload_rating: params.workload,
    attendance_policy: params.attendance,
    exam_format: params.examFormat,
    key_topics: '構造化レビュー',
    comment: params.comment,
  });
  return error
    ? { ok: false, error: formatSupabaseAuthErrorJa(error.message, 'レビューを保存できませんでした。') }
    : { ok: true };
}

export async function deleteRemoteCourseReview(reviewId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  if (!/^[0-9a-f-]{36}$/i.test(reviewId) || !/^[0-9a-f-]{36}$/i.test(userId)) return true;
  const { error } = await supabase.from('course_reviews').delete().eq('id', reviewId).eq('author_id', userId);
  return !error;
}

export interface LiveUniversityV6 {
  id: string;
  name: string;
  short_name: string;
  domain: string;
  mono: string;
  region: string;
  tier: string;
  gpa_scale: string;
  campus_radius_mode: string;
}

export interface LiveCampusV6 {
  id: string;
  university_id: string;
  code: string;
  name: string;
  station: string;
  road_main: string | null;
  road_sub: string | null;
  river_name: string | null;
  center_lat: number;
  center_lng: number;
  boundary: [number, number][];
}

export interface LiveCourseAiTipsV6 {
  summary_jp?: string;
  tags?: string[];
  ai_study_tips?: string[];
  sample_review?: string | null;
  model_name?: string;
  copyright_safe_notice?: string;
  last_ai_synced_at?: string;
  status?: string;
}

export interface LiveCourseV6 {
  id: string;
  university_id: string;
  academic_year: string;
  semester: string;
  course_code: string;
  title: string;
  faculty_name: string | null;
  campus_name: string | null;
  professor_name: string | null;
  day: number | null;
  period: number | null;
  room: string | null;
  credits: number;
  category: string | null;
  eval_breakdown: string | null;
  exam_info: string | null;
  attendance_policy: string | null;
  overall_rating: number | null;
  easiness_rating: number | null;
  fulfillment_rating: number | null;
  workload_rating: number | null;
  syllabus_url?: string | null;
  course_ai_tips?: LiveCourseAiTipsV6 | LiveCourseAiTipsV6[] | null;
  public_reviews?: CourseUserReview[];
}

export interface LiveV6DirectorySnapshot {
  universities: LiveUniversityV6[];
  campuses: LiveCampusV6[];
  courses: LiveCourseV6[];
  coursesCount: number;
  error?: string;
}

export const LIVE_COURSE_V6_SELECT_COLUMNS =
  'id, university_id, academic_year, semester, course_code, title, faculty_name, campus_name, professor_name, day, period, room, credits, category, eval_breakdown, exam_info, attendance_policy, overall_rating, easiness_rating, fulfillment_rating, workload_rating, syllabus_url';

export async function fetchLiveV6DirectoryData(universityId = 'utokyo'): Promise<LiveV6DirectorySnapshot> {
  if (!isSupabaseConfigured || !supabase) {
    return { universities: [], campuses: [], courses: [], coursesCount: 0, error: 'Supabase not configured' };
  }
  const university = getSupportedUniversity(universityId);
  if (!university) return { universities: [], campuses: [], courses: [], coursesCount: 0 };
  const supportedIds = Array.from(
    new Set(UNIVERSITIES.flatMap((u) => getUniversityCatalogAliasIds(u.id)))
  );
  const courseAliasIds = getUniversityCatalogAliasIds(university.id);

  const [univRes, campusRes, courseRes] = await Promise.all([
    supabase
      .from('universities')
      .select('id, name, short_name, domain, mono, region, tier, gpa_scale, campus_radius_mode')
      .in('id', supportedIds)
      .order('name', { ascending: true })
      .range(0, 999),
    supabase
      .from('campuses')
      .select('id, university_id, code, name, station, road_main, road_sub, river_name, center_lat, center_lng, boundary')
      .in('university_id', supportedIds)
      .range(0, 999),
    supabase
      .from('courses')
      .select(LIVE_COURSE_V6_SELECT_COLUMNS, { count: 'exact' })
      .in('university_id', courseAliasIds.length > 0 ? courseAliasIds : [university.id])
      .order('course_code', { ascending: true })
      .range(0, 999),
  ]);

  const errMsg = univRes.error?.message || campusRes.error?.message || courseRes.error?.message;
  return {
    universities: (univRes.data as LiveUniversityV6[] | null) ?? [],
    campuses: (campusRes.data as LiveCampusV6[] | null) ?? [],
    courses: (courseRes.data as LiveCourseV6[] | null) ?? [],
    coursesCount: courseRes.count ?? (courseRes.data?.length ?? 0),
    ...(errMsg ? { error: errMsg } : {}),
  };
}

export async function fetchLiveV6CoursesByUniversity(
  universityId: string,
  options?: { lightweight?: boolean; academicYear?: string }
): Promise<{ courses: LiveCourseV6[]; count: number; error?: string }> {
  const sb = supabase;
  if (!isSupabaseConfigured || !sb) {
    return { courses: [], count: 0, error: 'Supabase not configured' };
  }
  const aliasIds = getUniversityCatalogAliasIds(universityId);
  if (!aliasIds.length) return { courses: [], count: 0 };
  const PAGE_SIZE = 1000;
  const MAX_COURSES = 20_000;

  if (options?.lightweight) {
    const baseCols =
      'id, university_id, course_code, title, professor_name, room, day, period, credits, category, semester, academic_year, campus_name, syllabus_url';
    const makePageQuery = (offset: number, withYear: boolean) => {
      const q = sb
        .from('courses')
        .select(baseCols)
        .in('university_id', aliasIds)
        .order('course_code', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      return withYear && options.academicYear ? q.ilike('academic_year', `${options.academicYear}%`) : q;
    };
    const rows: LiveCourseV6[] = [];
    let lastError: string | undefined;
    for (let offset = 0; offset < MAX_COURSES; offset += PAGE_SIZE) {
      const { data, error } = await makePageQuery(offset, Boolean(options.academicYear));
      if (error) {
        lastError = error.message;
        break;
      }
      const chunk = (data as LiveCourseV6[] | null) ?? [];
      rows.push(...chunk);
      if (chunk.length < PAGE_SIZE) break;
    }
    return {
      courses: rows,
      count: rows.length,
      ...(lastError ? { error: lastError } : {}),
    };
  }

  // R2-First decoupled schema: never embed `course_ai_tips` in `.from('courses')`
  // because `course_ai_tips_course_id_fkey` was dropped (embedded join throws PostgREST PGRST200).
  const courses: LiveCourseV6[] = [];
  let totalCount: number | null = null;
  let lastError: string | undefined;
  for (let offset = 0; offset < MAX_COURSES; offset += PAGE_SIZE) {
    const { data, count, error } = await sb
      .from('courses')
      .select(LIVE_COURSE_V6_SELECT_COLUMNS, offset === 0 ? { count: 'exact' } : undefined)
      .in('university_id', aliasIds)
      .order('course_code', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      lastError = error.message;
      break;
    }
    if (offset === 0 && typeof count === 'number') totalCount = count;
    const chunk = (data as LiveCourseV6[] | null) ?? [];
    courses.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }

  if (!lastError && courses.length) {
    const reviewRows: Record<string, unknown>[] = [];
    const tipsByCourseId = new Map<string, LiveCourseAiTipsV6>();
    for (let i = 0; i < courses.length; i += 500) {
      const idBatch = courses.slice(i, i + 500).map((course) => course.id);
      const [reviews, tips] = await Promise.all([
        sb.rpc('list_public_course_reviews', { p_course_ids: idBatch }),
        sb
          .from('course_ai_tips')
          .select(
            'course_id, summary_jp, tags, ai_study_tips, sample_review, model_name, copyright_safe_notice, last_ai_synced_at, status'
          )
          .in('course_id', idBatch),
      ]);
      if (!reviews.error && Array.isArray(reviews.data)) {
        reviewRows.push(...(reviews.data as Record<string, unknown>[]));
      }
      if (!tips.error && Array.isArray(tips.data)) {
        for (const row of tips.data as Array<LiveCourseAiTipsV6 & { course_id?: string }>) {
          if (row.course_id) {
            tipsByCourseId.set(row.course_id, row);
          }
        }
      }
    }
    for (const course of courses) {
      const matchedTip = tipsByCourseId.get(course.id);
      if (matchedTip) {
        course.course_ai_tips = matchedTip;
      }
      course.public_reviews = reviewRows
        .filter((row) => row.course_id === course.id)
        .map((row): CourseUserReview => ({
          id: String(row.id), authorLabel: '匿名', isMine: row.is_mine === true,
          overall: Number(row.overall_rating), easiness: Number(row.easiness_rating),
          fulfillment: Number(row.fulfillment_rating), workload: Number(row.workload_rating),
          attendance: String(row.attendance_policy), examFormat: String(row.exam_format),
          comment: String(row.comment), createdAt: String(row.created_at),
        }));
    }
  }
  return {
    courses,
    count: totalCount ?? courses.length,
    ...(lastError ? { error: lastError } : {}),
  };
}

export function mapLiveCoursesToCatalogItems(
  courses: LiveCourseV6[],
  universityName: string
): CourseCatalogItem[] {
  const validCategories: CourseCategory[] = ['教養', '外国語', '専門必修', '専門選択', '自由'];
  return courses.map((c) => {
    const rawTips = Array.isArray(c.course_ai_tips) ? c.course_ai_tips[0] : c.course_ai_tips;
    const readyTips =
      rawTips && rawTips.status === 'ready' && Array.isArray(rawTips.ai_study_tips)
        ? rawTips.ai_study_tips
        : [];
    const category: CourseCategory = validCategories.includes(c.category as CourseCategory)
      ? (c.category as CourseCategory)
      : '専門選択';
    const dayNum = typeof c.day === 'number' && c.day >= 0 && c.day <= 5 ? c.day : 0;
    const periodNum = typeof c.period === 'number' && c.period >= 1 && c.period <= 14 ? c.period : 1;
    const shortCampus = c.campus_name ? c.campus_name.replace(/キャンパス$/, '').trim() : '';

    return {
      id: c.id,
      universityId: c.university_id,
      universityName,
      facultyName: c.faculty_name?.trim() || undefined,
      campusName: c.campus_name ?? undefined,
      academicYear: `${c.academic_year}年度`,
      syllabusUrl: c.syllabus_url ?? undefined,
      courseCode: c.course_code,
      day: dayNum,
      period: periodNum,
      campus: shortCampus,
      title: c.title,
      room: cleanRoomLabel(c.room) || '公開シラバス準拠',
      professor: c.professor_name ?? '公開シラバス準拠',
      credits: Number(c.credits) || 2,
      category,
      evalBreakdown: coerceCourseTextField(c.eval_breakdown, '公開シラバス準拠'),
      examInfo: coerceCourseTextField(c.exam_info, '公開シラバス準拠'),
      tags:
        rawTips?.tags && rawTips.tags.length > 0
          ? rawTips.tags
          : [`#${c.semester}`, `#${c.faculty_name ?? 'シラバス'}`],
      summary: {
        jp:
          rawTips?.summary_jp ??
          `${c.faculty_name ? `${c.faculty_name}` : ''}${c.semester ? `（${c.semester}）` : ''}の公開シラバスデータです。`,
        en: `${c.title} (${c.academic_year} ${c.semester})`,
      },
      sampleReview: rawTips?.sample_review ?? '',
      overallRating: Number(c.overall_rating ?? 0),
      easinessRating: Number(c.easiness_rating ?? 0),
      fulfillmentRating: Number(c.fulfillment_rating ?? 0),
      workloadRating: Number(c.workload_rating ?? 0),
      attendancePolicy: coerceCourseTextField(c.attendance_policy, '公開シラバス準拠'),
      aiStudyTips: readyTips,
      aiModelUsed: rawTips?.model_name,
      aiQualityTier: classifyQualityTier(rawTips?.model_name),
      lastAiSyncedAt: rawTips?.last_ai_synced_at
        ? `${rawTips.last_ai_synced_at.slice(0, 10)} · ${rawTips.model_name ?? 'Gemini'}`
        : '未生成 · 初回クリックでAI生成',
      copyrightSafeNotice:
        rawTips?.copyright_safe_notice ?? '公開シラバス構造化データ · 著作物転載なし',
      userReviews: c.public_reviews ?? [],
    };
  });
}
