export type CafeteriaCrowdLevel = 'quiet' | 'moderate' | 'crowded';

export interface CafeteriaMenuItem {
  id?: string;
  name: string;
  price?: string;
  kcal?: number | null;
  allergens?: string[];
  detailUrl?: string;
}

export interface CafeteriaHallSnapshot {
  hallId: string;
  name: string;
  campus?: string;
  hours?: string;
  sourceUrl?: string;
  items: CafeteriaMenuItem[];
}

export interface CafeteriaNoticePayload {
  version: 2;
  engine: 'west2' | 'comenu' | 'coop_page' | 'official_portal';
  halls: CafeteriaHallSnapshot[];
  syncedAtIso?: string;
}

export interface CafeteriaUserPrefs {
  hallIds: string[];
  favoriteKeywords: string[];
  maxKcal: number | null;
  excludedAllergens: string[];
}

export interface CafeteriaCrowdSummaryRow {
  hallId: string;
  hallName: string;
  quietCount: number;
  moderateCount: number;
  crowdedCount: number;
  totalCount: number;
  latestLevel: CafeteriaCrowdLevel;
  latestReportedAt: string;
}

export const DEFAULT_CAFETERIA_USER_PREFS: CafeteriaUserPrefs = {
  hallIds: [],
  favoriteKeywords: [],
  maxKcal: null,
  excludedAllergens: [],
};

export const PRIMARY_ALLERGENS: readonly string[] = [
  '卵',
  '乳',
  '小麦',
  'えび',
  'かに',
  'そば',
  '落花生',
  'くるみ',
  '大豆',
  '鶏肉',
  '豚肉',
  '牛肉',
  'ごま',
];

export const WEST2_ALLERGEN_ICON_MAP: Record<string, string> = {
  egg: '卵',
  milk: '乳',
  dairy: '乳',
  wheat: '小麦',
  soba: 'そば',
  buckwheat: 'そば',
  peanut: '落花生',
  peanuts: '落花生',
  shrimp: 'えび',
  prawn: 'えび',
  crab: 'かに',
  walnut: 'くるみ',
  soybean: '大豆',
  soy: '大豆',
  chicken: '鶏肉',
  pork: '豚肉',
  beef: '牛肉',
  sesame: 'ごま',
  salmon: 'さけ',
  mackerel: 'さば',
  squid: 'いか',
  roe: 'いくら',
  ikura: 'いくら',
  abalone: 'あわび',
  orange: 'オレンジ',
  kiwi: 'キウイ',
  peach: 'もも',
  apple: 'りんご',
  banana: 'バナナ',
  yam: 'やまいも',
  gelatin: 'ゼラチン',
  almond: 'アーモンド',
  cashew: 'カシューナッツ',
  matsutake: 'まつたけ',
};

const HALL_CAMPUS_HINT_RULES: Record<string, Array<{ re: RegExp; campus: string }>> = {
  ritsumei: [
    { re: /ユニオン|リンク|BKC|びわこ/i, campus: 'BKC' },
    { re: /以学館|諒友館|存心館|衣笠/i, campus: '衣笠' },
    { re: /OIC|いばらき/i, campus: 'OIC' },
  ],
  doshisha: [
    { re: /今出川|良心館|明徳/i, campus: '今出川' },
    { re: /京田辺|紫苑館|ローム/i, campus: '京田辺' },
  ],
  kyoto: [
    { re: /桂/i, campus: '桂' },
    { re: /宇治/i, campus: '宇治' },
    { re: /中央|北部|吉田|ルネ|カンフォーラ/i, campus: '吉田' },
  ],
  osaka: [
    { re: /豊中/i, campus: '豊中' },
    { re: /吹田/i, campus: '吹田' },
    { re: /箕面/i, campus: '箕面' },
  ],
  kobe: [
    { re: /鶴甲|LANS|ベルボックス/i, campus: '鶴甲' },
    { re: /六甲台|アカデミア/i, campus: '六甲台' },
    { re: /深江|海事/i, campus: '深江' },
  ],
  ryukoku: [
    { re: /瀬田/i, campus: '瀬田' },
    { re: /深草/i, campus: '深草' },
    { re: /大宮/i, campus: '大宮' },
  ],
  utokyo: [
    { re: /駒場/i, campus: '駒場' },
    { re: /柏/i, campus: '柏' },
    { re: /本郷|中央|銀杏|メトロ|農学部|二食/i, campus: '本郷' },
  ],
  waseda: [
    { re: /所沢/i, campus: '所沢' },
    { re: /理工|西早稲田/i, campus: '西早稲田' },
    { re: /戸山/i, campus: '戸山' },
    { re: /大隈|早稲田/i, campus: '早稲田' },
  ],
  hokudai: [
    { re: /北部/i, campus: '北部' },
    { re: /中央|クラーク|エンレイソウ|百年/i, campus: '札幌' },
  ],
  kanazawa: [
    { re: /宝町|鶴間/i, campus: '宝町・鶴間' },
    { re: /角間/i, campus: '角間' },
  ],
  niigata: [
    { re: /旭町/i, campus: '旭町' },
    { re: /五十嵐/i, campus: '五十嵐' },
  ],
  kumamoto: [
    { re: /本荘|大江/i, campus: '本荘' },
    { re: /黒髪|北地区|南地区|FORICO/i, campus: '黒髪' },
  ],
  kagoshima: [
    { re: /桜ヶ丘/i, campus: '桜ヶ丘' },
    { re: /下荒田/i, campus: '下荒田' },
    { re: /郡元|中央|教育/i, campus: '郡元' },
  ],
};

