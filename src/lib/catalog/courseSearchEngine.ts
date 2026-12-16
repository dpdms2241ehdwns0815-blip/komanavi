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
  faculty?: string;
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
  facultyFilter?: string;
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

const UNSET_FACULTY_LABELS = new Set([
  '',
  '未設定',
  '学部未設定',
  '全学部',
  'その他',
  '在学生',
  'ob/og',
  '卒業生',
]);

const NAMED_FACULTY_SUFFIX_RE = /(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?$/;
const UNDERGRAD_FACULTY_SUFFIX_RE = /(?:学部|学群|学域|学類|学院|学環)(?:第一部|第二部)?$/;
const GRAD_FACULTY_SUFFIX_RE = /研究科$/;
const FACULTY_LIKE_UNIT_RE =
  /(?:学部|学群|学域|研究科|学類|学院|学環|学科|専攻|全学|共通|教養|課程|センター|科目|教育|外国語|語学|教職|資格|免許)/;
const FACULTY_PROSE_NOISE_RE = /(?:[。！]|本科目|ている|ています|開講して|ください|について|講義内容)/;

const ALWAYS_OPEN_FACULTY_RE =
  /全学|全学部|共通教育|一般教育|基礎教育|基盤教育|総合教育|教養教育|言語教育|国際教育|他学部|オープン|自由|初年次|教職|資格|免許|glp|グローバル教育/i;

const NON_FACULTY_OPEN_RE =
  /共通|教養|語学|外国語|スポーツ|保健体育|キャリア|リベラルアーツ/i;

const UNIT_SPLIT_LEFT_RE = /(?:学部|学群|学域|研究科|学類|学院|学環|課程|センター|科目)(?:第一部|第二部)?$/;
const PURE_LATIN_RE = /^[A-Za-z0-9\s&.,\-()'’/:]+$/;
const NOISE_GENERIC_TOKEN_RE = /^(?:学部|研究科|大学院|大学|その他|未設定)$/;

/**
 * Splits a raw multi-faculty string from any Japanese university syllabus into clean, deduplicated units
 * without breaking single faculty names that contain a middle dot (e.g. `デザイン・アート学部`).
 */
export function splitFacultyTokens(raw?: string | null): string[] {
  if (!raw) return [];
  const normalized = String(raw).normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  // Split on top-level delimiters outside parentheses: `,`, `、`, `/`, `;`, newline
  const rawChunks: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '(' || ch === '（' || ch === '【') {
      depth++;
      buf += ch;
    } else if ((ch === ')' || ch === '）' || ch === '】') && depth > 0) {
      depth--;
      buf += ch;
    } else if (depth === 0 && (ch === ',' || ch === '、' || ch === '/' || ch === ';' || ch === '\n')) {
      if (buf.trim()) rawChunks.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) rawChunks.push(buf.trim());

  const splitMiddleDots = (chunk: string): string[] => {
    const cleaned = chunk
      .replace(/^【[^】]{1,16}】\s*/, '')
      .replace(/^\(\d+\)\s*/, '')
      .replace(/^\d{1,3}\s+/, '')
      .trim();
    if (!cleaned) return [];
    const parts = cleaned.split(/[・･]/);
    if (parts.length <= 1) return [cleaned];
    const out: string[] = [];
    let current = parts[0].trim();
    for (let i = 1; i < parts.length; i++) {
      const next = parts[i].trim();
      if (!next) continue;
      // Split only when the left side already forms a complete unit (e.g. `法学部・法学研究科`),
      // preserving compound names like `デザイン・アート学部` or `グローバル・コミュニケーション学部`.
      const leftNoParen = current.replace(/[（(][^）)]*[）)]/g, '').trim();
      if (UNIT_SPLIT_LEFT_RE.test(leftNoParen)) {
        out.push(current);
        current = next;
      } else {
        current = `${current}・${next}`;
      }
    }
    if (current) out.push(current);
    return out;
  };

  const expanded: string[] = [];
  for (const chunk of rawChunks) {
    for (const piece of splitMiddleDots(chunk)) {
      const t = piece.trim();
      if (t) expanded.push(t);
    }
  }

  const hasJapaneseToken = expanded.some((t) => !PURE_LATIN_RE.test(t));
  const hasSpecificFaculty = expanded.some((t) => !NOISE_GENERIC_TOKEN_RE.test(t));

  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of expanded) {
    if (hasJapaneseToken && PURE_LATIN_RE.test(token)) continue;
    if (hasSpecificFaculty && NOISE_GENERIC_TOKEN_RE.test(token)) continue;
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(token);
  }
  return result;
}

