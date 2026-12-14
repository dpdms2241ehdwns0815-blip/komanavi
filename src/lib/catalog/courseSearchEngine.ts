/**
 * Phase A2: Japanese-Aware 0ms Offline Course Search Engine (Pure & Worker-Ready)
 *
 * - NFKC normalization (full-width -> half-width) + Hiragana/Katakana folding + lowercase
 * - Compact pre-indexed searchable record array + inverted trigram/prefix lookup
 * - Supports multi-term AND queries, tag filters, v10 quick filters (rakutan / no_exam / online),
 *   optional day/period slot filtering, and multi-mode ranked sorting
 * - Zero DOM or path-alias imports so it runs identically inside Web Worker, browser, and Node tests
 */

export interface SearchableCourseRecord {
  courseCode: string;
  title: string;
  professor: string;
  room: string;
  campus: string;
  day: number;
  period: number;
  credits: number;
  category: string;
  evalBreakdown: string;
  examInfo: string;
  tags: string[];
  overallRating: number;
  easinessRating: number;
  fulfillmentRating: number;
  reviewCount: number;
}

export type CourseV10Filter = 'none' | 'rakutan' | 'no_exam' | 'online';
export type CourseSortMode = 'overall' | 'rakutan' | 'fulfillment' | 'reviews';

export interface CourseSearchQuery {
  query?: string;
  tagFilter?: string;
  v10Filter?: CourseV10Filter;
  sortBy?: CourseSortMode;
  day?: number;
  period?: number;
  limit?: number;
}

export interface CourseSearchHit {
  courseCode: string;
  score: number;
}

export interface CourseSearchResponse {
  hits: CourseSearchHit[];
  totalMatched: number;
  tookMs: number;
}

interface IndexedCourseEntry {
  record: SearchableCourseRecord;
  normCode: string;
  normTitle: string;
  normProf: string;
  normRoom: string;
  normTags: string[];
  normAll: string;
  isRakutan: boolean;
  isNoExam: boolean;
  isOnline: boolean;
}

export interface CompiledCourseIndex {
  uniId: string;
  versionKey: string;
  count: number;
  entries: IndexedCourseEntry[];
  /** Inverted token map (2-char bigrams & words -> entry indices) for O(1) candidate narrowing */
  inverted: Map<string, number[]>;
}

/**
 * Normalizes Japanese & alphanumeric search text:
 * - NFKC (full-width alphanumeric/symbols -> ASCII, half-width katakana -> full-width katakana)
 * - Katakana (\u30A1-\u30F6) -> Hiragana (\u3041-\u3096) so ひらがな/カタカナ match interchangeably
 * - Lowercase + whitespace collapse
 */
export function normalizeJapaneseSearchText(input: string): string {
  if (!input) return '';
  const nfkc = input.normalize('NFKC').toLowerCase();
  let folded = '';
  for (let i = 0; i < nfkc.length; i++) {
    const code = nfkc.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      folded += String.fromCharCode(code - 0x60);
    } else {
      folded += nfkc[i];
    }
  }
  return folded.replace(/\s+/g, ' ').trim();
}

function extractIndexKeys(normText: string): string[] {
  const keys = new Set<string>();
  if (!normText) return [];
  const compact = normText.replace(/\s+/g, '');
  // Add 2-char bigrams across compact string for instant CJK & prefix narrowing
  const maxLen = Math.min(compact.length, 96);
  for (let i = 0; i < maxLen - 1; i++) {
    keys.add(compact.slice(i, i + 2));
  }
  // Add whitespace-separated tokens (len >= 2)
  for (const tok of normText.split(' ')) {
    if (tok.length >= 2) keys.add(tok.slice(0, 12));
  }
  return Array.from(keys);
}

export function buildCourseSearchIndex(
  uniId: string,
  records: SearchableCourseRecord[],
  versionKey = ''
): CompiledCourseIndex {
  const entries: IndexedCourseEntry[] = new Array(records.length);
  const inverted = new Map<string, number[]>();

  for (let idx = 0; idx < records.length; idx++) {
    const rec = records[idx];
    const normCode = normalizeJapaneseSearchText(rec.courseCode);
    const normTitle = normalizeJapaneseSearchText(rec.title);
    const normProf = normalizeJapaneseSearchText(rec.professor);
    const normRoom = normalizeJapaneseSearchText(rec.room);
    const normCampus = normalizeJapaneseSearchText(rec.campus);
    const tags = Array.isArray(rec.tags) ? rec.tags : [];
    const normTags = tags.map((t) => normalizeJapaneseSearchText(t));
    const normExam = normalizeJapaneseSearchText(rec.examInfo);
    const normEval = normalizeJapaneseSearchText(rec.evalBreakdown);
    const normAll = `${normTitle} ${normProf} ${normCode} ${normRoom} ${normCampus} ${normTags.join(' ')} ${normExam}`;

    const isRakutan =
      rec.easinessRating >= 4.0 ||
      tags.some((t) => t.includes('楽単'));
    const isNoExam =
      tags.some((t) => t.includes('テストなし')) ||
      normExam.includes('てすとなし') ||
      (normEval.includes('れぽーと100') && !normExam.includes('筆記'));
    const isOnline =
      tags.some((t) => t.includes('オンライン') || t.includes('オンデマンド')) ||
      normRoom.includes('おんらいん') ||
      normRoom.includes('おんでまんど');

    entries[idx] = {
      record: rec,
      normCode,
      normTitle,
      normProf,
      normRoom,
      normTags,
      normAll,
      isRakutan,
      isNoExam,
      isOnline,
    };

    // Index primary searchable fields (title + professor + courseCode + campus + room + tags)
    const keys = extractIndexKeys(`${normTitle} ${normProf} ${normCode} ${normCampus} ${normRoom} ${normTags.join(' ')}`);
    for (const k of keys) {
      let bucket = inverted.get(k);
      if (!bucket) {
        bucket = [];
        inverted.set(k, bucket);
      }
      bucket.push(idx);
    }
  }

  return {
    uniId,
    versionKey,
    count: records.length,
    entries,
    inverted,
  };
}

