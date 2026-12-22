import { getTimetableColorSpec, normalizeTimetableColorIdx, pickDistinctDayColor } from '@/data/constants';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { buildGuestAiHeaders } from './guestSession';
import type { ByokAiProvider, CourseCategory, TimetableCourse } from '@/types/komanavi';

export interface TimetableImagePreprocessPerf {
  preprocessMs: number;
  width: number;
  height: number;
  kb: number;
}

export let lastImagePreprocessPerf: TimetableImagePreprocessPerf | null = null;

function recordPreprocessPerf(startMs: number, width: number, height: number, dataUrl: string): void {
  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const comma = dataUrl.indexOf(',');
  const b64Len = comma >= 0 ? dataUrl.length - comma - 1 : dataUrl.length;
  lastImagePreprocessPerf = {
    preprocessMs: Number((endMs - startMs).toFixed(1)),
    width,
    height,
    kb: Number(((b64Len * 0.75) / 1024).toFixed(1)),
  };
}

export interface ParsedCourseDraft {
  day: number; // 0..5 (Mon..Sat)
  period: number; // 1..6
  spanPeriods?: number;
  name: string;
  room: string;
  prof: string;
  credits: number;
  category: CourseCategory;
  colorIdx: number;
  courseCode?: string;
  confidence?: number;
}


export const SAMPLE_TIMETABLE_COURSES: ParsedCourseDraft[] = [
  { day: 0, period: 1, name: '基礎マクロ経済学', room: '1号館 101', prof: '伊藤 健二', credits: 2, category: '専門必修', colorIdx: 0 },
  { day: 1, period: 2, name: 'Academic Writing', room: '2号館 203', prof: 'M. Smith', credits: 2, category: '外国語', colorIdx: 1 },
  { day: 2, period: 3, name: 'データサイエンス基礎', room: '情報棟 A室', prof: '佐々木 美咲', credits: 2, category: '教養', colorIdx: 3 },
  { day: 3, period: 2, name: '民法総則Ⅰ', room: '3号館 302', prof: '高木 誠', credits: 2, category: '専門必修', colorIdx: 4 },
  { day: 4, period: 3, name: '現代メディア社会論', room: '4号館 405', prof: '渡辺 直樹', credits: 2, category: '専門選択', colorIdx: 6 },
];

export const SAMPLE_TIMETABLE_IMAGE_SIZE = { width: 760, height: 480 } as const;

/**
 * Generates a realistic Japanese university portal timetable screenshot as a PNG data URL
 * so users (and the interactive tutorial) can test AI timetable auto-recognition immediately.
 */
export function buildSampleTimetableImageDataUrl(uniName = '履修ポータル'): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  const { width: W, height: H } = SAMPLE_TIMETABLE_IMAGE_SIZE;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Header bar
  ctx.fillStyle = '#191F28';
  ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(`${uniName} · 2026年度 春学期 履修登録確認表（サンプル画像）`, 20, 29);

  const gx = 20;
  const gy = 62;
  const gw = W - 40;
  const gh = H - 80;
  const leftW = 54;
  const topH = 34;
  const colW = (gw - leftW) / 5;
  const rowH = (gh - topH) / 5;
  const days = ['月', '火', '水', '木', '金'];

  ctx.fillStyle = '#F2F4F6';
  ctx.fillRect(gx, gy, gw, topH);
  ctx.fillRect(gx, gy, leftW, gh);

  ctx.strokeStyle = '#D1D6DB';
  ctx.lineWidth = 1;
  ctx.strokeRect(gx, gy, gw, gh);

  ctx.fillStyle = '#191F28';
  ctx.font = 'bold 13px sans-serif';
  for (let d = 0; d < 5; d++) {
    const x = gx + leftW + d * colW;
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x, gy + gh);
    ctx.stroke();
    ctx.fillText(`${days[d]}曜`, x + colW / 2 - 14, gy + 22);
  }

  for (let p = 0; p < 5; p++) {
    const y = gy + topH + p * rowH;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + gw, y);
    ctx.stroke();
    ctx.fillStyle = '#191F28';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`${p + 1}限`, gx + 15, y + rowH / 2 + 5);
  }

  SAMPLE_TIMETABLE_COURSES.forEach((c) => {
    const cx = gx + leftW + c.day * colW + 4;
    const cy = gy + topH + (c.period - 1) * rowH + 4;
    const cw = colW - 8;
    const ch = rowH - 8;
    ctx.fillStyle = getTimetableColorSpec(c.colorIdx).bg;
    ctx.fillRect(cx, cy, cw, ch);
    ctx.strokeStyle = '#8B95A1';
    ctx.strokeRect(cx, cy, cw, ch);

    ctx.fillStyle = '#191F28';
    ctx.font = 'bold 11.5px sans-serif';
    ctx.fillText(c.name.slice(0, 10), cx + 6, cy + 20);
    ctx.fillStyle = '#4E5968';
    ctx.font = '10.5px sans-serif';
    ctx.fillText(`${c.prof} · ${c.credits}単位`, cx + 6, cy + 38);
    ctx.fillText(c.room, cx + 6, cy + 54);
  });

  return canvas.toDataURL('image/png');
}