export function resolveHallCampusLabel(
  universityId: string,
  hallName: string,
  campusNames?: string[]
): string | undefined {
  const rules = HALL_CAMPUS_HINT_RULES[universityId] ?? [];
  for (const r of rules) {
    if (r.re.test(hallName)) return r.campus;
  }
  const sortedNames = [...(campusNames ?? [])]
    .map((c) => c.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const clean of sortedNames) {
    if (hallName.includes(clean)) return clean;
  }
  return undefined;
}

function normalizeCampusMatchText(raw: string): string {
  return raw
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/キャンパス$/g, '')
    .replace(/\bcampus$/g, '')
    .replace(/ヶ/g, 'ケ')
    .replace(/ヵ/g, 'カ')
    .trim();
}

function extractCampusMatchTokens(raw: string): string[] {
  const normalized = normalizeCampusMatchText(raw);
  if (!normalized) return [];
  const tokens = new Set<string>([normalized]);

  // Extract parenthetical aliases e.g. "びわこ・くさつ (BKC)" -> "びわこ・くさつ", "bkc"
  const parenRegex = /[（(]([^）)]+)[）)]/g;
  let match: RegExpExecArray | null = parenRegex.exec(normalized);
  while (match) {
    const inner = normalizeCampusMatchText(match[1] ?? '');
    if (inner) tokens.add(inner);
    match = parenRegex.exec(normalized);
  }
  const withoutParens = normalizeCampusMatchText(normalized.replace(/[（(][^）)]*[）)]/g, ''));
  if (withoutParens) tokens.add(withoutParens);

  return Array.from(tokens);
}

function splitCampusSegments(token: string): string[] {
  return token
    .split(/[・/／\s]+/)
    .map((part) => normalizeCampusMatchText(part))
    .filter(Boolean);
}

/**
 * Matches a user's registered campus name (e.g. "BKC", "衣笠キャンパス", "びわこ・くさつ (BKC)")
 * against available cafeteria campus filter tabs (e.g. ["衣笠", "BKC", "OIC"]).
 */
