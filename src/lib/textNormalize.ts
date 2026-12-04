/**
 * Japanese Campus & Syllabus Text Normalization + Absence Rule Parser
 * Handles NFKC width normalization, Roman numerals (Ⅰ..Ⅹ), Hiragana<->Katakana,
 * and syllabus attendance/absence regulations.
 */

const ROMAN_MAP: Record<string, string> = {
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
  'ⅶ': '7',
  'ⅷ': '8',
  'ⅸ': '9',
  'ⅹ': '10',
};

const KANJI_NUM_MAP: Record<string, string> = {
  '一': '1',
  '二': '2',
  '三': '3',
  '四': '4',
  '五': '5',
  '六': '6',
  '七': '7',
  '八': '8',
  '九': '9',
  '十': '10',
};

function katakanaToHiragana(str: string): string {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

/**
 * Normalizes text for Japanese university course / professor / board search:
 * 1. NFKC (full-width alphanumeric & half-width katakana -> standard form)
 * 2. Lowercase
 * 3. Roman numerals (Ⅰ..Ⅹ, ⅰ..ⅹ) & trailing ASCII I/II/III/IV/V -> 1..10
 * 4. Katakana -> Hiragana so カタカナ/ひらがな both match cleanly
 * 5. Removes whitespace & common middle-dot separators
 */
export function normalizeCourseSearchText(input: string): string {
  if (!input) return '';
  let s = input.normalize('NFKC').toLowerCase();

  // Map Unicode Roman numerals before NFKC or any leftover Roman glyphs
  s = s.replace(/[Ⅰ-Ⅹⅰ-ⅹ]/g, (ch) => ROMAN_MAP[ch] ?? ch);

  // Convert standalone ASCII Roman numeral suffixes like "民法II" or "英語 iii" -> arabic
  s = s.replace(/(^|[^a-z0-9])(viii|vii|vi|iv|iii|ii|ix|x|v|i)(?=$|[^a-z0-9])/gi, (full, pre, rom: string) => {
    const lower = rom.toLowerCase();
    const map: Record<string, string> = {
      i: '1',
      ii: '2',
      iii: '3',
      iv: '4',
      v: '5',
      vi: '6',
      vii: '7',
      viii: '8',
      ix: '9',
      x: '10',
    };
    return map[lower] ? `${pre}${map[lower]}` : full;
  });

  s = katakanaToHiragana(s);
  s = s.replace(/[\s　・･·\-‐―ー_／/()（）【】「」]+/g, '');
  return s;
}

/**
 * Matches multi-token normalized query against one or more searchable candidate strings.
 */
export function courseMatchesSearchQuery(
  fields: (string | undefined | null)[],
  rawQuery: string
): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;
  const tokens = trimmed
    .split(/[\s　]+/)
    .map((t) => normalizeCourseSearchText(t))
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const combined = fields
    .filter((f): f is string => Boolean(f))
    .map((f) => normalizeCourseSearchText(f))
    .join('|');

  return tokens.every((tok) => combined.includes(tok));
}

const EVAL_KEY_LABELS: Record<string, string> = {
  exam: '試験',
  final_exam: '期末試験',
  midterm: '中間試験',
  report: 'レポート',
  essay: 'レポート',
  attendance: '平常点・出席',
  participation: '平常点',
  quiz: '小テスト',
  presentation: '発表',
  other: 'その他',
};

/**
 * Safely coerces Supabase string or JSONB object/array fields (such as `eval_breakdown`,
 * `exam_info`, `attendance_policy`) into a clean human-readable Japanese string so
 * `.includes()` / `.match()` never throw TypeError at runtime.
 */