function matchesSingleFacultyToken(cleanToken: string, cleanStudent: string, studentStem: string): boolean {
  if (!cleanToken || !cleanStudent) return false;
  const studentIsUndergrad = UNDERGRAD_FACULTY_SUFFIX_RE.test(cleanStudent);
  const tokenIsGradOnly = GRAD_FACULTY_SUFFIX_RE.test(cleanToken);
  if (studentIsUndergrad && tokenIsGradOnly) return false;

  if (cleanToken === cleanStudent || cleanToken.startsWith(cleanStudent)) return true;
  if (studentStem.length >= 2 && cleanToken.startsWith(studentStem)) return true;
  if (studentStem.length === 1 && (cleanToken.startsWith(`${studentStem}学`) || cleanToken === `${studentStem}学院`)) {
    return true;
  }
  return false;
}

/**
 * Formats a course's faculty label compactly for UI badges:
 * - Single faculty -> `法学部`
 * - Multi-faculty -> `{primary} ほか{N}学部` (prioritizing `studentFaculty` when present)
 * - Universal common labels -> `全学共通` / concise label without noisy counts
 * - Scraped prose notes that are not faculty names -> `''`
 */
export function formatFacultyBadgeLabel(rawFaculty?: string | null, studentFaculty?: string | null): string {
  const tokens = splitFacultyTokens(rawFaculty);
  if (tokens.length === 0) return '';

  // Suppress dirty non-faculty prose sentences scraped by some university portals
  if (FACULTY_PROSE_NOISE_RE.test(String(rawFaculty ?? '')) || !tokens.some((t) => FACULTY_LIKE_UNIT_RE.test(t))) {
    return '';
  }

  const compactSingle = (label: string): string => {
    const trimmed = label.trim();
    if (/^全学共通/.test(trimmed) && trimmed.length > 12) return '全学共通';
    if (trimmed.length > 16) {
      const noParen = trimmed.replace(/[（(][^）)]*[）)]/g, '').trim();
      if (noParen.length >= 2) return noParen.length > 18 ? `${noParen.slice(0, 17)}…` : noParen;
    }
    return trimmed;
  };

  // Universal common multi-tag strings like `全学共通科目/英語科目/教養教育科目` -> single concise label
  if (tokens.some((t) => /^(?:全学共通|全学教育|共通教育|全学部)/.test(t))) {
    const universal = tokens.find((t) => /^(?:全学共通|全学教育|共通教育|全学部)/.test(t)) ?? tokens[0];
    return compactSingle(universal);
  }

  if (tokens.length === 1) {
    return compactSingle(tokens[0]);
  }

  const cleanStudent = normalizeFacultyToken(studentFaculty);
  const studentStem = cleanStudent.replace(/(?:学部|学群|学域|研究科|学類|課程|学院|学環)(?:第一部|第二部)?$/, '');

  let primary =
    (cleanStudent
      ? tokens.find((t) => matchesSingleFacultyToken(normalizeFacultyToken(t), cleanStudent, studentStem))
      : undefined) ??
    tokens.find((t) => UNDERGRAD_FACULTY_SUFFIX_RE.test(normalizeFacultyToken(t))) ??
    tokens[0];

  const rest = tokens.filter((t) => t !== primary);
  primary = compactSingle(primary);
  if (rest.length === 0) return primary;

  const restAllGrad = rest.every((t) => GRAD_FACULTY_SUFFIX_RE.test(normalizeFacultyToken(t)));
  const anyNamedFaculty = tokens.some((t) => NAMED_FACULTY_SUFFIX_RE.test(normalizeFacultyToken(t)));
  const unit = restAllGrad ? '研究科' : anyNamedFaculty ? '学部' : '件';
  return `${primary} ほか${rest.length}${unit}`;
}

const JP_OPENING_FACULTY_RE =
  /(?:^|\s)([^\s「」『』（）()]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)の開講科目/;

const JP_CORE_FACULTY_RE =
  /(?:^|[\s、。])([^\s「」『』（）()、。]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)(?:コア講義|基幹科目|専門科目)/;

const PROF_FACULTY_RE =
  /^([^\s/／]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)\s*担当教員/;

const EN_OFFERED_BY_FACULTY_RE =
  /offered by\s+([^\s]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)\s+at\b/i;

const TITLE_PAREN_FACULTY_RE =
  /[（(]([^）)「」\s]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)/;

const TITLE_PREFIX_FACULTY_RE =
  /^([^\s「」（()]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)/;

const TAG_FACULTY_RE =
  /^#?([^\s#]+(?:学部|学群|学域|研究科|学類|学院|学環)(?:第一部|第二部)?)$/;

