import type { CourseCatalogItem } from '@/data/courseCatalog';
import type {
  CourseCategory,
  PlanCode,
  TimetableCourse,
} from '@/types/komanavi';

export interface ExtractedTimetableSlot {
  day: number; // 0..5 (Mon..Sat)
  period: number; // 1..6
  spanPeriods?: number;
  rawTitle: string;
  rawProfessor: string;
  rawRoom: string;
  rawCode?: string;
  credits?: number;
  confidence?: number;
  category?: CourseCategory;
  colorIdx?: number;
  isSpanContinuation?: boolean;
  spanGroupId?: string;
}

export type MatchStatus = 'matched' | 'needs_confirmation' | 'unmatched';

export interface SyllabusMatchCandidate {
  course: CourseCatalogItem;
  score: number;
  matchReasons: string[];
}

export interface MatchedTimetableReviewItem {
  id: string;
  extracted: ExtractedTimetableSlot;
  status: MatchStatus;
  selectedCandidate: CourseCatalogItem | null;
  candidates: SyllabusMatchCandidate[];
  included: boolean;
  editedName: string;
  editedRoom: string;
  editedProf: string;
  editedCredits: number;
  editedDay: number;
  editedPeriod: number;
  editedCategory: CourseCategory;
  editedCourseCode?: string;
  editedSyllabusUrl?: string;
}

const ROMAN_NUM_MAP: Record<string, string> = {
  'Ⅰ': '1',
  'Ⅱ': '2',
  'Ⅲ': '3',
  'Ⅳ': '4',
  'Ⅴ': '5',
  'Ⅵ': '6',
  'Ⅶ': '7',
  'Ⅷ': '8',
  'Ⅸ': '9',
  'Ⅹ': '10',
  'ⅰ': '1',
  'ⅱ': '2',
  'ⅲ': '3',
  'ⅳ': '4',
  'ⅴ': '5',
  'ⅵ': '6',
};

function canonicalizeKanaAndDigits(input: string): string {
  const nfkc = input.normalize('NFKC').toLowerCase();
  const kataFixed = nfkc.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
  return kataFixed
    .replace(/[Ⅰ-Ⅹⅰ-ⅵ]/g, (ch) => ROMAN_NUM_MAP[ch] ?? ch)
    .replace(/(^|[^a-z0-9])(viii|vii|vi|iv|iii|ii|ix|x|v|i)(?=$|[^a-z0-9])/gi, (full, pre, rom: string) => {
      const m: Record<string, string> = {
        i: '1', ii: '2', iii: '3', iv: '4', v: '5',
        vi: '6', vii: '7', viii: '8', ix: '9', x: '10',
      };
      const rep = m[rom.toLowerCase()];
      return rep ? `${pre}${rep}` : full;
    });
}

/**
 * Normalizes Japanese university course titles for OCR-to-syllabus matching:
 * NFKC, katakana -> hiragana, Roman numerals -> Arabic digits, bracketed annotations stripped, whitespace collapsed.
 */
export function normalizeJapaneseTimetableTitle(raw: string): string {
  if (!raw) return '';
  const withoutSemesterAndBrackets = raw
    .normalize('NFKC')
    .replace(/(?:20\d{2}年度?|春学期|秋学期|春期|秋期|前期|後期|通年|集中講義?|第?[1-4]ク[オォ]ーター|[1-4]Q)/gi, ' ')
    .replace(/【[^】]*】|\[[^\]]*\]|〔[^〕]*〕|［[^］]*］|\([^)]*\)|（[^）]*）/g, ' ');
  return canonicalizeKanaAndDigits(withoutSemesterAndBrackets).replace(/[\s・―—─ー\-_/|:：,、。]/g, '');
}

/**
 * Normalizes Japanese & Western instructor names by stripping honorifics and spaces.
 */
export function normalizeProfessorName(raw: string): string {
  if (!raw) return '';
  const stripped = raw
    .normalize('NFKC')
    .replace(/教授|准教授|講師|非常勤講師|助教|先生|Prof\.?|Dr\.?|担当教員|公開シラバス準拠|他/gi, '')
    .trim();
  return canonicalizeKanaAndDigits(stripped).replace(/[\s・,、./]/g, '');
}

