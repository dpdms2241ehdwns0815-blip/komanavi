'use client';

import { getUniversityId } from '@/lib/komanaviService';
import {
  DEFAULT_CAFETERIA_USER_PREFS,
  normalizeCafeteriaUserPrefs,
  type CafeteriaCrowdLevel,
  type CafeteriaCrowdSummaryRow,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';

const CROWD_WINDOW_MINUTES = 45;
const CROWD_COOLDOWN_MINUTES = 10;
const LOCAL_CROWD_REPORTS_PREFIX = 'komanavi_cafeteria_crowd_v1_';
const LOCAL_CROWD_COOLDOWN_PREFIX = 'komanavi_cafeteria_crowd_cd_v1_';
const LOCAL_CAFETERIA_PREFS_PREFIX = 'komanavi_cafeteria_prefs_v1_';

interface LocalCrowdReportRecord {
  hallId: string;
  hallName: string;
  level: CafeteriaCrowdLevel;
  createdAtMs: number;
}

function getSafeStorageScope(value?: string | null): string {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.toLowerCase().replace(/[^a-z0-9_-]/g, '_') : 'guest';
}

export function loadLocalCafeteriaUserPrefs(userId?: string | null): CafeteriaUserPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_CAFETERIA_USER_PREFS };
  try {
    const scope = getSafeStorageScope(userId);
    const raw = window.localStorage.getItem(`${LOCAL_CAFETERIA_PREFS_PREFIX}${scope}`);
    if (!raw) return { ...DEFAULT_CAFETERIA_USER_PREFS };
    return normalizeCafeteriaUserPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CAFETERIA_USER_PREFS };
  }
}

