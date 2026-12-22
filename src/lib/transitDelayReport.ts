import { withRequestTimeout } from '@/lib/requestTimeout';

export type TransitDelayReportStatus = 'delayed' | 'resumed';

export interface TransitDelayReportRecord {
  lineKey: string;
  lineName: string;
  status: TransitDelayReportStatus;
  createdAtMs: number;
}

export interface TransitLineDelaySummary {
  lineKey: string;
  lineName: string;
  delayedCount: number;
  resumedCount: number;
  latestStatus: TransitDelayReportStatus;
  latestReportedAtMs: number;
  minutesAgo: number;
  isDelayed: boolean;
  badgeLabel: string | null;
}

export interface TransitCooldownResult {
  allowed: boolean;
  remainingMinutes: number;
}

export type TransitDelaySummaryStatus = 'loading' | 'ready' | 'offline' | 'error';

export interface TransitDelaySummaryResult {
  status: Exclude<TransitDelaySummaryStatus, 'loading'>;
  summaries: Record<string, TransitLineDelaySummary>;
}

export const TRANSIT_REPORT_WINDOW_MINUTES = 60;
export const TRANSIT_REPORT_COOLDOWN_MINUTES = 15;

const COOLDOWN_STORAGE_PREFIX = 'komanavi_transit_delay_cd_v1_';
const LOCAL_REPORTS_STORAGE_PREFIX = 'komanavi_transit_delay_reports_v1_';

/**
 * Official Yahoo!路線情報 line-level status paths (outlink only; never scraped).
 * Keys are normalized via `normalizeTransitLineKey`.
 */
const OFFICIAL_YAHOO_LINE_PATHS: ReadonlyArray<readonly [string, string]> = [
  ['山手', '21/0'],
  ['京浜東北', '22/0'],
  ['中央線快速', '38/0'],
  ['中央総武', '40/0'],
  ['総武', '40/0'],
  ['中央', '38/0'],
  ['埼京', '50/0'],
  ['湘南新宿', '25/0'],
  ['常磐', '62/0'],
  ['丸ノ内', '134/0'],
  ['銀座', '133/0'],
  ['日比谷', '135/0'],
  ['東西', '137/0'],
  ['千代田', '138/0'],
  ['有楽町', '139/0'],
  ['半蔵門', '140/0'],
  ['南北', '141/0'],
  ['副都心', '142/0'],
  ['大江戸', '131/0'],
  ['都営三田', '129/0'],
  ['都営新宿', '130/0'],
  ['東急東横', '263/0'],
  ['東横', '263/0'],
  ['田園都市', '265/0'],
  ['東急目黒', '264/0'],
  ['小田急', '109/0'],
  ['京王井の頭', '106/0'],
  ['井の頭', '106/0'],
  ['京王', '102/0'],
  ['西武新宿', '95/0'],
  ['西武池袋', '90/0'],
  ['東武東上', '87/0'],
  ['つくばエクスプレス', '151/0'],
  ['jr京都', '267/0'],
  ['琵琶湖', '266/0'],
  ['東海道', '267/0'],
  ['jr神戸', '268/0'],
  ['嵯峨野', '273/0'],
  ['山陰', '273/0'],
  ['奈良', '275/0'],
  ['大阪環状', '263/0'],
  ['阪和', '279/0'],
  ['学研都市', '272/0'],
  ['宝塚', '270/0'],
  ['草津', '274/0'],
  ['阪急京都', '322/0'],
  ['阪急神戸', '320/0'],
  ['阪急宝塚', '321/0'],
  ['阪急千里', '326/0'],
  ['阪急今津', '324/0'],
  ['京阪', '300/0'],
  ['阪神', '334/0'],
  ['近鉄京都', '289/0'],
  ['近鉄奈良', '291/0'],
  ['近鉄大阪', '288/0'],
  ['南海', '309/0'],
  ['烏丸', '367/0'],
  ['京都市営東西', '368/0'],
  ['御堂筋', '355/0'],
  ['大阪メトロ', '355/0'],
  ['大阪モノレール', '353/0'],
  ['嵐電', '344/0'],
  ['叡山', '343/0'],
];

export function normalizeTransitLineKey(lineName: string): string {
  return lineName
    .normalize('NFKC')
    .trim()
    .replace(/(?:線|駅)$/g, '')
    .replace(/[\s・\-＿_]/g, '')
    .toLowerCase();
}

/**
 * Builds an official Yahoo!路線情報 URL for external browser outlinks.
 * Falls back to the university's regional area page (`area/2..9`, default `area/4`).
 */
export function buildOfficialYahooTransitUrl(
  lineName?: string | null,
  areaCode: number = 4
): string {
  const safeArea = Number.isInteger(areaCode) && areaCode >= 2 && areaCode <= 9 ? areaCode : 4;
  const cleanLine = (lineName ?? '').trim();
  if (cleanLine) {
    const norm = normalizeTransitLineKey(cleanLine);
    for (const [needle, pathSuffix] of OFFICIAL_YAHOO_LINE_PATHS) {
      if (norm.includes(normalizeTransitLineKey(needle))) {
        return `https://transit.yahoo.co.jp/diainfo/${pathSuffix}`;
      }
    }
  }
  return `https://transit.yahoo.co.jp/diainfo/area/${safeArea}`;
}