const DAY_CHAR_TO_IDX: Record<string, number> = {
  月: 0,
  火: 1,
  水: 2,
  木: 3,
  金: 4,
  土: 5,
  mon: 0,
  tue: 1,
  wed: 2,
  thu: 3,
  fri: 4,
  sat: 5,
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
  if (/english|writing|英語|中国語|韓国語|ドイツ語|フランス語|語学/i.test(title)) return '外国語';
  if (/ゼミ|演習|必修|憲法|民法|刑法|アルゴリズム|マクロ経済/.test(title)) return '専門必修';
  if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
  return '専門選択';
}

function encodeCanvasOptimizedDataUrl(canvas: HTMLCanvasElement, quality = 0.82): string {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) return webp;
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Downscales phone screenshots up to 1280px WebP (0.82, JPEG fallback) with EXIF orientation
 * auto-correction via `createImageBitmap({ imageOrientation: 'from-image' })`,
 * freeing bitmap & canvas backing memory immediately to prevent iOS OOM.
 */
const MAX_OCR_IMAGE_BYTES = 24 * 1024 * 1024;
let imageDecodeQueue: Promise<void> = Promise.resolve();

export function compressImageFileToDataUrl(file: File, maxDim = 1280): Promise<string> {
  if (!file || file.size <= 0 || file.size > MAX_OCR_IMAGE_BYTES) return Promise.resolve('');
  let release!: () => void;
  const previous = imageDecodeQueue;
  imageDecodeQueue = new Promise<void>((resolve) => { release = resolve; });
  return previous.then(() => compressImageFileToDataUrlInternal(file, maxDim)).finally(release);
}

async function compressImageFileToDataUrlInternal(rawFile: File, maxDim: number): Promise<string> {
  if (typeof window === 'undefined') return '';
  const preprocessStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  let file = rawFile;
  const rawMime = (rawFile.type || '').split(';', 1)[0].trim().toLowerCase();
  if (rawMime !== 'image/webp' && rawMime !== 'image/jpeg' && rawMime !== 'image/png') {
    try {
      const { prepareBrowserRenderableImageFile } = await import('@/lib/media/imageFileSupport');
      file = await prepareBrowserRenderableImageFile(rawFile);
    } catch {
      return '';
    }
  }

  // Preferred path: EXIF-aware decode via createImageBitmap without full intermediate dataURL bloat.
  // Only pass `resizeWidth` for large (>=1.5MB) files so small/portrait images are never upscaled.
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap =
        file.size >= 1_500_000
          ? await createImageBitmap(file, {
              imageOrientation: 'from-image',
              resizeWidth: maxDim,
              resizeQuality: 'high',
            })
          : await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, maxDim / Math.max(1, bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(bitmap, 0, 0, w, h);
        const out = encodeCanvasOptimizedDataUrl(canvas, 0.82);
        recordPreprocessPerf(preprocessStartMs, w, h, out);
        canvas.width = 0;
        canvas.height = 0;
        bitmap.close();
        return out;
      }
      bitmap.close();
    } catch {
      bitmap?.close();
    }
  }

  // Fallback path using ObjectURL (avoids duplicating giant 48MP raw data URLs in JS heap)
  const objectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(file)
    : '';
  if (objectUrl) {
    try {
      return await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(1, img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            resolve('');
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const out = encodeCanvasOptimizedDataUrl(canvas, 0.82);
          recordPreprocessPerf(preprocessStartMs, w, h, out);
          canvas.width = 0;
          canvas.height = 0;
          URL.revokeObjectURL(objectUrl);
          resolve(out);
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve('');
        };
        img.src = objectUrl;
      });
    } catch {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });

  if (!rawUrl) return '';
  const normalizedRawUrl = rawUrl.replace(/^data:image\/jpg;/i, 'data:image/jpeg;');

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(1, img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(/^data:image\/(?:jpeg|png|webp);base64,/i.test(normalizedRawUrl) ? normalizedRawUrl : '');
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const out = encodeCanvasOptimizedDataUrl(canvas, 0.84);
      recordPreprocessPerf(preprocessStartMs, w, h, out);
      canvas.width = 0;
      canvas.height = 0;
      resolve(out);
    };
    img.onerror = () => resolve(/^data:image\/(?:jpeg|png|webp);base64,/i.test(normalizedRawUrl) ? normalizedRawUrl : '');
    img.src = normalizedRawUrl;
  });
}