export function matchCafeteriaCampusTab(
  userCampus: string | null | undefined,
  campusTabs: readonly string[]
): string | null {
  if (!userCampus || campusTabs.length === 0) return null;
  const trimmedUser = userCampus.trim();
  if (!trimmedUser) return null;

  // 1. Exact raw match
  const rawExact = campusTabs.find((tab) => tab.trim() === trimmedUser);
  if (rawExact) return rawExact;

  const normUser = normalizeCampusMatchText(trimmedUser);
  if (!normUser) return null;

  const normalizedTabs = campusTabs
    .map((tab) => ({
      tab,
      norm: normalizeCampusMatchText(tab),
      tokens: extractCampusMatchTokens(tab),
    }))
    .filter((entry) => entry.norm.length > 0);

  // 2. Exact normalized match (handles "衣笠キャンパス" <-> "衣笠", "市ヶ谷" <-> "市ケ谷")
  const normExact = normalizedTabs.find((entry) => entry.norm === normUser);
  if (normExact) return normExact.tab;

  // 3. Parenthetical/stripped token intersection (handles "びわこ・くさつ (BKC)" <-> "BKC")
  const userTokens = extractCampusMatchTokens(trimmedUser);
  const tokenMatch = normalizedTabs.find((entry) =>
    entry.tokens.some((tabToken) => userTokens.includes(tabToken))
  );
  if (tokenMatch) return tokenMatch.tab;

  // 4. Delimiter segment match (handles "宝町・鶴間" <-> "宝町")
  const userSegments = new Set(userTokens.flatMap(splitCampusSegments));
  const segmentMatch = normalizedTabs.find((entry) =>
    entry.tokens.flatMap(splitCampusSegments).some((seg) => seg.length >= 2 && userSegments.has(seg))
  );
  if (segmentMatch) return segmentMatch.tab;

  // 5. Longest containment match (length >= 2, longest tab first so "西早稲田" beats "早稲田")
  const sortedByLengthDesc = [...normalizedTabs].sort((a, b) => b.norm.length - a.norm.length);
  const containmentMatch = sortedByLengthDesc.find(
    (entry) =>
      entry.norm.length >= 2 &&
      normUser.length >= 2 &&
      (normUser.includes(entry.norm) || entry.norm.includes(normUser))
  );
  return containmentMatch?.tab ?? null;
}

export function resolveDefaultCafeteriaSelection(input: {
  halls: readonly CafeteriaHallSnapshot[];
  campusTabs: readonly string[];
  userCampus?: string | null;
  pinnedHallIds?: readonly string[];
}): {
  matchedCampus: string | null;
  defaultCampusFilter: string;
  defaultHallId: string;
} {
  const { halls, campusTabs, userCampus, pinnedHallIds = [] } = input;
  const matchedCampus = matchCafeteriaCampusTab(userCampus, campusTabs);
  const defaultCampusFilter =
    matchedCampus && campusTabs.length > 1 ? matchedCampus : 'ALL';

  const scopedHalls =
    defaultCampusFilter !== 'ALL'
      ? halls.filter((h) => h.campus === defaultCampusFilter)
      : halls;
  const effectiveHalls = scopedHalls.length > 0 ? scopedHalls : halls;

  const pinnedInScope = pinnedHallIds.find((id) =>
    effectiveHalls.some((h) => h.hallId === id)
  );
  const defaultHallId =
    pinnedInScope ?? effectiveHalls[0]?.hallId ?? halls[0]?.hallId ?? 'main';

  return {
    matchedCampus,
    defaultCampusFilter,
    defaultHallId,
  };
}

export function normalizeCafeteriaKeyword(input: string): string {
  return input
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function normalizeCafeteriaUserPrefs(raw: unknown): CafeteriaUserPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CAFETERIA_USER_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  const hallIds = Array.isArray(obj.hallIds)
    ? Array.from(new Set(obj.hallIds.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 20)
    : [];
  const favoriteKeywords = Array.from(
    new Set(
      (Array.isArray(obj.favoriteKeywords) ? obj.favoriteKeywords : [])
        .map((x) => String(x || '').trim().slice(0, 32))
        .filter(Boolean)
    )
  ).slice(0, 20);
  const rawMaxKcal = typeof obj.maxKcal === 'number' && Number.isFinite(obj.maxKcal) && obj.maxKcal > 0
    ? Math.round(obj.maxKcal)
    : null;
  const excludedAllergens = Array.isArray(obj.excludedAllergens)
    ? Array.from(new Set(obj.excludedAllergens.map((x) => String(x || '').trim()).filter(Boolean))).slice(0, 28)
    : [];
  return {
    hallIds,
    favoriteKeywords,
    maxKcal: rawMaxKcal,
    excludedAllergens,
  };
}

export function normalizeCafeteriaNoticePayload(raw: unknown): CafeteriaNoticePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.halls) || obj.halls.length === 0) return null;

  const halls: CafeteriaHallSnapshot[] = [];
  for (const rawHall of obj.halls) {
    if (!rawHall || typeof rawHall !== 'object') continue;
    const h = rawHall as Record<string, unknown>;
    const hallId = String(h.hallId ?? '').trim();
    const name = String(h.name ?? '').trim();
    if (!hallId || !name) continue;
    const rawItems = Array.isArray(h.items) ? h.items : [];
    const items: CafeteriaMenuItem[] = [];
    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const it = rawItem as Record<string, unknown>;
      const itemName = String(it.name ?? '').trim();
      if (!itemName) continue;
      items.push({
        ...(typeof it.id === 'string' && it.id.trim() ? { id: it.id.trim() } : {}),
        name: itemName,
        ...(typeof it.price === 'string' && it.price.trim() ? { price: it.price.trim() } : {}),
        ...(typeof it.kcal === 'number' && Number.isFinite(it.kcal) ? { kcal: Math.round(it.kcal) } : {}),
        ...(Array.isArray(it.allergens)
          ? {
              allergens: it.allergens
                .map((a) => String(a || '').trim())
                .filter(Boolean),
            }
          : {}),
        ...(typeof it.detailUrl === 'string' && it.detailUrl.trim() ? { detailUrl: it.detailUrl.trim() } : {}),
      });
    }
    halls.push({
      hallId,
      name,
      ...(typeof h.campus === 'string' && h.campus.trim() ? { campus: h.campus.trim() } : {}),
      ...(typeof h.hours === 'string' && h.hours.trim() ? { hours: h.hours.trim() } : {}),
      ...(typeof h.sourceUrl === 'string' && h.sourceUrl.trim() ? { sourceUrl: h.sourceUrl.trim() } : {}),
      items,
    });
  }
  if (halls.length === 0) return null;

  const engine =
    obj.engine === 'west2' || obj.engine === 'comenu' || obj.engine === 'coop_page'
      ? obj.engine
      : 'official_portal';

  return {
    version: 2,
    engine,
    halls,
    ...(typeof obj.syncedAtIso === 'string' && obj.syncedAtIso.trim() ? { syncedAtIso: obj.syncedAtIso.trim() } : {}),
  };
}

