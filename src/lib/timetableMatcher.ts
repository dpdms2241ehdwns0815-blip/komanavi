import { getUniversityMeta } from '@/data/universities';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import {
  createIndexedDbCatalogBackend,
  saveLocalCatalogSnapshotToCache,
} from '@/lib/catalog/catalogCache';
import {
  fetchLiveV6CoursesByUniversity,
  mapLiveCoursesToCatalogItems,
} from '@/lib/komanaviService';
import { normalizeCourseSearchText } from '@/lib/textNormalize';
import type {
  CourseCategory,
  PlanCode,
  TimetableCourse,
  UniversityName,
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

const ROMAN_OR_KANJI_NUM_MAP: Record<string, string> = {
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
  iv: '4',
  iii: '3',
  ii: '2',
  vi: '6',
};

/**
 * Normalizes Japanese university course titles for OCR-to-syllabus matching:
 * NFKC, Roman numerals -> Arabic digits, bracketed annotations removed, whitespace collapsed.
 */
export function normalizeJapaneseTimetableTitle(raw: string): string {
  if (!raw) return '';
  let s = raw.normalize('NFKC');
  s = s.replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅰⅱⅲⅳⅴⅵ]/g, (ch) => ROMAN_OR_KANJI_NUM_MAP[ch] ?? ch);
  // Strip bracketed annotations (e.g. 【オンライン】 [春学期] (Aクラス))
  s = s.replace(/【[^】]*】|\[[^\]]*\]|〔[^〕]*〕|［[^］]*］|\([^)]*\)|（[^）]*）/g, ' ');
  s = s.replace(/\b(iii|ii|iv|vi)\b/gi, (m) => ROMAN_OR_KANJI_NUM_MAP[m.toLowerCase()] ?? m);
  return normalizeCourseSearchText(s).replace(/[\s・\-_/|:：,、。]/g, '');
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
  return normalizeCourseSearchText(stripped).replace(/[\s・,、./]/g, '');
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

  const qRoom = normalizeCourseSearchText(slot.rawRoom);
  const cRoom = normalizeCourseSearchText(item.room);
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
export function matchExtractedSlotsToCatalog(
  rawSlots: ExtractedTimetableSlot[],
  catalog: CourseCatalogItem[]
): MatchedTimetableReviewItem[] {
  const expanded = expandSpanPeriods(rawSlots);

  return expanded.map((slot, idx) => {
    const scoredAll = catalog
      .map((item) => scoreCatalogCandidate(slot, item))
      .filter((c) => c.score >= 0.24);

    scoredAll.sort((a, b) => b.score - a.score);

    // Deduplicate candidates by courseCode+title+professor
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
    const sameTitleCompetingProf =
      Boolean(
        top &&
          second &&
          normalizeJapaneseTimetableTitle(top.course.title) ===
            normalizeJapaneseTimetableTitle(second.course.title) &&
          normalizeProfessorName(top.course.professor) !==
            normalizeProfessorName(second.course.professor) &&
          scoreGap < 0.16
      );

    let status: MatchStatus = 'unmatched';
    if (top && topScore >= 0.78 && !sameTitleCompetingProf && (scoreGap >= 0.12 || deduped.length === 1)) {
      status = 'matched';
    } else if (top && (topScore >= 0.44 || sameTitleCompetingProf)) {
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
}

function coerceCompactCachedRecordToCatalogItem(
  raw: Record<string, unknown>,
  universityName: string,
  universityId: string,
  idx: number
): CourseCatalogItem | null {
  const title = String(raw.t ?? raw.title ?? raw.name ?? '').trim();
  if (!title) return null;
  const code = String(raw.c ?? raw.courseCode ?? raw.course_code ?? `${universityId.toUpperCase()}-${idx + 1}`).trim();
  const prof = String(raw.p ?? raw.professor ?? raw.professor_name ?? '担当教員').trim();
  const room = String(raw.r ?? raw.room ?? '未定').trim();
  const credits = Math.max(1, Math.min(8, Number(raw.cr ?? raw.credits ?? 2) || 2));
  const day = Math.max(0, Math.min(5, Number(raw.d ?? raw.day ?? 0) || 0));
  const period = Math.max(1, Math.min(6, Number(raw.pe ?? raw.period ?? 1) || 1));
  const syllabusUrl = typeof (raw.u ?? raw.syllabusUrl ?? raw.syllabus_url) === 'string'
    ? String(raw.u ?? raw.syllabusUrl ?? raw.syllabus_url)
    : undefined;
  const catRaw = String(raw.cat ?? raw.category ?? '専門選択');
  const category: CourseCategory =
    catRaw === '教養' || catRaw === '外国語' || catRaw === '専門必修' || catRaw === '専門選択' || catRaw === '自由'
      ? catRaw
      : '専門選択';

  return {
    universityId,
    universityName,
    courseCode: code,
    day,
    period,
    campus: String(raw.ca ?? raw.campus ?? 'メイン'),
    title,
    room,
    professor: prof,
    credits,
    category,
    syllabusUrl,
    evalBreakdown: String(raw.ev ?? raw.evalBreakdown ?? '公開シラバス基準'),
    examInfo: String(raw.ex ?? raw.examInfo ?? '試験・レポート'),
    tags: Array.isArray(raw.tg ?? raw.tags) ? (raw.tg ?? raw.tags) as string[] : ['#シラバス連携'],
    summary: {
      jp: `${universityName} ${title}（${prof}）のローカルカタログ連携講義です。`,
      en: `${universityName} ${title} (${prof})`,
    },
    sampleReview: '在学生の講義評価を確認できます。',
    overallRating: Number(raw.or ?? raw.overallRating ?? 4.2) || 4.2,
    easinessRating: Number(raw.er ?? raw.easinessRating ?? 4.0) || 4.0,
    fulfillmentRating: Number(raw.fr ?? raw.fulfillmentRating ?? 4.2) || 4.2,
    workloadRating: Number(raw.wr ?? raw.workloadRating ?? 3.9) || 3.9,
    attendancePolicy: '公開シラバス準拠',
    aiStudyTips: Array.isArray(raw.aiStudyTips) ? (raw.aiStudyTips as string[]) : [],
    lastAiSyncedAt: 'R2ローカルキャッシュ同期済',
    copyrightSafeNotice: '公開シラバス構造化データ',
    userReviews: [],
  };
}

/**
 * Loads university syllabus catalog with deterministic priority:
 * 1) R2-backed IndexedDB local catalog (0ms read)
 * 2) Passed in-memory / seed catalog filtered to university
 * 3) Supabase `courses` fallback when R2/local cache is sparse (< 5 courses)
 */
export async function loadPrioritizedCatalogForUniversity(params: {
  universityName: UniversityName;
  existingCatalog: CourseCatalogItem[];
}): Promise<{
  catalog: CourseCatalogItem[];
  source: 'r2-indexeddb' | 'supabase-courses' | 'seed-catalog';
}> {
  const { universityName, existingCatalog } = params;
  const uniId = getUniversityMeta(universityName)?.id ?? 'ritsumeikan';
  const merged = new Map<string, CourseCatalogItem>();
  let source: 'r2-indexeddb' | 'supabase-courses' | 'seed-catalog' = 'seed-catalog';

  // Priority 1: R2/IndexedDB cached catalog
  try {
    const cached = await createIndexedDbCatalogBackend().get(uniId);
    if (cached && Array.isArray(cached.courses) && cached.courses.length > 0) {
      cached.courses.forEach((raw, idx) => {
        const item = coerceCompactCachedRecordToCatalogItem(raw, universityName, uniId, idx);
        if (item) merged.set(`${item.courseCode}|${item.title}|${item.professor}`, item);
      });
      if (merged.size > 0) source = 'r2-indexeddb';
    }
  } catch {
    // IndexedDB unavailable in restricted environments
  }

  // Merge existing in-memory/seed university courses
  for (const item of existingCatalog) {
    if (item.universityName === universityName || item.universityId === uniId) {
      const k = `${item.courseCode}|${item.title}|${item.professor}`;
      if (!merged.has(k)) merged.set(k, item);
    }
  }

  // Priority 2: Supabase `courses` table fallback if local cache has few entries
  if (merged.size < 8) {
    try {
      const live = await fetchLiveV6CoursesByUniversity(uniId);
      if (live.courses.length > 0) {
        const mapped = mapLiveCoursesToCatalogItems(live.courses, universityName);
        for (const item of mapped) {
          merged.set(`${item.courseCode}|${item.title}|${item.professor}`, item);
        }
        source = source === 'r2-indexeddb' ? 'r2-indexeddb' : 'supabase-courses';
        void saveLocalCatalogSnapshotToCache({
          uniId,
          universityName,
          updatedAt: new Date().toISOString(),
          courses: live.courses as unknown as Record<string, unknown>[],
        }).catch(() => {});
      }
    } catch {
      // Offline / demo fallback keeps existing entries
    }
  }

  return {
    catalog: Array.from(merged.values()),
    source,
  };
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

  // Pre-validation before touching state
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
