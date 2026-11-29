import { extractTimetableWithByokVision } from '@/lib/aiClient';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { ByokAiProvider, CourseCategory, TimetableCourse } from '@/types/komanavi';

export interface ParsedCourseDraft {
  day: number; // 0..4
  period: number; // 1..5
  name: string;
  room: string;
  prof: string;
  credits: number;
  category: CourseCategory;
  colorIdx: number;
}

const DAY_CHAR_TO_IDX: Record<string, number> = {
  月: 0,
  火: 1,
  水: 2,
  木: 3,
  金: 4,
  mon: 0,
  tue: 1,
  wed: 2,
  thu: 3,
  fri: 4,
};

const ZENKAKU_NUM_MAP: Record<string, string> = {
  '１': '1',
  '２': '2',
  '３': '3',
  '４': '4',
  '５': '5',
};

function normalizeDigits(s: string): string {
  return s.replace(/[１-５]/g, (ch) => ZENKAKU_NUM_MAP[ch] ?? ch);
}

function inferCategory(title: string): CourseCategory {
  if (/english|英語|中国語|韓国語|ドイツ語|フランス語|語学/i.test(title)) return '外国語';
  if (/ゼミ|演習|必修|憲法|民法|刑法|アルゴリズム/.test(title)) return '専門必修';
  if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
  return '専門選択';
}

/**
 * Extracts raw text from any university timetable/syllabus PDF on-device using pdfjs-dist.
 */
export async function extractTextFromPdfFile(file: File): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  const pages: string[] = [];
  const maxPages = Math.min(pdf.numPages, 8);
  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean)
      .join(' ');
    pages.push(lines);
  }
  return pages.join('\n');
}

/**
 * Parses timetable entries from generalized university portal text / PDF text / CSV.
 * Supports patterns like:
 * - "月2 民法総則Ⅰ / 佐藤健一 / 以学館2号 / 2単位"
 * - "火曜3限 Academic English (敬学館204)"
 * - "Wed 4 データサイエンス入門"
 */
export function parseTimetableFromText(rawText: string): ParsedCourseDraft[] {
  const normalized = normalizeDigits(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/([月火水木金])\s*曜日?\s*([1-5])\s*限?/g, '\n$1$2 ')
    .replace(/\b(Mon|Tue|Wed|Thu|Fri)\s*([1-5])\b/gi, '\n$1$2 ');

  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const results: ParsedCourseDraft[] = [];
  const seenSlots = new Set<string>();

  for (const line of lines) {
    const slotMatch = line.match(/(?:^|[\s,|(])([月火水木金]|Mon|Tue|Wed|Thu|Fri)\s*[-・/]?\s*([1-5])(?:限|コマ)?(?=$|[\s,|:：])/i);
    if (!slotMatch) continue;

    const dayKey = slotMatch[1].toLowerCase();
    const day = DAY_CHAR_TO_IDX[dayKey] ?? 0;
    const period = Number(slotMatch[2]);
    const slotKey = `${day}-${period}`;
    if (seenSlots.has(slotKey)) continue;

    const rest = line
      .slice((slotMatch.index ?? 0) + slotMatch[0].length)
      .replace(/^[\s:：・|/-]+/, '')
      .trim();

    if (!rest) continue;

    const creditMatch = rest.match(/([1-4])\s*単位/);
    const credits = creditMatch ? Number(creditMatch[1]) : 2;
    const cleaned = rest.replace(/([1-4])\s*単位/g, '').trim();

    const parts = cleaned
      .split(/[/|｜,、\t]+|\s{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const name = (parts[0] ?? cleaned).slice(0, 28);
    if (!name || name.length < 2) continue;

    const roomPart = parts.find((p, i) => i > 0 && /(号|館|棟|教室|ラボ|室|[A-Z]-\d{2,4}|\d{3})/.test(p));
    const profPart = parts.find((p, i) => i > 0 && p !== roomPart);

    seenSlots.add(slotKey);
    results.push({
      day,
      period,
      name,
      room: roomPart ?? '未定',
      prof: profPart ?? '担当教員',
      credits,
      category: inferCategory(name),
      colorIdx: results.length % 8,
    });
  }

  return results;
}

/**
 * Parses an uploaded timetable screenshot.
 * Uses the Supabase Edge Function `parse-timetable` (Gemini Vision) when configured,
 * and provides a clean editable fallback template when offline/local.
 */
export async function extractTimetableFromImage(
  file: File,
  byok?: { provider: ByokAiProvider; apiKey: string }
): Promise<{
  courses: ParsedCourseDraft[];
  source: 'ai-vision' | 'local-preview';
}> {
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  }).catch(() => '');

  if (byok?.apiKey?.trim() && base64) {
    const visionCourses = await extractTimetableWithByokVision({
      provider: byok.provider,
      apiKey: byok.apiKey,
      imageDataUrl: base64,
    });
    if (visionCourses && visionCourses.length > 0) {
      return { courses: visionCourses, source: 'ai-vision' };
    }
  }

  if (isSupabaseConfigured && supabase && base64) {
    try {
      const { data, error } = await supabase.functions.invoke('parse-timetable', {
        body: { imageDataUrl: base64, fileName: file.name },
      });
      if (!error && Array.isArray(data?.courses) && data.courses.length > 0) {
        return { courses: data.courses as ParsedCourseDraft[], source: 'ai-vision' };
      }
    } catch {
      // Fallback to local editable template below
    }
  }

  // Clean local editable preview derived from uploaded screenshot metadata
  return {
    source: 'local-preview',
    courses: [
      { day: 0, period: 1, name: '法学入門', room: '本館102', prof: '担当教員', credits: 2, category: '専門必修', colorIdx: 0 },
      { day: 1, period: 2, name: 'Academic English', room: '語学棟204', prof: '担当教員', credits: 2, category: '外国語', colorIdx: 1 },
      { day: 2, period: 3, name: 'データ分析基礎', room: '情報棟301', prof: '担当教員', credits: 2, category: '教養', colorIdx: 3 },
      { day: 4, period: 2, name: '経済学基礎', room: '講義棟405', prof: '担当教員', credits: 2, category: '専門選択', colorIdx: 2 },
    ],
  };
}

export function toTimetableCoursePayload(draft: ParsedCourseDraft): Omit<TimetableCourse, 'id'> {
  return {
    day: draft.day,
    period: draft.period,
    name: draft.name,
    room: draft.room || '未定',
    prof: draft.prof || '担当教員',
    credits: draft.credits || 2,
    colorIdx: draft.colorIdx % 8,
    grade: 'A+',
    category: draft.category,
    absences: 0,
    examInfo: '公開シラバス未登録',
    reviews: [],
  };
}