function extractProfessorSurname(raw: string): string {
  const spaced = raw
    .normalize('NFKC')
    .replace(/教授|准教授|講師|非常勤講師|助教|先生|Prof\.?|Dr\.?/gi, '')
    .trim();
  const firstToken = spaced.split(/[\s・　/]+/)[0] ?? '';
  return normalizeProfessorName(firstToken);
}

function buildBigrams(s: string): Set<string> {
  const set = new Set<string>();
  if (s.length < 2) {
    if (s) set.add(s);
    return set;
  }
  for (let i = 0; i < s.length - 1; i++) {
    set.add(s.slice(i, i + 2));
  }
  return set;
}

function computeDiceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const biA = buildBigrams(a);
  const biB = buildBigrams(b);
  let overlap = 0;
  for (const bg of biA) {
    if (biB.has(bg)) overlap += 1;
  }
  return (2 * overlap) / (biA.size + biB.size);
}

/**
 * Expands multi-period slots (`spanPeriods > 1`) into individual sequential cells (`1..6限`)
 * while preserving the primary metadata and tagging continuations cleanly.
 */
export function expandSpanPeriods(slots: ExtractedTimetableSlot[]): ExtractedTimetableSlot[] {
  const expanded: ExtractedTimetableSlot[] = [];
  const occupied = new Set<string>();

  slots.forEach((slot, idx) => {
    const day = Math.max(0, Math.min(5, Math.trunc(slot.day)));
    const startPeriod = Math.max(1, Math.min(6, Math.trunc(slot.period)));
    const span = Math.max(1, Math.min(4, Math.trunc(slot.spanPeriods ?? 1)));
    const endPeriod = Math.min(6, startPeriod + span - 1);
    const groupId = span > 1 ? `span_${idx}_${day}_${startPeriod}` : undefined;

    for (let p = startPeriod; p <= endPeriod; p++) {
      const key = `${day}-${p}`;
      if (occupied.has(key)) continue;
      occupied.add(key);
      expanded.push({
        ...slot,
        day,
        period: p,
        spanPeriods: span,
        isSpanContinuation: p > startPeriod,
        spanGroupId: groupId,
      });
    }
  });

  return expanded;
}

export interface PreppedCourse {
  item: CourseCatalogItem;
  normTitle: string;
  titleBigrams: Set<string>;
  normProf: string;
  profSurname: string;
  normCode: string;
  normRoom: string;
}

export interface PreparedCatalogIndex {
  courses: PreppedCourse[];
  bySlot: Map<string, PreppedCourse[]>;
}

interface PreppedSlotQuery {
  day: number;
  period: number;
  qCode: string;
  qTitle: string;
  qTitleBigrams: Set<string>;
  qProf: string;
  qProfSurname: string;
  qRoom: string;
}

function buildPreppedSlotQuery(slot: ExtractedTimetableSlot): PreppedSlotQuery {
  const qTitle = normalizeJapaneseTimetableTitle(slot.rawTitle);
  const qProf = normalizeProfessorName(slot.rawProfessor);
  return {
    day: slot.day,
    period: slot.period,
    qCode: (slot.rawCode ?? '').normalize('NFKC').trim().toUpperCase(),
    qTitle,
    qTitleBigrams: buildBigrams(qTitle),
    qProf,
    qProfSurname: extractProfessorSurname(slot.rawProfessor),
    qRoom: canonicalizeKanaAndDigits(slot.rawRoom).replace(/[\s・\-_]/g, ''),
  };
}

function computeSetDiceSimilarity(biA: Set<string>, biB: Set<string>): number {
  if (biA.size === 0 || biB.size === 0) return 0;
  let overlap = 0;
  for (const bg of biA) {
    if (biB.has(bg)) overlap += 1;
  }
  return (2 * overlap) / (biA.size + biB.size);
}

/**
 * Builds an indexed, pre-normalized catalog (`courses` + O(1) `bySlot` Map) once per university session.
 */
