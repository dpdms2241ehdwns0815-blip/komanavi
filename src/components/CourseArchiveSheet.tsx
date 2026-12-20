'use client';

import React, { useMemo, useState } from 'react';
import { DAYS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { splitAiTipHeading } from '@/lib/aiClient';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import type { UniversityName } from '@/types/komanavi';

const ITEMS_PER_PAGE = 10;

interface CourseArchiveSheetProps {
  uni: UniversityName;
  catalog: CourseCatalogItem[];
  onSelectCourse: (courseCode: string, courseTitle: string) => void;
  onClose: () => void;
}

export function CourseArchiveSheet({
  uni,
  catalog,
  onSelectCourse,
  onClose,
}: CourseArchiveSheetProps) {
  const swipe = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);

  const [page, setPage] = useState(1);

  const ownCatalog = useMemo(
    () => catalog.filter((c) => c.universityName === uni),
    [catalog, uni]
  );

  const totalPages = Math.max(1, Math.ceil(ownCatalog.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageItems = ownCatalog.slice(
    (safePage - 1) * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE
  );

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[55]')}>
        <div onClick={swipe.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[80dvh]')}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="p-4 pb-3 border-b border-line-subtle shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold text-ink-primary truncate">
                  講義の評価まとめ
                </h3>
                <p className="text-[12px] text-[var(--kn-text-muted)] truncate">
                  {uni} · 全{ownCatalog.length}科目
                </p>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={swipe.animateClose}
                className="w-[44px] h-[44px] rounded-full bg-surface-subtle border border-line-subtle text-[var(--kn-text-muted)] text-[12px] shrink-0"
              >
                ✕
              </button>
            </div>
          </div>

          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-2.5"
          >
            {pageItems.length === 0 ? (
              <div className="py-12 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-2xl border border-line-subtle">
                まとめ表示できる講義がありません
              </div>
            ) : (
              pageItems.map((c) => {
                const topTip = c.aiStudyTips[0] ? splitAiTipHeading(c.aiStudyTips[0]) : null;
                return (
                  <button
                    key={c.courseCode}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectCourse(c.courseCode, c.title);
                    }}
                    className="min-h-[44px] w-full text-left p-3.5 rounded-2xl bg-[#FFFFFF] border border-line-subtle hover:border-[#191F28] transition space-y-1.5 smooth-tap"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-num text-[12px] font-medium text-[var(--kn-text-secondary)]">
                        {DAYS[c.day] ?? '月'}{c.period} · {c.credits}単位
                      </span>
                      <span className="font-num text-[12px] font-bold text-ink-primary">
                        ★ {c.overallRating.toFixed(1)} · 楽単 {c.easinessRating.toFixed(1)}
                      </span>
                    </div>
                    <div className="text-[14px] font-bold text-ink-primary">{c.title}</div>
                    <div className="text-[11px] text-[var(--kn-text-muted)]">
                      {c.professor} · {c.evalBreakdown}
                    </div>
                    <p className="text-[11px] text-[#191F28]/90 leading-[1.6] line-clamp-2">
                      {c.summary.jp}
                    </p>
                    {topTip && (
                      <div className="p-2 rounded-xl bg-[#F9FAFB] border border-line-subtle text-[11px] text-[#333D4B] line-clamp-2">
                        {topTip.heading ? `${topTip.heading} ` : ''}{topTip.body}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="p-3.5 pb-[calc(0.875rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] border-t border-line-subtle bg-[#FFFFFF] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl bg-surface-subtle border border-line-subtle text-[11px] font-bold text-ink-primary disabled:opacity-40 smooth-tap"
            >
              ‹ 前へ
            </button>
            <span className="font-num text-[11px] font-bold text-[var(--kn-text-muted)]">
              {safePage} / {totalPages} ページ
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-40 smooth-tap"
            >
              次へ ›
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
