'use client';

import React, { useMemo, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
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
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[80dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">
                  講義の評価まとめ
                </h3>
                <p className="font-num text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                  {uni} · 全{ownCatalog.length}科目
                </p>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={swipe.animateClose}
                className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 space-y-2.5 bg-[var(--kn-bg)]"
          >
            {pageItems.length === 0 ? (
              <EmptyStateCard
                borderless
                icon="book"
                title="まとめ表示できる講義がありません"
              />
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
                    className="min-h-[44px] w-full text-left kn-section-card p-4 space-y-1.5 transition-colors kn-press"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="font-num text-[12px] font-medium text-[var(--kn-text-secondary)] truncate">
                        {DAYS[c.day] ?? '月'}{c.period} · {c.credits}単位
                      </span>
                      <span className="font-num text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0">
                        ★ {c.overallRating.toFixed(1)} · 楽単 {c.easinessRating.toFixed(1)}
                      </span>
                    </div>
                    <div className="text-[14px] font-bold text-[var(--kn-text-primary)] break-words">{c.title}</div>
                    <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
                      {c.professor} · {c.evalBreakdown}
                    </div>
                    <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55] line-clamp-2">
                      {c.summary.jp}
                    </p>
                    {topTip && (
                      <div className="p-2.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-secondary)] leading-[1.5] line-clamp-2">
                        {topTip.heading ? `${topTip.heading} ` : ''}{topTip.body}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="px-4 py-3 pb-[calc(0.75rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[40px] min-w-[76px] px-3.5 kn-btn-secondary text-[12px] font-bold disabled:opacity-40 kn-press whitespace-nowrap"
            >
              ‹ 前へ
            </button>
            <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
              {safePage} / {totalPages} ページ
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[40px] min-w-[76px] px-3.5 kn-btn-primary text-[12px] font-bold disabled:opacity-40 kn-press whitespace-nowrap"
            >
              次へ ›
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