export function filterCafeteriaMenuItems(
  items: CafeteriaMenuItem[],
  filter: { maxKcal?: number | null; excludedAllergens?: string[] }
): { visible: CafeteriaMenuItem[]; hiddenForMissingAllergens: number } {
  const maxKcal = typeof filter.maxKcal === 'number' && filter.maxKcal > 0 ? filter.maxKcal : null;
  const excluded = new Set((filter.excludedAllergens ?? []).map((a) => a.trim()).filter(Boolean));
  const visible: CafeteriaMenuItem[] = [];
  let hiddenForMissingAllergens = 0;

  for (const item of items) {
    if (maxKcal !== null && typeof item.kcal === 'number' && item.kcal > maxKcal) {
      continue;
    }
    if (excluded.size > 0) {
      if (!Array.isArray(item.allergens)) {
        hiddenForMissingAllergens += 1;
        continue;
      }
      if (item.allergens.some((a) => excluded.has(a))) {
        continue;
      }
    }
    visible.push(item);
  }
  return { visible, hiddenForMissingAllergens };
}

export function findMatchingFavoriteDishes(
  halls: CafeteriaHallSnapshot[],
  favoriteKeywords: string[],
  allowedHallIds?: string[]
): Array<{ hallId: string; hallName: string; campus?: string; item: CafeteriaMenuItem; matchedKeyword: string }> {
  const normKeywords = favoriteKeywords
    .map((kw) => ({ raw: kw.trim(), norm: normalizeCafeteriaKeyword(kw) }))
    .filter((k) => k.norm.length > 0);
  if (normKeywords.length === 0) return [];

  const hallFilter = allowedHallIds && allowedHallIds.length > 0 ? new Set(allowedHallIds) : null;
  const targetHalls = hallFilter ? halls.filter((h) => hallFilter.has(h.hallId)) : halls;
  const effectiveHalls = targetHalls.length > 0 ? targetHalls : halls;

  const matches: Array<{
    hallId: string;
    hallName: string;
    campus?: string;
    item: CafeteriaMenuItem;
    matchedKeyword: string;
  }> = [];
  const seen = new Set<string>();

  for (const hall of effectiveHalls) {
    for (const item of hall.items) {
      const normName = normalizeCafeteriaKeyword(item.name);
      const hit = normKeywords.find((k) => normName.includes(k.norm));
      if (!hit) continue;
      const dedupKey = `${hall.hallId}:${normName}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      matches.push({
        hallId: hall.hallId,
        hallName: hall.name,
        ...(hall.campus ? { campus: hall.campus } : {}),
        item,
        matchedKeyword: hit.raw,
      });
    }
  }
  return matches;
}