export function prepareCatalogIndex(catalog: CourseCatalogItem[]): PreparedCatalogIndex {
  const bySlot = new Map<string, PreppedCourse[]>();
  const courses: PreppedCourse[] = catalog.map((item) => {
    const normTitle = normalizeJapaneseTimetableTitle(item.title);
    const prepped: PreppedCourse = {
      item,
      normTitle,
      titleBigrams: buildBigrams(normTitle),
      normProf: normalizeProfessorName(item.professor),
      profSurname: extractProfessorSurname(item.professor),
      normCode: (item.courseCode ?? '').normalize('NFKC').trim().toUpperCase(),
      normRoom: canonicalizeKanaAndDigits(item.room).replace(/[\s・\-_]/g, ''),
    };
    const slotKey = `${item.day}-${item.period}`;
    const bucket = bySlot.get(slotKey);
    if (bucket) bucket.push(prepped);
    else bySlot.set(slotKey, [prepped]);
    return prepped;
  });
  return { courses, bySlot };
}

const CAMPUS_SYNONYM_MAP: Record<string, string> = {
  bkc: 'bkc',
  びわこくさつ: 'bkc',
  biwakokusatsu: 'bkc',
  oic: 'oic',
  大阪いばらき: 'oic',
  大阪茨木: 'oic',
  osakaibaraki: 'oic',
  衣笠: '衣笠',
  kinugasa: '衣笠',
  朱雀: '朱雀',
  suzaku: '朱雀',
  ksc: '神戸三田',
  神戸三田: '神戸三田',
  西宮上ケ原: '西宮上ケ原',
  西宮上ヶ原: '西宮上ケ原',
  上ケ原: '西宮上ケ原',
  上ヶ原: '西宮上ケ原',
  西宮聖和: '西宮聖和',
  聖和: '西宮聖和',
  市ヶ谷田町: '市ヶ谷田町',
  市ケ谷田町: '市ヶ谷田町',
  ポートアイランド: 'ポートアイランド',
  pi: 'ポートアイランド',
  宝町鶴間: '宝町鶴間',
  宝町: '宝町鶴間',
  鶴間: '宝町鶴間',
};

/**
 * Normalizes campus labels (e.g. "衣笠キャンパス" -> "衣笠", "びわこ・くさつキャンパス" -> "bkc").
 */
export function canonicalizeCampusName(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/キャンパス|campus/gi, '')
    .replace(/[\s・―—─ー\-_/|()（）\[\]]/g, '')
    .trim();
  if (!cleaned) return '';
  return CAMPUS_SYNONYM_MAP[cleaned] ?? cleaned;
}

/**
 * Returns true when a course's campus label indicates cross-campus/online availability or missing metadata.
 */
export function isSharedOrGenericCampus(raw?: string | null): boolean {
  const clean = (raw ?? '').normalize('NFKC').trim();
  if (!clean) return true;
  if (clean === '*' || clean === '-' || clean === '―') return true;
  const canon = canonicalizeCampusName(clean);
  if (!canon) return true;
  if (['メイン', '未定', '未設定', '指定なし', '全学', '全キャンパス', '共通', 'オンライン', 'オンデマンド', '遠隔', 'all'].includes(canon)) {
    return true;
  }
  return /(全学|全キャンパス|オンライン|オンデマンド|遠隔|共通)/.test(clean);
}

function extractCampusTokens(raw: string): string[] {
  const full = canonicalizeCampusName(raw);
  const tokens = new Set<string>();
  if (full) tokens.add(full);
  for (const part of raw.normalize('NFKC').split(/[,、/・|\s()（）]+/)) {
    const t = canonicalizeCampusName(part);
    if (t.length >= 2) tokens.add(t);
  }
  return Array.from(tokens);
}

/**
 * Checks whether a syllabus catalog course belongs to `preferredCampus` (including explicit aliases and shared `*`/online courses).
 */
export function isCourseMatchingCampus(
  course: Pick<CourseCatalogItem, 'campus' | 'campusName'>,
  preferredCampus?: string | null
): boolean {
  const target = (preferredCampus ?? '').trim();
  if (!target) return true;
  const rawCampus = (course.campusName || course.campus || '').trim();
  if (isSharedOrGenericCampus(rawCampus)) return true;

  const targetTokens = extractCampusTokens(target);
  if (targetTokens.length === 0) return true;
  const courseTokens = extractCampusTokens(rawCampus);
  return courseTokens.some((ct) => targetTokens.includes(ct));
}

/**
 * Filters a catalog array to courses offered at `preferredCampus` (plus shared/online/unlabelled entries).
 */
export function filterCatalogByCampus<T extends Pick<CourseCatalogItem, 'campus' | 'campusName'>>(
  catalog: T[],
  preferredCampus?: string | null
): T[] {
  const target = (preferredCampus ?? '').trim();
  if (!target) return catalog;
  return catalog.filter((course) => isCourseMatchingCampus(course, target));
}

