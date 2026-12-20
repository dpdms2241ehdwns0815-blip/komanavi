'use client';

import { useEffect, useState } from 'react';
import { DAYS, getTimetableColorSpec } from '@/data/constants';
import { findCourseCoveringSlot, getCourseSpanPeriods } from '@/lib/timetableSpan';
import {
  buildViralCardSpec,
  drawEditorialPhoneHeader,
  drawEditorialScreenGrain,
  drawRoundedRect,
  ensureUiFontsReady,
  fillEditorialText,
  fitTextWithEllipsis,
  isIosDevice,
  loadBrandLogoImage,
  loadSketchTemplateImage,
  measureEditorialTextWidth,
  prewarmViralCardAssets,
  renderEditorialIphoneScene,
  saveCanvasAsPngSync,
  saveDataUrlPngSync,
  saveOrShareViralCardSync,
  wrapSmartCanvasLines,
} from '@/lib/viralCardRenderer';
import type { PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

export interface UseTimetableShareCardOptions {
  activePlan: PlanCode;
  courses: TimetableCourse[];
  displayPeriods: ReadonlyArray<{ num: number; time: string }>;
  effectiveCapLimit: number;
  faculty?: string;
  gpa: string;
  gpaScaleMax: number;
  onToast?: (message: string) => void;
  resolveCourseColorIdx: (course: TimetableCourse) => number;
  shareOpen: boolean;
  totalCredits: number;
  uni: UniversityName;
  uniShortName?: string;
}

export function useTimetableShareCard({
  activePlan,
  courses,
  displayPeriods,
  effectiveCapLimit,
  faculty,
  gpa,
  gpaScaleMax,
  onToast,
  resolveCourseColorIdx,
  shareOpen,
  totalCredits,
  uni,
  uniShortName,
}: UseTimetableShareCardOptions) {
  const [shareCanvasEl, setShareCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    prewarmViralCardAssets();
  }, []);

  useEffect(() => {
    if (!shareOpen) {
      setSharePreviewUrl(null);
      return;
    }
    if (!shareCanvasEl) return;
    let cancelled = false;
    const drawShareCanvas = async () => {
      const [logoImg, templateImg] = await Promise.all([
        loadBrandLogoImage(),
        loadSketchTemplateImage(),
        ensureUiFontsReady(`${uni || uniShortName || ''}マイ時間割試算GPA${gpa}`),
      ]);
      if (cancelled) return;

      const dataUrl = renderEditorialIphoneScene({
        targetCanvas: shareCanvasEl,
        universityName: uni || uniShortName || 'キャンパス',
        planBadge: `PLAN ${activePlan}`,
        logoImg,
        templateImg,
        renderPhoneScreen: (ctx, scr) => {
          const { contentY, contentH, uiFont } = scr;
          drawEditorialPhoneHeader(ctx, scr, 'マイ時間割', `試算GPA ${gpa} / ${gpaScaleMax.toFixed(1)}`);

          // Full Timetable Grid (1~6限 default, expanding automatically if 7+限 exists)
          const visiblePeriods = displayPeriods;
          const gx = scr.screenInnerLeft + 6;
          const gy = contentY;
          const gw = scr.screenInnerRight - scr.screenInnerLeft - 12;
          const gh = contentH;
          const leftW = gw * 0.072;
          const colW = (gw - leftW) / 5;
          const headH = gh * 0.064;
          const rowH = (gh - headH) / Math.max(6, visiblePeriods.length);

          ctx.fillStyle = '#F9FAFB';
          drawRoundedRect(ctx, gx, gy, gw, gh, 24);
          ctx.fill();
          ctx.save();
          ctx.clip();
          drawEditorialScreenGrain(ctx, scr.canvasW, scr.canvasH);
          ctx.restore();
          ctx.strokeStyle = '#D1D6DB';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Day Header Row
          DAYS.forEach((d, i) => {
            const cx = gx + leftW + i * colW;
            ctx.fillStyle = '#191F28';
            ctx.font = `700 27px ${uiFont}`;
            ctx.textAlign = 'center';
            ctx.fillText(d, cx + colW / 2, gy + headH * 0.7);
            ctx.textAlign = 'left';

            ctx.strokeStyle = '#F2F4F6';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx, gy);
            ctx.lineTo(cx, gy + gh);
            ctx.stroke();
          });

          // Header horizontal divider
          ctx.strokeStyle = '#E5E8EB';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(gx, gy + headH);
          ctx.lineTo(gx + gw, gy + headH);
          ctx.stroke();

          visiblePeriods.forEach((p, r) => {
            const ry = gy + headH + r * rowH;
            if (r > 0) {
              ctx.strokeStyle = '#F2F4F6';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(gx, ry);
              ctx.lineTo(gx + gw, ry);
              ctx.stroke();
            }

            // Period column
            ctx.fillStyle = '#191F28';
            ctx.font = `700 28px ${uiFont}`;
            ctx.textAlign = 'center';
            ctx.fillText(String(p.num), gx + leftW / 2, ry + rowH * 0.5);
            ctx.fillStyle = '#6B7684';
            ctx.font = `600 13px ${uiFont}`;
            ctx.fillText(p.time, gx + leftW / 2, ry + rowH * 0.66);
            ctx.textAlign = 'left';

            DAYS.forEach((_, cIdx) => {
              const cx = gx + leftW + cIdx * colW;
              const hit = findCourseCoveringSlot(courses, cIdx, p.num);
              if (hit && !hit.isAnchor) {
                return;
              }
              const course = hit?.course;
              if (course) {
                const spanRows = Math.min(getCourseSpanPeriods(course), Math.max(1, visiblePeriods.length - r));
                const col = getTimetableColorSpec(resolveCourseColorIdx(course));
                const tileX = cx + 2.5;
                const tileY = ry + 3.5;
                const tileW = colW - 5;
                const tileH = rowH * spanRows - 7;

                ctx.fillStyle = col.bg;
                drawRoundedRect(ctx, tileX, tileY, tileW, tileH, 16);
                ctx.fill();

                // Title: fixed crisp 21px font left-aligned cleanly inside wide cell width
                const textCenterX = tileX + tileW / 2;
                const titleX = tileX + 11;
                const titleMaxW = tileW - 14;
                const room = course.room?.trim();
                const badgeHeight = 18;
                const badgeY = tileY + tileH - badgeHeight - 5;
                const fontSize = 21;
                const maxLinesLimit = spanRows > 1 ? 6 : 3;
                ctx.font = `700 ${fontSize}px ${uiFont}`;
                const lines = wrapSmartCanvasLines(ctx, course.name, titleMaxW, maxLinesLimit, {
                  keepKanaWeight: true,
                });

                const lineGap = Math.round(fontSize * 1.14);
                const areaTop = tileY + 5;
                const areaBottom = room ? badgeY - 3 : tileY + tileH - 5;
                const textBlockH = fontSize + Math.max(0, lines.length - 1) * lineGap;
                const firstBaselineY = Math.round(
                  areaTop + Math.max(0, (areaBottom - areaTop - textBlockH) / 2) + fontSize * 0.86
                );

                ctx.fillStyle = col.ink;
                ctx.font = `700 ${fontSize}px ${uiFont}`;
                ctx.save();
                ctx.textAlign = 'left';
                lines.forEach((line, lIdx) => {
                  fillEditorialText(ctx, line, titleX, firstBaselineY + lIdx * lineGap, {
                    maxWidth: titleMaxW,
                    keepKanaWeight: true,
                  });
                });

                if (room) {
                  ctx.textAlign = 'center';
                  ctx.font = `700 14px ${uiFont}`;
                  const horizontalPadding = 6;
                  const maxBadgeWidth = tileW - 22;
                  const roomLabel = fitTextWithEllipsis(ctx, room, maxBadgeWidth - horizontalPadding * 2);
                  const badgeWidth = Math.min(maxBadgeWidth, measureEditorialTextWidth(ctx, roomLabel) + horizontalPadding * 2);
                  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
                  drawRoundedRect(ctx, textCenterX - badgeWidth / 2, badgeY, badgeWidth, badgeHeight, badgeHeight / 2);
                  ctx.fill();
                  ctx.fillStyle = '#4E5968';
                  ctx.textBaseline = 'middle';
                  fillEditorialText(ctx, roomLabel, textCenterX, badgeY + badgeHeight / 2, {
                    keepKanaWeight: true,
                  });
                }
                ctx.restore();
              } else {
                ctx.fillStyle = '#D1D6DB';
                ctx.font = `700 22px ${uiFont}`;
                ctx.textAlign = 'center';
                ctx.fillText('·', cx + colW / 2, ry + rowH / 2 + 6);
                ctx.textAlign = 'left';
              }
            });
          });
        },
      });

      setSharePreviewUrl(dataUrl);
    };
    void drawShareCanvas();
    return () => {
      cancelled = true;
    };
  }, [shareOpen, shareCanvasEl, activePlan, uni, uniShortName, faculty, gpaScaleMax, courses, gpa, totalCredits, effectiveCapLimit, displayPeriods, resolveCourseColorIdx]);

  const buildTimetableShareSpec = () =>
    buildViralCardSpec({
      loopId: 'timetable_card',
      universityName: uni,
      title: `マイ時間割 Plan ${activePlan}`,
      subtitle: `${courses.length}科目履修`,
      metrics: [
        { label: '試算GPA', value: gpa },
        { label: '履修単位', value: `${totalCredits}/${effectiveCapLimit}単位` },
      ],
      highlightColors: courses.slice(0, 3).map((c) => getTimetableColorSpec(resolveCourseColorIdx(c))),
      highlights: courses.slice(0, 3).map((c) => c.name),
    });

  // Synchronous click handlers preserve User Gesture Activation on Samsung Internet & iOS Safari
  const handleDownloadShareImage = () => {
    const filename = `komanavi-timetable-plan-${activePlan}.png`;
    if (isIosDevice() && sharePreviewUrl) {
      const outcome = saveOrShareViralCardSync(buildTimetableShareSpec(), sharePreviewUrl, 'share');
      if (outcome === 'shared') {
        return;
      }
    }

    const ok = sharePreviewUrl
      ? saveDataUrlPngSync(sharePreviewUrl, filename)
      : shareCanvasEl
        ? saveCanvasAsPngSync(shareCanvasEl, filename).ok
        : false;
    if (ok) {
      onToast?.('画像を保存しました');
    } else {
      onToast?.('画像を長押しして「画像を保存」をお試しください');
    }
  };

  const handleShareTimetableSheet = () => {
    const readyUrl =
      sharePreviewUrl ??
      (() => {
        try {
          return shareCanvasEl?.toDataURL('image/png', 1.0) ?? null;
        } catch {
          return null;
        }
      })();
    const outcome = saveOrShareViralCardSync(buildTimetableShareSpec(), readyUrl, 'share');
    if (outcome !== 'shared' && outcome !== 'downloaded') {
      onToast?.('共有できない場合は「PNGとして保存」をお使いください');
    }
  };


  return {
    shareCanvasEl,
    setShareCanvasEl,
    sharePreviewUrl,
    handleDownloadShareImage,
    handleShareTimetableSheet,
  };
}