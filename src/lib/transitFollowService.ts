import { getUniversityMeta } from '@/data/universities';
import { expandTransitKeywordsWithStations } from '@/lib/transitStationLines';
import type { NoticeItem, UniversityName } from '@/types/komanavi';

export interface TransitFollowPrefs {
  favoriteStations: string[];
  favoriteLines: string[];
}

const STORAGE_PREFIX = 'komanavi_transit_follow_v1_';

function normalizeScope(userId?: string | null): string {
  return (userId || 'local').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
}

export function loadTransitFollowPrefs(userId?: string | null): TransitFollowPrefs {
  if (typeof window === 'undefined') {
    return { favoriteStations: [], favoriteLines: [] };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${normalizeScope(userId)}`);
    if (!raw) return { favoriteStations: [], favoriteLines: [] };
    const parsed = JSON.parse(raw) as Partial<TransitFollowPrefs>;
    return {
      favoriteStations: Array.isArray(parsed.favoriteStations)
        ? parsed.favoriteStations.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [],
      favoriteLines: Array.isArray(parsed.favoriteLines)
        ? parsed.favoriteLines.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [],
    };
  } catch {
    return { favoriteStations: [], favoriteLines: [] };
  }
}

export function saveTransitFollowPrefs(prefs: TransitFollowPrefs, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${normalizeScope(userId)}`,
      JSON.stringify({
        favoriteStations: Array.from(new Set(prefs.favoriteStations.map((s) => s.trim()).filter(Boolean))),
        favoriteLines: Array.from(new Set(prefs.favoriteLines.map((l) => l.trim()).filter(Boolean))),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export const COMMUTE_MORNING_START_MIN = 6 * 60; // 06:00 JST
export const COMMUTE_MORNING_END_MIN = 10 * 60 + 30; // 10:30 JST
export const COMMUTE_EVENING_START_MIN = 15 * 60; // 15:00 JST
export const COMMUTE_EVENING_END_MIN = 22 * 60; // 22:00 JST

/** Returns true during JST morning/evening school commute hours (06:00-10:30, 15:00-22:00). */
export function isCommuteWindowJst(nowMs: number = Date.now()): boolean {
  const jst = new Date(nowMs + 9 * 3600 * 1000);
  const mins = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  return (
    (mins >= COMMUTE_MORNING_START_MIN && mins <= COMMUTE_MORNING_END_MIN) ||
    (mins >= COMMUTE_EVENING_START_MIN && mins <= COMMUTE_EVENING_END_MIN)
  );
}

const REGION_TO_YAHOO_AREA: Record<string, number> = {
  '北海道・東北': 2,
  関東: 4,
  '中部・北陸': 5,
  関西: 6,
  '中国・四国': 7,
  '九州・沖縄': 9,
};

export function getYahooAreaCodeForUni(uni: UniversityName): number {
  const meta = getUniversityMeta(uni);
  if (meta.id === 'tohoku' || meta.id === 'tohokugakuin') return 3;
  return REGION_TO_YAHOO_AREA[meta.region] ?? 4;
}

function normalizeLineForMatch(lineName: string): string {
  return lineName
    .normalize('NFKC')
    .replace(/(?:線|駅)$/g, '')
    .replace(/[\s・\-]/g, '')
    .toLowerCase();
}

export function doesTransitMatchKeywordList(lineName: string, detail: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const expandedKeywords = expandTransitKeywordsWithStations(keywords);
  const normLine = normalizeLineForMatch(lineName);
  const normDetail = detail.normalize('NFKC').replace(/[\s・\-]/g, '').toLowerCase();
  const rawDetailLower = detail.normalize('NFKC').toLowerCase();
  return expandedKeywords.some((kw) => {
    const clean = kw.trim();
    if (!clean) return false;
    const normKw = normalizeLineForMatch(clean);
    return (
      (normKw.length >= 2 &&
        (normLine.includes(normKw) ||
          (normLine.length >= 2 && normKw.includes(normLine)) ||
          normDetail.includes(normKw))) ||
      rawDetailLower.includes(clean.normalize('NFKC').toLowerCase())
    );
  });
}

const GENERIC_TRANSIT_STATUSES = new Set(['運転状況', '運行情報', 'その他', '列車情報', '']);

function extractTransitReason(lineName: string, rawDetail: string): string | null {
  const clean = (rawDetail ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?:\.{2,3}|…)+$/g, '')
    .trim();
  if (!clean) return null;

  const firstClause = clean.split(/[。！？]/)[0]?.replace(/(?:\.{2,3}|…)+$/g, '').trim() ?? '';
  if (!firstClause) return null;

  const escapedLine = lineName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = firstClause
    .replace(/^\d{1,2}:\d{2}頃[、,\s]*/, '')
    .replace(new RegExp(`^(?:${escapedLine}|現在|ただいま|なお|また)(?:では|は|で)?[、,\\s]*`), '')
    .replace(/^(?:現在|ただいま)[、,\s]*/, '')
    .trim();

  const match = stripped.match(
    /^(.{2,34}?)(?:の影響(?:で|により)?|のため|により|に伴う|に伴い|によって|の影|によ|に伴)(?:[、,\s]|$)/
  );
  let reason = match?.[1] ?? '';
  if (!reason) {
    // Handle Yahoo! Transit snippets truncated mid-phrase after "〜での"
    const truncatedLocMatch = stripped.match(/^(.{2,22}?での)(安全|点検|混雑|工事|トラブル|車両|信号)$/);
    if (truncatedLocMatch) {
      const nounMap: Record<string, string> = {
        安全: '安全確認',
        車両: '車両点検',
        信号: '信号関係確認',
      };
      reason = `${truncatedLocMatch[1]}${nounMap[truncatedLocMatch[2]] ?? truncatedLocMatch[2]}`;
    }
  }
  if (!reason) return null;
  reason = reason
    .replace(/^[、,\s]+|[、,\s]+$/g, '')
    .replace(/(?:が発生した|が起きた|があった|に伴う|による)$/, '')
    .trim();
  if (reason.length < 2 || reason.length > 34) return null;
  // Avoid repeating line name unnecessarily if identical
  if (reason === lineName) return null;
  return reason;
}

function extractTransitOutcome(status: string, rawDetail: string): string {
  const combined = `${rawDetail ?? ''} ${status ?? ''}`.normalize('NFKC');
  if (/運転(?:を)?見合わせ/.test(combined)) return '運転見合わせ';
  if (/直通運転.{0,8}中止/.test(combined)) return '直通運転中止';
  if (/一部運休/.test(combined)) return '一部運休';
  if (/運休/.test(combined)) return '運休';
  if (/ダイヤ/.test(combined)) return 'ダイヤ乱れ';
  if (/折り返し運転/.test(combined)) return '折り返し運転';
  if (/徐行運転/.test(combined)) return '徐行運転';
  if (/運転再開/.test(combined)) return '運転再開';
  if (/(?:列車)?遅延|遅れ/.test(combined)) return '遅延';

  const cleanStatus = (status ?? '').replace(/\s+/g, ' ').trim();
  if (cleanStatus && !GENERIC_TRANSIT_STATUSES.has(cleanStatus)) {
    return cleanStatus;
  }
  return '遅延・ダイヤ乱れ';
}

/**
 * Formats an immediately understandable Japanese headline + body for rail incidents
 * so users see "<Route>で<Cause>のため<Outcome>が発生" right from the title.
 */
export function formatLiveTransitHeadlineAndDetail(params: {
  lineName: string;
  status: string;
  detail: string;
  clock?: string;
}): { title: string; detail: string } {
  const lineName = params.lineName.trim();
  const rawDetail = (params.detail ?? '').trim();
  const reason = extractTransitReason(lineName, rawDetail);
  const outcome = extractTransitOutcome(params.status, rawDetail);
  const headline = reason
    ? `${lineName}で${reason}のため${outcome}が発生`
    : `${lineName}で${outcome}が発生`;
  const clockLabel = params.clock ? `（${params.clock}時点 Yahoo!路線情報）` : '（Yahoo!路線情報）';
  const detailText = rawDetail
    ? `${headline}しています${clockLabel}。\n${rawDetail}`
    : `${headline}しています${clockLabel}。最新の運行情報をご確認ください。`;
  return { title: headline, detail: detailText };
}

export interface LiveAreaTransitRow {
  lineName: string;
  status: string;
  detail: string;
  detailUrl: string;
}

/**
 * Fetches live rail disruption alerts via the read-only Edge endpoint of `sync-transit-notices`
 * and converts every matched campus or user-followed line incident into an individual `NoticeItem`.
 */
export async function fetchLiveAreaTransitNotices(params: {
  uni: UniversityName;
  campusName?: string;
  favoriteLines: string[];
  favoriteStations: string[];
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}): Promise<NoticeItem[]> {
  const { uni, campusName, favoriteLines, favoriteStations } = params;
  const supabaseUrl = params.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const anonKey = params.supabaseAnonKey ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!supabaseUrl || !anonKey) return [];

  const meta = getUniversityMeta(uni);
  const areaCode = getYahooAreaCodeForUni(uni);
  const focusCampus =
    (campusName ? meta.campuses.find((c) => c.name === campusName) : undefined) ?? meta.campuses[0];
  const campusLines = focusCampus?.railLines ?? meta.campuses.flatMap((c) => c.railLines ?? []);
  const allUniLines = Array.from(new Set(meta.campuses.flatMap((c) => c.railLines ?? []).filter(Boolean)));
  const allWatchKeywords = Array.from(
    new Set([...favoriteLines, ...favoriteStations, ...campusLines, ...allUniLines])
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const resp = await fetch(
      `${supabaseUrl.replace(/\/$/, '')}/functions/v1/sync-transit-notices?area=${areaCode}`,
      {
        method: 'GET',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        signal: controller.signal,
      }
    );
    if (!resp.ok) return [];
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      checkedAtJst?: string;
      troubles?: LiveAreaTransitRow[];
    } | null;
    if (!json?.ok || !Array.isArray(json.troubles)) return [];

    const nowIso = new Date().toISOString();
    const clock = json.checkedAtJst || '最新';
    const items: NoticeItem[] = [];

    for (const row of json.troubles) {
      if (!row?.lineName || !row?.status) continue;
      const isFav = doesTransitMatchKeywordList(row.lineName, row.detail || '', [
        ...favoriteLines,
        ...favoriteStations,
      ]);
      const isUniRelevant = doesTransitMatchKeywordList(row.lineName, row.detail || '', allWatchKeywords);
      if (!isFav && !isUniRelevant) continue;

      const formatted = formatLiveTransitHeadlineAndDetail({
        lineName: row.lineName,
        status: row.status,
        detail: row.detail || '',
        clock,
      });
      items.push({
        id: `live_transit_${areaCode}_${row.lineName}`,
        important: true,
        category: 'transit',
        tag: isFav ? '★ お気に入り · 交通' : '重要 · 交通',
        title: formatted.title,
        time: `${clock}更新`,
        detail: formatted.detail,
        sourceUrl: row.detailUrl,
        publishedAtIso: nowIso,
      });
    }

    return items;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
