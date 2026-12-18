import { TT_COLORS } from '@/data/constants';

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



export const VIRAL_LOOP_IDS: ViralLoopId[] = [
  'timetable_card',
  'free_slot_card',
  'course_review_card',
  'campus_group_card',
  'gpa_milestone_card',
  'campus_rank_card',
];



export const KOMANAVI_UI_FONT_STACK =
  '"KomaNaviDeviceFont", "KomaNaviDeviceFontLatin", system-ui, -apple-system, BlinkMacSystemFont, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export const KOMANAVI_MINCHO_FONT_STACK =
  '"Noto Serif JP Variable", "Noto Serif JP", serif';

export const KOMANAVI_BRAND_FONT_STACK = '"Noto Sans JP Variable", "Noto Sans JP", sans-serif';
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

export const CARD_PRELOAD_SAMPLE_TEXT =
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

export const JAPANESE_KANA_CHAR_RE = /^[\u3040-\u309F\u30A1-\u30FA\u30FC-\u30FF\u31F0-\u31FF\uFF66-\uFF9F]$/;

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

export let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;
export let cachedLogoEl: HTMLImageElement | null = null;
export let cachedTemplatePromise: Promise<HTMLImageElement | null> | null = null;
export let cachedTemplateEl: HTMLImageElement | null = null;
export let cachedCleanCrayonLayer: HTMLCanvasElement | null = null;
export let cachedPaperGrain: HTMLCanvasElement | null = null;

/** Pre-warm logo, sketch frame template, and Google Mincho font early so share card generation feels instant */
export function prewarmViralCardAssets(): void {
  if (typeof window === 'undefined') return;
  void loadBrandLogoImage();
  void loadSketchTemplateImage();
  void ensureUiFontsReady();
}

/** Share-card geometry: crayon frame enlarged around center and pulled up so content fills the card */
// The capsule spans 211 pixels in the 927-pixel visual reference.
export const EDITORIAL_ISLAND_WIDTH_RATIO = 211 / 927;
export const EDITORIAL_FRAME_SCALE = 1.04;
export const EDITORIAL_FRAME_TOP = 0.105; // canvas Y fraction where the (enlarged) frame top lands
export const EDITORIAL_TPL_FRAME_TOP = 0.10; // template Y fraction of the frame top edge

export function drawTopRoundedRectPath(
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

export function drawEditorialPaperGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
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

export function getCleanCrayonLayerCanvas(tplImg: HTMLImageElement): HTMLCanvasElement | null {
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

export function drawSketchyRoundedRect(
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
export function drawColoredPencilText(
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

export function drawSpacedCenteredText(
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

export function drawCrayonSketchyRoundedRect(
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

export function releaseCanvasBuffer(canvas: HTMLCanvasElement): void {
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