export function openOfficialYahooTransitUrl(
  lineName?: string | null,
  areaCode: number = 4
): string {
  const url = buildOfficialYahooTransitUrl(lineName, areaCode);
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}

export function checkTransitReportCooldown(
  lastReportedAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  cooldownMinutes: number = TRANSIT_REPORT_COOLDOWN_MINUTES
): TransitCooldownResult {
  if (!lastReportedAtMs || !Number.isFinite(lastReportedAtMs)) {
    return { allowed: true, remainingMinutes: 0 };
  }
  const cooldownMs = Math.max(1, cooldownMinutes) * 60_000;
  const elapsedMs = nowMs - lastReportedAtMs;
  if (elapsedMs >= cooldownMs) {
    return { allowed: true, remainingMinutes: 0 };
  }
  const remainingMinutes = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 60_000));
  return { allowed: false, remainingMinutes };
}

export function buildTransitDelayBadgeLabel(
  delayedCount: number,
  minutesAgo: number
): string | null {
  if (delayedCount <= 0) return null;
  const timePart = minutesAgo <= 0 ? 'たった今' : `${minutesAgo}分前`;
  return `遅延報告 ${delayedCount}件 · ${timePart}`;
}

export function aggregateTransitDelayReports(
  reports: TransitDelayReportRecord[],
  nowMs: number = Date.now(),
  windowMinutes: number = TRANSIT_REPORT_WINDOW_MINUTES
): Record<string, TransitLineDelaySummary> {
  const cutoffMs = nowMs - Math.max(5, windowMinutes) * 60_000;
  const grouped = new Map<string, TransitDelayReportRecord[]>();

  for (const r of reports) {
    if (!r || !r.lineKey || !Number.isFinite(r.createdAtMs)) continue;
    if (r.createdAtMs < cutoffMs || r.createdAtMs > nowMs + 60_000) continue;
    const key = normalizeTransitLineKey(r.lineKey);
    if (!key) continue;
    const list = grouped.get(key) ?? [];
    list.push({ ...r, lineKey: key });
    grouped.set(key, list);
  }

  const out: Record<string, TransitLineDelaySummary> = {};
  for (const [key, list] of grouped.entries()) {
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    const latest = list[0];
    let delayedCount = 0;
    let resumedCount = 0;
    for (const item of list) {
      if (item.status === 'delayed') delayedCount += 1;
      else if (item.status === 'resumed') resumedCount += 1;
    }
    const isDelayed =
      delayedCount > 0 && !(latest.status === 'resumed' && resumedCount >= delayedCount);
    const minutesAgo = Math.max(0, Math.floor((nowMs - latest.createdAtMs) / 60_000));
    out[key] = {
      lineKey: key,
      lineName: latest.lineName,
      delayedCount,
      resumedCount,
      latestStatus: latest.status,
      latestReportedAtMs: latest.createdAtMs,
      minutesAgo,
      isDelayed,
      badgeLabel: isDelayed ? buildTransitDelayBadgeLabel(delayedCount, minutesAgo) : null,
    };
  }
  return out;
}

function readCooldownTs(userId: string, lineKey: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${COOLDOWN_STORAGE_PREFIX}${userId}_${lineKey}`);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCooldownTs(userId: string, lineKey: string, tsMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${COOLDOWN_STORAGE_PREFIX}${userId}_${lineKey}`, String(tsMs));
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalReports(universityId: string): TransitDelayReportRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_REPORTS_STORAGE_PREFIX}${universityId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is TransitDelayReportRecord =>
        Boolean(x) &&
        typeof x.lineKey === 'string' &&
        typeof x.lineName === 'string' &&
        (x.status === 'delayed' || x.status === 'resumed') &&
        typeof x.createdAtMs === 'number'
    );
  } catch {
    return [];
  }
}

