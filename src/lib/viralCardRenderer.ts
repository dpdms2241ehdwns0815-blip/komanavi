/**
 * Phase A5: Zero-Cost Organic Viral Engine
 *
 * Ultra-HD (1440x1800) KomaNavi Editorial App-Showcase PNG Renderer & Cross-Platform Save/Share Bridge.
 * - Uses official /assets/brand/komanavi-logo.jpg brand logo & strict UI font parity.
 * - Zero async delays inside click handlers so Samsung Internet (Android) & iOS Safari preserve user-gesture downloads.
 */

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
  shareUrl: string;
  shareText: string;
  filename: string;
}

const LOOP_META: Record<ViralLoopId, { badge: string; prefix: string; utm: string }> = {
  timetable_card: { badge: '時間割プラン', prefix: 'timetable', utm: 'viral_timetable' },
  free_slot_card: { badge: 'キャンパスタイム', prefix: 'freeslots', utm: 'viral_freeslot' },
  course_review_card: { badge: '講義レビュー', prefix: 'course', utm: 'viral_review' },
  campus_group_card: { badge: '募集・オープンチャット', prefix: 'group', utm: 'viral_group' },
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
  { bg: '#F6E6E8', ink: '#7F2D36' },
  { bg: '#E4EFE9', ink: '#26543D' },
  { bg: '#E5ECF4', ink: '#2B496B' },
  { bg: '#ECE8F4', ink: '#47396B' },
  { bg: '#F3ECE1', ink: '#665032' },
];

export const KOMANAVI_UI_FONT_STACK =
  '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", "Noto Sans JP", serif';

export function getLiveUiFontFamily(): string {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const bodyFont = window.getComputedStyle(document.body).fontFamily?.trim();
    if (bodyFont) return bodyFont;
    const varFont = window.getComputedStyle(document.documentElement).getPropertyValue('--font-sans')?.trim();
    if (varFont) return varFont;
  }
  return KOMANAVI_UI_FONT_STACK;
}

export async function ensureUiFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await document.fonts.ready;
    await Promise.allSettled([
      document.fonts.load('400 28px "Noto Serif JP"'),
      document.fonts.load('500 28px "Noto Serif JP"'),
      document.fonts.load('600 28px "Noto Serif JP"'),
      document.fonts.load('700 28px "Noto Serif JP"'),
    ]);
  } catch {
    // Fallback gracefully to system serif/UI font
  }
}

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;
let cachedLogoEl: HTMLImageElement | null = null;
let cachedTemplatePromise: Promise<HTMLImageElement | null> | null = null;
let cachedTemplateEl: HTMLImageElement | null = null;
let cachedCleanCrayonLayer: HTMLCanvasElement | null = null;

