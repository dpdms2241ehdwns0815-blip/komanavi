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

/**
 * Scores how strongly an OCR-extracted slot matches a catalog syllabus entry.
 */
export function scoreCatalogCandidate(
  slot: ExtractedTimetableSlot,
  item: CourseCatalogItem
): SyllabusMatchCandidate {
  const reasons: string[] = [];
  let score = 0;

  const qCode = (slot.rawCode ?? '').normalize('NFKC').trim().toUpperCase();
  const cCode = (item.courseCode ?? '').normalize('NFKC').trim().toUpperCase();
  if (qCode && cCode && (qCode === cCode || cCode.includes(qCode))) {
    score += 0.55;
    reasons.push('科目コード一致');
  }

  const qTitle = normalizeJapaneseTimetableTitle(slot.rawTitle);
  const cTitle = normalizeJapaneseTimetableTitle(item.title);
  if (qTitle && cTitle) {
    if (qTitle === cTitle) {
      score += 0.54;
      reasons.push('講義名完全一致');
    } else if (cTitle.includes(qTitle) || qTitle.includes(cTitle)) {
      const lenRatio = Math.min(qTitle.length, cTitle.length) / Math.max(qTitle.length, cTitle.length);
      score += 0.36 + lenRatio * 0.14;
      reasons.push('講義名部分一致');
    } else {
      const dice = computeDiceSimilarity(qTitle, cTitle);
      if (dice >= 0.42) {
        score += dice * 0.45;
        reasons.push('講義名類似');
      }
    }
  }

  const qProf = normalizeProfessorName(slot.rawProfessor);
  const cProf = normalizeProfessorName(item.professor);
  if (qProf && cProf) {
    if (qProf === cProf) {
      score += 0.24;
      reasons.push('担当教員一致');
    } else {
      const qSur = extractProfessorSurname(slot.rawProfessor);
      const cSur = extractProfessorSurname(item.professor);
      if ((qSur.length >= 2 && cProf.includes(qSur)) || (cSur.length >= 2 && qProf.includes(cSur))) {
        score += 0.17;
        reasons.push('教員名部分一致');
      }
    }
  }

  if (item.day === slot.day && item.period === slot.period) {
    score += 0.12;
    reasons.push('曜限一致');
  } else if (item.day === slot.day) {
    score += 0.04;
  }

  const qRoom = canonicalizeKanaAndDigits(slot.rawRoom).replace(/[\s・\-_]/g, '');
  const cRoom = canonicalizeKanaAndDigits(item.room).replace(/[\s・\-_]/g, '');
  if (qRoom && cRoom && qRoom !== '未定' && (cRoom.includes(qRoom) || qRoom.includes(cRoom))) {
    score += 0.06;
    reasons.push('教室一致');
  }

  return {
    course: item,
    score: Number(Math.min(1, score).toFixed(3)),
    matchReasons: reasons,
  };
}

/**
 * Matches expanded OCR slots against syllabus catalog items and classifies each slot as:
 * - `matched` (high-confidence unique match)
 * - `needs_confirmation` (multiple competing prof/class candidates or medium score, top 5 attached)
 * - `unmatched` (low/no match -> direct user edit & manual syllabus link)
 */
export interface TimetableMatchPerf {
  prep_ms: number;
  match_ms: number;
  catalog_count: number;
  slot_count: number;
}

