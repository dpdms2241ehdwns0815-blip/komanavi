import { getUniversityMeta } from '@/data/universities';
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
    .replace(/線$/g, '')
    .replace(/[\s・\-]/g, '')
    .toLowerCase();
}

export function doesTransitMatchKeywordList(lineName: string, detail: string, keywords: string[]): boolean {
  const normLine = normalizeLineForMatch(lineName);
  const normDetail = detail.normalize('NFKC').toLowerCase();
  return keywords.some((kw) => {
    const clean = kw.trim();
    if (!clean) return false;
    const normKw = normalizeLineForMatch(clean);
    return (
      (normKw.length >= 2 && (normLine.includes(normKw) || normKw.includes(normLine))) ||
      normDetail.includes(clean.normalize('NFKC').toLowerCase())
    );
  });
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

      const anomalySummary = row.status.replace(/\s+/g, ' ').trim();
      const title = `${row.lineName}：${anomalySummary}`;
      items.push({
        id: `live_transit_${areaCode}_${row.lineName}`,
        important: true,
        category: 'transit',
        tag: isFav ? '★ お気に入り路線 · 交通' : '重要 · 交通',
        title,
        time: `${clock}更新`,
        detail: `${row.lineName}で「${anomalySummary}」が発生しています（${clock}時点 Yahoo!路線情報）。\n${row.detail || '最新の運行情報をご確認ください。'}`,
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