/**
 * Extracts raw text from PDF on-device using pdfjs-dist (up to maxPages),
 * preserving visual line breaks via Y-baseline shifts and `hasEOL`.
 */
export async function extractTextFromPdfFile(file: File, maxPagesLimit = 8): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  const pages: string[] = [];
  const maxPages = Math.min(pdf.numPages, maxPagesLimit);
  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const pageLines: string[] = [];
    let currentLine: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = String(item.str ?? '').trim();
      const y = Array.isArray((item as { transform?: unknown }).transform)
        ? Number((item as { transform: number[] }).transform[5])
        : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.length > 0) {
          pageLines.push(currentLine.join(' '));
          currentLine = [];
        }
      }
      if (str) currentLine.push(str);
      if (y !== null) lastY = y;
      if ('hasEOL' in item && item.hasEOL && currentLine.length > 0) {
        pageLines.push(currentLine.join(' '));
        currentLine = [];
      }
    }
    if (currentLine.length > 0) pageLines.push(currentLine.join(' '));
    pages.push(`[p.${p}]\n${pageLines.join('\n')}`);
  }
  return pages.join('\n');
}

/**
 * Renders the first page of a scanned/table PDF into a crisp white-backed JPEG data URL for Vision AI.
 */
export async function renderPdfFirstPageToDataUrl(file: File): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const preprocessStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    const page = await pdf.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(2.2, 1440 / Math.max(1, baseVp.width, baseVp.height));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const out = canvas.toDataURL('image/jpeg', 0.86);
    recordPreprocessPerf(preprocessStartMs, canvas.width, canvas.height, out);
    canvas.width = 0;
    canvas.height = 0;
    return out;
  } catch {
    return null;
  }
}

export function parseTimetableFromText(rawText: string): ParsedCourseDraft[] {
  const normalized = normalizeDigits(rawText)
    .replace(/\[p\.\d+\]\s*/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/([月火水木金土])\s*曜日?\s*([1-6])\s*限?/g, '\n$1$2 ')
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat)\s*([1-6])\b/gi, '\n$1$2 ');

  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const results: ParsedCourseDraft[] = [];
  const seenSlots = new Set<string>();

  for (const line of lines) {
    const slotMatch = line.match(/(?:^|[\s,|(])([月火水木金土]|Mon|Tue|Wed|Thu|Fri|Sat)\s*[-・/]?\s*(1[0-4]|[1-9])(?:[-〜~](1[0-4]|[1-9]))?(?:限|コマ)?(?=$|[\s,|:：])/i);
    if (!slotMatch) continue;

    const dayKey = slotMatch[1].toLowerCase();
    const day = DAY_CHAR_TO_IDX[dayKey] ?? 0;
    const period = Number(slotMatch[2]);
    const endPeriod = slotMatch[3] ? Math.max(period, Math.min(14, Number(slotMatch[3]))) : period;
    const spanPeriods = endPeriod - period + 1;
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
      ...(spanPeriods > 1 ? { spanPeriods } : {}),
      name,
      room: roomPart ?? '未定',
      prof: profPart ?? '担当教員',
      credits,
      category: inferCategory(name),
      colorIdx: pickDistinctDayColor(results, day, [], {
        period,
        spanPeriods,
        seedKey: name,
      }),
    });
  }

  return results;
}

/**
 * Uses the supplied personal key, or calls the authenticated Edge Function if no key was entered.
 */