export function findCampusTravelConflicts(
  courses: Array<{ day: number; period: number; spanPeriods?: number; campus?: string | null; title?: string }>
): Array<{ day: number; fromPeriod: number; fromCampus: string; toCampus: string }> {
  const conflicts: Array<{ day: number; fromPeriod: number; fromCampus: string; toCampus: string }> = [];
  const onCampus = (value?: string | null) => {
    const label = (value ?? '').trim();
    return label && !isSharedOrGenericCampus(label) && !/(オンライン|オンデマンド|遠隔|online|distance)/i.test(label)
      ? label
      : '';
  };
  const byDay = new Map<number, typeof courses>();
  for (const course of courses) {
    const list = byDay.get(course.day) ?? [];
    list.push(course);
    byDay.set(course.day, list);
  }
  for (const [day, entries] of byDay) {
    for (const from of entries) {
      const fromCampus = onCampus(from.campus);
      if (!fromCampus) continue;
      const endPeriod = from.period + Math.max(1, from.spanPeriods ?? 1) - 1;
      for (const to of entries) {
        if (to.period !== endPeriod + 1) continue;
        const toCampus = onCampus(to.campus);
        if (toCampus && canonicalizeCampusName(fromCampus) !== canonicalizeCampusName(toCampus)) {
          conflicts.push({ day, fromPeriod: endPeriod, fromCampus, toCampus });
        }
      }
    }
  }
  return conflicts;
}

export interface TimetableMatchOptions {
  preferredCampus?: string | null;
}

function scorePreppedCandidate(
  q: PreppedSlotQuery,
  c: PreppedCourse,
  preferredCampus?: string | null
): SyllabusMatchCandidate {
  const reasons: string[] = [];
  let score = 0;

  if (q.qCode && c.normCode && (q.qCode === c.normCode || c.normCode.includes(q.qCode))) {
    score += 0.55;
    reasons.push('科目コード一致');
  }

  if (q.qTitle && c.normTitle) {
    if (q.qTitle === c.normTitle) {
      score += 0.54;
      reasons.push('講義名完全一致');
    } else if (c.normTitle.includes(q.qTitle) || q.qTitle.includes(c.normTitle)) {
      const lenRatio =
        Math.min(q.qTitle.length, c.normTitle.length) /
        Math.max(q.qTitle.length, c.normTitle.length);
      score += 0.36 + lenRatio * 0.14;
      reasons.push('講義名部分一致');
    } else {
      const dice = computeSetDiceSimilarity(q.qTitleBigrams, c.titleBigrams);
      if (dice >= 0.42) {
        score += dice * 0.45;
        reasons.push('講義名類似');
      }
    }
  }

  if (q.qProf && c.normProf) {
    if (q.qProf === c.normProf) {
      score += 0.24;
      reasons.push('担当教員一致');
    } else if (
      (q.qProfSurname.length >= 2 && c.normProf.includes(q.qProfSurname)) ||
      (c.profSurname.length >= 2 && q.qProf.includes(c.profSurname))
    ) {
      score += 0.17;
      reasons.push('教員名部分一致');
    }
  }

  if (c.item.day === q.day && c.item.period === q.period) {
    score += 0.12;
    reasons.push('曜限一致');
  } else if (c.item.day === q.day) {
    score += 0.04;
  }

  if (q.qRoom && c.normRoom && q.qRoom !== '未定' && (c.normRoom.includes(q.qRoom) || q.qRoom.includes(c.normRoom))) {
    score += 0.06;
    reasons.push('教室一致');
  }

  if (preferredCampus) {
    const rawCampus = (c.item.campusName || c.item.campus || '').trim();
    if (!isSharedOrGenericCampus(rawCampus) && isCourseMatchingCampus(c.item, preferredCampus)) {
      score += 0.12;
      reasons.push('キャンパス一致');
    }
  }

  return {
    course: c.item,
    score: Number(Math.min(1, score).toFixed(3)),
    matchReasons: reasons,
  };
}

/**
 * Scores how strongly an OCR-extracted slot matches a catalog syllabus entry.
 */
