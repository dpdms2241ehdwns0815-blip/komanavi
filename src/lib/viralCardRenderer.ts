import {
  VIRAL_CARD_IMAGE_SIZE,
  type ViralLoopId,
  type ViralCardInput,
  type ViralCardSpec,
  VIRAL_LOOP_IDS,
  KOMANAVI_UI_FONT_STACK,
  KOMANAVI_MINCHO_FONT_STACK,
  KOMANAVI_BRAND_FONT_STACK,
  getLiveUiFontFamily,
  getMinchoFontFamily,
  ensureUiFontsReady,
  isJapaneseKanaChar,
  splitKanaRuns,
  toRegularKanaFontSpec,
  measureEditorialText,
  measureEditorialTextWidth,
  fillEditorialText,
  cachedLogoEl,
  cachedTemplateEl,
  prewarmViralCardAssets,
  loadSketchTemplateImage,
  loadBrandLogoImage,
  drawBrandLogoTile,
  drawRoundedRect,
  fitTextWithEllipsis,
  wrapSmartCanvasLines,
  type EditorialPhoneScreenGeometry,
  drawEditorialScreenGrain,
  drawEditorialPhoneHeader,
  type CanvasRect,
  type HeaderSafeZone,
  rectsIntersect,
  resolveViralCardScale,
  computeHeaderSafeZone,
  isInHeaderSafeZone,
  drawSpacedCenteredText
} from './viralCard/shared';
import { renderEditorialIphoneScene } from './viralCard/editorialSceneRenderer';

export { VIRAL_CARD_IMAGE_SIZE } from './viralCard/shared';
export type { ViralLoopId } from './viralCard/shared';
export type { ViralCardInput } from './viralCard/shared';
export type { ViralCardSpec } from './viralCard/shared';
export { VIRAL_LOOP_IDS } from './viralCard/shared';
export { KOMANAVI_UI_FONT_STACK } from './viralCard/shared';
export { KOMANAVI_MINCHO_FONT_STACK } from './viralCard/shared';
export { KOMANAVI_BRAND_FONT_STACK } from './viralCard/shared';
export { getLiveUiFontFamily } from './viralCard/shared';
export { getMinchoFontFamily } from './viralCard/shared';
export { ensureUiFontsReady } from './viralCard/shared';
export { isJapaneseKanaChar } from './viralCard/shared';
export { splitKanaRuns } from './viralCard/shared';
export { toRegularKanaFontSpec } from './viralCard/shared';
export { measureEditorialText } from './viralCard/shared';
export { measureEditorialTextWidth } from './viralCard/shared';
export { fillEditorialText } from './viralCard/shared';
export { prewarmViralCardAssets } from './viralCard/shared';
export { loadSketchTemplateImage } from './viralCard/shared';
export { loadBrandLogoImage } from './viralCard/shared';
export { drawBrandLogoTile } from './viralCard/shared';
export { drawRoundedRect } from './viralCard/shared';
export { fitTextWithEllipsis } from './viralCard/shared';
export { wrapSmartCanvasLines } from './viralCard/shared';
export type { EditorialPhoneScreenGeometry } from './viralCard/shared';
export { drawEditorialScreenGrain } from './viralCard/shared';
export { drawEditorialPhoneHeader } from './viralCard/shared';
export type { CanvasRect } from './viralCard/shared';
export type { HeaderSafeZone } from './viralCard/shared';
export { rectsIntersect } from './viralCard/shared';
export { resolveViralCardScale } from './viralCard/shared';
export { computeHeaderSafeZone } from './viralCard/shared';
export { isInHeaderSafeZone } from './viralCard/shared';
export { renderEditorialIphoneScene } from './viralCard/editorialSceneRenderer';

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

const LOOP_META: Record<ViralLoopId, { badge: string; prefix: string; utm: string }> = {
  timetable_card: { badge: '時間割プラン', prefix: 'timetable', utm: 'viral_timetable' },
  free_slot_card: { badge: 'キャンパスタイム', prefix: 'freeslots', utm: 'viral_freeslot' },
  course_review_card: { badge: '講義レビュー', prefix: 'course', utm: 'viral_review' },
  campus_group_card: { badge: '募集・グループチャット', prefix: 'group', utm: 'viral_group' },
  gpa_milestone_card: { badge: '成績・単位サマリー', prefix: 'gpa', utm: 'viral_gpa' },
  campus_rank_card: { badge: 'キャンパス記録', prefix: 'rank', utm: 'viral_rank' },
};

const SHOWCASE_ACCENTS = [
  { bg: '#FFEEEE', ink: '#A51926' },
  { bg: '#F0FAF6', ink: '#027648' },
  { bg: '#E8F3FF', ink: '#194AA6' },
  { bg: '#F9F0FC', ink: '#65237B' },
  { bg: '#FFF3E0', ink: '#333D4B' },
];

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
