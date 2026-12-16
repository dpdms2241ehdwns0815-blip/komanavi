'use client';

import { getUniversityId } from '@/lib/komanaviService';

export type CourseCancelReportType = 'cancelled' | 'makeup' | 'room_change';

export interface CourseCancelCrowdSummaryRow {
  courseTitle: string;
  dayOfWeek: number;
  period: number;
  reportType: CourseCancelReportType;
  latestDetail: string;
  reportCount: number;
  latestReportedAt: string;
}

interface LocalCourseCancelReportRecord {
  courseTitle: string;
  dayOfWeek: number;
  period: number;
  reportType: CourseCancelReportType;
  detail: string;
  targetDate: string;
  createdAtMs: number;
}

const REPORT_COOLDOWN_MINUTES = 30;
const LOCAL_REPORTS_PREFIX = 'komanavi_course_cancel_reports_v1_';
const LOCAL_COOLDOWN_PREFIX = 'komanavi_course_cancel_cd_v1_';

function getJstDateKey(nowMs: number = Date.now()): string {
  const jst = new Date(nowMs + 9 * 3600_000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getSafeStorageScope(value?: string | null): string {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.toLowerCase().replace(/[^a-z0-9_-]/g, '_') : 'guest';
}

export function normalizeCourseCrowdTitle(input: string): string {
  return (input ?? '')
    .normalize('NFKC')
    .replace(/[\s　・:：\-_/()（）【】「」『』\[\]]/g, '')
    .toLowerCase();
}

export function buildCourseCrowdSlotKey(dayOfWeek: number, period: number, courseTitle: string): string {
  return `${dayOfWeek}:${period}:${normalizeCourseCrowdTitle(courseTitle)}`;
}

function readLocalReports(uniId: string, targetDate: string): LocalCourseCancelReportRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_REPORTS_PREFIX}${uniId}_${targetDate}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendLocalReport(
  uniId: string,
  targetDate: string,
  record: LocalCourseCancelReportRecord
): void {
  if (typeof window === 'undefined') return;
  try {
    const next = [...readLocalReports(uniId, targetDate), record].slice(-120);
    window.localStorage.setItem(`${LOCAL_REPORTS_PREFIX}${uniId}_${targetDate}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

function readCooldownTs(
  userId: string | null | undefined,
  uniId: string,
  targetDate: string,
  dayOfWeek: number,
  period: number
): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const scope = getSafeStorageScope(userId);
    const raw = window.localStorage.getItem(
      `${LOCAL_COOLDOWN_PREFIX}${scope}_${uniId}_${targetDate}_${dayOfWeek}_${period}`
    );
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) ? num : null;
  } catch {
    return null;
  }
}

function writeCooldownTs(
  userId: string | null | undefined,
  uniId: string,
  targetDate: string,
  dayOfWeek: number,
  period: number,
  nowMs: number
): void {
  if (typeof window === 'undefined') return;
  try {
    const scope = getSafeStorageScope(userId);
    window.localStorage.setItem(
      `${LOCAL_COOLDOWN_PREFIX}${scope}_${uniId}_${targetDate}_${dayOfWeek}_${period}`,
      String(nowMs)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function aggregateLocalCourseCancelSummaries(
  records: LocalCourseCancelReportRecord[],
  targetDate: string
): CourseCancelCrowdSummaryRow[] {
  const buckets = new Map<string, LocalCourseCancelReportRecord[]>();
  for (const r of records) {
    if (r.targetDate !== targetDate || !r.courseTitle) continue;
    const key = `${r.dayOfWeek}:${r.period}:${normalizeCourseCrowdTitle(r.courseTitle)}:${r.reportType}`;
    const arr = buckets.get(key) ?? [];
    arr.push(r);
    buckets.set(key, arr);
  }
  const rows: CourseCancelCrowdSummaryRow[] = [];
  for (const list of buckets.values()) {
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    const latest = list[0];
    const latestWithDetail = list.find((item) => item.detail.trim().length > 0);
    rows.push({
      courseTitle: latest.courseTitle,
      dayOfWeek: latest.dayOfWeek,
      period: latest.period,
      reportType: latest.reportType,
      latestDetail: latestWithDetail?.detail.trim() ?? '',
      reportCount: list.length,
      latestReportedAt: new Date(latest.createdAtMs).toISOString(),
    });
  }
  rows.sort((a, b) => b.reportCount - a.reportCount || Date.parse(b.latestReportedAt) - Date.parse(a.latestReportedAt));
  return rows;
}

export async function fetchCourseCancelCrowdSummaries(
  uniOrId: string,
  nowMs: number = Date.now()
): Promise<CourseCancelCrowdSummaryRow[]> {
  const uniId = getUniversityId(uniOrId);
  const targetDate = getJstDateKey(nowMs);
  const localRows = aggregateLocalCourseCancelSummaries(readLocalReports(uniId, targetDate), targetDate);

  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (!isSupabaseConfigured || !supabase) return localRows;
    const { data, error } = await supabase.rpc('get_course_cancel_crowd_summary', {
      p_university_id: uniId,
      p_target_date: targetDate,
    });
    if (error || !Array.isArray(data)) return localRows;

    const merged = new Map<string, CourseCancelCrowdSummaryRow>();
    for (const r of localRows) {
      merged.set(`${buildCourseCrowdSlotKey(r.dayOfWeek, r.period, r.courseTitle)}:${r.reportType}`, r);
    }
    for (const row of data as Array<{
      course_title?: string;
      day_of_week?: number;
      period?: number;
      report_type?: string;
      latest_detail?: string;
      report_count?: number;
      latest_reported_at?: string;
    }>) {
      const courseTitle = String(row?.course_title ?? '').trim();
      const dayOfWeek = Number(row?.day_of_week);
      const period = Number(row?.period);
      const reportType: CourseCancelReportType =
        row?.report_type === 'makeup' || row?.report_type === 'room_change'
          ? row.report_type
          : 'cancelled';
      if (!courseTitle || !Number.isInteger(dayOfWeek) || !Number.isInteger(period)) continue;

      const key = `${buildCourseCrowdSlotKey(dayOfWeek, period, courseTitle)}:${reportType}`;
      const existing = merged.get(key);
      const remoteRow: CourseCancelCrowdSummaryRow = {
        courseTitle,
        dayOfWeek,
        period,
        reportType,
        latestDetail: String(row?.latest_detail ?? '').trim(),
        reportCount: Number(row?.report_count ?? 1),
        latestReportedAt: row?.latest_reported_at || new Date(nowMs).toISOString(),
      };
      merged.set(key, existing ? {
        ...remoteRow,
        reportCount: Math.max(remoteRow.reportCount, existing.reportCount),
        latestDetail: remoteRow.latestDetail || existing.latestDetail,
      } : remoteRow);
    }

    return Array.from(merged.values()).sort(
      (a, b) => b.reportCount - a.reportCount || Date.parse(b.latestReportedAt) - Date.parse(a.latestReportedAt)
    );
  } catch {
    return localRows;
  }
}

export async function submitCourseCancelReport(params: {
  uniOrId: string;
  userId?: string | null;
  courseTitle: string;
  dayOfWeek: number;
  period: number;
  reportType: CourseCancelReportType;
  detail?: string;
}): Promise<{ ok: boolean; error?: string; code?: string; remainingMinutes?: number }> {
  const uniId = getUniversityId(params.uniOrId);
  const courseTitle = params.courseTitle.trim().slice(0, 120);
  const detail = (params.detail ?? '').trim().slice(0, 140);
  if (
    !courseTitle ||
    !Number.isInteger(params.dayOfWeek) ||
    params.dayOfWeek < 0 ||
    params.dayOfWeek > 5 ||
    !Number.isInteger(params.period) ||
    params.period < 1 ||
    params.period > 14
  ) {
    return { ok: false, code: 'INVALID_INPUT', error: '講義情報の入力が正しくありません' };
  }

  const nowMs = Date.now();
  const targetDate = getJstDateKey(nowMs);
  const lastTs = readCooldownTs(params.userId, uniId, targetDate, params.dayOfWeek, params.period);
  if (lastTs !== null) {
    const elapsedMs = nowMs - lastTs;
    const cooldownMs = REPORT_COOLDOWN_MINUTES * 60_000;
    if (elapsedMs >= 0 && elapsedMs < cooldownMs) {
      const remainingMinutes = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 60_000));
      return {
        ok: false,
        code: 'COOLDOWN',
        remainingMinutes,
        error: `この講義の共有報告はあと${remainingMinutes}分後に再送信できます`,
      };
    }
  }

  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (isSupabaseConfigured && supabase) {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session?.user?.id) {
        return { ok: false, code: 'AUTH_REQUIRED', error: '休講・教室変更の共有には在学生認証が必要です' };
      }
      const { data, error } = await supabase.rpc('submit_course_cancel_report', {
        p_university_id: uniId,
        p_course_title: courseTitle,
        p_day_of_week: params.dayOfWeek,
        p_period: params.period,
        p_report_type: params.reportType,
        p_detail: detail,
      });
      if (!error && data && typeof data === 'object') {
        const res = data as { ok?: boolean; code?: string; error?: string; remainingMinutes?: number };
        if (res.ok === false) {
          return {
            ok: false,
            code: res.code,
            remainingMinutes: res.remainingMinutes,
            error: res.error || '報告できませんでした',
          };
        }
        writeCooldownTs(params.userId, uniId, targetDate, params.dayOfWeek, params.period, nowMs);
        appendLocalReport(uniId, targetDate, {
          courseTitle,
          dayOfWeek: params.dayOfWeek,
          period: params.period,
          reportType: params.reportType,
          detail,
          targetDate,
          createdAtMs: nowMs,
        });
        return { ok: true };
      }
      if (error && !/does not exist|schema cache/i.test(error.message || '')) {
        return { ok: false, error: error.message || '報告できませんでした' };
      }
    }
  } catch {
    // Fallback if offline / RPC not yet provisioned
  }

  writeCooldownTs(params.userId, uniId, targetDate, params.dayOfWeek, params.period, nowMs);
  appendLocalReport(uniId, targetDate, {
    courseTitle,
    dayOfWeek: params.dayOfWeek,
    period: params.period,
    reportType: params.reportType,
    detail,
    targetDate,
    createdAtMs: nowMs,
  });
  return { ok: true };
}

export function mapReportTypeToCourseNoticeStatus(reportType: CourseCancelReportType): 'cancelled' | 'makeup' | null {
  if (reportType === 'cancelled') return 'cancelled';
  if (reportType === 'makeup') return 'makeup';
  return null;
}

export function formatCourseReportLabel(reportType: CourseCancelReportType): string {
  if (reportType === 'cancelled') return '休講';
  if (reportType === 'makeup') return '補講';
  return '教室変更';
}