/** Share-card geometry: crayon frame enlarged around center and pulled up so content fills the card */
const EDITORIAL_FRAME_SCALE = 1.14;
const EDITORIAL_FRAME_TOP = 0.105; // canvas Y fraction where the (enlarged) frame top lands
const EDITORIAL_TPL_FRAME_TOP = 0.138; // template Y fraction of the frame top edge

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

  // Soft-knee paper normalization: neutral cream paper pixels become pure #FFFFFF (transparent in multiply)
  // while keeping colored outer doodles and charcoal bezel edges anti-aliased & vivid.
  try {
    const imgData = wCtx.getImageData(0, 0, rw, rh);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (maxC - minC < 26) {
        const lum = (r + g + b) / 3;
        if (lum >= 228) {
          const t = Math.min(1, (lum - 228) / 14);
          data[i] = Math.round(r + (255 - r) * t);
          data[i + 1] = Math.round(g + (255 - g) * t);
          data[i + 2] = Math.round(b + (255 - b) * t);
        }
      }
    }
    wCtx.putImageData(imgData, 0, 0);
  } catch {
    // Gracefully skip pixel pass if environment blocks pixel read
  }

  // Mask out rasterized top header band (strictly above bezel arch at 0.138*rh), full phone interior, and bottom footer + Gemini watermark
  wCtx.fillStyle = '#FFFFFF';
  wCtx.fillRect(0, 0, rw, Math.round(rh * 0.130));
  wCtx.fillRect(0, Math.round(rh * 0.888), rw, rh - Math.round(rh * 0.888));
  drawTopRoundedRectPath(wCtx, rw * 0.157, rh * 0.169, rw * 0.688, rh * 0.72, rw * 0.07);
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
    img.src = '/assets/brand/sketch-frame-template.jpg?v=1';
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
    img.src = '/assets/brand/komanavi-logo.jpg?v=2';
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
  ctx.fillStyle = '#FAF8F4';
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
    ctx.fillStyle = '#111111';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(size * 0.48)}px ${getLiveUiFontFamily()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('K', x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();

  ctx.strokeStyle = '#E4E4E7';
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
  const origin =
    (baseUrl ||
      (typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_APP_SHARE_BASE_URL : '') ||
      (typeof window !== 'undefined' ? window.location.origin : '') ||
      'https://komanavi.app'
    ).replace(/\/+$/, '');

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
  const cleanHighlights = input.highlights.map((h) => h.trim()).filter(Boolean).slice(0, 5);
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
    highlights: cleanHighlights,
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
  color = '#18181B'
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

export function fitTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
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
  maxLines = 3
): string[] {
  const rawTokens = text.match(/[A-Za-z0-9.+_-]+|\s+|./gu) ?? [text];
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (/^[A-Za-z0-9.+_-]+$/.test(tok) && ctx.measureText(tok).width > maxWidth) {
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
    if (ctx.measureText(candidate).width > maxWidth && current) {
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
  subHeaderY: number;
  contentY: number;
  contentH: number;
  uiFont: string;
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
    ctx.strokeStyle = `rgba(24, 24, 27, ${p.alpha})`;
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
  drawFivePointStar(W * 0.056, H * 0.205, 20, '#F59E0B', 0.26);
  if (canPlace(W * 0.045 - 16, H * 0.285 - 16, 32, 32)) {
    drawHandDoodleSparkle(ctx, W * 0.045, H * 0.285, 14, '#38BDF8');
  }
  // Coral curly loop
  if (canPlace(W * 0.035, H * 0.35, W * 0.06, H * 0.08)) {
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.048, H * 0.37);
    ctx.bezierCurveTo(W * 0.088, H * 0.355, W * 0.085, H * 0.405, W * 0.052, H * 0.395);
    ctx.quadraticCurveTo(W * 0.036, H * 0.39, W * 0.068, H * 0.422);
    ctx.stroke();
  }
  if (canPlace(W * 0.055 - 18, H * 0.475 - 18, 36, 36)) {
    drawHandDoodleSparkle(ctx, W * 0.055, H * 0.475, 16, '#38BDF8');
  }
  drawFivePointStar(W * 0.068, H * 0.59, 22, '#EAB308', 0.24);
  // Subtle green swirl
  if (canPlace(W * 0.04, H * 0.65, W * 0.05, H * 0.06)) {
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.042, H * 0.67);
    ctx.quadraticCurveTo(W * 0.082, H * 0.655, W * 0.072, H * 0.705);
    ctx.stroke();
  }
  if (canPlace(W * 0.072 - 15, H * 0.765 - 15, 30, 30)) {
    drawHandDoodleSparkle(ctx, W * 0.072, H * 0.765, 13, '#F472B6');
  }

  // Right side margin doodles (strictly below Header Safe Exclusion Zone)
  drawFivePointStar(W * 0.944, H * 0.215, 18, '#38BDF8', 0.22);
  if (canPlace(W * 0.935 - 18, H * 0.305 - 18, 36, 36)) {
    drawHandDoodleSparkle(ctx, W * 0.935, H * 0.305, 16, '#FACC15');
  }
  // Diagonal crayon hatch marks
  if (canPlace(W * 0.92, H * 0.41, W * 0.07, H * 0.05)) {
    ctx.strokeStyle = '#60A5FA';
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
    ctx.strokeStyle = '#FB7185';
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
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2.6;
    for (let p = 0; p < 5; p++) {
      const a = (p * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * 11, fy + Math.sin(a) * 11, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Yellow loop bottom-right
  if (canPlace(W * 0.92, H * 0.70, W * 0.05, H * 0.06)) {
    ctx.strokeStyle = '#FACC15';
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
  ctx.fillStyle = '#111111';
  ctx.font = `700 40px ${uiFont}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('コマナビ', hdrPadX + hdrH + 18, hdrMidY + 1);

  const badgeStr = (planBadge || 'PLAN A').trim();
  ctx.font = `700 20px ${uiFont}`;
  const pbW = Math.max(106, ctx.measureText(badgeStr).width + 44);
  const pbH = 44;
  const pbX = W - hdrPadX - pbW;
  const pbY = hdrMidY - pbH / 2;
  ctx.fillStyle = 'rgba(24, 24, 27, 0.07)';
  drawRoundedRect(ctx, pbX + 3, pbY + 3, pbW, pbH, pbH / 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, pbX, pbY, pbW, pbH, pbH / 2);
  ctx.fill();
  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 2.4;
  drawRoundedRect(ctx, pbX, pbY, pbW, pbH, pbH / 2);
  ctx.stroke();
  ctx.fillStyle = '#111111';
  ctx.textAlign = 'center';
  ctx.fillText(badgeStr, pbX + pbW / 2, hdrMidY + 1);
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
  ctx.fillStyle = '#222226';
  ctx.fill();
  ctx.clip();

  // Chaotic zigzag / overlapping back-and-forth crayon strokes inside the island
  for (let i = -8; i < diW + 18; i += 6) {
    const slant = (Math.sin(i * 0.53) * 8) - 4;
    const topOvershoot = -5 + Math.cos(i * 0.91) * 4;
    const botOvershoot = diH + 5 + Math.sin(i * 0.77) * 4;
    ctx.strokeStyle =
      i % 18 === 0
        ? 'rgba(17, 17, 19, 0.95)'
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
    { dx: 0, dy: 0, lw: 4.4, amp: 3.6, seed: 1.1, color: '#18181B' },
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
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.16, diY + 1.5);
  ctx.quadraticCurveTo(diX + diW * 0.27, diY + 3.2, diX + diW * 0.39, diY + 1.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.38)';
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.56, diY + diH - 1.5);
  ctx.quadraticCurveTo(diX + diW * 0.69, diY + diH - 3.0, diX + diW * 0.80, diY + diH - 1.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.36)';
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.08, diY + diH * 0.66);
  ctx.lineTo(diX + diW * 0.15, diY + diH * 0.86);
  ctx.stroke();
  ctx.restore();

  // Slightly wobbly hand-drawn camera ring & lens dot
  const lensX = diX + diW - Math.max(22, Math.round(diH * 0.52));
  const lensY = diY + diH / 2 + 0.6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(lensX, lensY, 7.2, 6.2, 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#111113';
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
  uiFont: string,
  centerY?: number
): void {
  const uniTitle = (universityName || 'キャンパス').trim();
  let uniFontSize = 44;
  ctx.font = `700 ${uniFontSize}px ${uiFont}`;
  while (uniFontSize > 26 && ctx.measureText(uniTitle).width > innerW - 12) {
    uniFontSize -= 2;
    ctx.font = `700 ${uniFontSize}px ${uiFont}`;
  }
  ctx.fillStyle = '#111111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(uniTitle, W / 2, centerY ?? Math.round(H * 0.272));
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

/** Phone layer (transparent bg): sharp part fades out while a blurred copy blooms in the band, then dissolves */
function drawFadedPhoneLayer(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  startY: number,
  endY: number
): void {
  const sharp = document.createElement('canvas');
  sharp.width = layer.width;
  sharp.height = layer.height;
  const sCtx = sharp.getContext('2d');
  if (sCtx) {
    sCtx.drawImage(layer, 0, 0);
    sCtx.globalCompositeOperation = 'destination-in';
    const m = sCtx.createLinearGradient(0, startY * scale, 0, endY * scale);
    m.addColorStop(0, 'rgba(0,0,0,1)');
    m.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = m;
    sCtx.fillRect(0, 0, sharp.width, sharp.height);
    ctx.drawImage(sharp, 0, 0, W, H);
  } else {
    ctx.drawImage(layer, 0, 0, W, H);
  }

  const blur = document.createElement('canvas');
  blur.width = layer.width;
  blur.height = layer.height;
  const bCtx = blur.getContext('2d');
  if (bCtx) {
    bCtx.filter = `blur(${Math.round(9 * scale)}px)`;
    bCtx.drawImage(layer, 0, 0);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    const span = endY - startY;
    const m = bCtx.createLinearGradient(0, (startY - span * 0.1) * scale, 0, (endY + span * 0.15) * scale);
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(0.3, 'rgba(0,0,0,0.78)');
    m.addColorStop(0.7, 'rgba(0,0,0,0.42)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    bCtx.fillStyle = m;
    bCtx.fillRect(0, 0, blur.width, blur.height);
    ctx.drawImage(blur, 0, 0, W, H);
    releaseCanvasBuffer(blur);
  }
  releaseCanvasBuffer(sharp);
}

/** Frame layer (white bg, drawn with multiply): blurred copy takes over in the band, then dissolves to white */
function drawFadedFrameLayer(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  startY: number,
  endY: number
): void {
  const out = document.createElement('canvas');
  out.width = layer.width;
  out.height = layer.height;
  const oCtx = out.getContext('2d');
  if (!oCtx) return;
  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.drawImage(layer, 0, 0);

  const blur = document.createElement('canvas');
  blur.width = layer.width;
  blur.height = layer.height;
  const bCtx = blur.getContext('2d');
  if (bCtx) {
    bCtx.fillStyle = '#FFFFFF';
    bCtx.fillRect(0, 0, blur.width, blur.height);
    bCtx.filter = `blur(${Math.round(9 * scale)}px)`;
    bCtx.drawImage(layer, 0, 0);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    const m = bCtx.createLinearGradient(0, startY * scale, 0, (startY + (endY - startY) * 0.5) * scale);
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(1, 'rgba(0,0,0,1)');
    bCtx.fillStyle = m;
    bCtx.fillRect(0, 0, blur.width, blur.height);
    oCtx.drawImage(blur, 0, 0);
    releaseCanvasBuffer(blur);
  }

  const wash = oCtx.createLinearGradient(0, (startY + (endY - startY) * 0.35) * scale, 0, endY * scale);
  wash.addColorStop(0, 'rgba(255,255,255,0)');
  wash.addColorStop(1, 'rgba(255,255,255,1)');
  oCtx.fillStyle = wash;
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, endY * scale, out.width, out.height - endY * scale);

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(out, 0, 0, W, H);
  ctx.restore();
  releaseCanvasBuffer(out);
}

function drawEditorialFooterBanner(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  uiFont: string
): void {
  const dockW = Math.round(W * 0.89);
  const dockX = Math.round(W * 0.055);
  const dockY = Math.round(H * 0.90);
  const dockH = Math.round(H * 0.065);

  ctx.save();
  ctx.shadowColor = 'rgba(17, 17, 17, 0.22)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#111111';
  drawRoundedRect(ctx, dockX, dockY, dockW, dockH, 24);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 22px ${uiFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('コマナビで履修・過去問・キャンパスをスマートに管理', W / 2, dockY + Math.round(dockH * 0.37));
  ctx.fillStyle = '#D4D4D8';
  ctx.font = `500 16.5px ${uiFont}`;
  ctx.fillText('広告なしの非営利アプリケーション · KomaNavi', W / 2, dockY + Math.round(dockH * 0.72));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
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
  const SCALE = resolveViralCardScale(BASE_SCALE, 3);
  const W = 1080;
  const H = 1350;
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
  bgGrad.addColorStop(0, '#FCFBF8');
  bgGrad.addColorStop(0.5, '#F5F3EC');
  bgGrad.addColorStop(1, '#EAE7DC');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const mintGlow = ctx.createRadialGradient(W * 0.88, H * 0.10, 20, W * 0.88, H * 0.10, 480);
  mintGlow.addColorStop(0, 'rgba(167, 243, 208, 0.36)');
  mintGlow.addColorStop(1, 'rgba(167, 243, 208, 0)');
  ctx.fillStyle = mintGlow;
  ctx.fillRect(0, 0, W, H);

  const honeyGlow = ctx.createRadialGradient(W * 0.16, H * 0.22, 18, W * 0.16, H * 0.22, 390);
  honeyGlow.addColorStop(0, 'rgba(253, 230, 138, 0.28)');
  honeyGlow.addColorStop(1, 'rgba(253, 230, 138, 0)');
  ctx.fillStyle = honeyGlow;
  ctx.fillRect(0, 0, W, H);

  const lavenderGlow = ctx.createRadialGradient(W * 0.14, H * 0.82, 24, W * 0.14, H * 0.82, 460);
  lavenderGlow.addColorStop(0, 'rgba(199, 210, 254, 0.34)');
  lavenderGlow.addColorStop(1, 'rgba(199, 210, 254, 0)');
  ctx.fillStyle = lavenderGlow;
  ctx.fillRect(0, 0, W, H);

  if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
    // Template-space -> canvas-space mapping: frame is enlarged (S) around the horizontal center and moved up (TOP)
    const S = EDITORIAL_FRAME_SCALE;
    const mx = (v: number) => W * (0.5 + (v - 0.5) * S);
    const my = (v: number) => H * (EDITORIAL_FRAME_TOP + (v - EDITORIAL_TPL_FRAME_TOP) * S);

    const scrLeftPx = mx(0.153);
    const scrRightPx = mx(0.847);
    const scrWidthPx = scrRightPx - scrLeftPx;
    const padX = Math.round(W * 0.03);
    const innerX = Math.round(scrLeftPx + padX);
    const innerW = Math.round(scrWidthPx - padX * 2);

    // Dynamic Island sits in the same row as the sub-header (left title / right GPA)
    const diW = Math.round(W * 0.213 * S);
    const diH = Math.round(H * 0.044 * S);
    const diY = Math.round(my(0.182));
    const diCenterY = diY + diH / 2;
    const uniCenterY = Math.round(diY + diH + H * 0.032);

    const contentY = Math.round(H * 0.268);
    const contentH = Math.round(H * 0.587);
    const fadeStartY = Math.round(H * 0.862);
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

    // 2) Fill the ENTIRE interior (top rounded corners down to bottom) with pure #FFFFFF
    const whiteX = mx(0.150);
    const whiteW = mx(0.850) - whiteX;
    pCtx.fillStyle = '#FFFFFF';
    drawTopRoundedRectPath(pCtx, whiteX, my(0.160), whiteW, H - my(0.160), W * 0.085 * S);
    pCtx.fill();

    // 3) Live UI inside the interior
    drawEditorialDynamicIsland(pCtx, W, H, { y: diY, w: diW, h: diH });
    drawEditorialUniTitle(pCtx, W, H, innerW, opts.universityName, uiFont, uniCenterY);

    pCtx.save();
    drawTopRoundedRectPath(pCtx, whiteX, my(0.160), whiteW, H - my(0.160), W * 0.085 * S);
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
      subHeaderY: Math.round(diCenterY + 11),
      contentY,
      contentH,
      uiFont,
    });
    pCtx.restore();

    // Measure dynamic badge & title widths -> compute Header Safe Exclusion Zone
    ctx.font = `700 40px ${uiFont}`;
    const titleMeasuredWidth = ctx.measureText('コマナビ').width;
    ctx.font = `700 20px ${uiFont}`;
    const safeZone = computeHeaderSafeZone({
      canvasW: W,
      canvasH: H,
      planBadge: opts.planBadge,
      badgeMeasuredWidth: ctx.measureText((opts.planBadge || 'PLAN A').trim()).width,
      titleMeasuredWidth,
      bezelLeftX: mx(0.115),
      bezelRightX: mx(0.885),
    });

    // 4) Frame layer: cleaned crayon template scaled/moved + hard Header Safe Exclusion Zone mask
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

    // White out Safe Zone rects on multiply-neutral frameLayer so zero doodles enter header/badge area
    fCtx.fillStyle = '#FFFFFF';
    const clearZones = [safeZone.bandRect, safeZone.logoSafeRect, safeZone.badgeSafeRect, ...safeZone.outerWingRects];
    for (const r of clearZones) {
      fCtx.fillRect(r.x, r.y, r.w, r.h);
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

  // Fallback vector sketchbook compositor if template image has not decoded yet
  ctx.strokeStyle = 'rgba(17, 17, 17, 0.022)';
  ctx.lineWidth = 1.25;
  for (let gx = 90; gx < W; gx += 90) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 90; gy < H; gy += 90) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }

  // 2) Safe-Zone-Filtered Playful Outer Sketchbook Margin Doodles
  ctx.font = `700 40px ${uiFont}`;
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
    pCtx.strokeStyle = '#18181B';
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

    drawEditorialDynamicIsland(pCtx, W, H);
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
      subHeaderY: Math.round(H * 0.332),
      contentY: Math.round(H * 0.35),
      contentH: Math.round(H * 0.50),
      uiFont,
    });
    pCtx.restore();

    // Textured Black Charcoal Crayon Bezel Frame + Colorful Pastel Crayon Highlights
    drawCrayonSketchyRoundedRect(pCtx, scrX - 10, scrY - 10, scrW + 20, scrH + 20, 74, 3.2, 22);

    // Subtle cheerful crayon highlight flecks embedded inside dark crayon bezel
    pCtx.save();
    pCtx.lineCap = 'round';
    const crayonFlecks = [
      { x1: scrX + 95, y1: scrY - 12, x2: scrX + 165, y2: scrY - 11, col: 'rgba(251, 113, 133, 0.55)' },
      { x1: scrX + scrW - 180, y1: scrY - 11, x2: scrX + scrW - 95, y2: scrY - 12, col: 'rgba(250, 204, 21, 0.55)' },
      { x1: scrX + scrW + 11, y1: scrY + 120, x2: scrX + scrW + 12, y2: scrY + 195, col: 'rgba(56, 189, 248, 0.55)' },
      { x1: scrX - 11, y1: scrY + 260, x2: scrX - 12, y2: scrY + 330, col: 'rgba(52, 211, 153, 0.5)' },
      { x1: scrX + scrW + 10, y1: scrY + 540, x2: scrX + scrW + 11, y2: scrY + 615, col: 'rgba(251, 113, 133, 0.5)' },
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
      const { innerX, innerW, subHeaderY, contentY, contentH, uiFont } = scr;

      // Sub-header shares the Dynamic Island row: Title left + GPA value right
      const sideMaxW = Math.round((innerW - Math.round(1080 * 0.213 * EDITORIAL_FRAME_SCALE)) / 2) - 14;
      ctx.fillStyle = '#111111';
      ctx.font = `700 29px ${uiFont}`;
      ctx.fillText(
        fitTextWithEllipsis(ctx, spec.loopId === 'gpa_milestone_card' ? '成績サマリー' : spec.badgeText, sideMaxW),
        innerX,
        subHeaderY
      );

      if (spec.loopId === 'gpa_milestone_card') {
        const gpaValStr = spec.metrics[0]?.value || '0.00';
        ctx.font = `700 22px ${uiFont}`;
        ctx.textAlign = 'right';
        ctx.fillText(`試算GPA ${gpaValStr}`, innerX + innerW, subHeaderY);
        ctx.textAlign = 'left';
      }

      // Main Content Area (35% ~ 85%, total height = contentH, width = 66% innerW)
      const topCardH = Math.round(contentH * 0.25);
      const ringSize = Math.round(topCardH * 0.72);
      const ringR = Math.round(ringSize / 2);

      // Summary Row Box
      ctx.fillStyle = '#FAF9F6';
      drawRoundedRect(ctx, innerX, contentY, innerW, topCardH, 20);
      ctx.fill();
      ctx.strokeStyle = '#D4D4D8';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (spec.loopId === 'gpa_milestone_card') {
        const gpaVal = parseFloat(spec.metrics[0]?.value || '3.8');
        const ratio = Number.isFinite(gpaVal) ? Math.max(0.16, Math.min(1, gpaVal / 4.3)) : 0.86;
        const cx = innerX + innerW - ringR - 26;
        const cy = contentY + Math.round(topCardH / 2);

        ctx.lineWidth = 12;
        ctx.strokeStyle = '#E4E4E7';
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineCap = 'round';
        ctx.strokeStyle = '#111111';
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.stroke();

        ctx.fillStyle = '#111111';
        ctx.font = `700 29px ${uiFont}`;
        ctx.textAlign = 'center';
        ctx.fillText(spec.metrics[0]?.value || 'GPA', cx, cy + 11);
        ctx.fillStyle = '#52525B';
        ctx.font = `700 13px ${uiFont}`;
        ctx.fillText('GPA', cx, cy - 18);
        ctx.textAlign = 'left';
      }

      // Headline + 3 Metrics cleanly inside left portion of Summary Box
      const textAreaW = spec.loopId === 'gpa_milestone_card' ? innerW - ringSize - 68 : innerW - 36;
      ctx.fillStyle = '#111111';
      ctx.font = `700 30px ${uiFont}`;
      ctx.fillText(fitTextWithEllipsis(ctx, spec.headline, textAreaW), innerX + 20, contentY + 46);

      ctx.fillStyle = '#52525B';
      ctx.font = `600 17px ${uiFont}`;
      ctx.fillText(fitTextWithEllipsis(ctx, spec.subline, textAreaW), innerX + 20, contentY + 74);

      const mGap = 12;
      const mTileW = Math.floor((textAreaW - mGap * (spec.metrics.length - 1)) / Math.max(1, spec.metrics.length));
      spec.metrics.forEach((m, idx) => {
        const tx = innerX + 20 + idx * (mTileW + mGap);
        const ty = contentY + 90;
        const th = topCardH - 104;
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRect(ctx, tx, ty, mTileW, th, 14);
        ctx.fill();
        ctx.strokeStyle = '#E4E4E7';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = '#71717A';
        ctx.font = `600 13.5px ${uiFont}`;
        ctx.fillText(m.label, tx + 12, ty + 22);
        ctx.fillStyle = '#111111';
        ctx.font = `700 24px ${uiFont}`;
        ctx.fillText(fitTextWithEllipsis(ctx, m.value, mTileW - 22), tx + 12, ty + th - 12);
      });

      // Top 3 Best Grades Section filling remainder down to 85% cleanly
      const listHeaderY = contentY + topCardH + Math.round(contentH * 0.06);
      ctx.fillStyle = '#111111';
      ctx.font = `700 22px ${uiFont}`;
      ctx.fillText(
        spec.loopId === 'gpa_milestone_card' ? '成績ベスト TOP 3' : 'ハイライト',
        innerX,
        listHeaderY
      );

      const cardsTop = listHeaderY + 14;
      const cardsAvailH = contentY + contentH - cardsTop;
      const rowGap = 14;
      const rowH = Math.floor((cardsAvailH - rowGap * 2) / 3);
      const items = spec.highlights.slice(0, 3);

      items.forEach((rawLine, i) => {
        const parts = rawLine.split('｜');
        const hasStructured = parts.length >= 2;
        const courseName = hasStructured ? parts[0].trim() : rawLine;
        const gradeStr = hasStructured ? parts[1].trim() : '';
        const metaStr = hasStructured ? (parts[2] ?? '').trim() : '';

        const rowY = cardsTop + i * (rowH + rowGap);
        const accent = SHOWCASE_ACCENTS[i % SHOWCASE_ACCENTS.length];
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRect(ctx, innerX, rowY, innerW, rowH, 20);
        ctx.fill();
        ctx.strokeStyle = '#D4D4D8';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Rank badge (#1, #2, #3)
        const rankSize = Math.min(54, Math.round(rowH * 0.56));
        const rankY = rowY + Math.round((rowH - rankSize) / 2);
        ctx.fillStyle = accent.bg;
        drawRoundedRect(ctx, innerX + 16, rankY, rankSize, rankSize, 14);
        ctx.fill();
        ctx.fillStyle = accent.ink;
        ctx.font = `700 24px ${uiFont}`;
        ctx.textAlign = 'center';
        ctx.fillText(`#${i + 1}`, innerX + 16 + rankSize / 2, rankY + Math.round(rankSize * 0.66));
        ctx.textAlign = 'left';

        // Grade Pill on the right
        const gradeBoxW = gradeStr ? 96 : 0;
        if (gradeStr) {
          const gradeH = Math.min(60, rowH - 28);
          const gx = innerX + innerW - 16 - gradeBoxW;
          const gyBox = rowY + Math.round((rowH - gradeH) / 2);
          ctx.fillStyle = '#111111';
          drawRoundedRect(ctx, gx, gyBox, gradeBoxW, gradeH, 16);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 32px ${uiFont}`;
          ctx.textAlign = 'center';
          ctx.fillText(gradeStr, gx + gradeBoxW / 2, gyBox + Math.round(gradeH * 0.68));
          ctx.textAlign = 'left';
        }

        // Full Smart-Wrapped Course Title (Zero truncation!)
        const textX = innerX + 28 + rankSize;
        const textMaxW = innerX + innerW - textX - (gradeBoxW > 0 ? gradeBoxW + 28 : 18);
        let titleFont = 26;
        ctx.font = `700 ${titleFont}px ${uiFont}`;
        let wrapped = wrapSmartCanvasLines(ctx, courseName, textMaxW, 2);
        if (wrapped.length >= 2 && ctx.measureText(wrapped[1]).width > textMaxW * 0.92) {
          titleFont = 22;
          ctx.font = `700 ${titleFont}px ${uiFont}`;
          wrapped = wrapSmartCanvasLines(ctx, courseName, textMaxW, 2);
        }

        ctx.fillStyle = '#111111';
        if (wrapped.length === 1) {
          ctx.fillText(wrapped[0], textX, metaStr ? rowY + Math.round(rowH * 0.45) : rowY + Math.round(rowH * 0.58));
          if (metaStr) {
            ctx.fillStyle = '#71717A';
            ctx.font = `600 17px ${uiFont}`;
            ctx.fillText(metaStr, textX, rowY + Math.round(rowH * 0.78));
          }
        } else {
          ctx.fillText(wrapped[0], textX, rowY + Math.round(rowH * 0.41));
          ctx.fillText(wrapped[1], textX, rowY + Math.round(rowH * 0.73));
        }
      });

      if (items.length === 0) {
        ctx.fillStyle = '#FAF9F6';
        drawRoundedRect(ctx, innerX, cardsTop, innerW, 150, 20);
        ctx.fill();
        ctx.fillStyle = '#71717A';
        ctx.font = `600 22px ${uiFont}`;
        ctx.textAlign = 'center';
        ctx.fillText('コマナビで履修・成績管理をはじめよう', innerX + innerW / 2, cardsTop + 82);
        ctx.textAlign = 'left';
      }
    },
  });
}

export function renderViralCardDataUrl(spec: ViralCardSpec): string | null {
  return drawViralCardToCanvas(spec, cachedLogoEl);
}

export async function renderViralCardDataUrlAsync(spec: ViralCardSpec): Promise<string | null> {
  const [logoImg, templateImg] = await Promise.all([
    loadBrandLogoImage(),
    loadSketchTemplateImage(),
    ensureUiFontsReady(),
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
