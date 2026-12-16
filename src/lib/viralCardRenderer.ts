/**
 * Phase A5: Zero-Cost Organic Viral Engine
 *
 * Ultra-HD (1440x1800) KomaNavi Editorial App-Showcase PNG Renderer & Cross-Platform Save/Share Bridge.
 * - Uses official transparent /assets/brand/komanavi-logo.png brand mark & strict UI font parity.
 * - Zero async delays inside click handlers so Samsung Internet (Android) & iOS Safari preserve user-gesture downloads.
 */

import { TT_COLORS } from '@/data/constants';
import { resolvePublicAppOrigin } from '@/lib/appUrl';

interface AndroidFileSaverBridge {
  saveFile?: (options: {
    filename: string;
    mimeType?: string;
    dataUrlOrBase64?: string;
    showNativeToast?: boolean;
  }) => Promise<{ saved?: boolean }>;
  shareFile?: (options: {
    filename: string;
    mimeType?: string;
    dataUrlOrBase64?: string;
    title?: string;
    text?: string;
  }) => Promise<{ shared?: boolean }>;
}

function getAndroidFileSaverBridge(): AndroidFileSaverBridge | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: { FileSaver?: AndroidFileSaverBridge };
    };
  }).Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'android') return null;
  return cap.Plugins?.FileSaver ?? null;
}

export const VIRAL_CARD_IMAGE_SIZE = { width: 1080, height: 1350 } as const;

export type ViralLoopId =
  | 'timetable_card'     // #1 時間割シェアカード
  | 'free_slot_card'     // #4 空きコマ共有カード (legacy type retained for deep links)
  | 'course_review_card' // #5 講義評価・過去問ハイライトカード
  | 'campus_group_card'  // #6 3名以上キャンパス募集招待カード
  | 'gpa_milestone_card' // #8 GPA・単位達成マイルストーンカード
  | 'campus_rank_card';  // #9 キャンパス貢献ランク・マナー温度カード

export interface ViralCardInput {
  loopId: ViralLoopId;
  universityName: string;
  title: string;
  subtitle: string;
  metrics: Array<{ label: string; value: string }>;
  highlights: string[];
  highlightColors?: Array<{ bg: string; ink: string } | undefined>;
  planLabel?: string;
  footerNote?: string;
  shareParams?: Record<string, string>;
}

export interface ViralCardSpec {
  loopId: ViralLoopId;
  badgeText: string;
  topRightBadge: string;
  headline: string;
  subline: string;
  universityName: string;
  metrics: Array<{ label: string; value: string }>;
  highlights: string[];
  highlightColors?: Array<{ bg: string; ink: string } | undefined>;
  shareUrl: string;
  shareText: string;
  filename: string;
}

const LOOP_META: Record<ViralLoopId, { badge: string; prefix: string; utm: string }> = {
  timetable_card: { badge: '時間割プラン', prefix: 'timetable', utm: 'viral_timetable' },
  free_slot_card: { badge: 'キャンパスタイム', prefix: 'freeslots', utm: 'viral_freeslot' },
  course_review_card: { badge: '講義レビュー', prefix: 'course', utm: 'viral_review' },
  campus_group_card: { badge: '募集・グループチャット', prefix: 'group', utm: 'viral_group' },
  gpa_milestone_card: { badge: '成績・単位サマリー', prefix: 'gpa', utm: 'viral_gpa' },
  campus_rank_card: { badge: 'キャンパス記録', prefix: 'rank', utm: 'viral_rank' },
};

export const VIRAL_LOOP_IDS: ViralLoopId[] = [
  'timetable_card',
  'free_slot_card',
  'course_review_card',
  'campus_group_card',
  'gpa_milestone_card',
  'campus_rank_card',
];

const SHOWCASE_ACCENTS = [
  { bg: '#FFEEEE', ink: '#A51926' },
  { bg: '#F0FAF6', ink: '#027648' },
  { bg: '#E8F3FF', ink: '#194AA6' },
  { bg: '#F9F0FC', ink: '#65237B' },
  { bg: '#FFF3E0', ink: '#333D4B' },
];

export const KOMANAVI_UI_FONT_STACK =
  '"KomaNaviDeviceFont", "KomaNaviDeviceFontLatin", system-ui, -apple-system, BlinkMacSystemFont, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export const KOMANAVI_MINCHO_FONT_STACK =
  '"Noto Serif JP Variable", "Noto Serif JP", serif';

export const KOMANAVI_BRAND_FONT_STACK = '"Noto Sans JP Variable", "Noto Sans JP", sans-serif';
/** @deprecated Use KOMANAVI_BRAND_FONT_STACK. Kept for compatibility with existing imports. */
export const KOMANAVI_BRAND_SERIF_STACK = KOMANAVI_BRAND_FONT_STACK;

export function getLiveUiFontFamily(): string {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const bodyFont = window.getComputedStyle(document.body).fontFamily?.trim();
    if (bodyFont) return bodyFont;
    const varFont = window.getComputedStyle(document.documentElement).getPropertyValue('--font-sans')?.trim();
    if (varFont) return varFont;
  }
  return KOMANAVI_UI_FONT_STACK;
}

export function getMinchoFontFamily(): string {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const resolved = window
      .getComputedStyle(document.documentElement)
      .getPropertyValue('--font-mincho-family')
      ?.trim();
    if (resolved) return resolved;
  }
  return KOMANAVI_MINCHO_FONT_STACK;
}

const CARD_PRELOAD_SAMPLE_TEXT =
  '東京京都大阪北海道東北名古屋九州立命館早稲田慶應義塾筑波神戸一橋マイ時間割成績サマリーベスト上位履修科目数試算見込実績登録単位上限達成率評価基準秀優良記録GPA0123456789/.·-%ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzあいうえおかきくけこアイウエオカキクケココマナビ';