export function matchExtractedSlotsToCatalog(
  rawSlots: ExtractedTimetableSlot[],
  catalog: CourseCatalogItem[],
  perfOut?: TimetableMatchPerf
): MatchedTimetableReviewItem[] {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const expanded = expandSpanPeriods(rawSlots);

  const preppedCatalog = catalog.map((item) => ({
    item,
    normTitle: normalizeJapaneseTimetableTitle(item.title),
    normProf: normalizeProfessorName(item.professor),
    normCode: (item.courseCode ?? '').normalize('NFKC').trim().toUpperCase(),
  }));
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const results = expanded.map((slot, idx) => {
    const qTitle = normalizeJapaneseTimetableTitle(slot.rawTitle);
    const qProf = normalizeProfessorName(slot.rawProfessor);
    const qCode = (slot.rawCode ?? '').normalize('NFKC').trim().toUpperCase();

    const scoredAll: SyllabusMatchCandidate[] = [];
    for (const p of preppedCatalog) {
      // Fast coarse filter before bigram scoring on huge 5000+ catalogs
      const quickTitleHit =
        qTitle &&
        p.normTitle &&
        (p.normTitle === qTitle ||
          p.normTitle.includes(qTitle) ||
          qTitle.includes(p.normTitle) ||
          (p.normTitle[0] === qTitle[0] && Math.abs(p.normTitle.length - qTitle.length) <= 8) ||
          p.normTitle.length <= 12);
      const quickCodeHit = qCode && p.normCode && p.normCode.includes(qCode);
      if (!quickTitleHit && !quickCodeHit && catalog.length > 150) {
        // Still allow bigram check if they share at least one 2-char bigram
        let hasBigram = false;
        for (let i = 0; i < qTitle.length - 1; i++) {
          if (p.normTitle.includes(qTitle.slice(i, i + 2))) {
            hasBigram = true;
            break;
          }
        }
        if (!hasBigram) continue;
      }

      const cand = scoreCatalogCandidate(slot, p.item);
      if (cand.score >= 0.24) scoredAll.push(cand);
    }

    scoredAll.sort((a, b) => b.score - a.score);

    const deduped: SyllabusMatchCandidate[] = [];
    const seenKeys = new Set<string>();
    for (const c of scoredAll) {
      const key = `${c.course.courseCode}|${c.course.title}|${c.course.professor}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      deduped.push(c);
      if (deduped.length >= 5) break;
    }

    const top = deduped[0];
    const second = deduped[1];
    const topScore = top?.score ?? 0;
    const scoreGap = top && second ? top.score - second.score : topScore;

    const topNormTitle = top ? normalizeJapaneseTimetableTitle(top.course.title) : '';
    const sameTitleProfs = new Set(
      deduped
        .filter((c) => normalizeJapaneseTimetableTitle(c.course.title) === topNormTitle)
        .map((c) => normalizeProfessorName(c.course.professor))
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
        qTitle &&
        topNormTitle === qTitle &&
        sameTitleProfs.size <= 1 &&
        deduped.length === 1
    );

    const profMatched = Boolean(
      top &&
        qProf &&
        (normalizeProfessorName(top.course.professor) === qProf ||
          extractProfessorSurname(top.course.professor) === extractProfessorSurname(slot.rawProfessor))
    );

    const sameTitleCompetingProf = Boolean(
      top &&
        second &&
        topNormTitle === normalizeJapaneseTimetableTitle(second.course.title) &&
        normalizeProfessorName(top.course.professor) !==
          normalizeProfessorName(second.course.professor) &&
        !profMatched &&
        scoreGap < 0.16
    );

    let status: MatchStatus = 'unmatched';
    if (
      top &&
      !sameTitleCompetingProf &&
      (topScore >= 0.72 ||
        (topScore >= 0.60 && (sameSlotUniqueCourse || uniqueTwiceAWeekMatch))) &&
      (profMatched || sameSlotUniqueCourse || uniqueTwiceAWeekMatch || scoreGap >= 0.14 || deduped.length === 1)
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
    perfOut.catalog_count = catalog.length;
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
    if (!Number.isFinite(c.day) || c.day < 0 || c.day > 5 || !Number.isFinite(c.period) || c.period < 1 || c.period > 6) {
      return {
        ok: false,
        rolledBack: false,
        plans,
        backupCount: backupSnapshot.length,
        error: `「${c.name}」の曜日・時限が範囲外です。`,
      };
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