export function coerceCourseTextField(raw: unknown, fallback = '公開シラバス準拠'): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  if (Array.isArray(raw)) {
    const parts = raw
      .map((entry) => {
        if (typeof entry === 'string') return entry.trim();
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          const label = String(obj.item ?? obj.label ?? obj.name ?? obj.type ?? '').trim();
          const ratio = obj.ratio ?? obj.percent ?? obj.weight ?? obj.score;
          if (label && ratio !== undefined && ratio !== null) return `${label} ${ratio}%`;
          if (label) return label;
        }
        return '';
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(' / ') : fallback;
  }
  if (raw && typeof raw === 'object') {
    const entries = Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== 0)
      .map(([k, v]) => {
        const label = EVAL_KEY_LABELS[k.toLowerCase()] ?? k;
        if (typeof v === 'number') return `${label} ${v}%`;
        if (typeof v === 'string') return `${label}: ${v}`;
        return '';
      })
      .filter(Boolean);
    return entries.length > 0 ? entries.join(' / ') : fallback;
  }
  return fallback;
}

/**
 * Parses syllabus attendance/eval rules to determine dynamic per-course max allowed absences.
 * - Defaults to standard Japanese university threshold `4` (fail on 5th absence in 15-week term)
 *   whenever no explicit numeric limit is specified.
 */
export function inferCourseMaxAbsences(params: {
  explicitMax?: number | null;
  attendancePolicy?: unknown;
  evalBreakdown?: unknown;
  examInfo?: unknown;
  reviews?: string[];
  tags?: string[];
}): { maxAbsences: number; ruleSource: 'syllabus' | 'default' } {
  if (typeof params.explicitMax === 'number' && params.explicitMax >= 1 && params.explicitMax <= 10) {
    return { maxAbsences: params.explicitMax, ruleSource: 'syllabus' };
  }

  const corpus = [
    coerceCourseTextField(params.attendancePolicy, ''),
    coerceCourseTextField(params.evalBreakdown, ''),
    coerceCourseTextField(params.examInfo, ''),
    ...(params.reviews ?? []),
    ...(params.tags ?? []),
  ]
    .join(' ')
    .normalize('NFKC');

  if (!corpus.trim()) {
    return { maxAbsences: 4, ruleSource: 'default' };
  }

  // e.g. "4回欠席で即アウト", "欠席3回まで", "3回以上欠席で不可"
  const outAtMatch = corpus.match(/(?:欠席|休み)\s*([1-9])\s*回(?:以上)?で(?:即アウト|不可|落単|単位不可|失格)/);
  if (outAtMatch) {
    const outAt = Number(outAtMatch[1]);
    return { maxAbsences: Math.max(1, outAt - 1), ruleSource: 'syllabus' };
  }

  const kanjiOutMatch = corpus.match(/([1-9一二三四五六七八九])\s*回欠席で(?:即アウト|不可|落単)/);
  if (kanjiOutMatch) {
    const val = Number(KANJI_NUM_MAP[kanjiOutMatch[1]] ?? kanjiOutMatch[1]);
    if (!Number.isNaN(val)) return { maxAbsences: Math.max(1, val - 1), ruleSource: 'syllabus' };
  }

  const allowMatch = corpus.match(/欠席(?:上限|は)?\s*([1-9])\s*回(?:まで|以内)/);
  if (allowMatch) {
    return { maxAbsences: Number(allowMatch[1]), ruleSource: 'syllabus' };
  }

  // e.g. "出席2/3以上" or "出席率70%以上" across 15 weeks
  const pctMatch = corpus.match(/出席(?:率)?\s*(\d{2})\s*%/);
  if (pctMatch) {
    const reqPct = Number(pctMatch[1]) / 100;
    if (reqPct > 0.4 && reqPct < 1) {
      const allowed = Math.max(1, Math.floor(15 * (1 - reqPct)));
      return { maxAbsences: allowed, ruleSource: 'syllabus' };
    }
  }
  if (/2\s*\/\s*3|3分の2/.test(corpus)) {
    return { maxAbsences: 5, ruleSource: 'syllabus' };
  }
  if (/出席厳格|毎回出席|出席点重視/.test(corpus)) {
    return { maxAbsences: 3, ruleSource: 'syllabus' };
  }

  // Japanese university standard default: up to 4 absences in a 15-session semester
  return { maxAbsences: 4, ruleSource: 'default' };
}