export async function ensureUiFontsReady(extraText = ''): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    const minchoFont = getMinchoFontFamily();
    const uiFont = getLiveUiFontFamily();
    const sampleText = extraText ? `${CARD_PRELOAD_SAMPLE_TEXT}${extraText}` : CARD_PRELOAD_SAMPLE_TEXT;
    await Promise.race([
      Promise.all([
        document.fonts.ready,
        document.fonts.load(`700 13.5px ${minchoFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`700 22px ${minchoFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`700 24px ${minchoFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`700 29px ${minchoFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`700 32px ${minchoFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`900 44px ${minchoFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`700 24px ${uiFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`800 32px ${uiFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`900 72px ${uiFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`900 37px ${uiFont}`, sampleText).catch(() => undefined),
        document.fonts.load(`700 40px ${KOMANAVI_BRAND_FONT_STACK}`, sampleText).catch(() => undefined),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
  } catch {
    // Fallback gracefully to system UI font
  }
}

const JAPANESE_KANA_CHAR_RE = /^[\u3040-\u309F\u30A1-\u30FA\u30FC-\u30FF\u31F0-\u31FF\uFF66-\uFF9F]$/;

export function isJapaneseKanaChar(ch: string): boolean {
  return JAPANESE_KANA_CHAR_RE.test(ch);
}

export function splitKanaRuns(text: string): Array<{ text: string; isKana: boolean }> {
  const chars = Array.from(text);
  if (chars.length === 0) return [];
  const runs: Array<{ text: string; isKana: boolean }> = [];
  let buf = chars[0];
  let curIsKana = isJapaneseKanaChar(chars[0]);
  for (let i = 1; i < chars.length; i += 1) {
    const ch = chars[i];
    const nextIsKana = isJapaneseKanaChar(ch);
    if (nextIsKana === curIsKana) {
      buf += ch;
    } else {
      runs.push({ text: buf, isKana: curIsKana });
      buf = ch;
      curIsKana = nextIsKana;
    }
  }
  runs.push({ text: buf, isKana: curIsKana });
  return runs;
}

export function toRegularKanaFontSpec(fontSpec: string): string {
  const trimmed = fontSpec.trim();
  const prefixWeightRe = /^((?:italic\s+|oblique\s+|small-caps\s+)*)(?:bold|bolder|[5-9]\d{2})\b/i;
  if (prefixWeightRe.test(trimmed)) {
    return trimmed.replace(prefixWeightRe, '$1400');
  }
  if (/^(?:italic\s+|oblique\s+|small-caps\s+)*(?:normal|lighter|[1-4]\d{2})\b/i.test(trimmed)) {
    return trimmed;
  }
  return `400 ${trimmed}`;
}

export function measureEditorialText(
  ctx: CanvasRenderingContext2D,
  text: string,
  keepKanaWeight = false
): { width: number; descent: number } {
  const runs = keepKanaWeight ? [{ text, isKana: false }] : splitKanaRuns(text);
  if (runs.length <= 1 && !runs[0]?.isKana) {
    const m = ctx.measureText(text);
    const visualSpan =
      m.actualBoundingBoxLeft !== undefined && m.actualBoundingBoxRight !== undefined
        ? Math.abs(m.actualBoundingBoxLeft) + Math.abs(m.actualBoundingBoxRight)
        : 0;
    return {
      width: Math.max(m.width, visualSpan),
      descent: m.actualBoundingBoxDescent || 0,
    };
  }
  const savedFont = ctx.font;
  const kanaFont = toRegularKanaFontSpec(savedFont);
  let totalWidth = 0;
  let maxDescent = 0;
  try {
    for (const run of runs) {
      ctx.font = run.isKana ? kanaFont : savedFont;
      const m = ctx.measureText(run.text);
      totalWidth += m.width;
      if ((m.actualBoundingBoxDescent || 0) > maxDescent) {
        maxDescent = m.actualBoundingBoxDescent || 0;
      }
    }
  } finally {
    ctx.font = savedFont;
  }
  return { width: totalWidth, descent: maxDescent };
}

export function measureEditorialTextWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  keepKanaWeight = false
): number {
  return measureEditorialText(ctx, text, keepKanaWeight).width;
}

export function fillEditorialText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts?: {
    maxWidth?: number;
    keepKanaWeight?: boolean;
    strokeNonKana?: { color: string; lineWidth: number; alpha: number; dx?: number; dy?: number };
  }
): void {
  const runs = opts?.keepKanaWeight ? [{ text, isKana: false }] : splitKanaRuns(text);
  if (runs.length === 0) return;
  if (runs.length === 1 && !runs[0].isKana && !opts?.strokeNonKana) {
    if (typeof opts?.maxWidth === 'number') {
      ctx.fillText(text, x, y, opts.maxWidth);
    } else {
      ctx.fillText(text, x, y);
    }
    return;
  }

  ctx.save();
  const baseFont = ctx.font;
  const kanaFont = toRegularKanaFontSpec(baseFont);
  const align = ctx.textAlign;
  const baseAlpha = ctx.globalAlpha;

  const measuredRuns = runs.map((run) => {
    ctx.font = run.isKana ? kanaFont : baseFont;
    return { ...run, width: ctx.measureText(run.text).width };
  });
  const totalWidth = measuredRuns.reduce((sum, r) => sum + r.width, 0);

  let drawX = x;
  let drawY = y;
  if (typeof opts?.maxWidth === 'number' && opts.maxWidth > 0 && totalWidth > opts.maxWidth) {
    ctx.translate(x, y);
    ctx.scale(opts.maxWidth / totalWidth, 1);
    drawX = 0;
    drawY = 0;
  }

  let cursorX = drawX;
  if (align === 'center') {
    cursorX = drawX - totalWidth / 2;
  } else if (align === 'right' || align === 'end') {
    cursorX = drawX - totalWidth;
  }

  ctx.textAlign = 'left';
  for (const run of measuredRuns) {
    ctx.font = run.isKana ? kanaFont : baseFont;
    ctx.globalAlpha = baseAlpha;
    ctx.fillText(run.text, cursorX, drawY);
    if (opts?.strokeNonKana && !run.isKana) {
      ctx.strokeStyle = opts.strokeNonKana.color;
      ctx.lineWidth = opts.strokeNonKana.lineWidth;
      ctx.globalAlpha = opts.strokeNonKana.alpha;
      ctx.strokeText(
        run.text,
        cursorX + (opts.strokeNonKana.dx ?? 0),
        drawY + (opts.strokeNonKana.dy ?? 0)
      );
    }
    cursorX += run.width;
  }
  ctx.restore();
}

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;
let cachedLogoEl: HTMLImageElement | null = null;
let cachedTemplatePromise: Promise<HTMLImageElement | null> | null = null;
let cachedTemplateEl: HTMLImageElement | null = null;
let cachedCleanCrayonLayer: HTMLCanvasElement | null = null;
let cachedPaperGrain: HTMLCanvasElement | null = null;

/** Pre-warm logo, sketch frame template, and Google Mincho font early so share card generation feels instant */
export function prewarmViralCardAssets(): void {
  if (typeof window === 'undefined') return;
  void loadBrandLogoImage();
  void loadSketchTemplateImage();
  void ensureUiFontsReady();
}

/** Share-card geometry: crayon frame enlarged around center and pulled up so content fills the card */
// The capsule spans 211 pixels in the 927-pixel visual reference.
const EDITORIAL_ISLAND_WIDTH_RATIO = 211 / 927;
const EDITORIAL_FRAME_SCALE = 1.04;
const EDITORIAL_FRAME_TOP = 0.105; // canvas Y fraction where the (enlarged) frame top lands
const EDITORIAL_TPL_FRAME_TOP = 0.10; // template Y fraction of the frame top edge

function drawTopRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  topRadius: number
): void {
  const r = Math.min(topRadius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawEditorialPaperGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  if (!cachedPaperGrain) {
    // Seamless 256x256 cotton-paper tile (~22x faster initial synthesis vs full 1080x1350 scan)
    const TILE = 256;
    const grain = document.createElement('canvas');
    grain.width = TILE;
    grain.height = TILE;
    const grainCtx = grain.getContext('2d');
    if (!grainCtx) return;
    const pixels = grainCtx.createImageData(TILE, TILE);
    let state = 72;
    for (let y = 0; y < TILE; y += 1) {
      const laidWave = Math.sin((y / TILE) * Math.PI * 16) * 3.5;
      for (let x = 0; x < TILE; x += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        const fleck = state >>> 24;
        const coarse = ((x >> 1) * 37 + (y >> 1) * 53) & 31;
        const isDark = fleck < 126;
        const idx = (y * TILE + x) * 4;
        if (isDark) {
          pixels.data[idx] = 88;
          pixels.data[idx + 1] = 79;
          pixels.data[idx + 2] = 68;
          pixels.data[idx + 3] = Math.min(34, Math.round((126 - fleck) / 5.2 + (coarse < 4 ? 5 : 0)));
        } else {
          pixels.data[idx] = 255;
          pixels.data[idx + 1] = 253;
          pixels.data[idx + 2] = 246;
          pixels.data[idx + 3] = Math.min(38, Math.round((fleck - 126) / 4.8 + Math.max(0, laidWave)));
        }
      }
    }
    grainCtx.putImageData(pixels, 0, 0);

    // Subtle organic cellulose paper fibers wrapped across tile boundary
    grainCtx.save();
    grainCtx.lineCap = 'round';
    for (let i = 0; i < 64; i += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const fx = ((state >>> 16) / 65535) * TILE;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const fy = ((state >>> 16) / 65535) * TILE;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const angle = ((state >>> 16) / 65535) * Math.PI * 2;
      const len = 4 + ((state >>> 8) & 7);
      grainCtx.strokeStyle = i % 3 === 0 ? 'rgba(255, 252, 244, 0.24)' : 'rgba(116, 103, 86, 0.08)';
      grainCtx.lineWidth = i % 4 === 0 ? 1.15 : 0.75;
      grainCtx.beginPath();
      grainCtx.moveTo(fx, fy);
      grainCtx.quadraticCurveTo(
        fx + Math.cos(angle + 0.45) * (len * 0.5),
        fy + Math.sin(angle + 0.45) * (len * 0.5),
        fx + Math.cos(angle) * len,
        fy + Math.sin(angle) * len
      );
      grainCtx.stroke();
    }
    grainCtx.restore();
    cachedPaperGrain = grain;
  }
  const pat = ctx.createPattern(cachedPaperGrain, 'repeat');
  if (pat) {
    ctx.save();
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else {
    ctx.drawImage(cachedPaperGrain, 0, 0, width, height);
  }
}

function getCleanCrayonLayerCanvas(tplImg: HTMLImageElement): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || !tplImg.complete || tplImg.naturalWidth <= 0) return null;
  if (cachedCleanCrayonLayer) return cachedCleanCrayonLayer;

  const rw = tplImg.naturalWidth;
  const rh = tplImg.naturalHeight;
  const work = document.createElement('canvas');
  work.width = rw;
  work.height = rh;
  const wCtx = work.getContext('2d');
  if (!wCtx) return null;

  wCtx.drawImage(tplImg, 0, 0, rw, rh);

  // Replace the reference labels with nearby paper so the original texture continues
  // through the header. Live branding is painted separately over the finished scene.
  const referenceHeader = [
    { left: 0.046, right: 0.328, top: 0.019, bottom: 0.092 },
    { left: 0.828, right: 0.965, top: 0.028, bottom: 0.086 },
  ];
  const pixels = wCtx.getImageData(0, 0, rw, rh);
  for (const patch of referenceHeader) {
    const left = Math.floor(rw * patch.left);
    const right = Math.ceil(rw * patch.right);
    const top = Math.floor(rh * patch.top);
    const bottom = Math.ceil(rh * patch.bottom);
    const sampleRows = Math.floor(rh * 0.016);
    for (let y = top; y < bottom; y += 1) {
      const sampleY = Math.abs(((y - top) % (sampleRows * 2)) - sampleRows);
      for (let x = left; x < right; x += 1) {
        const mix = Math.min(1, Math.min(x - left, right - x, y - top, bottom - y) / 6);
        const target = (y * rw + x) * 4;
        const source = (sampleY * rw + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) {
          pixels.data[target + channel] +=
            (pixels.data[source + channel] - pixels.data[target + channel]) * mix;
        }
      }
    }
  }
  wCtx.putImageData(pixels, 0, 0);

  // Blend away the reference footer before drawing the live footer.
  const frameFade = wCtx.createLinearGradient(0, 0, 0, rh);
  frameFade.addColorStop(0.866, 'rgba(255,255,255,0)');
  frameFade.addColorStop(0.898, '#FFFFFF');
  wCtx.fillStyle = frameFade;
  wCtx.fillRect(0, 0, rw, rh);
  wCtx.fillStyle = '#FFFFFF';
  wCtx.shadowColor = 'rgba(255,255,255,0.75)';
  wCtx.shadowBlur = rw * 0.005;
  drawTopRoundedRectPath(wCtx, rw * 0.112, rh * 0.132, rw * 0.774, rh * 0.756, rw * 0.09);
  wCtx.fill();

  cachedCleanCrayonLayer = work;
  return work;
}

export function loadSketchTemplateImage(): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return Promise.resolve(null);
  if (cachedTemplateEl && cachedTemplateEl.complete && cachedTemplateEl.naturalWidth > 0) {
    return Promise.resolve(cachedTemplateEl);
  }
  if (cachedTemplatePromise) return cachedTemplatePromise;

  cachedTemplatePromise = new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') await img.decode();
      } catch {
        // Ignore decode error
      }
      cachedTemplateEl = img;
      resolve(img);
    };
    img.onerror = () => {
      cachedTemplatePromise = null;
      resolve(null);
    };
    img.src = '/assets/brand/timetable-sketch-reference.webp';
  });
  return cachedTemplatePromise;
}

export function loadBrandLogoImage(): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return Promise.resolve(null);
  if (cachedLogoEl && cachedLogoEl.complete && cachedLogoEl.naturalWidth > 0) {
    return Promise.resolve(cachedLogoEl);
  }
  if (cachedLogoPromise) return cachedLogoPromise;

  cachedLogoPromise = new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') await img.decode();
      } catch {
        // Ignore decode rejection and draw directly
      }
      cachedLogoEl = img;
      resolve(img);
    };
    img.onerror = () => {
      cachedLogoPromise = null;
      resolve(null);
    };
    img.src = '/assets/brand/komanavi-logo.jpg?v=3';
  });
  return cachedLogoPromise;
}

export function drawBrandLogoTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  logoImg: HTMLImageElement | null
): void {
  const radius = Math.round(size * 0.26);
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.fillStyle = '#F9FAFB';
  ctx.fill();
  ctx.clip();
  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    // Crop slight outer margin around the centered butterfly + grad-cap mark so it renders bold and crisp
    const insetX = Math.round(logoImg.naturalWidth * 0.14);
    const insetY = Math.round(logoImg.naturalHeight * 0.13);
    const srcW = Math.max(1, logoImg.naturalWidth - insetX * 2);
    const srcH = Math.max(1, logoImg.naturalHeight - insetY * 2);
    ctx.drawImage(logoImg, insetX, insetY, srcW, srcH, x, y, size, size);
  } else {
    ctx.fillStyle = '#191F28';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(size * 0.48)}px ${KOMANAVI_BRAND_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('K', x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();

  ctx.strokeStyle = '#E5E8EB';
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.stroke();
}

export function buildViralShareUrl(
  loopId: ViralLoopId,
  universityName: string,
  extraParams: Record<string, string> = {},
  baseUrl?: string
): string {
  const origin = resolvePublicAppOrigin(baseUrl);

  const meta = LOOP_META[loopId];
  const params = new URLSearchParams();
  params.set('ref', meta.utm);
  params.set('uni', universityName);
  for (const [k, v] of Object.entries(extraParams)) {
    if (v && k.length <= 32) params.set(k, v.slice(0, 80));
  }
  return `${origin}/?${params.toString()}`;
}

export function buildViralCardSpec(input: ViralCardInput, baseUrl?: string): ViralCardSpec {
  const meta = LOOP_META[input.loopId];
  const shareUrl = buildViralShareUrl(input.loopId, input.universityName, input.shareParams, baseUrl);
  const cleanHighlights = input.highlights.map((h, i) => ({ text: h.trim(), color: input.highlightColors?.[i] })).filter(h => h.text).slice(0, 5);
  const cleanMetrics = input.metrics.slice(0, 3);
  const shareText = `【${input.universityName} · コマナビ】${input.title}\n${input.subtitle}\n${shareUrl}`;

  const topRightBadge =
    input.planLabel?.trim() ||
    (input.shareParams?.plan ? `PLAN ${input.shareParams.plan}` : meta.badge);

  return {
    loopId: input.loopId,
    badgeText: meta.badge,
    topRightBadge,
    headline: input.title.trim().slice(0, 44),
    subline: input.subtitle.trim().slice(0, 72),
    universityName: input.universityName,
    metrics: cleanMetrics,
    highlights: cleanHighlights.map(h => h.text),
    highlightColors: cleanHighlights.map(h => h.color),
    shareUrl,
    shareText,
    filename: `komanavi-${meta.prefix}-${Date.now()}.png`,
  };
}

function drawSketchyRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  wobble = 4
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y + wobble * 0.3);
  // Top edge gentle organic curve
  ctx.quadraticCurveTo(x + w * 0.5, y - wobble, x + w - rad, y + wobble * 0.25);
  ctx.quadraticCurveTo(x + w + wobble * 0.4, y - wobble * 0.2, x + w, y + rad);
  // Right edge
  ctx.quadraticCurveTo(x + w + wobble * 0.85, y + h * 0.5, x + w - wobble * 0.2, y + h - rad);
  ctx.quadraticCurveTo(x + w + wobble * 0.3, y + h + wobble * 0.3, x + w - rad, y + h);
  // Bottom edge
  ctx.quadraticCurveTo(x + w * 0.5, y + h + wobble, x + rad, y + h - wobble * 0.25);
  ctx.quadraticCurveTo(x - wobble * 0.35, y + h + wobble * 0.2, x, y + h - rad);
  // Left edge
  ctx.quadraticCurveTo(x - wobble * 0.9, y + h * 0.5, x + wobble * 0.25, y + rad);
  ctx.quadraticCurveTo(x - wobble * 0.25, y - wobble * 0.2, x + rad, y + wobble * 0.3);
  ctx.closePath();
}

function drawHandDoodleSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color = '#191F28'
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx + 2, cy - 2, cx + size, cy);
  ctx.quadraticCurveTo(cx + 2, cy + 2, cx, cy + size);
  ctx.quadraticCurveTo(cx - 2, cy + 2, cx - size, cy);
  ctx.quadraticCurveTo(cx - 2, cy - 2, cx, cy - size);
  ctx.fill();
  ctx.restore();
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Paints a clean milky pastel cell with wide chalk brush strokes and a soft hand-drawn crayon rim. */
export function drawCanvasPastelCrayonCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  baseColor: string
): void {
  const wobble = Math.max(0.8, Math.min(1.6, w * 0.014));

  ctx.save();
  ctx.fillStyle = baseColor;
  drawSketchyRoundedRect(ctx, x, y, w, h, radius, wobble);
  ctx.fill();

  ctx.clip();

  // Clean milky pastel depth (bright top highlight, gentle lower wax tint)
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.44)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1, 'rgba(25, 31, 40, 0.035)');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Soft wide single-direction white chalk sheen strokes (no cross-hatches or speckles)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(8, Math.min(26, w * 0.16));
  const strokeOffsets = [0.22, 0.62];
  for (const ratio of strokeOffsets) {
    const startX = x + w * ratio;
    ctx.beginPath();
    ctx.moveTo(startX, y - h * 0.15);
    ctx.lineTo(startX - w * 0.24, y + h * 1.15);
    ctx.stroke();
  }
  ctx.restore();

  // Cute hand-drawn double crayon contour (soft cream inner highlight + warm pencil outline)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.lineWidth = 2.2;
  drawSketchyRoundedRect(ctx, x + 1.4, y + 1.4, Math.max(4, w - 2.8), Math.max(4, h - 2.8), Math.max(1, radius - 1.2), -wobble * 0.7);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(25, 31, 40, 0.16)';
  ctx.lineWidth = 1.7;
  drawSketchyRoundedRect(ctx, x + 0.8, y + 0.8, Math.max(4, w - 1.6), Math.max(4, h - 1.6), Math.max(1, radius - 0.8), wobble);
  ctx.stroke();
  ctx.restore();
}

export function fitTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  keepKanaWeight = false
): string {
  if (measureEditorialTextWidth(ctx, text, keepKanaWeight) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && measureEditorialTextWidth(ctx, `${out}…`, keepKanaWeight) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Smart multi-line Canvas wrapper preserving intact English/ASCII words (never splits "English" into "En / glish").
 */
export function wrapSmartCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
  opts?: { keepKanaWeight?: boolean }
): string[] {
  const keepKana = Boolean(opts?.keepKanaWeight);
  const parenIdx = text.search(/[（(]/);
  if (
    maxLines >= 2 &&
    parenIdx > 0 &&
    measureEditorialTextWidth(ctx, text, keepKana) > maxWidth
  ) {
    const head = text.slice(0, parenIdx).trimEnd();
    const tail = text.slice(parenIdx).trimStart();
    if (
      head &&
      tail &&
      measureEditorialTextWidth(ctx, head, keepKana) <= maxWidth &&
      measureEditorialTextWidth(ctx, tail, keepKana) <= maxWidth
    ) {
      return [head, tail];
    }
  }

  const rawTokens = text.match(/[A-Za-z0-9.+_-]+|\s+|./gu) ?? [text];
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (/^[A-Za-z0-9.+_-]+$/.test(tok) && measureEditorialTextWidth(ctx, tok, keepKana) > maxWidth) {
      // Single ultra-long Latin word longer than cell width: split only as last resort
      tokens.push(...Array.from(tok));
    } else {
      tokens.push(tok);
    }
  }

  const lines: string[] = [];
  let current = '';
  for (const tok of tokens) {
    const candidate = current ? current + tok : tok.trimStart();
    if (!candidate) continue;
    if (measureEditorialTextWidth(ctx, candidate, keepKana) > maxWidth && current) {
      lines.push(current.trimEnd());
      current = tok.trimStart();
      if (lines.length === maxLines) {
        lines[maxLines - 1] = fitTextWithEllipsis(ctx, `${lines[maxLines - 1]} ${current}`.trim(), maxWidth);
        return lines;
      }
    } else {
      current = candidate;
    }
  }
  if (current.trim() && lines.length < maxLines) {
    lines.push(current.trimEnd());
  }
  return lines;
}

export interface EditorialPhoneScreenGeometry {
  canvasW: number;
  canvasH: number;
  x: number;
  y: number;
  w: number;
  h: number;
  innerX: number;
  innerW: number;
  screenInnerLeft: number;
  screenInnerRight: number;
  islandWidth: number;
  islandCenterY: number;
  contentY: number;
  contentH: number;
  uiFont: string;
}

export function drawEditorialScreenGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.save();
  const wash = ctx.createLinearGradient(width * 0.08, height * 0.12, width * 0.85, height * 0.92);
  wash.addColorStop(0, '#FFFFFF');
  wash.addColorStop(0.5, '#F9FAFB');
  wash.addColorStop(0.86, '#F9FAFB');
  wash.addColorStop(1, '#F9FAFB');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 0.72;
  drawEditorialPaperGrain(ctx, width, height);
  ctx.restore();
}

/**
 * Ultra-HD colored-pencil / wax-crayon on paper lettering helper (Google Mincho fixed).
 * Renders soft pastel paper-tooth under-wash + multi-pass graphite/colored-pencil strokes + organic tooth flecks
 * so top labels (マイ時間割 / 成績サマリー / GPA / 大学名) look authentically hand-written on cotton paper.
 */
function drawColoredPencilText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontSize: number,
  weight: 400 | 700 | 900,
  opts?: {
    inkColor?: string;
    edgeColor?: string;
    waxUnderlineColor?: string;
    maxUnderlineWidth?: number;
  }
): { width: number; descent: number } {
  const minchoFont = getMinchoFontFamily();
  const fontSpec = `${weight} ${fontSize}px ${minchoFont}`;
  ctx.save();
  ctx.font = fontSpec;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const metrics = measureEditorialText(ctx, text, true);
  const measuredW = metrics.width;
  const descent = metrics.descent || fontSize * 0.42;

  // Optional wax/colored-pencil underline swipe brushed smoothly behind glyphs
  if (opts?.waxUnderlineColor) {
    const uW = opts.maxUnderlineWidth ? Math.min(opts.maxUnderlineWidth, measuredW * 1.1) : measuredW * 1.08;
    const x1 = cx - uW / 2;
    const x2 = cx + uW / 2;
    const baseY = cy + descent + 5;
    ctx.save();
    ctx.strokeStyle = opts.waxUnderlineColor;
    ctx.lineWidth = Math.max(4, fontSize * 0.16);
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.moveTo(x1, baseY + 1.2);
    ctx.quadraticCurveTo(cx, baseY - 2.6, x2, baseY - 0.6);
    ctx.stroke();

    // Subtle secondary crayon highlight streak
    ctx.lineWidth = Math.max(2.5, fontSize * 0.09);
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.moveTo(x1 + uW * 0.12, baseY + 5);
    ctx.quadraticCurveTo(cx + uW * 0.04, baseY + 2.8, x2 - uW * 0.04, baseY + 4.4);
    ctx.stroke();

    // Fine dry-paper grain stipple along the wax stroke (vector-crisp at 2x UHD)
    ctx.fillStyle = opts.waxUnderlineColor;
    for (let x = x1; x < x2; x += 3) {
      const tooth = Math.sin(x * 2.35);
      ctx.globalAlpha = 0.18 + Math.abs(tooth) * 0.28;
      ctx.fillRect(x, baseY - 1 + tooth * 2.2, 1.5, 1.2);
    }
    ctx.restore();
  }

  const ink = opts?.inkColor ?? '#191F28';
  const edge = opts?.edgeColor ?? '#333D4B';
  const isRegularWeight = weight <= 400;

  // Pass 1: Soft dry wax halo absorbed into paper tooth
  ctx.fillStyle = edge;
  ctx.globalAlpha = isRegularWeight ? 0.14 : 0.28;
  fillEditorialText(ctx, text, cx - 0.7, cy + 0.55, { keepKanaWeight: true });

  // Pass 2 & 3: Main dense colored-pencil body + fine contour tooth pass (bold only when weight > 400)
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.96;
  fillEditorialText(ctx, text, cx, cy, {
    keepKanaWeight: true,
    ...(isRegularWeight
      ? {}
      : {
          strokeNonKana: {
            color: ink,
            // Add a light ink pass so 700/900 stays bold without making the
            // Mincho lettering too heavy in exported cards.
            lineWidth: Math.max(1.15, fontSize * 0.038),
            alpha: 0.78,
            dx: 0.15,
            dy: -0.1,
          },
        }),
  });

  // Pass 4: Paper-grain tooth highlights so dense pigment still shows subtle paper weave
  ctx.fillStyle = '#F9FAFB';
  const halfW = measuredW * 0.5;
  const topY = cy - fontSize * 0.45;
  const hSpan = fontSize * 0.9;
  for (let gx = cx - halfW; gx <= cx + halfW; gx += 4.5) {
    const wave = Math.sin(gx * 1.9 + cy * 0.7);
    if (wave > 0.35) {
      ctx.globalAlpha = 0.16;
      ctx.fillRect(gx, topY + ((Math.abs(Math.cos(gx * 1.3)) * hSpan) % hSpan), 1.4, 1.2);
    }
  }

  ctx.restore();
  return { width: measuredW, descent };
}

export function drawEditorialPhoneHeader(
  ctx: CanvasRenderingContext2D,
  geometry: EditorialPhoneScreenGeometry,
  title: string,
  gpaLabel?: string
): void {
  const { canvasW, screenInnerLeft, screenInnerRight, islandWidth, islandCenterY } = geometry;
  const islandLeft = canvasW / 2 - islandWidth / 2;
  const islandRight = canvasW / 2 + islandWidth / 2;
  const safeGap = canvasW * 0.012;
  const minchoFont = getMinchoFontFamily();
  ctx.save();
  const drawPencilLabel = (
    label: string,
    left: number,
    right: number,
    fontSize: number,
    underlineColor: string
  ) => {
    const available = right - left - safeGap * 2;
    if (available <= 0) return;
    ctx.font = `700 ${fontSize}px ${minchoFont}`;
    const width = measureEditorialTextWidth(ctx, label, true);
    const fittedSize = fontSize * Math.min(1, available / (width || 1));
    drawColoredPencilText(ctx, label, (left + right) / 2, islandCenterY, fittedSize, 700, {
      inkColor: '#191F28',
      edgeColor: '#4E5968',
      waxUnderlineColor: underlineColor,
      maxUnderlineWidth: available,
    });
  };
  drawPencilLabel(title, screenInnerLeft, islandLeft, 29, '#3182F6');
  if (gpaLabel) drawPencilLabel(gpaLabel, islandRight, screenInnerRight, 22, '#FFE69B');
  ctx.restore();
}

function drawCrayonSketchyRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  wobble = 3.5,
  strokeWidth = 24
): void {
  const passes = [
    { dx: 0, dy: 0, lw: strokeWidth, alpha: 0.92, w: wobble },
    { dx: -1.8, dy: 1.4, lw: strokeWidth * 0.72, alpha: 0.34, w: -wobble * 0.85 },
    { dx: 1.8, dy: -1.2, lw: strokeWidth * 0.45, alpha: 0.28, w: wobble * 0.6 },
  ];
  for (const p of passes) {
    ctx.save();
    ctx.strokeStyle = `rgba(25, 31, 40, ${p.alpha})`;
    ctx.lineWidth = p.lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawSketchyRoundedRect(ctx, x + p.dx, y + p.dy, w, h, r, p.w);
    ctx.stroke();
    ctx.restore();
  }
}

export interface CanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HeaderSafeZone {
  bandRect: CanvasRect;
  logoSafeRect: CanvasRect;
  badgeSafeRect: CanvasRect;
  outerWingRects: CanvasRect[];
}

export function rectsIntersect(a: CanvasRect, b: CanvasRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Resolves canvas render scale from `window.devicePixelRatio`, clamped to [minScale=2, maxScale=3]
 * so exported PNG cards stay crisp at Hi-DPI (2160x2700 to 3240x4050) without mobile canvas OOM.
 */
export function resolveViralCardScale(minScale = 2, maxScale = 3, dprOverride?: number): number {
  const raw =
    typeof dprOverride === 'number' && Number.isFinite(dprOverride)
      ? dprOverride
      : typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? window.devicePixelRatio
        : minScale;
  return Math.min(maxScale, Math.max(minScale, Math.ceil(raw)));
}

function releaseCanvasBuffer(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Computes the geometric exclusion zone for the top header (`コマナビ` logo + title + dynamic Plan/GPA badge + top margin wings)
 * so decorative doodles can never intersect or bleed behind the header in any theme or badge width.
 */
export function computeHeaderSafeZone(params: {
  canvasW: number;
  canvasH: number;
  planBadge?: string;
  badgeMeasuredWidth?: number;
  titleMeasuredWidth?: number;
  bezelLeftX?: number;
  bezelRightX?: number;
}): HeaderSafeZone {
  const { canvasW: W, canvasH: H } = params;
  const hdrPadX = Math.round(W * 0.055);
  const hdrTop = Math.round(H * 0.03);
  const hdrH = Math.round(H * 0.06);
  const hdrBottom = hdrTop + hdrH;

  const badgeStr = (params.planBadge || 'PLAN A').trim();
  const estBadgeTextW =
    typeof params.badgeMeasuredWidth === 'number' && Number.isFinite(params.badgeMeasuredWidth)
      ? params.badgeMeasuredWidth
      : badgeStr.length * 14 + 12;
  const estTitleW =
    typeof params.titleMeasuredWidth === 'number' && Number.isFinite(params.titleMeasuredWidth)
      ? Math.ceil(params.titleMeasuredWidth)
      : 168;
  const pbW = Math.max(106, Math.ceil(estBadgeTextW + 44));
  const pbH = 44;
  const pbX = W - hdrPadX - pbW;
  const pbY = hdrTop + hdrH / 2 - pbH / 2;

  // Keep exclusion strictly on the top header row (y < bezelTop at 0.105*H = 141.75px)
  // so doodles never overlap コマナビ or PLAN A while the entire hand-drawn iPhone bezel stays intact.
  const maxAboveBezel = Math.max(hdrBottom + 4, Math.floor(H * (EDITORIAL_FRAME_TOP - 0.008)));
  const bandBottom = Math.min(Math.round(H * 0.097), maxAboveBezel);

  return {
    bandRect: { x: 0, y: 0, w: W, h: bandBottom },
    logoSafeRect: {
      x: Math.max(0, hdrPadX - 10),
      y: 0,
      w: Math.max(Math.round(W * 0.30), hdrH + estTitleW + 40),
      h: Math.min(maxAboveBezel, hdrBottom + 8),
    },
    badgeSafeRect: {
      x: Math.max(0, pbX - 18),
      y: 0,
      w: pbW + 24,
      h: Math.min(maxAboveBezel, Math.ceil(pbY + pbH + 10)),
    },
    outerWingRects: [],
  };
}

/**
 * Returns true if the given canvas bounding box touches any part of the header Safe Exclusion Zone.
 */
export function isInHeaderSafeZone(rect: CanvasRect, safeZone: HeaderSafeZone): boolean {
  if (rectsIntersect(rect, safeZone.bandRect)) return true;
  if (rectsIntersect(rect, safeZone.logoSafeRect)) return true;
  if (rectsIntersect(rect, safeZone.badgeSafeRect)) return true;
  return safeZone.outerWingRects.some((wing) => rectsIntersect(rect, wing));
}

function drawOuterSketchbookDoodles(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  safeZone?: HeaderSafeZone
): void {
  const zone = safeZone ?? computeHeaderSafeZone({ canvasW: W, canvasH: H });
  const canPlace = (x: number, y: number, w: number, h: number, pad = 6): boolean =>
    !isInHeaderSafeZone(
      { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 },
      zone
    );

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawFivePointStar = (cx: number, cy: number, outerR: number, color: string, fillAlpha = 0.22) => {
    if (!canPlace(cx - outerR, cy - outerR, outerR * 2, outerR * 2)) return;
    const innerR = outerR * 0.46;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = fillAlpha;
    ctx.fill();
    ctx.globalAlpha = 0.88;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  // Left side margin doodles (strictly below Header Safe Exclusion Zone)
  drawFivePointStar(W * 0.056, H * 0.205, 20, '#FE9800', 0.26);
  if (canPlace(W * 0.045 - 16, H * 0.285 - 16, 32, 32)) {
    drawHandDoodleSparkle(ctx, W * 0.045, H * 0.285, 14, '#3182F6');
  }
  // Coral curly loop
  if (canPlace(W * 0.035, H * 0.35, W * 0.06, H * 0.08)) {
    ctx.strokeStyle = '#FB8890';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.048, H * 0.37);
    ctx.bezierCurveTo(W * 0.088, H * 0.355, W * 0.085, H * 0.405, W * 0.052, H * 0.395);
    ctx.quadraticCurveTo(W * 0.036, H * 0.39, W * 0.068, H * 0.422);
    ctx.stroke();
  }
  if (canPlace(W * 0.055 - 18, H * 0.475 - 18, 36, 36)) {
    drawHandDoodleSparkle(ctx, W * 0.055, H * 0.475, 16, '#3182F6');
  }
  drawFivePointStar(W * 0.068, H * 0.59, 22, '#FFC342', 0.24);
  // Subtle green swirl
  if (canPlace(W * 0.04, H * 0.65, W * 0.05, H * 0.06)) {
    ctx.strokeStyle = '#3FD599';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.042, H * 0.67);
    ctx.quadraticCurveTo(W * 0.082, H * 0.655, W * 0.072, H * 0.705);
    ctx.stroke();
  }
  if (canPlace(W * 0.072 - 15, H * 0.765 - 15, 30, 30)) {
    drawHandDoodleSparkle(ctx, W * 0.072, H * 0.765, 13, '#FB8890');
  }

  // Right side margin doodles (strictly below Header Safe Exclusion Zone)
  drawFivePointStar(W * 0.944, H * 0.215, 18, '#3182F6', 0.22);
  if (canPlace(W * 0.935 - 18, H * 0.305 - 18, 36, 36)) {
    drawHandDoodleSparkle(ctx, W * 0.935, H * 0.305, 16, '#FFC342');
  }
  // Diagonal crayon hatch marks
  if (canPlace(W * 0.92, H * 0.41, W * 0.07, H * 0.05)) {
    ctx.strokeStyle = '#3182F6';
    ctx.lineWidth = 2.8;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(W * 0.928 + i * 7, H * 0.432 + i * 10);
      ctx.lineTo(W * 0.962 + i * 5, H * 0.415 + i * 10);
      ctx.stroke();
    }
  }
  // Tiny pink heart doodle
  const hx = W * 0.938;
  const hy = H * 0.562;
  if (canPlace(hx - 22, hy - 20, 44, 38)) {
    ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.strokeStyle = '#FB8890';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hx, hy + 14);
    ctx.bezierCurveTo(hx - 20, hy - 2, hx - 14, hy - 18, hx, hy - 6);
    ctx.bezierCurveTo(hx + 14, hy - 18, hx + 20, hy - 2, hx, hy + 14);
    ctx.fill();
    ctx.stroke();
  }
  // Cute flower doodle
  const fx = W * 0.935;
  const fy = H * 0.642;
  if (canPlace(fx - 20, fy - 20, 40, 40)) {
    ctx.strokeStyle = '#3182F6';
    ctx.lineWidth = 2.6;
    for (let p = 0; p < 5; p++) {
      const a = (p * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * 11, fy + Math.sin(a) * 11, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#FFC342';
    ctx.beginPath();
    ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Yellow loop bottom-right
  if (canPlace(W * 0.92, H * 0.70, W * 0.05, H * 0.06)) {
    ctx.strokeStyle = '#FFC342';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.928, H * 0.72);
    ctx.bezierCurveTo(W * 0.962, H * 0.71, W * 0.958, H * 0.755, W * 0.925, H * 0.75);
    ctx.stroke();
  }

  ctx.restore();
}

function drawEditorialHeader(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  planBadge: string,
  logoImg: HTMLImageElement | null,
  uiFont: string
): void {
  const hdrPadX = Math.round(W * 0.055);
  const hdrTop = Math.round(H * 0.03);
  const hdrH = Math.round(H * 0.06);
  const hdrMidY = hdrTop + hdrH / 2;

  drawBrandLogoTile(ctx, hdrPadX, hdrTop, hdrH, logoImg);
  ctx.fillStyle = '#191F28';
  ctx.font = `700 40px ${KOMANAVI_BRAND_FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('コマナビ', hdrPadX + hdrH + 18, hdrMidY + 1);

  const badgeStr = (planBadge || 'PLAN A').trim();
  ctx.font = `700 20px ${uiFont}`;
  const pbW = Math.max(106, measureEditorialTextWidth(ctx, badgeStr, true) + 44);
  const pbH = 44;
  const pbX = W - hdrPadX - pbW;
  const pbY = hdrMidY - pbH / 2;
  ctx.fillStyle = 'rgba(25, 31, 40, 0.07)';
  drawRoundedRect(ctx, pbX + 3, pbY + 3, pbW, pbH, pbH / 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, pbX, pbY, pbW, pbH, pbH / 2);
  ctx.fill();
  ctx.strokeStyle = '#191F28';
  ctx.lineWidth = 2.4;
  drawRoundedRect(ctx, pbX, pbY, pbW, pbH, pbH / 2);
  ctx.stroke();
  ctx.fillStyle = '#191F28';
  ctx.textAlign = 'center';
  fillEditorialText(ctx, badgeStr, pbX + pbW / 2, hdrMidY + 1, { keepKanaWeight: true });
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

function drawEditorialDynamicIsland(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  geo?: { y?: number; w?: number; h?: number }
): void {
  const diW = geo?.w ?? Math.round(W * 0.21);
  const diH = geo?.h ?? Math.round(H * 0.039);
  const diX = Math.round(W / 2 - diW / 2);
  const diY = geo?.y ?? Math.round(H * 0.183);

  // Child-like hand-drawn wobbly crayon pill trace helper (uneven segments + organic curves)
  const traceChildCrayonIsland = (ox: number, oy: number, amp: number, seed: number) => {
    const r = diH / 2;
    const pts: Array<[number, number]> = [];
    const steps = 32;
    for (let i = 0; i < steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      let bx: number;
      let by: number;
      // Capsule parameterization around center
      const halfStraight = Math.max(8, diW / 2 - r);
      const cx = diX + diW / 2 + ox;
      const cy = diY + diH / 2 + oy;
      if (Math.cos(t) >= 0) {
        bx = cx + halfStraight + Math.cos(t) * r;
        by = cy + Math.sin(t) * r;
      } else {
        bx = cx - halfStraight + Math.cos(t) * r;
        by = cy + Math.sin(t) * r;
      }
      const jitterX = Math.sin(i * 2.1 + seed) * amp + Math.cos(i * 4.3 + seed * 1.7) * (amp * 0.45);
      const jitterY = Math.cos(i * 2.7 + seed * 1.3) * amp + Math.sin(i * 3.9 - seed) * (amp * 0.55);
      pts.push([bx + jitterX, by + jitterY]);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[(i + 1) % pts.length];
      const p2 = pts[(i + 2) % pts.length];
      const mx = (p1[0] + p2[0]) / 2;
      const my = (p1[1] + p2[1]) / 2;
      ctx.quadraticCurveTo(p1[0], p1[1], mx, my);
    }
    ctx.closePath();
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Slightly crooked crayon fill base + sloppy child-like back-and-forth crayon scribble strokes
  ctx.save();
  traceChildCrayonIsland(0, 0, 3.6, 1.1);
  ctx.fillStyle = '#191F28';
  ctx.fill();
  ctx.clip();

  // Chaotic zigzag / overlapping back-and-forth crayon strokes inside the island
  for (let i = -8; i < diW + 18; i += 6) {
    const slant = (Math.sin(i * 0.53) * 8) - 4;
    const topOvershoot = -5 + Math.cos(i * 0.91) * 4;
    const botOvershoot = diH + 5 + Math.sin(i * 0.77) * 4;
    ctx.strokeStyle =
      i % 18 === 0
        ? 'rgba(25, 31, 40, 0.95)'
        : i % 12 === 0
          ? 'rgba(42, 42, 48, 0.78)'
          : 'rgba(24, 24, 28, 0.88)';
    ctx.lineWidth = 4.2 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(diX + i, diY + topOvershoot);
    ctx.quadraticCurveTo(
      diX + i + slant * 0.6,
      diY + diH * 0.5 + Math.sin(i) * 3,
      diX + i + slant,
      diY + botOvershoot
    );
    ctx.stroke();
  }
  // Tiny paper-tooth specks where the child's crayon pressed unevenly
  for (let i = 0; i < 22; i++) {
    const tx = diX + 10 + ((i * 23) % Math.max(20, diW - 20));
    const ty = diY + 5 + ((i * 19) % Math.max(8, diH - 10));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + 7, ty - 2.5 + (i % 3));
    ctx.stroke();
  }
  ctx.restore();

  // Single crisp dark crayon edge contour matching the exact filled boundary (no grey ghost lines outside)
  const contourPasses = [
    { dx: 0, dy: 0, lw: 4.4, amp: 3.6, seed: 1.1, color: '#191F28' },
  ];
  for (const p of contourPasses) {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = p.lw;
    traceChildCrayonIsland(p.dx, p.dy, p.amp, p.seed);
    ctx.stroke();
  }

  // Subtle colored crayon flecks tucked flush along the edge without extending outside
  ctx.save();
  traceChildCrayonIsland(0, 0, 3.6, 1.1);
  ctx.clip();
  ctx.strokeStyle = 'rgba(49, 130, 246, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.16, diY + 1.5);
  ctx.quadraticCurveTo(diX + diW * 0.27, diY + 3.2, diX + diW * 0.39, diY + 1.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(251, 136, 144, 0.38)';
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.56, diY + diH - 1.5);
  ctx.quadraticCurveTo(diX + diW * 0.69, diY + diH - 3.0, diX + diW * 0.80, diY + diH - 1.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 195, 66, 0.36)';
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.08, diY + diH * 0.66);
  ctx.lineTo(diX + diW * 0.15, diY + diH * 0.86);
  ctx.stroke();
  ctx.restore();

  // Slightly wobbly hand-drawn camera ring & lens dot
  const lensX = diX + diW - Math.max(22, Math.round(diH * 0.52));
  const lensY = diY + diH / 2 + 0.6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = Math.max(2.5, diH * 0.065);
  ctx.beginPath();
  ctx.ellipse(lensX, lensY, diH * 0.21, diH * 0.19, 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#191F28';
  ctx.beginPath();
  ctx.arc(lensX - 0.4, lensY + 0.3, 4.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
  ctx.beginPath();
  ctx.arc(lensX + 1.4, lensY - 1.6, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawEditorialUniTitle(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  innerW: number,
  universityName: string,
  _uiFont: string,
  centerY?: number
): void {
  const uniTitle = (universityName || 'キャンパス').trim();
  const minchoFont = getMinchoFontFamily();
  let uniFontSize = 44;
  ctx.font = `900 ${uniFontSize}px ${minchoFont}`;
  while (uniFontSize > 26 && measureEditorialTextWidth(ctx, uniTitle, true) > innerW - 12) {
    uniFontSize -= 2;
    ctx.font = `900 ${uniFontSize}px ${minchoFont}`;
  }
  const titleY = centerY ?? Math.round(H * 0.272);
  drawColoredPencilText(ctx, uniTitle, W / 2, titleY, uniFontSize, 900, {
    inkColor: '#191F28',
    edgeColor: '#333D4B',
    waxUnderlineColor: '#FFE69B',
    maxUnderlineWidth: innerW - 12,
  });

  // Secondary mint colored-pencil accent swipe below the primary gold pencil underline
  ctx.save();
  ctx.font = `900 ${uniFontSize}px ${minchoFont}`;
  const titleMetrics = measureEditorialText(ctx, uniTitle, true);
  const underlineWidth = Math.min(innerW - 12, titleMetrics.width * 1.12);
  const underlineY = titleY + (titleMetrics.descent || uniFontSize * 0.42) + 11;
  const x1 = (W - underlineWidth) / 2 + underlineWidth * 0.25;
  const x2 = (W - underlineWidth) / 2 + underlineWidth * 0.98;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#AEEFD5';
  ctx.lineWidth = 5;
  ctx.globalAlpha = 0.50;
  ctx.beginPath();
  ctx.moveTo(x1, underlineY + 1.4);
  ctx.quadraticCurveTo((x1 + x2) / 2, underlineY - 3, x2, underlineY - 0.8);
  ctx.stroke();
  for (let x = x1; x < x2; x += 2.5) {
    const tooth = Math.sin(x * 2.45);
    ctx.globalAlpha = 0.22 + Math.abs(tooth) * 0.35;
    ctx.fillStyle = '#AEEFD5';
    ctx.fillRect(x, underlineY - 1.2 + tooth * 2.4, 1.5, 1.3);
  }
  ctx.restore();
}

/** Phone layer (transparent bg): sharp top fast-copied; only lower fade band blurred for ~6x speed */
function drawFadedPhoneLayer(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  startY: number,
  endY: number
): void {
  const bandStart = Math.max(0, Math.floor((startY - 24) * scale));
  const bandH = Math.max(1, layer.height - bandStart);
  const bandTopCss = bandStart / scale;
  const bandHCss = H - bandTopCss;

  // Fast-copy untouched top area directly without allocation
  if (bandStart > 0) {
    ctx.drawImage(layer, 0, 0, layer.width, bandStart, 0, 0, W, bandTopCss);
  }

  const sharp = document.createElement('canvas');
  sharp.width = layer.width;
  sharp.height = bandH;
  const sCtx = sharp.getContext('2d');
  if (sCtx) {
    sCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, sharp.width, sharp.height);
    sCtx.globalCompositeOperation = 'destination-in';
    const m = sCtx.createLinearGradient(0, startY * scale - bandStart, 0, endY * scale - bandStart);
    m.addColorStop(0, 'rgba(0,0,0,1)');
    m.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = m;
    sCtx.fillRect(0, 0, sharp.width, sharp.height);
    ctx.drawImage(sharp, 0, bandTopCss, W, bandHCss);
  }

  const blur = document.createElement('canvas');
  blur.width = layer.width;
  blur.height = bandH;
  const bCtx = blur.getContext('2d');
  if (bCtx) {
    bCtx.filter = `blur(${Math.round(9 * scale)}px)`;
    bCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, blur.width, blur.height);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    const span = endY - startY;
    const m = bCtx.createLinearGradient(
      0,
      (startY - span * 0.1) * scale - bandStart,
      0,
      (endY + span * 0.15) * scale - bandStart
    );
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(0.3, 'rgba(0,0,0,0.78)');
    m.addColorStop(0.7, 'rgba(0,0,0,0.42)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    bCtx.fillStyle = m;
    bCtx.fillRect(0, 0, blur.width, blur.height);
    ctx.drawImage(blur, 0, bandTopCss, W, bandHCss);
    releaseCanvasBuffer(blur);
  }
  releaseCanvasBuffer(sharp);
}

/** Frame layer (white bg, drawn with multiply): fast top multiply; lower fade band only blurred */
function drawFadedFrameLayer(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  startY: number,
  endY: number
): void {
  const bandStart = Math.max(0, Math.floor((startY - 24) * scale));
  const bandH = Math.max(1, layer.height - bandStart);
  const bandTopCss = bandStart / scale;
  const bandHCss = H - bandTopCss;

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  if (bandStart > 0) {
    ctx.drawImage(layer, 0, 0, layer.width, bandStart, 0, 0, W, bandTopCss);
  }
  ctx.restore();

  const out = document.createElement('canvas');
  out.width = layer.width;
  out.height = bandH;
  const oCtx = out.getContext('2d');
  if (!oCtx) return;
  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, out.width, out.height);

  const blur = document.createElement('canvas');
  blur.width = layer.width;
  blur.height = bandH;
  const bCtx = blur.getContext('2d');
  if (bCtx) {
    bCtx.fillStyle = '#FFFFFF';
    bCtx.fillRect(0, 0, blur.width, blur.height);
    bCtx.filter = `blur(${Math.round(9 * scale)}px)`;
    bCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, blur.width, blur.height);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    const m = bCtx.createLinearGradient(0, startY * scale - bandStart, 0, (startY + (endY - startY) * 0.5) * scale - bandStart);
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(1, 'rgba(0,0,0,1)');
    bCtx.fillStyle = m;
    bCtx.fillRect(0, 0, blur.width, blur.height);
    oCtx.drawImage(blur, 0, 0);
    releaseCanvasBuffer(blur);
  }

  const wash = oCtx.createLinearGradient(0, (startY + (endY - startY) * 0.35) * scale - bandStart, 0, endY * scale - bandStart);
  wash.addColorStop(0, 'rgba(255,255,255,0)');
  wash.addColorStop(1, 'rgba(255,255,255,1)');
  oCtx.fillStyle = wash;
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, Math.max(0, endY * scale - bandStart), out.width, out.height);

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(out, 0, bandTopCss, W, bandHCss);
  ctx.restore();
  releaseCanvasBuffer(out);
}

function drawSpacedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  letterSpacingPx: number,
  maxWidth: number
): void {
  const chars = Array.from(text);
  if (chars.length <= 1 || letterSpacingPx <= 0) {
    ctx.textAlign = 'center';
    fillEditorialText(ctx, text, centerX, centerY, { maxWidth, keepKanaWeight: true });
    return;
  }
  const baseFont = ctx.font;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const rawTotal = widths.reduce((sum, w) => sum + w, 0) + letterSpacingPx * (chars.length - 1);
  if (rawTotal > maxWidth) {
    ctx.font = baseFont;
    ctx.textAlign = 'center';
    fillEditorialText(ctx, text, centerX, centerY, { maxWidth, keepKanaWeight: true });
    return;
  }
  let cursorX = centerX - rawTotal / 2;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i += 1) {
    ctx.font = baseFont;
    ctx.fillText(chars[i], cursorX, centerY);
    cursorX += widths[i] + letterSpacingPx;
  }
  ctx.font = baseFont;
}

function drawEditorialFooterBanner(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  uiFont: string
): void {
  const topLine = 'コマナビで履修・過去問・キャンパスをスマートに管理';
  const bottomLine = 'KomaNavi';
  const topFont = `700 22.5px ${uiFont}`;
  const bottomFont = `900 37px ${uiFont}`;

  ctx.save();
  ctx.textBaseline = 'middle';

  const badgeW = Math.round(W * 0.89);
  const badgeH = 104;
  const badgeX = Math.round((W - badgeW) / 2);
  const badgeY = Math.round(H * 0.882);
  const radius = Math.round(badgeH * 0.175);

  ctx.shadowColor = 'rgba(25, 31, 40, 0.16)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#000000';
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, radius);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#8B95A1';
  ctx.lineWidth = 2.4;
  drawRoundedRect(ctx, badgeX + 1.2, badgeY + 1.2, badgeW - 2.4, badgeH - 2.4, Math.max(2, radius - 1.2));
  ctx.stroke();

  const innerMaxW = badgeW - 56;
  const topCenterY = badgeY + 32;
  const bottomCenterY = badgeY + badgeH - 32;

  ctx.fillStyle = '#FFFFFF';
  ctx.font = topFont;
  drawSpacedCenteredText(ctx, topLine, W / 2, topCenterY, 0.6, innerMaxW);

  ctx.font = bottomFont;
  drawSpacedCenteredText(ctx, bottomLine, W / 2, bottomCenterY, 0.8, innerMaxW);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#4E5968';
  ctx.font = `700 16.5px ${uiFont}`;
  fillEditorialText(ctx, '大学生のためのアプリケーション、コマナビ', W / 2, badgeY + badgeH + 29, {
    keepKanaWeight: true,
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

/**
 * Shared 4:5 Ultra-HD (2160x2700, 2x logical 1080x1350) KomaNavi Editorial Sketchbook Compositor:
 * - Preserves Warm Paper Mesh / Aurora Gradient background
 * - Generates Top Header (3%~9%), Dynamic Island (18%~22.5%), Full White Screen Interior (15.5%~88%),
 *   and Obsidian Brand Footer Banner (90%~96.5%, zero AI watermarks) independently in crisp UHD vector
 * - Blends hand-drawn crayon bezel & outer margin doodles cleanly over the Aurora canvas via multiply
 */
export function renderEditorialIphoneScene(opts: {
  targetCanvas?: HTMLCanvasElement;
  universityName: string;
  planBadge: string;
  logoImg: HTMLImageElement | null;
  templateImg?: HTMLImageElement | null;
  blurStartY?: number;
  renderPhoneScreen: (ctx: CanvasRenderingContext2D, scr: EditorialPhoneScreenGeometry) => void;
}): string | null {
  if (typeof document === 'undefined') return null;
  const BASE_SCALE = 2;
  const SCALE = resolveViralCardScale(BASE_SCALE, 2);
  const { width: W, height: H } = VIRAL_CARD_IMAGE_SIZE;
  const canvas = opts.targetCanvas ?? document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const uiFont = getLiveUiFontFamily();
  const tplImg = opts.templateImg ?? cachedTemplateEl;

  // 1) Mesh Gradient / Aurora Gradient Backdrop (Always preserved!)
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#FFF9E7');
  bgGrad.addColorStop(0.5, '#F2F4F6');
  bgGrad.addColorStop(1, '#E5E8EB');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const mintGlow = ctx.createRadialGradient(W * 0.88, H * 0.10, 20, W * 0.88, H * 0.10, 480);
  mintGlow.addColorStop(0, 'rgba(142, 224, 199, 0.43)');
  mintGlow.addColorStop(1, 'rgba(174, 239, 213, 0)');
  ctx.fillStyle = mintGlow;
  ctx.fillRect(0, 0, W, H);

  const honeyGlow = ctx.createRadialGradient(W * 0.16, H * 0.22, 18, W * 0.16, H * 0.22, 390);
  honeyGlow.addColorStop(0, 'rgba(255, 239, 191, 0.28)');
  honeyGlow.addColorStop(1, 'rgba(255, 239, 191, 0)');
  ctx.fillStyle = honeyGlow;
  ctx.fillRect(0, 0, W, H);

  const lavenderGlow = ctx.createRadialGradient(W * 0.14, H * 0.82, 24, W * 0.14, H * 0.82, 460);
  lavenderGlow.addColorStop(0, 'rgba(232, 243, 255, 0.34)');
  lavenderGlow.addColorStop(1, 'rgba(232, 243, 255, 0)');
  ctx.fillStyle = lavenderGlow;
  ctx.fillRect(0, 0, W, H);

  drawEditorialPaperGrain(ctx, W, H);

  if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
    // Template-space -> canvas-space mapping: frame is enlarged (S) around the horizontal center and moved up (TOP)
    const S = EDITORIAL_FRAME_SCALE;
    const mx = (v: number) => W * (0.5 + (v - 0.5) * S);
    const my = (v: number) => H * (EDITORIAL_FRAME_TOP + (v - EDITORIAL_TPL_FRAME_TOP) * S);

    const scrLeftPx = mx(0.101);
    const scrRightPx = mx(0.907);
    const scrWidthPx = scrRightPx - scrLeftPx;
    const padX = Math.round(W * 0.016);
    const innerX = Math.round(scrLeftPx + padX);
    const innerW = Math.round(scrWidthPx - padX * 2);

    // Dynamic Island sits in the same row as the sub-header (left title / right GPA)
    const diW = W * EDITORIAL_ISLAND_WIDTH_RATIO;
    const diH = Math.round(H * 0.052 * S);
    const diY = Math.round(my(0.164));
    const diCenterY = diY + diH / 2;
    const uniCenterY = Math.round(diCenterY + H * 0.048);

    const contentY = Math.round(H * 0.282);
    const contentH = Math.round(H * 0.866) - contentY;
    const fadeStartY = contentY + contentH + 8;
    const fadeEndY = Math.round(H * 0.918);

    // Layer P: white phone interior + all live UI (crisp UHD vector)
    const phoneLayer = document.createElement('canvas');
    phoneLayer.width = W * SCALE;
    phoneLayer.height = H * SCALE;
    const pCtx = phoneLayer.getContext('2d');
    // Layer F: crayon bezel + outer doodles on a white sheet (white = neutral under multiply)
    const frameLayer = document.createElement('canvas');
    frameLayer.width = W * SCALE;
    frameLayer.height = H * SCALE;
    const fCtx = frameLayer.getContext('2d');
    if (!pCtx || !fCtx) return null;

    pCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';
    fCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    fCtx.imageSmoothingEnabled = true;
    fCtx.imageSmoothingQuality = 'high';

    // 2) Fill the ENTIRE interior (top rounded corners down to bottom) with crisp bright textured paper
    const whiteX = mx(0.087);
    const whiteW = mx(0.919) - whiteX;
    pCtx.fillStyle = '#FFFFFF';
    drawTopRoundedRectPath(pCtx, whiteX, my(0.126), whiteW, H - my(0.126), W * 0.105 * S);
    pCtx.save();
    pCtx.shadowColor = 'rgba(255,255,255,0.9)';
    pCtx.shadowBlur = 6 * SCALE;
    pCtx.fill();
    pCtx.restore();
    pCtx.save();
    pCtx.clip();
    drawEditorialScreenGrain(pCtx, W, H);
    pCtx.restore();

    // 3) Live UI inside the interior
    // Draw the original crayon capsule and its lens together, with the original proportions.
    const lensLeft = 331 / 920;
    const lensTop = 164 / 1152;
    const lensWidth = 268 / 920;
    const lensHeight = 78 / 1152;
    const refW = tplImg.naturalWidth;
    const refH = tplImg.naturalHeight;
    const punchHeight = diW * (refH * lensHeight) / (refW * lensWidth);
    pCtx.save();
    pCtx.globalCompositeOperation = 'multiply';
    pCtx.drawImage(tplImg, refW * lensLeft, refH * lensTop, refW * lensWidth, refH * lensHeight,
      (W - diW) / 2, diCenterY - punchHeight / 2, diW, punchHeight);
    pCtx.restore();
    drawEditorialUniTitle(pCtx, W, H, innerW, opts.universityName, uiFont, uniCenterY);

    pCtx.save();
    drawTopRoundedRectPath(pCtx, whiteX, my(0.126), whiteW, H - my(0.126), W * 0.105 * S);
    pCtx.clip();
    opts.renderPhoneScreen(pCtx, {
      canvasW: W,
      canvasH: H,
      x: Math.round(scrLeftPx),
      y: contentY,
      w: Math.round(scrWidthPx),
      h: fadeEndY - contentY,
      innerX,
      innerW,
      screenInnerLeft: scrLeftPx,
      screenInnerRight: scrRightPx,
      islandWidth: diW,
      islandCenterY: diCenterY,
      contentY,
      contentH,
      uiFont,
    });
    pCtx.save();
    pCtx.globalCompositeOperation = 'multiply';
    pCtx.globalAlpha = 0.32;
    drawEditorialPaperGrain(pCtx, W, H);
    pCtx.restore();
    pCtx.restore();

    // 4) Frame layer: the reference paper and hand-drawn bezel
    fCtx.fillStyle = '#FFFFFF';
    fCtx.fillRect(0, 0, W, H);
    const cleanCrayon = getCleanCrayonLayerCanvas(tplImg);
    if (cleanCrayon) {
      fCtx.save();
      const anchorY = H * EDITORIAL_FRAME_TOP;
      fCtx.translate(W / 2, anchorY);
      fCtx.scale(S, S);
      fCtx.translate(-W / 2, -H * EDITORIAL_TPL_FRAME_TOP);
      fCtx.drawImage(cleanCrayon, 0, 0, W, H);
      fCtx.restore();
    }

    // 5) Natural bottom blur: phone layer dissolves into the gradient, frame layer dissolves into white (multiply-neutral)
    drawFadedPhoneLayer(ctx, phoneLayer, W, H, SCALE, fadeStartY, fadeEndY);
    drawFadedFrameLayer(ctx, frameLayer, W, H, SCALE, fadeStartY, fadeEndY);
    releaseCanvasBuffer(phoneLayer);
    releaseCanvasBuffer(frameLayer);

    // 6) Footer & Top Header rendered STRICTLY LAST (fixed top Z-layer)
    drawEditorialFooterBanner(ctx, W, H, uiFont);
    drawEditorialHeader(ctx, W, H, opts.planBadge, opts.logoImg, uiFont);
    return canvas.toDataURL('image/png', 1.0);
  }

  // Fallback vector sketchbook compositor if the reference has not decoded.
  // 2) Safe-Zone-Filtered Playful Outer Sketchbook Margin Doodles
  ctx.font = `700 40px ${KOMANAVI_BRAND_FONT_STACK}`;
  const fallbackTitleWidth = ctx.measureText('コマナビ').width;
  ctx.font = `700 20px ${uiFont}`;
  const vectorSafeZone = computeHeaderSafeZone({
    canvasW: W,
    canvasH: H,
    planBadge: opts.planBadge,
    badgeMeasuredWidth: ctx.measureText((opts.planBadge || 'PLAN A').trim()).width,
    titleMeasuredWidth: fallbackTitleWidth,
    bezelLeftX: Math.round(W * 0.11),
    bezelRightX: Math.round(W * 0.89),
  });
  drawOuterSketchbookDoodles(ctx, W, H, vectorSafeZone);

  // 3) Crayon-Sketch Hand-Drawn Doodle iPhone Frame
  // Outer Width = 78% of W (left/right margin 11%), Y = 13% ~ 87% (cropped cleanly at blur zone)
  const phoneW = Math.round(W * 0.78);
  const phoneX = Math.round(W * 0.11);
  const phoneY = Math.round(H * 0.13);
  const phoneH = Math.round(H * 0.86);

  const innerX = Math.round(W * 0.17);
  const innerW = Math.round(W * 0.66);
  const scrX = Math.round(W * 0.14);
  const scrY = Math.round(H * 0.156);
  const scrW = Math.round(W * 0.72);
  const scrH = phoneH - (scrY - phoneY) - 24;

  const phoneCanvas = document.createElement('canvas');
  phoneCanvas.width = W * SCALE;
  phoneCanvas.height = H * SCALE;
  const pCtx = phoneCanvas.getContext('2d');

  if (pCtx) {
    pCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';
    // Sketchy crayon side hardware buttons (left mute/vol, right power)
    pCtx.fillStyle = '#FFFFFF';
    pCtx.strokeStyle = '#191F28';
    pCtx.lineWidth = 5;
    pCtx.lineCap = 'round';
    const sideBtns = [
      { bx: phoneX - 15, by: phoneY + 145, bw: 12, bh: 32 },
      { bx: phoneX - 16, by: phoneY + 200, bw: 13, bh: 58 },
      { bx: phoneX - 16, by: phoneY + 272, bw: 13, bh: 58 },
      { bx: phoneX + phoneW + 3, by: phoneY + 225, bw: 13, bh: 82 },
    ];
    for (const b of sideBtns) {
      drawSketchyRoundedRect(pCtx, b.bx, b.by, b.bw, b.bh, 6, 1.5);
      pCtx.fill();
      pCtx.stroke();
    }

    // Crisp pure white phone screen base inside crayon frame
    pCtx.save();
    drawSketchyRoundedRect(pCtx, scrX, scrY, scrW, scrH, 68, 2.5);
    pCtx.fillStyle = '#FFFFFF';
    pCtx.fill();
    pCtx.clip();

    drawEditorialScreenGrain(pCtx, W, H);
    const islandWidth = W * EDITORIAL_ISLAND_WIDTH_RATIO;
    const islandHeight = H * 0.039;
    const islandY = H * 0.183;
    drawEditorialDynamicIsland(pCtx, W, H, { y: islandY, w: islandWidth, h: islandHeight });
    drawEditorialUniTitle(pCtx, W, H, innerW, opts.universityName, uiFont);

    // Render sub-header (31%~34%) & main content (35%~85%, height 50%)
    opts.renderPhoneScreen(pCtx, {
      canvasW: W,
      canvasH: H,
      x: scrX,
      y: scrY,
      w: scrW,
      h: scrH,
      innerX,
      innerW,
      screenInnerLeft: scrX,
      screenInnerRight: scrX + scrW,
      islandWidth,
      islandCenterY: islandY + islandHeight / 2,
      contentY: Math.round(H * 0.35),
      contentH: Math.round(H * 0.50),
      uiFont,
    });
    pCtx.save();
    pCtx.globalCompositeOperation = 'multiply';
    pCtx.globalAlpha = 0.32;
    drawEditorialPaperGrain(pCtx, W, H);
    pCtx.restore();
    pCtx.restore();

    // Textured Black Charcoal Crayon Bezel Frame + Colorful Pastel Crayon Highlights
    drawCrayonSketchyRoundedRect(pCtx, scrX - 10, scrY - 10, scrW + 20, scrH + 20, 74, 3.2, 22);

    // Subtle cheerful crayon highlight flecks embedded inside dark crayon bezel
    pCtx.save();
    pCtx.lineCap = 'round';
    const crayonFlecks = [
      { x1: scrX + 95, y1: scrY - 12, x2: scrX + 165, y2: scrY - 11, col: 'rgba(251, 136, 144, 0.55)' },
      { x1: scrX + scrW - 180, y1: scrY - 11, x2: scrX + scrW - 95, y2: scrY - 12, col: 'rgba(255, 195, 66, 0.55)' },
      { x1: scrX + scrW + 11, y1: scrY + 120, x2: scrX + scrW + 12, y2: scrY + 195, col: 'rgba(49, 130, 246, 0.55)' },
      { x1: scrX - 11, y1: scrY + 260, x2: scrX - 12, y2: scrY + 330, col: 'rgba(63, 213, 153, 0.5)' },
      { x1: scrX + scrW + 10, y1: scrY + 540, x2: scrX + scrW + 11, y2: scrY + 615, col: 'rgba(251, 136, 144, 0.5)' },
    ];
    for (const f of crayonFlecks) {
      pCtx.strokeStyle = f.col;
      pCtx.lineWidth = 4.5;
      pCtx.beginPath();
      pCtx.moveTo(f.x1, f.y1);
      pCtx.lineTo(f.x2, f.y2);
      pCtx.stroke();
    }
    pCtx.restore();

    // 4) Bottom Blur / Fade Region: Y 82% ~ 90%
    const blurStartY = opts.blurStartY ?? Math.round(H * 0.82);
    const fadeEndY = Math.round(H * 0.90);

    const fadeCanvas = document.createElement('canvas');
    fadeCanvas.width = W * SCALE;
    fadeCanvas.height = H * SCALE;
    const fCtx = fadeCanvas.getContext('2d');

    if (fCtx) {
      fCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      fCtx.drawImage(phoneCanvas, 0, 0, W, H);
      fCtx.globalCompositeOperation = 'destination-in';
      const sharpMask = fCtx.createLinearGradient(0, blurStartY, 0, fadeEndY);
      sharpMask.addColorStop(0, 'rgba(0,0,0,1)');
      sharpMask.addColorStop(0.5, 'rgba(0,0,0,0.46)');
      sharpMask.addColorStop(1, 'rgba(0,0,0,0)');
      fCtx.fillStyle = sharpMask;
      fCtx.fillRect(0, 0, W, H);
      fCtx.globalCompositeOperation = 'source-over';
      ctx.drawImage(fadeCanvas, 0, 0, W, H);

      const blurLayer = document.createElement('canvas');
      blurLayer.width = W * SCALE;
      blurLayer.height = H * SCALE;
      const bCtx = blurLayer.getContext('2d');
      if (bCtx) {
        bCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
        bCtx.filter = 'blur(14px)';
        bCtx.drawImage(phoneCanvas, 0, 0, W, H);
        bCtx.filter = 'none';
        bCtx.globalCompositeOperation = 'destination-in';
        const blurMask = bCtx.createLinearGradient(0, blurStartY, 0, fadeEndY + 18);
        blurMask.addColorStop(0, 'rgba(0,0,0,0)');
        blurMask.addColorStop(0.4, 'rgba(0,0,0,0.65)');
        blurMask.addColorStop(0.8, 'rgba(0,0,0,0.28)');
        blurMask.addColorStop(1, 'rgba(0,0,0,0)');
        bCtx.fillStyle = blurMask;
        bCtx.fillRect(0, blurStartY - 12, W, fadeEndY - blurStartY + 36);
        bCtx.globalCompositeOperation = 'source-over';
        ctx.drawImage(blurLayer, 0, 0, W, H);
        releaseCanvasBuffer(blurLayer);
      }
      releaseCanvasBuffer(fadeCanvas);
    } else {
      ctx.drawImage(phoneCanvas, 0, 0, W, H);
    }
    releaseCanvasBuffer(phoneCanvas);

    // Soft warm paper fade right into footer zone
    const mistGrad = ctx.createLinearGradient(0, blurStartY + 24, 0, fadeEndY + 10);
    mistGrad.addColorStop(0, 'rgba(241, 239, 231, 0)');
    mistGrad.addColorStop(0.65, 'rgba(241, 239, 231, 0.78)');
    mistGrad.addColorStop(1, 'rgba(235, 232, 222, 0.96)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, blurStartY + 24, W, fadeEndY - blurStartY + 12);
  }

  // 5) Bottom Obsidian Footer Banner + Top Header rendered STRICTLY LAST (fixed top Z-layer)
  drawEditorialFooterBanner(ctx, W, H, uiFont);
  drawEditorialHeader(ctx, W, H, opts.planBadge, opts.logoImg, uiFont);

  return canvas.toDataURL('image/png', 1.0);
}

export function dataUrlToFileSync(dataUrl: string, filename: string): File | null {
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:')) return null;
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const mimeMatch = dataUrl.slice(0, commaIdx).match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binStr = window.atob(dataUrl.slice(commaIdx + 1));
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mime });
  } catch {
    return null;
  }
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * Synchronous PNG download safe for Samsung Internet (Android), Chrome Android, Safari, and Desktop.
 * IMPORTANT: Executes with ZERO await before a.click() so mobile browsers never block the gesture.
 * Uses direct data:image/png href on Android/Samsung Internet (avoiding Samsung's broken blob: download handler).
 */
export function saveDataUrlPngSync(dataUrl: string, filename: string): boolean {
  if (typeof document === 'undefined' || !dataUrl) return false;
  const androidSaver = getAndroidFileSaverBridge();
  if (androidSaver?.saveFile) {
    void androidSaver
      .saveFile({ filename, mimeType: 'image/png', dataUrlOrBase64: dataUrl, showNativeToast: false })
      .catch(() => {});
    return true;
  }
  try {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}

/**
 * Synchronous PNG download directly from canvas element (zero await before download click).
 */
export function saveCanvasAsPngSync(
  canvas: HTMLCanvasElement,
  filename: string
): { ok: boolean; dataUrl: string | null } {
  if (typeof document === 'undefined') return { ok: false, dataUrl: null };
  try {
    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const ok = saveDataUrlPngSync(dataUrl, filename);
    return { ok, dataUrl };
  } catch {
    return { ok: false, dataUrl: null };
  }
}

function drawViralCardToCanvas(
  spec: ViralCardSpec,
  logoImg: HTMLImageElement | null,
  templateImg?: HTMLImageElement | null
): string | null {
  return renderEditorialIphoneScene({
    universityName: spec.universityName,
    planBadge: spec.topRightBadge || spec.badgeText,
    logoImg,
    templateImg: templateImg ?? cachedTemplateEl,
    renderPhoneScreen: (ctx, scr) => {
      const { innerX, innerW, contentY, contentH, uiFont } = scr;
      const isGpaCard = spec.loopId === 'gpa_milestone_card';

      const scaleMatch = spec.subline.match(/(\d+(?:\.\d+)?)\s*(?:満点|制)/);
      const gpaDisplay = spec.metrics[0]?.value?.trim() || '0.00';
      const parsedGpa = parseFloat(gpaDisplay);
      const maxGpaScale = scaleMatch
        ? Math.max(1, parseFloat(scaleMatch[1]) || 4.0)
        : Number.isFinite(parsedGpa) && parsedGpa > 4.3
          ? 5.0
          : 4.0;

      drawEditorialPhoneHeader(
        ctx,
        scr,
        isGpaCard ? '成績サマリー' : spec.badgeText,
        isGpaCard ? `試算GPA ${gpaDisplay} / ${maxGpaScale.toFixed(1)}` : undefined
      );

      let listHeaderY: number;

      if (isGpaCard) {
        // Match マイ時間割's exact unified rounded notebook sheet frame
        const gx = scr.screenInnerLeft + 6;
        const gy = contentY;
        const gw = scr.screenInnerRight - scr.screenInnerLeft - 12;
        const gh = contentH;
        const sheetRadius = 24;

        const heroH = Math.round(gh * 0.37);
        const stripY = gy + heroH;
        const stripH = Math.round(gh * 0.125);
        const listTopY = stripY + stripH;

        // 1) Crisp Editorial Paper Sheet (subtle warm mist wash on top hero, pure matte white below)
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRect(ctx, gx, gy, gw, gh, sheetRadius);
        ctx.fill();
        ctx.clip();

        const heroWash = ctx.createLinearGradient(gx, gy, gx, stripY);
        heroWash.addColorStop(0, '#F7FAFF');
        heroWash.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = heroWash;
        ctx.fillRect(gx, gy, gw, heroH);

        // Clean tinted 3-column ledger band
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(gx, stripY, gw, stripH);

        drawEditorialScreenGrain(ctx, scr.canvasW, scr.canvasH);

        // Crisp hairline ruling lines
        ctx.strokeStyle = '#E5E8EB';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(gx, stripY);
        ctx.lineTo(gx + gw, stripY);
        ctx.moveTo(gx, listTopY);
        ctx.lineTo(gx + gw, listTopY);
        ctx.stroke();
        ctx.restore();

        // Sheet perimeter outline matching マイ時間割
        ctx.save();
        ctx.strokeStyle = '#D1D6DB';
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, gx, gy, gw, gh, sheetRadius);
        ctx.stroke();
        ctx.restore();

        // 2) Bold Editorial GPA Centerpiece (large mobile-legible typography + obsidian contrast pill)
        const hasGpa = Number.isFinite(parsedGpa) && parsedGpa > 0;
        const pct = hasGpa ? Math.min(100, Math.round((parsedGpa / maxGpaScale) * 100)) : 0;
        const centerX = gx + gw / 2;

        ctx.save();
        ctx.fillStyle = '#6B7684';
        ctx.font = `700 18px ${uiFont}`;
        drawSpacedCenteredText(
          ctx,
          `GPA SUMMARY · ${spec.topRightBadge || 'PLAN A'}`,
          centerX,
          gy + 42,
          1.6,
          gw - 64
        );
        ctx.restore();

        ctx.save();
        ctx.font = `900 114px ${uiFont}`;
        const mainGpaW = measureEditorialTextWidth(ctx, gpaDisplay, true);
        ctx.font = `700 32px ${uiFont}`;
        const scaleSuffix = ` / ${maxGpaScale.toFixed(1)}`;
        const suffixW = measureEditorialTextWidth(ctx, scaleSuffix, true);
        const totalGpaW = mainGpaW + suffixW;
        const gpaStartX = Math.round(centerX - totalGpaW / 2);
        const gpaBaseY = gy + Math.round(heroH * 0.645);

        // Harmonized dual pastel pencil underline echoing the university title stroke
        const hlX1 = gpaStartX - 14;
        const hlX2 = gpaStartX + mainGpaW + 12;
        const hlY = gpaBaseY - 9;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#FFE69B';
        ctx.lineWidth = 20;
        ctx.globalAlpha = 0.78;
        ctx.beginPath();
        ctx.moveTo(hlX1, hlY + 2);
        ctx.quadraticCurveTo((hlX1 + hlX2) / 2, hlY - 4, hlX2, hlY);
        ctx.stroke();
        ctx.strokeStyle = '#DCEBFF';
        ctx.lineWidth = 8;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(hlX1 + (hlX2 - hlX1) * 0.25, hlY + 12);
        ctx.quadraticCurveTo((hlX1 + hlX2) / 2 + 14, hlY + 8, hlX2 + 10, hlY + 10);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#191F28';
        ctx.font = `900 114px ${uiFont}`;
        fillEditorialText(ctx, gpaDisplay, gpaStartX, gpaBaseY, { keepKanaWeight: true });

        ctx.fillStyle = '#8B95A1';
        ctx.font = `700 32px ${uiFont}`;
        fillEditorialText(ctx, scaleSuffix, gpaStartX + mainGpaW, gpaBaseY - 8, { keepKanaWeight: true });

        // High-contrast matte obsidian anchor pill tying hero to KomaNavi brand banner
        const pillText = hasGpa ? `見込・実績 GPA · 達成率 ${pct}%` : '見込・実績 GPA';
        ctx.font = `700 18px ${uiFont}`;
        const pillW = Math.min(gw - 64, measureEditorialTextWidth(ctx, pillText, true) + 38);
        const pillH = 34;
        const pillX = Math.round(centerX - pillW / 2);
        const pillY = gy + heroH - pillH - 22;
        ctx.fillStyle = '#191F28';
        drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        fillEditorialText(ctx, pillText, centerX, pillY + pillH / 2 + 1, { keepKanaWeight: true });
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.restore();

        // 3) Balanced 3-Column Ledger Strip (legible small labels + crisp normal values)
        const footerMetrics =
          spec.metrics.length >= 3
            ? [
                spec.metrics[1],
                spec.metrics[2],
                { label: '評価基準', value: `${maxGpaScale.toFixed(1)}満点` },
              ]
            : spec.metrics;
        const metricCount = Math.max(1, footerMetrics.length);
        const colW = gw / metricCount;
        ctx.save();
        footerMetrics.forEach((m, idx) => {
          const colX = gx + idx * colW;
          const colCenterX = colX + colW / 2;
          if (idx > 0) {
            ctx.strokeStyle = '#E5E8EB';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(colX, stripY + 16);
            ctx.lineTo(colX, stripY + stripH - 16);
            ctx.stroke();
          }
          ctx.textAlign = 'center';
          ctx.fillStyle = '#6B7684';
          ctx.font = `700 18.5px ${uiFont}`;
          fillEditorialText(ctx, fitTextWithEllipsis(ctx, m.label, colW - 22, true), colCenterX, stripY + Math.round(stripH * 0.37), {
            keepKanaWeight: true,
          });
          ctx.fillStyle = '#191F28';
          ctx.font = `800 27px ${uiFont}`;
          fillEditorialText(ctx, fitTextWithEllipsis(ctx, m.value, colW - 22, true), colCenterX, stripY + Math.round(stripH * 0.79), {
            keepKanaWeight: true,
          });
        });
        ctx.textAlign = 'left';
        ctx.restore();

        // 4) Minimalist Editorial Transcript List — 成績ベスト TOP 3 (refined scale, legible metadata)
        const padX = 28;
        const rowLeft = gx + padX;
        const rowRight = gx + gw - padX;
        const subHeaderH = 54;
        const subHeaderBaseY = listTopY + 36;

        ctx.save();
        ctx.fillStyle = '#191F28';
        ctx.font = `800 22px ${uiFont}`;
        fillEditorialText(ctx, '成績ベスト TOP 3', rowLeft, subHeaderBaseY, { keepKanaWeight: true });
        ctx.fillStyle = '#8B95A1';
        ctx.font = `700 17.5px ${uiFont}`;
        ctx.textAlign = 'right';
        fillEditorialText(ctx, '上位3科目 · 評価', rowRight, subHeaderBaseY - 1, { keepKanaWeight: true });
        ctx.textAlign = 'left';

        ctx.strokeStyle = '#EBF0F5';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(rowLeft, listTopY + subHeaderH);
        ctx.lineTo(rowRight, listTopY + subHeaderH);
        ctx.stroke();
        ctx.restore();

        const rowsTop = listTopY + subHeaderH;
        const bottomPad = 14;
        const rowsAvailH = gy + gh - bottomPad - rowsTop;
        const rowH = Math.floor(rowsAvailH / 3);
        const items = spec.highlights.slice(0, 3);

        items.forEach((rawLine, i) => {
          const parts = rawLine.split('｜');
          const hasStructured = parts.length >= 2;
          const courseName = hasStructured ? parts[0].trim() : rawLine;
          const gradeStr = hasStructured ? parts[1].trim() : '';
          const metaStr = hasStructured ? (parts[2] ?? '').trim() : '';

          const rowY = rowsTop + i * rowH;
          const rowMidY = rowY + Math.round(rowH / 2);
          const courseColor = spec.highlightColors?.[i] ?? TT_COLORS[i % TT_COLORS.length];

          // Delicate hairline divider between rows
          if (i > 0) {
            ctx.save();
            ctx.strokeStyle = '#EBF0F5';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(rowLeft, rowY);
            ctx.lineTo(rowRight, rowY);
            ctx.stroke();
            ctx.restore();
          }

          // Sleek vertical course-color bar (4.5px) + compact rank badge ("1" obsidian, "2"/"3" soft slate)
          ctx.save();
          ctx.fillStyle = courseColor.ink;
          ctx.globalAlpha = 0.78;
          drawRoundedRect(ctx, rowLeft, rowMidY - 22, 4.5, 44, 2.25);
          ctx.fill();
          ctx.globalAlpha = 1;

          const badgeSize = 32;
          const badgeX = rowLeft + 16;
          const badgeY = rowMidY - badgeSize / 2;
          ctx.fillStyle = i === 0 ? '#191F28' : '#F2F4F6';
          drawRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, 10);
          ctx.fill();
          ctx.fillStyle = i === 0 ? '#FFFFFF' : '#4E5968';
          ctx.font = `800 18px ${uiFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          fillEditorialText(ctx, `${i + 1}`, badgeX + badgeSize / 2, rowMidY + 1, { keepKanaWeight: true });
          ctx.restore();

          // Balanced high-contrast right-aligned grade letter
          const gradeReserveW = gradeStr ? 84 : 0;
          if (gradeStr) {
            const isTopGrade = gradeStr === 'A+' || gradeStr === 'S';
            ctx.save();
            ctx.fillStyle = isTopGrade ? '#2563EB' : '#191F28';
            ctx.font = `900 31px ${uiFont}`;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            fillEditorialText(ctx, gradeStr, rowRight, rowMidY + 1, { keepKanaWeight: true });
            ctx.restore();
          }

          // Crisp course name + enlarged legible schedule/credit subline
          const textX = rowLeft + 62;
          const textMaxW = rowRight - textX - gradeReserveW;
          let titleFont = 25;
          ctx.font = `700 ${titleFont}px ${uiFont}`;
          let wrapped = wrapSmartCanvasLines(ctx, courseName, textMaxW, 2, { keepKanaWeight: true });
          if (wrapped.length >= 2) {
            titleFont = 21;
            ctx.font = `700 ${titleFont}px ${uiFont}`;
            wrapped = wrapSmartCanvasLines(ctx, courseName, textMaxW, 2, { keepKanaWeight: true });
          }

          ctx.fillStyle = '#191F28';
          if (wrapped.length === 1) {
            fillEditorialText(
              ctx,
              wrapped[0],
              textX,
              metaStr ? rowY + Math.round(rowH * 0.44) : rowMidY + 8,
              { keepKanaWeight: true }
            );
            if (metaStr) {
              ctx.fillStyle = '#6B7684';
              ctx.font = `700 18.5px ${uiFont}`;
              fillEditorialText(ctx, fitTextWithEllipsis(ctx, metaStr, textMaxW, true), textX, rowY + Math.round(rowH * 0.77), {
                keepKanaWeight: true,
              });
            }
          } else {
            fillEditorialText(ctx, wrapped[0], textX, rowY + Math.round(rowH * 0.41), { keepKanaWeight: true });
            fillEditorialText(ctx, wrapped[1], textX, rowY + Math.round(rowH * 0.73), { keepKanaWeight: true });
          }
        });

        if (items.length === 0) {
          ctx.save();
          ctx.fillStyle = '#6B7684';
          ctx.font = `700 21px ${uiFont}`;
          ctx.textAlign = 'center';
          fillEditorialText(ctx, 'コマナビで履修・成績管理をはじめよう', centerX, rowsTop + Math.round(rowsAvailH * 0.48), {
            keepKanaWeight: true,
          });
          ctx.textAlign = 'left';
          ctx.restore();
        }
        return;
      }

      // Non-GPA Viral Cards (Group / Course Review / Campus Rank) — unified crisp bold weights
      {
        const topCardH = Math.round(contentH * 0.25);
        ctx.fillStyle = '#F9FAFB';
        drawRoundedRect(ctx, innerX, contentY, innerW, topCardH, 20);
        ctx.fill();
        ctx.strokeStyle = '#D1D6DB';
        ctx.lineWidth = 2;
        ctx.stroke();

        const textAreaW = innerW - 36;
        ctx.fillStyle = '#191F28';
        ctx.font = `700 30px ${uiFont}`;
        fillEditorialText(ctx, fitTextWithEllipsis(ctx, spec.headline, textAreaW, true), innerX + 20, contentY + 46, {
          keepKanaWeight: true,
        });

        ctx.fillStyle = '#4E5968';
        ctx.font = `700 17px ${uiFont}`;
        fillEditorialText(ctx, fitTextWithEllipsis(ctx, spec.subline, textAreaW, true), innerX + 20, contentY + 74, {
          keepKanaWeight: true,
        });

        const mGap = 12;
        const mTileW = Math.floor((textAreaW - mGap * (spec.metrics.length - 1)) / Math.max(1, spec.metrics.length));
        spec.metrics.forEach((m, idx) => {
          const tx = innerX + 20 + idx * (mTileW + mGap);
          const ty = contentY + 90;
          const th = topCardH - 104;
          ctx.fillStyle = '#FFFFFF';
          drawRoundedRect(ctx, tx, ty, mTileW, th, 14);
          ctx.fill();
          ctx.strokeStyle = '#E5E8EB';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#6B7684';
          ctx.font = `700 13.5px ${uiFont}`;
          fillEditorialText(ctx, fitTextWithEllipsis(ctx, m.label, mTileW - 20, true), tx + 12, ty + 22, {
            keepKanaWeight: true,
          });
          ctx.fillStyle = '#191F28';
          ctx.font = `700 24px ${uiFont}`;
          fillEditorialText(ctx, fitTextWithEllipsis(ctx, m.value, mTileW - 22, true), tx + 12, ty + th - 12, {
            keepKanaWeight: true,
          });
        });

        listHeaderY = contentY + topCardH + Math.round(contentH * 0.06);
      }

      // Section Header Row (clean minimalist header, no dashboard blue bar)
      ctx.save();
      ctx.fillStyle = '#191F28';
      ctx.font = `700 22px ${uiFont}`;
      fillEditorialText(
        ctx,
        isGpaCard ? '成績ベスト TOP 3' : 'ハイライト',
        innerX + 2,
        listHeaderY,
        { keepKanaWeight: true }
      );
      if (isGpaCard) {
        ctx.fillStyle = '#8B95A1';
        ctx.font = `600 14px ${uiFont}`;
        ctx.textAlign = 'right';
        fillEditorialText(ctx, '上位履修科目', innerX + innerW - 2, listHeaderY - 1, { keepKanaWeight: true });
        ctx.textAlign = 'left';
      }
      ctx.restore();

      const cardsTop = listHeaderY + 16;
      const cardsAvailH = contentY + contentH - cardsTop;
      const rowGap = 12;
      const rowH = Math.floor((cardsAvailH - rowGap * 2) / 3);
      const items = spec.highlights.slice(0, 3);

      items.forEach((rawLine, i) => {
        const parts = rawLine.split('｜');
        const hasStructured = parts.length >= 2;
        const courseName = hasStructured ? parts[0].trim() : rawLine;
        const gradeStr = hasStructured ? parts[1].trim() : '';
        const metaStr = hasStructured ? (parts[2] ?? '').trim() : '';

        const rowY = cardsTop + i * (rowH + rowGap);
        const usePastelCourseTheme = isGpaCard || spec.loopId === 'timetable_card';
        const courseColor =
          spec.highlightColors?.[i] ??
          (usePastelCourseTheme ? TT_COLORS[i % TT_COLORS.length] : undefined);
        const accent = courseColor ?? SHOWCASE_ACCENTS[i % SHOWCASE_ACCENTS.length];
        const cardRadius = 18;

        // Flat, crisp milky pastel course tile matching the Timetable PNG tiles
        ctx.fillStyle = courseColor?.bg ?? '#F9FAFB';
        drawRoundedRect(ctx, innerX, rowY, innerW, rowH, cardRadius);
        ctx.fill();
        if (!courseColor) {
          ctx.strokeStyle = '#D1D6DB';
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, innerX, rowY, innerW, rowH, cardRadius);
          ctx.stroke();
        }

        // Compact Rank Pill (#1 warm gold tint, #2/#3 clean white matching timetable badges)
        const rankSize = Math.min(40, Math.round(rowH * 0.44));
        const rankX = innerX + 16;
        const rankY = rowY + Math.round((rowH - rankSize) / 2);
        ctx.fillStyle = i === 0 && isGpaCard ? '#FFF4CC' : courseColor ? 'rgba(255, 255, 255, 0.92)' : accent.bg;
        drawRoundedRect(ctx, rankX, rankY, rankSize, rankSize, 12);
        ctx.fill();
        ctx.fillStyle = i === 0 && isGpaCard ? '#8A5A00' : accent.ink;
        ctx.font = `800 18px ${uiFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        fillEditorialText(ctx, `#${i + 1}`, rankX + rankSize / 2, rankY + rankSize / 2 + 0.5, { keepKanaWeight: true });
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        // Grade Pill on the right (clean white capsule matching timetable room badges)
        const gradeBoxW = gradeStr ? 72 : 0;
        if (gradeStr) {
          const gradeH = Math.min(44, rowH - 28);
          const gx = innerX + innerW - 16 - gradeBoxW;
          const gyBox = rowY + Math.round((rowH - gradeH) / 2);
          ctx.fillStyle = courseColor ? 'rgba(255, 255, 255, 0.92)' : '#191F28';
          drawRoundedRect(ctx, gx, gyBox, gradeBoxW, gradeH, gradeH / 2);
          ctx.fill();
          ctx.fillStyle = courseColor?.ink ?? '#FFFFFF';
          ctx.font = `800 25px ${uiFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          fillEditorialText(ctx, gradeStr, gx + gradeBoxW / 2, gyBox + gradeH / 2 + 0.5, { keepKanaWeight: true });
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }

        // Full Bold Smart-Wrapped Course Title (matching Timetable Card's crisp uniform bold!)
        const textX = rankX + rankSize + 14;
        const textMaxW = innerX + innerW - textX - (gradeBoxW > 0 ? gradeBoxW + 28 : 18);
        let titleFont = 23;
        ctx.font = `700 ${titleFont}px ${uiFont}`;
        let wrapped = wrapSmartCanvasLines(ctx, courseName, textMaxW, 2, { keepKanaWeight: true });
        if (wrapped.length >= 2 && measureEditorialTextWidth(ctx, wrapped[1], true) > textMaxW * 0.92) {
          titleFont = 20;
          ctx.font = `700 ${titleFont}px ${uiFont}`;
          wrapped = wrapSmartCanvasLines(ctx, courseName, textMaxW, 2, { keepKanaWeight: true });
        }

        ctx.fillStyle = courseColor?.ink ?? '#191F28';
        if (wrapped.length === 1) {
          fillEditorialText(
            ctx,
            wrapped[0],
            textX,
            metaStr ? rowY + Math.round(rowH * 0.45) : rowY + Math.round(rowH * 0.57),
            { keepKanaWeight: true }
          );
          if (metaStr) {
            ctx.save();
            ctx.globalAlpha = 0.74;
            ctx.fillStyle = courseColor?.ink ?? '#4E5968';
            ctx.font = `700 15px ${uiFont}`;
            fillEditorialText(ctx, fitTextWithEllipsis(ctx, metaStr, textMaxW, true), textX, rowY + Math.round(rowH * 0.76), {
              keepKanaWeight: true,
            });
            ctx.restore();
          }
        } else {
          fillEditorialText(ctx, wrapped[0], textX, rowY + Math.round(rowH * 0.4), { keepKanaWeight: true });
          fillEditorialText(ctx, wrapped[1], textX, rowY + Math.round(rowH * 0.71), { keepKanaWeight: true });
        }
      });

      if (items.length === 0) {
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        const emptyCardH = isGpaCard ? Math.round(cardsAvailH * 0.72) : 150;
        drawRoundedRect(ctx, innerX, cardsTop, innerW, emptyCardH, 22);
        ctx.fill();
        ctx.strokeStyle = 'rgba(25, 31, 40, 0.08)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#6B7684';
        ctx.font = `700 22px ${uiFont}`;
        ctx.textAlign = 'center';
        fillEditorialText(ctx, 'コマナビで履修・成績管理をはじめよう', innerX + innerW / 2, cardsTop + emptyCardH / 2 + 7, {
          keepKanaWeight: true,
        });
        ctx.textAlign = 'left';
        ctx.restore();
      }
    },
  });
}

export function renderViralCardDataUrl(spec: ViralCardSpec): string | null {
  return drawViralCardToCanvas(spec, cachedLogoEl);
}

export async function renderViralCardDataUrlAsync(spec: ViralCardSpec): Promise<string | null> {
  const sampleText = `${spec.universityName || ''}${spec.badgeText || ''}${spec.headline || ''}${spec.subline || ''}${(spec.metrics || []).map((m) => `${m.label}${m.value}`).join('')}`;
  const [logoImg, templateImg] = await Promise.all([
    loadBrandLogoImage(),
    loadSketchTemplateImage(),
    ensureUiFontsReady(sampleText),
  ]);
  return drawViralCardToCanvas(spec, logoImg, templateImg);
}

/**
 * Synchronous Share / Download execution inside user gesture:
 * - On iOS Safari: triggers native Web Share Sheet (allowing direct Photos / Camera Roll save).
 * - On Samsung Internet / Chrome Android / Desktop: triggers synchronous <a href={dataUrl} download={filename}>.
 */
export function saveOrShareViralCardSync(
  spec: ViralCardSpec,
  dataUrl: string | null,
  mode: 'download' | 'share'
): 'shared' | 'downloaded' | 'copied' | 'failed' {
  if (!dataUrl) return 'failed';

  const androidSaver = getAndroidFileSaverBridge();
  if (mode === 'share' && androidSaver?.shareFile) {
    void androidSaver
      .shareFile({
        filename: spec.filename,
        mimeType: 'image/png',
        dataUrlOrBase64: dataUrl,
        title: spec.headline,
        text: spec.shareText,
      })
      .catch(() => {});
    return 'shared';
  }

  if (mode === 'share' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = dataUrlToFileSync(dataUrl, spec.filename);
    if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        void navigator.share({
          title: spec.headline,
          text: spec.shareText,
          files: [file],
        });
        return 'shared';
      } catch {
        // Fallback to download below
      }
    }
  }

  // Direct synchronous PNG download (100% Samsung Internet & Chrome compatible)
  if (saveDataUrlPngSync(dataUrl, spec.filename)) {
    return 'downloaded';
  }

  return 'failed';
}