export interface TimetableVisionPerf {
  preprocess_ms: number;
  image_resolution: string;
  image_kb: number;
  vision_api_ms: number;
  model_used: string;
  extracted_count: number;
}

export async function extractTimetableFromDataUrl(
  imageDataUrl: string,
  byok?: { provider: ByokAiProvider; apiKey: string },
  options?: { sample?: boolean; userEmail?: string }
): Promise<{
  courses: ParsedCourseDraft[];
  source: 'user-byok-vision' | 'app-vision' | 'sample-vision' | 'failed';
  error?: string;
  perf?: TimetableVisionPerf;
}> {
  if (!imageDataUrl) {
    return { courses: [], source: 'failed', error: '画像データを読み込めませんでした。' };
  }

  const visionStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const basePrePerf = lastImagePreprocessPerf ?? { preprocessMs: 0, width: 0, height: 0, kb: 0 };
  const commaIdx = imageDataUrl.indexOf(',');
  const b64Len = commaIdx >= 0 ? imageDataUrl.length - commaIdx - 1 : imageDataUrl.length;
  const fallbackKb = Number(((b64Len * 0.75) / 1024).toFixed(1));
  const buildPerf = (modelUsed: string, count: number): TimetableVisionPerf => ({
    preprocess_ms: basePrePerf.preprocessMs,
    image_resolution: basePrePerf.width > 0 ? `${basePrePerf.width}x${basePrePerf.height}` : 'dataurl',
    image_kb: basePrePerf.kb > 0 ? basePrePerf.kb : fallbackKb,
    vision_api_ms: Number(
      ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - visionStartMs).toFixed(1)
    ),
    model_used: modelUsed,
    extracted_count: count,
  });

  if (options?.sample) {
    const sample = SAMPLE_TIMETABLE_COURSES.map((c) => ({ ...c }));
    return {
      courses: sample,
      source: 'sample-vision',
      perf: buildPerf('sample-vision', sample.length),
    };
  }

  let capturedError: string | null = null;
  // Timetable OCR always routes through the Application Built-in API (never personal BYOK keys).
  void byok;

  const client = supabase;
  if (isSupabaseConfigured && client) {
    try {
      const guestHeaders = await buildGuestAiHeaders({ client, requireTurnstile: true });
      const { data, error } = await withRequestTimeout(35_000, (signal) =>
        client.functions.invoke('parse-timetable', {
          body: {
            imageDataUrl,
            ...(options?.userEmail ? { userEmail: options.userEmail } : {}),
          },
          ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
          signal,
        }));
      if (!error && data?.ok && Array.isArray(data?.courses) && data.courses.length > 0) {
        const list = data.courses as ParsedCourseDraft[];
        return {
          courses: list,
          source: 'app-vision',
          perf: buildPerf(String(data.model ?? 'edge:parse-timetable'), list.length),
        };
      }
      let response: Record<string, unknown> | null = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      if (error instanceof FunctionsHttpError) {
        const ctx = error.context as { clone?: () => { json: () => Promise<unknown> }; json?: () => Promise<unknown> } | undefined;
        const target = ctx && typeof ctx.clone === 'function' ? ctx.clone() : ctx;
        if (target && typeof target.json === 'function') {
          response = (await target.json().catch(() => null)) as Record<string, unknown> | null;
        }
      }
      if (typeof response?.error === 'string' && response.error.trim()) {
        capturedError = response.error;
      } else if (error) {
        capturedError = '時間割AI解析に接続できませんでした。通信状況を確認して再試行してください。';
      }
    } catch (error) {
      capturedError = error instanceof DOMException && error.name === 'TimeoutError'
        ? '時間割AI解析がタイムアウトしました。画像を切り抜くか文字列貼付をお試しください。'
        : '時間割AI解析に接続できませんでした。通信状況を確認して再試行してください。';
    }
  }

  return {
    courses: [],
    source: 'failed',
    error:
      capturedError ||
      '時間割画像から講義枠を検出できませんでした。全体が鮮明に写ったスクリーンショットを選ぶか、「ポータル文字列を貼付」をご利用ください。',
    perf: buildPerf('failed', 0),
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
    colorIdx: normalizeTimetableColorIdx(draft.colorIdx),
    grade: 'A+',
    category: draft.category,
    absences: 0,
    examInfo: 'シラバス準拠',
    reviews: [],
  };
}