export interface CourseFacultySource {
  facultyName?: string | null;
  faculty?: string | null;
  courseCode?: string | null;
  title?: string | null;
  professor?: string | null;
  category?: string | null;
  tags?: readonly string[] | null;
  summary?: { jp?: string | null; en?: string | null } | null;
}

/**
 * Resolves a course's faculty label from explicit metadata or structured curated/syllabus fields
 * (summary, placeholder professor label, title, tags, and standard course code prefixes).
 */
export function resolveCourseFacultyName(course: CourseFacultySource): string | undefined {
  const explicit = String(course.facultyName ?? course.faculty ?? '').trim();
  if (explicit) return explicit;

  const jp = String(course.summary?.jp ?? '').trim();
  if (jp) {
    if (/全学共通|共通教育科目|教養教育科目/.test(jp)) return '全学共通';
    const jpMatch = JP_OPENING_FACULTY_RE.exec(jp) ?? JP_CORE_FACULTY_RE.exec(jp);
    if (jpMatch?.[1]) return jpMatch[1].trim();
  }

  const prof = String(course.professor ?? '').trim();
  if (prof) {
    if (/全学共通/.test(prof)) return '全学共通';
    const profMatch = PROF_FACULTY_RE.exec(prof);
    if (profMatch?.[1]) return profMatch[1].trim();
  }

  const en = String(course.summary?.en ?? '').trim();
  if (en) {
    if (/^General education course\b/i.test(en)) return '全学共通';
    const enMatch = EN_OFFERED_BY_FACULTY_RE.exec(en);
    if (enMatch?.[1]) return enMatch[1].trim();
  }

  const title = String(course.title ?? '').trim();
  if (title) {
    if (/全学共通|共通教育|総合科目|主題科目|高度教養/.test(title)) return '全学共通';
    const titleMatch = TITLE_PAREN_FACULTY_RE.exec(title) ?? TITLE_PREFIX_FACULTY_RE.exec(title);
    if (titleMatch?.[1]) return titleMatch[1].trim();
  }

  if (Array.isArray(course.tags)) {
    for (const rawTag of course.tags) {
      const tag = String(rawTag ?? '').trim();
      if (!tag) continue;
      if (/全学共通|共通教育/.test(tag)) return '全学共通';
      const tagMatch = TAG_FACULTY_RE.exec(tag);
      if (tagMatch?.[1]) return tagMatch[1].trim();
    }
  }

  const code = String(course.courseCode ?? '').trim().toUpperCase();
  const category = String(course.category ?? '').trim();
  if (code) {
    if (code.startsWith('ILAS-') || code.startsWith('GEN') || code.includes('-GEN') || code.startsWith('SEM')) {
      return '全学共通';
    }
    if (code.startsWith('LAW')) return '法学部';
    if (code.startsWith('ECN') || code.startsWith('ECON-')) return '経済学部';
    if (code.startsWith('BUS')) return '経営学部';
    if (code.startsWith('INF')) return '情報理工学部';
    if (code.startsWith('LET-')) return '文学部';
    if (code.startsWith('SCI-')) return '理学部';
    if (code.startsWith('HUM-')) return '総合人間学部';
    if (code.startsWith('WAS-POL')) return '政治経済学部';
    if (code.startsWith('ENG-') && category !== '外国語' && category !== '教養') {
      return category === '自由' ? '全学共通' : '工学部';
    }
    if (code.startsWith('ENG') || code.startsWith('DAT')) {
      return category === '教養' || category === '外国語' || category === '自由' ? '全学共通' : '情報理工学部';
    }
  }

  if (category === '教養' || category === '外国語' || category === '自由') {
    return '全学共通';
  }

  return undefined;
}