function appendLocalReport(universityId: string, record: TransitDelayReportRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const cutoff = Date.now() - TRANSIT_REPORT_WINDOW_MINUTES * 60_000;
    const next = [...readLocalReports(universityId).filter((r) => r.createdAtMs >= cutoff), record].slice(-80);
    window.localStorage.setItem(`${LOCAL_REPORTS_STORAGE_PREFIX}${universityId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function retainTransitDelaySummaries(
  previous: Record<string, TransitLineDelaySummary>,
  local: Record<string, TransitLineDelaySummary>,
  nowMs: number = Date.now()
): Record<string, TransitLineDelaySummary> {
  const summaries = { ...local };
  const cutoffMs = nowMs - TRANSIT_REPORT_WINDOW_MINUTES * 60_000;
  for (const [key, summary] of Object.entries(previous)) {
    if (summary.latestReportedAtMs < cutoffMs || summaries[key]?.latestReportedAtMs >= summary.latestReportedAtMs) {
      continue;
    }
    const minutesAgo = Math.max(0, Math.floor((nowMs - summary.latestReportedAtMs) / 60_000));
    summaries[key] = {
      ...summary,
      minutesAgo,
      badgeLabel: summary.isDelayed ? buildTransitDelayBadgeLabel(summary.delayedCount, minutesAgo) : null,
    };
  }
  return summaries;
}

export async function fetchTransitDelaySummaries(
  universityId: string,
  { signal, nowMs = Date.now() }: { signal?: AbortSignal; nowMs?: number } = {}
): Promise<TransitDelaySummaryResult> {
  const localSummary = aggregateTransitDelayReports(readLocalReports(universityId), nowMs);
  const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline()) return { status: 'offline', summaries: localSummary };

  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (!isSupabaseConfigured || !supabase) return { status: 'error', summaries: localSummary };
    const { data, error } = await withRequestTimeout(10_000, (requestSignal) =>
      supabase.rpc('get_transit_delay_summary', {
        p_university_id: universityId,
        p_window_minutes: TRANSIT_REPORT_WINDOW_MINUTES,
      }).abortSignal(requestSignal), signal);
    if (error || !Array.isArray(data)) {
      return { status: isOffline() ? 'offline' : 'error', summaries: localSummary };
    }

    const remoteOut: Record<string, TransitLineDelaySummary> = {};
    for (const row of data as Array<{
      line_key?: string;
      line_name?: string;
      delayed_count?: number;
      resumed_count?: number;
      latest_status?: string;
      latest_reported_at?: string;
    }>) {
      if (!row?.line_key || !row?.line_name) continue;
      const key = normalizeTransitLineKey(row.line_key);
      const delayedCount = Number(row.delayed_count ?? 0);
      const resumedCount = Number(row.resumed_count ?? 0);
      const latestStatus: TransitDelayReportStatus =
        row.latest_status === 'resumed' ? 'resumed' : 'delayed';
      const latestMs = row.latest_reported_at ? Date.parse(row.latest_reported_at) : nowMs;
      const safeLatestMs = Number.isFinite(latestMs) ? latestMs : nowMs;
      const minutesAgo = Math.max(0, Math.floor((nowMs - safeLatestMs) / 60_000));
      const isDelayed =
        delayedCount > 0 && !(latestStatus === 'resumed' && resumedCount >= delayedCount);
      remoteOut[key] = {
        lineKey: key,
        lineName: row.line_name,
        delayedCount,
        resumedCount,
        latestStatus,
        latestReportedAtMs: safeLatestMs,
        minutesAgo,
        isDelayed,
        badgeLabel: isDelayed ? buildTransitDelayBadgeLabel(delayedCount, minutesAgo) : null,
      };
    }
    return { status: 'ready', summaries: { ...localSummary, ...remoteOut } };
  } catch {
    return { status: isOffline() ? 'offline' : 'error', summaries: localSummary };
  }
}

export async function submitTransitDelayReport(params: {
  universityId: string;
  userId: string;
  lineName: string;
  status: TransitDelayReportStatus;
}): Promise<{
  ok: boolean;
  error?: string;
  retryAfterMinutes?: number;
}> {
  const cleanLine = params.lineName.trim();
  const lineKey = normalizeTransitLineKey(cleanLine);
  if (!cleanLine || !lineKey) {
    return { ok: false, error: '路線名が正しくありません' };
  }

  const nowMs = Date.now();
  const cd = checkTransitReportCooldown(readCooldownTs(params.userId, lineKey), nowMs);
  if (!cd.allowed) {
    return {
      ok: false,
      retryAfterMinutes: cd.remainingMinutes,
      error: `同じ路線はあと${cd.remainingMinutes}分後に報告できます`,
    };
  }

  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('submit_transit_delay_report', {
        p_university_id: params.universityId,
        p_line_key: lineKey,
        p_line_name: cleanLine,
        p_status: params.status,
      });
      if (!error && data && typeof data === 'object') {
        const res = data as { ok?: boolean; error?: string; retry_after_minutes?: number };
        if (res.ok === false) {
          return {
            ok: false,
            error: res.error ?? '報告できませんでした',
            retryAfterMinutes: res.retry_after_minutes,
          };
        }
        writeCooldownTs(params.userId, lineKey, nowMs);
        appendLocalReport(params.universityId, {
          lineKey,
          lineName: cleanLine,
          status: params.status,
          createdAtMs: nowMs,
        });
        return { ok: true };
      }
    }
  } catch {
    // Fall through to local fallback when offline or RPC not yet deployed
  }

  writeCooldownTs(params.userId, lineKey, nowMs);
  appendLocalReport(params.universityId, {
    lineKey,
    lineName: cleanLine,
    status: params.status,
    createdAtMs: nowMs,
  });
  return { ok: true };
}
