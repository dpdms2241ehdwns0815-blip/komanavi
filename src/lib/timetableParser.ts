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

// Production static bundles route default AI calls via Supabase Edge Functions so keys are never shipped client-side.
const APP_DEFAULT_GEMINI_KEY =
  process.env.NODE_ENV !== 'production' ? (process.env.NEXT_PUBLIC_GEMINI_API_KEY ?? '') : '';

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
  '６': '6',
};

function normalizeDigits(s: string): string {
  return s.replace(/[１-６]/g, (ch) => ZENKAKU_NUM_MAP[ch] ?? ch);
}

function inferCategory(title: string): CourseCategory {
  if (/english|英語|中国語|韓国語|ドイツ語|フランス語|語学/i.test(title)) return '外国語';
  if (/ゼミ|演習|必修|憲法|民法|刑法|アルゴリズム/.test(title)) return '専門必修';
  if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
  return '専門選択';
}

/**
 * Downscales large phone screenshots to <=1400px JPEG for fast, accurate Vision parsing.
 */
async function compressImageFileToDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });

  if (typeof window === 'undefined' || !rawUrl.startsWith('data:image/')) return rawUrl;

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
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
  const maxPages = Math.min(pdf.numPages, 6);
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
 * Renders the first page of a scanned/table PDF into a JPEG data URL so Vision AI can read it.
 */
export async function renderPdfFirstPageToDataUrl(file: File): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.8 });

    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1600, Math.round(viewport.width));
    canvas.height = Math.min(1600, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  }
}

/**
 * Parses timetable entries from generalized university portal text / PDF text / CSV.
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
 * Runs real Vision extraction on a compressed image or rendered PDF page.
 * Order: 1) User BYOK Vision -> 2) Supabase Edge Function `parse-timetable` (App Gemini Secret) -> 3) Client App Gemini Key.
 * Never fabricates fake courses on failure.
 */
export async function extractTimetableFromDataUrl(
  imageDataUrl: string,
  fileName: string,
  byok?: { provider: ByokAiProvider; apiKey: string }
): Promise<{
  courses: ParsedCourseDraft[];
  source: 'user-byok-vision' | 'app-vision' | 'failed';
  error?: string;
}> {
  if (!imageDataUrl) {
    return { courses: [], source: 'failed', error: '画像データを読み込めませんでした。' };
  }

  if (byok?.apiKey?.trim()) {
    const visionCourses = await extractTimetableWithByokVision({
      provider: byok.provider,
      apiKey: byok.apiKey,
      imageDataUrl,
    });
    if (visionCourses && visionCourses.length > 0) {
      return { courses: visionCourses, source: 'user-byok-vision' };
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.functions.invoke('parse-timetable', {
        body: { imageDataUrl, fileName },
      });
      if (!error && data?.ok && Array.isArray(data?.courses) && data.courses.length > 0) {
        return { courses: data.courses as ParsedCourseDraft[], source: 'app-vision' };
      }
      if (!error && data && data.ok === false && typeof data.error === 'string' && data.error.trim()) {
        return { courses: [], source: 'failed', error: data.error };
      }
    } catch {
      // Continue to direct App Gemini fallback if configured
    }
  }

  if (APP_DEFAULT_GEMINI_KEY) {
    const appVision = await extractTimetableWithByokVision({
      provider: 'gemini',
      apiKey: APP_DEFAULT_GEMINI_KEY,
      imageDataUrl,
    });
    if (appVision && appVision.length > 0) {
      return { courses: appVision, source: 'app-vision' };
    }
  }

  return {
    courses: [],
    source: 'failed',
    error:
      '時間割画像から講義枠を自動検出できませんでした。全体が鮮明に写ったスクリーンショットを選ぶか、「ポータル文字列を貼付」をご利用ください。',
  };
}

export async function extractTimetableFromImage(
  file: File,
  byok?: { provider: ByokAiProvider; apiKey: string }
): Promise<{
  courses: ParsedCourseDraft[];
  source: 'user-byok-vision' | 'app-vision' | 'failed';
  error?: string;
}> {
  const dataUrl = await compressImageFileToDataUrl(file).catch(() => '');
  return extractTimetableFromDataUrl(dataUrl, file.name, byok);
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