export function saveLocalCafeteriaUserPrefs(
  userId: string | null | undefined,
  prefs: CafeteriaUserPrefs
): CafeteriaUserPrefs {
  const normalized = normalizeCafeteriaUserPrefs(prefs);
  if (typeof window === 'undefined') return normalized;
  try {
    const scope = getSafeStorageScope(userId);
    window.localStorage.setItem(
      `${LOCAL_CAFETERIA_PREFS_PREFIX}${scope}`,
      JSON.stringify(normalized)
    );
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

function readLocalCrowdReports(uniId: string): LocalCrowdReportRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_CROWD_REPORTS_PREFIX}${uniId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendLocalCrowdReport(uniId: string, record: LocalCrowdReportRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const cutoff = Date.now() - CROWD_WINDOW_MINUTES * 60_000;
    const next = [
      ...readLocalCrowdReports(uniId).filter((r) => r.createdAtMs >= cutoff),
      record,
    ].slice(-80);
    window.localStorage.setItem(`${LOCAL_CROWD_REPORTS_PREFIX}${uniId}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function readCooldownTs(userId: string | null | undefined, uniId: string, hallId: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const scope = getSafeStorageScope(userId);
    const raw = window.localStorage.getItem(`${LOCAL_CROWD_COOLDOWN_PREFIX}${scope}_${uniId}_${hallId}`);
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) ? num : null;
  } catch {
    return null;
  }
}

function writeCooldownTs(userId: string | null | undefined, uniId: string, hallId: string, nowMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    const scope = getSafeStorageScope(userId);
    window.localStorage.setItem(`${LOCAL_CROWD_COOLDOWN_PREFIX}${scope}_${uniId}_${hallId}`, String(nowMs));
  } catch {
    // Ignore storage errors
  }
}

export function aggregateLocalCrowdSummaries(
  records: LocalCrowdReportRecord[],
  nowMs: number = Date.now()
): Record<string, CafeteriaCrowdSummaryRow> {
  const cutoff = nowMs - CROWD_WINDOW_MINUTES * 60_000;
  const byHall = new Map<string, LocalCrowdReportRecord[]>();
  for (const r of records) {
    if (!r.hallId || !r.hallName || r.createdAtMs < cutoff) continue;
    const arr = byHall.get(r.hallId) ?? [];
    arr.push(r);
    byHall.set(r.hallId, arr);
  }
  const out: Record<string, CafeteriaCrowdSummaryRow> = {};
  for (const [hallId, list] of byHall.entries()) {
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    const latest = list[0];
    let quietCount = 0;
    let moderateCount = 0;
    let crowdedCount = 0;
    for (const r of list) {
      if (r.level === 'quiet') quietCount += 1;
      else if (r.level === 'moderate') moderateCount += 1;
      else if (r.level === 'crowded') crowdedCount += 1;
    }
    out[hallId] = {
      hallId,
      hallName: latest.hallName,
      quietCount,
      moderateCount,
      crowdedCount,
      totalCount: list.length,
      latestLevel: latest.level,
      latestReportedAt: new Date(latest.createdAtMs).toISOString(),
    };
  }
  return out;
}

export async function fetchCafeteriaCrowdSummaries(
  uniOrId: string,
  nowMs: number = Date.now()
): Promise<Record<string, CafeteriaCrowdSummaryRow>> {
  const uniId = getUniversityId(uniOrId);
  const localMap = aggregateLocalCrowdSummaries(readLocalCrowdReports(uniId), nowMs);

  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (!isSupabaseConfigured || !supabase) return localMap;
    const { data, error } = await supabase.rpc('get_cafeteria_crowd_summary', {
      p_university_id: uniId,
      p_window_minutes: CROWD_WINDOW_MINUTES,
    });
    if (error || !Array.isArray(data)) return localMap;

    const remoteMap: Record<string, CafeteriaCrowdSummaryRow> = {};
    for (const row of data as Array<{
      hall_id?: string;
      hall_name?: string;
      quiet_count?: number;
      moderate_count?: number;
      crowded_count?: number;
      total_count?: number;
      latest_level?: string;
      latest_reported_at?: string;
    }>) {
      const hallId = String(row?.hall_id ?? '').trim();
      const hallName = String(row?.hall_name ?? '').trim();
      if (!hallId || !hallName) continue;
      const latestLevel: CafeteriaCrowdLevel =
        row.latest_level === 'quiet' || row.latest_level === 'crowded'
          ? row.latest_level
          : 'moderate';
      remoteMap[hallId] = {
        hallId,
        hallName,
        quietCount: Number(row.quiet_count ?? 0),
        moderateCount: Number(row.moderate_count ?? 0),
        crowdedCount: Number(row.crowded_count ?? 0),
        totalCount: Number(row.total_count ?? 0),
        latestLevel,
        latestReportedAt: row.latest_reported_at || new Date(nowMs).toISOString(),
      };
    }

    // Prefer remote aggregate when present; keep local reports that are newer than remote timestamp
    const merged: Record<string, CafeteriaCrowdSummaryRow> = { ...localMap };
    for (const [hallId, remote] of Object.entries(remoteMap)) {
      const local = localMap[hallId];
      if (!local) {
        merged[hallId] = remote;
        continue;
      }
      const remoteMs = Date.parse(remote.latestReportedAt);
      const localMs = Date.parse(local.latestReportedAt);
      if (Number.isFinite(localMs) && Number.isFinite(remoteMs) && localMs > remoteMs && remote.totalCount === 0) {
        merged[hallId] = local;
      } else {
        merged[hallId] = {
          ...remote,
          totalCount: Math.max(remote.totalCount, local.totalCount),
        };
      }
    }
    return merged;
  } catch {
    return localMap;
  }
}

export async function submitCafeteriaCrowdReport(params: {
  uniOrId: string;
  userId?: string | null;
  hallId: string;
  hallName: string;
  level: CafeteriaCrowdLevel;
}): Promise<{ ok: boolean; error?: string; code?: string; remainingMinutes?: number }> {
  const uniId = getUniversityId(params.uniOrId);
  const hallId = params.hallId.trim();
  const hallName = params.hallName.trim();
  if (!hallId || !hallName) {
    return { ok: false, code: 'INVALID_INPUT', error: '食堂情報が正しくありません' };
  }

  const nowMs = Date.now();
  const lastTs = readCooldownTs(params.userId, uniId, hallId);
  if (lastTs !== null) {
    const elapsedMs = nowMs - lastTs;
    const cooldownMs = CROWD_COOLDOWN_MINUTES * 60_000;
    if (elapsedMs >= 0 && elapsedMs < cooldownMs) {
      const remainingMinutes = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 60_000));
      return {
        ok: false,
        code: 'COOLDOWN',
        remainingMinutes,
        error: `同じ食堂への報告はあと${remainingMinutes}分後にできます`,
      };
    }
  }

  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (isSupabaseConfigured && supabase) {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session?.user?.id) {
        return { ok: false, code: 'AUTH_REQUIRED', error: '混雑報告には在学生認証が必要です' };
      }
      const { data, error } = await supabase.rpc('submit_cafeteria_crowd_report', {
        p_university_id: uniId,
        p_hall_id: hallId,
        p_hall_name: hallName,
        p_level: params.level,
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
        writeCooldownTs(params.userId, uniId, hallId, nowMs);
        appendLocalCrowdReport(uniId, { hallId, hallName, level: params.level, createdAtMs: nowMs });
        return { ok: true };
      }
      if (error && !/does not exist|schema cache/i.test(error.message || '')) {
        return { ok: false, error: error.message || '報告できませんでした' };
      }
    }
  } catch {
    // Fallback if offline / RPC not yet provisioned
  }

  writeCooldownTs(params.userId, uniId, hallId, nowMs);
  appendLocalCrowdReport(uniId, { hallId, hallName, level: params.level, createdAtMs: nowMs });
  return { ok: true };
}