function intersectSortedArrays(a: number[], b: number[]): number[] {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(a[i]);
      i += 1;
      j += 1;
    } else if (a[i] < b[j]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return out;
}

export function queryCourseSearchIndex(
  index: CompiledCourseIndex,
  params: CourseSearchQuery
): CourseSearchResponse {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const normQuery = normalizeJapaneseSearchText(params.query ?? '');
  const terms = normQuery ? normQuery.split(' ').filter(Boolean) : [];
  const tagFilter = params.tagFilter && params.tagFilter !== 'すべて' ? params.tagFilter : '';
  const normTagFilter = tagFilter ? normalizeJapaneseSearchText(tagFilter) : '';
  const v10Filter = params.v10Filter ?? 'none';
  const sortBy = v10Filter === 'rakutan' ? 'rakutan' : (params.sortBy ?? 'overall');
  const limit = Math.max(1, Math.min(500, params.limit ?? 200));

  // Step 1: Narrow candidate indices via inverted bigram index when terms have length >= 2
  let candidates: number[] | null = null;
  for (const term of terms) {
    if (term.length >= 2) {
      const bigram = term.slice(0, 2);
      const posting = index.inverted.get(bigram);
      if (!posting || posting.length === 0) {
        const endEmpty = typeof performance !== 'undefined' ? performance.now() : Date.now();
        return { hits: [], totalMatched: 0, tookMs: Number((endEmpty - start).toFixed(2)) };
      }
      candidates = candidates === null ? posting : intersectSortedArrays(candidates, posting);
      if (candidates.length === 0) {
        const endEmpty = typeof performance !== 'undefined' ? performance.now() : Date.now();
        return { hits: [], totalMatched: 0, tookMs: Number((endEmpty - start).toFixed(2)) };
      }
    }
  }

  const matched: Array<{ entry: IndexedCourseEntry; score: number }> = [];
  const totalPool = candidates ? candidates.length : index.entries.length;

  for (let i = 0; i < totalPool; i++) {
    const entry = candidates ? index.entries[candidates[i]] : index.entries[i];
    const rec = entry.record;

    if (params.day !== undefined && rec.day !== params.day) continue;
    if (params.period !== undefined && rec.period !== params.period) continue;

    if (normTagFilter) {
      const hasTag =
        rec.tags.includes(tagFilter) ||
        entry.normTags.some((t) => t === normTagFilter) ||
        (tagFilter === '#持込可' &&
          (rec.tags.some((t) => t.includes('持込可')) ||
            rec.examInfo.includes('持込可') ||
            rec.examInfo.includes('持ち込み可')));
      if (!hasTag) continue;
    }

    if (v10Filter === 'rakutan' && !entry.isRakutan) continue;
    if (v10Filter === 'no_exam' && !entry.isNoExam) continue;
    if (v10Filter === 'online' && !entry.isOnline) continue;

    let score = 0;
    if (terms.length > 0) {
      let allMatched = true;
      for (const term of terms) {
        if (entry.normCode === term) {
          score += 120;
        } else if (entry.normTitle.startsWith(term)) {
          score += 75;
        } else if (entry.normTitle.includes(term)) {
          score += 45;
        } else if (entry.normProf.includes(term)) {
          score += 38;
        } else if (entry.normAll.includes(term)) {
          score += 16;
        } else {
          allMatched = false;
          break;
        }
      }
      if (!allMatched) continue;
    }

    matched.push({ entry, score });
  }

  matched.sort((a, b) => {
    if (terms.length > 0 && b.score !== a.score) return b.score - a.score;
    if (sortBy === 'rakutan') return b.entry.record.easinessRating - a.entry.record.easinessRating;
    if (sortBy === 'fulfillment') return b.entry.record.fulfillmentRating - a.entry.record.fulfillmentRating;
    if (sortBy === 'reviews') return b.entry.record.reviewCount - a.entry.record.reviewCount;
    return b.entry.record.overallRating - a.entry.record.overallRating;
  });

  const hits: CourseSearchHit[] = matched.slice(0, limit).map((m) => ({
    courseCode: m.entry.record.courseCode,
    score: m.score,
  }));

  const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    hits,
    totalMatched: matched.length,
    tookMs: Number((end - start).toFixed(2)),
  };
}