function normalizeFacultyToken(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .normalize('NFKC')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

export function isStudentFacultyFilterable(studentFaculty?: string | null): boolean {
  const norm = normalizeFacultyToken(studentFaculty);
  return norm.length > 0 && !UNSET_FACULTY_LABELS.has(norm);
}

/**
 * Determines whether a course is open to a student of `studentFaculty`:
 * - Always allows courses with no faculty tag or universal common/liberal-arts/language/teacher-cert labels
 * - Allows courses belonging to the student's own faculty (handling 学部 / 学科 / 研究科 / 学院 / 学環 cleanly without
 *   single-character false matches such as 理 matching 情報理工学部 or 心理学部, and without treating named faculties
 *   like スポーツ健康科学部 or 国際教養学部 as universal open courses)
 * - Excludes courses explicitly owned by another faculty
 */
export function matchesStudentFaculty(
  courseFaculty?: string | null,
  courseCategory?: string | null,
  studentFaculty?: string | null
): boolean {
  if (!isStudentFacultyFilterable(studentFaculty)) return true;
  if (courseFaculty && FACULTY_PROSE_NOISE_RE.test(courseFaculty)) return true;
  const tokens = splitFacultyTokens(courseFaculty);
  if (tokens.length === 0) return true;

  const cleanStudent = normalizeFacultyToken(studentFaculty);
  const studentStem = cleanStudent.replace(/(?:学部|学群|学域|研究科|学類|課程|学院|学環)(?:第一部|第二部)?$/, '');

  let hasRecognizedUnit = false;
  let allNamedDegreeFaculties = true;

  for (const token of tokens) {
    const cleanToken = normalizeFacultyToken(token);
    if (!cleanToken) continue;

    if (FACULTY_LIKE_UNIT_RE.test(cleanToken)) {
      hasRecognizedUnit = true;
    }

    const isNamedDegreeFaculty = NAMED_FACULTY_SUFFIX_RE.test(cleanToken);
    if (!isNamedDegreeFaculty) {
      allNamedDegreeFaculties = false;
    }

    if (cleanToken === '全学部') return true;
    if (!isNamedDegreeFaculty && (ALWAYS_OPEN_FACULTY_RE.test(cleanToken) || NON_FACULTY_OPEN_RE.test(cleanToken))) {
      return true;
    }

    if (matchesSingleFacultyToken(cleanToken, cleanStudent, studentStem)) {
      return true;
    }
  }

  // Do not falsely hide courses whose raw `faculty` field contains scraped non-faculty prose notes
  if (!hasRecognizedUnit) return true;

  // Only fall back to category when the faculty label itself isn't purely distinct named faculties
  if ((courseCategory === '教養' || courseCategory === '外国語') && !allNamedDegreeFaculties) {
    return true;
  }

  return false;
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
    const normFaculty = normalizeJapaneseSearchText(rec.faculty ?? '');
    const tags = Array.isArray(rec.tags) ? rec.tags : [];
    const normTags = tags.map((t) => normalizeJapaneseSearchText(t));
    const normExam = normalizeJapaneseSearchText(rec.examInfo);
    const normEval = normalizeJapaneseSearchText(rec.evalBreakdown);
    const normAll = `${normTitle} ${normProf} ${normCode} ${normRoom} ${normCampus} ${normFaculty} ${normTags.join(' ')} ${normExam}`;

    const isRakutan =
      rec.easinessRating >= 4.0 ||
      tags.some((t) => t.includes('楽単'));
    const isNoExam =
      tags.some((t) => t.includes('試験なし') || t.includes('テストなし')) ||
      normExam.includes('しけんなし') ||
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

    // Index primary searchable fields (title + professor + courseCode + campus + faculty + room + tags)
    const keys = extractIndexKeys(`${normTitle} ${normProf} ${normCode} ${normCampus} ${normFaculty} ${normRoom} ${normTags.join(' ')}`);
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
    if (params.facultyFilter && !matchesStudentFaculty(rec.faculty, rec.category, params.facultyFilter)) continue;

    if (normTagFilter) {
      const stripHash = (val: string) => val.replace(/^#/, '');
      const cleanTag = stripHash(tagFilter);
      const cleanNormTag = normalizeJapaneseSearchText(cleanTag);
      const hasTag =
        rec.tags.includes(tagFilter) ||
        rec.tags.some((t) => stripHash(t) === cleanTag) ||
        entry.normTags.some((t) => t === normTagFilter || t === cleanNormTag) ||
        (tagFilter === '#持込可' &&
          (rec.tags.some((t) => t.includes('持込可') || t.includes('持ち込み可')) ||
            rec.examInfo.includes('持込可') ||
            rec.examInfo.includes('持ち込み可'))) ||
        (tagFilter === '#出席重視' &&
          (rec.tags.some((t) => t.includes('出席重視')) ||
            rec.evalBreakdown.includes('平常点') ||
            rec.evalBreakdown.includes('出席'))) ||
        (tagFilter === '英語開講' &&
          rec.tags.some((t) => /^lang:/i.test(t) && t !== 'lang:日本語'));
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
    if (sortBy === 'rakutan') {
      const easA = a.entry.record.easinessRating > 0 ? a.entry.record.easinessRating : a.entry.isRakutan ? 4.0 : 0;
      const easB = b.entry.record.easinessRating > 0 ? b.entry.record.easinessRating : b.entry.isRakutan ? 4.0 : 0;
      return easB - easA;
    }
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