export function scoreCatalogCandidate(
  slot: ExtractedTimetableSlot,
  item: CourseCatalogItem
): SyllabusMatchCandidate {
  const normTitle = normalizeJapaneseTimetableTitle(item.title);
  return scorePreppedCandidate(buildPreppedSlotQuery(slot), {
    item,
    normTitle,
    titleBigrams: buildBigrams(normTitle),
    normProf: normalizeProfessorName(item.professor),
    profSurname: extractProfessorSurname(item.professor),
    normCode: (item.courseCode ?? '').normalize('NFKC').trim().toUpperCase(),
    normRoom: canonicalizeKanaAndDigits(item.room).replace(/[\s・\-_]/g, ''),
  });
}

/**
 * Matches expanded OCR slots against syllabus catalog items (accepting raw array or pre-cached
 * `PreparedCatalogIndex`) via O(1) `${day}-${period}` slot bucket lookup + fallback when needed.
 */
export interface TimetableMatchPerf {
  prep_ms: number;
  match_ms: number;
  catalog_count: number;
  slot_count: number;
}

export function matchExtractedSlotsToCatalog(
  rawSlots: ExtractedTimetableSlot[],
  catalogOrIndex: CourseCatalogItem[] | PreparedCatalogIndex,
  perfOut?: TimetableMatchPerf,
  options?: TimetableMatchOptions
): MatchedTimetableReviewItem[] {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const expanded = expandSpanPeriods(rawSlots);
  const preferredCampus = options?.preferredCampus?.trim() || null;

  const index: PreparedCatalogIndex = Array.isArray(catalogOrIndex)
    ? prepareCatalogIndex(catalogOrIndex)
    : catalogOrIndex;
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const results = expanded.map((slot, idx) => {
    const q = buildPreppedSlotQuery(slot);
    const scoredPairs: Array<{ cand: SyllabusMatchCandidate; prepped: PreppedCourse }> = [];
    const seenPrepped = new Set<PreppedCourse>();

    // Step 1: O(1) slot bucket check (strictly scoped to active campus when specified)
    const slotBucket = index.bySlot.get(`${slot.day}-${slot.period}`) ?? [];
    let bestBucketScore = 0;
    for (const p of slotBucket) {
      seenPrepped.add(p);
      const cand = scorePreppedCandidate(q, p, preferredCampus);
      if (cand.score >= 0.24) {
        scoredPairs.push({ cand, prepped: p });
        if (cand.score > bestBucketScore) bestBucketScore = cand.score;
      }
    }

    // Step 2: Full pre-normalized fallback ONLY when O(1) slot bucket has no strong candidate (< 0.50)
    if (bestBucketScore < 0.50) {
      const largeCatalog = index.courses.length > 150;
      for (const p of index.courses) {
        if (seenPrepped.has(p)) continue;
        if (largeCatalog && q.qTitle) {
          const quickTitleHit =
            p.normTitle === q.qTitle ||
            p.normTitle.includes(q.qTitle) ||
            q.qTitle.includes(p.normTitle) ||
            (q.qCode && p.normCode.includes(q.qCode));
          if (!quickTitleHit) {
            let hasBigram = false;
            for (const bg of q.qTitleBigrams) {
              if (p.titleBigrams.has(bg)) {
                hasBigram = true;
                break;
              }
            }
            if (!hasBigram) continue;
          }
        }
        const cand = scorePreppedCandidate(q, p, preferredCampus);
        if (cand.score >= 0.24) scoredPairs.push({ cand, prepped: p });
      }
    }

    scoredPairs.sort((a, b) => {
      const scoreDiff = b.cand.score - a.cand.score;
      if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
      const campusPreference = (pair: typeof scoredPairs[number]) =>
        preferredCampus && isCourseMatchingCampus(pair.prepped.item, preferredCampus) &&
        !isSharedOrGenericCampus(pair.prepped.item.campusName || pair.prepped.item.campus) ? 1 : 0;
      return campusPreference(b) - campusPreference(a);
    });

    const dedupedPairs: Array<{ cand: SyllabusMatchCandidate; prepped: PreppedCourse }> = [];
    const seenKeys = new Set<string>();
    for (const pair of scoredPairs) {
      const key = `${pair.cand.course.courseCode}|${pair.cand.course.title}|${pair.cand.course.professor}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      dedupedPairs.push(pair);
      if (dedupedPairs.length >= 5) break;
    }
    const deduped = dedupedPairs.map((x) => x.cand);

    const topPair = dedupedPairs[0];
    const secondPair = dedupedPairs[1];
    const top = topPair?.cand;
    const second = secondPair?.cand;
    const topScore = top?.score ?? 0;
    const scoreGap = top && second ? top.score - second.score : topScore;

    const topNormTitle = topPair?.prepped.normTitle ?? '';
    const sameTitleProfs = new Set(
      dedupedPairs
        .filter((x) => x.prepped.normTitle === topNormTitle)
        .map((x) => x.prepped.normProf)
        .filter(Boolean)
    );
    const sameSlotUniqueCourse = Boolean(
      top &&
        top.course.day === slot.day &&
        top.course.period === slot.period &&
        sameTitleProfs.size <= 1 &&
        deduped.filter((c) => c.course.day === slot.day && c.course.period === slot.period).length === 1
    );
    const uniqueTwiceAWeekMatch = Boolean(
      top &&
        q.qTitle &&
        topNormTitle === q.qTitle &&
        sameTitleProfs.size <= 1 &&
        deduped.length === 1
    );

    const profMatched = Boolean(
      topPair &&
        q.qProf &&
        (topPair.prepped.normProf === q.qProf || topPair.prepped.profSurname === q.qProfSurname)
    );

    const preferredCampusBreaksTie = Boolean(
      preferredCampus &&
        topPair &&
        secondPair &&
        isCourseMatchingCampus(topPair.prepped.item, preferredCampus) &&
        !isSharedOrGenericCampus(topPair.prepped.item.campusName || topPair.prepped.item.campus) &&
        canonicalizeCampusName(topPair.prepped.item.campusName || topPair.prepped.item.campus) !==
          canonicalizeCampusName(secondPair.prepped.item.campusName || secondPair.prepped.item.campus)
    );
    const sameTitleCompetingProf = Boolean(
      topPair &&
        secondPair &&
        topNormTitle === secondPair.prepped.normTitle &&
        topPair.prepped.normProf !== secondPair.prepped.normProf &&
        !profMatched &&
      scoreGap < 0.16 &&
      !preferredCampusBreaksTie
    );

    let status: MatchStatus = 'unmatched';
    if (
      top &&
      !sameTitleCompetingProf &&
      (topScore >= 0.72 ||
        (topScore >= 0.60 && (sameSlotUniqueCourse || uniqueTwiceAWeekMatch))) &&
      (profMatched || sameSlotUniqueCourse || uniqueTwiceAWeekMatch || preferredCampusBreaksTie || scoreGap >= 0.14 || deduped.length === 1)
    ) {
      status = 'matched';
    } else if (top && (topScore >= 0.42 || sameTitleCompetingProf)) {
      status = 'needs_confirmation';
    }

    const selected = status === 'matched' && top ? top.course : null;
    const resolvedTitle = selected?.title ?? (slot.rawTitle.trim() || '無題の講義');
    const resolvedRoom =
      selected?.room && selected.room !== '公開シラバス準拠'
        ? selected.room
        : slot.rawRoom.trim() || selected?.room || '未定';
    const resolvedProf =
      selected?.professor && selected.professor !== '公開シラバス準拠'
        ? selected.professor
        : slot.rawProfessor.trim() || selected?.professor || '担当教員';
    const resolvedCredits = selected?.credits ?? slot.credits ?? 2;
    const resolvedCategory = selected?.category ?? slot.category ?? '専門選択';

    return {
      id: `ocr_item_${idx}_${slot.day}_${slot.period}`,
      extracted: slot,
      status,
      selectedCandidate: selected,
      candidates: deduped,
      included: true,
      editedName: resolvedTitle,
      editedRoom: resolvedRoom,
      editedProf: resolvedProf,
      editedCredits: resolvedCredits,
      editedDay: slot.day,
      editedPeriod: slot.period,
      editedCategory: resolvedCategory,
      editedCourseCode: selected?.courseCode ?? slot.rawCode,
      editedSyllabusUrl: selected?.syllabusUrl,
    };
  });
  const t2 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (perfOut) {
    perfOut.prep_ms = Number((t1 - t0).toFixed(2));
    perfOut.match_ms = Number((t2 - t1).toFixed(2));
    perfOut.catalog_count = index.courses.length;
    perfOut.slot_count = expanded.length;
  }
  return results;
}

/**
 * Pure transactional orchestrator for replacing all courses inside `activePlan`
 * while protecting other plans (`B`/`C`) and rolling back automatically if remote persistence fails.
 */
export async function atomicReplaceTimetablePlan(params: {
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  nextCourses: TimetableCourse[];
  persistRemote?: (
    nextCourses: TimetableCourse[],
    backupCourses: TimetableCourse[]
  ) => Promise<{ ok: boolean; error?: string }>;
}): Promise<{
  ok: boolean;
  rolledBack: boolean;
  plans: Record<PlanCode, TimetableCourse[]>;
  backupCount: number;
  error?: string;
}> {
  const { plans, activePlan, nextCourses, persistRemote } = params;
  const backupSnapshot = (plans[activePlan] ?? []).map((c) => ({ ...c }));

  const slots = new Set<string>();
  for (const c of nextCourses) {
    if (!c.name || !c.name.trim()) {
      return {
        ok: false,
        rolledBack: false,
        plans,
        backupCount: backupSnapshot.length,
        error: '講義名が空の項目が含まれています。',
      };
    }
    if (!Number.isInteger(c.day) || c.day < 0 || c.day > 5 || !Number.isInteger(c.period) || c.period < 1 || c.period > 14) {
      return {
        ok: false,
        rolledBack: false,
        plans,
        backupCount: backupSnapshot.length,
        error: `「${c.name}」の曜日・時限が範囲外です。`,
      };
    }
    const span = typeof c.spanPeriods === 'number' && Number.isFinite(c.spanPeriods)
      ? Math.max(1, Math.min(4, Math.trunc(c.spanPeriods)))
      : 1;
    for (let offset = 0; offset < span; offset++) {
      const slot = `${c.day}-${c.period + offset}`;
      if (slots.has(slot)) {
        return {
          ok: false,
          rolledBack: false,
          plans,
          backupCount: backupSnapshot.length,
          error: `「${c.name}」と同じ曜日・時限に別の講義があります。`,
        };
      }
      slots.add(slot);
    }
  }

  const nextPlans: Record<PlanCode, TimetableCourse[]> = {
    ...plans,
    [activePlan]: nextCourses,
  };

  if (persistRemote) {
    try {
      const res = await persistRemote(nextCourses, backupSnapshot);
      if (!res.ok) {
        return {
          ok: false,
          rolledBack: true,
          plans: { ...plans, [activePlan]: backupSnapshot },
          backupCount: backupSnapshot.length,
          error: res.error ?? 'サーバー保存に失敗したため元の時間割に戻しました。',
        };
      }
    } catch (err) {
      return {
        ok: false,
        rolledBack: true,
        plans: { ...plans, [activePlan]: backupSnapshot },
        backupCount: backupSnapshot.length,
        error: err instanceof Error ? err.message : '同期エラーのためロールバックしました。',
      };
    }
  }

  return {
    ok: true,
    rolledBack: false,
    plans: nextPlans,
    backupCount: backupSnapshot.length,
  };
}

/**
 * Extracts course objects from Vision JSON output cleanly, recovering complete `{...}` items
 * even when a dense timetable response truncates near `maxOutputTokens`.
 */
export function extractCoursesArrayFromJsonText(rawText: string): unknown[] {
  const cleaned = rawText.replace(/```json\s*|```/gi, '').trim();
  if (!cleaned) return [];

  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { courses?: unknown[] }).courses)) {
      return (parsed as { courses: unknown[] }).courses;
    }
  } catch {
    // Fall through to bracket recovery
  }

  const fullMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (fullMatch) {
    try {
      const parsed: unknown = JSON.parse(fullMatch[0]);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { courses?: unknown[] }).courses)) {
        return (parsed as { courses: unknown[] }).courses;
      }
    } catch {
      // Recover complete objects from truncated array
    }
  }

  const arrayStart = cleaned.search(/\[/);
  if (arrayStart === -1) return [];
  const slice = cleaned.slice(arrayStart + 1);
  const recovered: unknown[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objStart = -1;

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        try {
          recovered.push(JSON.parse(slice.slice(objStart, i + 1)));
        } catch {
          // Skip malformed fragment
        }
        objStart = -1;
      }
    }
  }
  return recovered;
}

