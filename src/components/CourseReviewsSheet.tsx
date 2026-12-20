'use client';

import React, { useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  summarizeCourseReviewsFiveAxes,
  type ReviewFiveCriteriaSummaryItem,
} from '@/lib/reviewGuard';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { ByokAiProvider, CourseUserReview } from '@/types/komanavi';

interface StarRatingPickerModalProps {
  open: boolean;
  overall: number;
  easiness: number;
  fulfillment: number;
  workload: number;
  onChange: (next: { overall: number; easiness: number; fulfillment: number; workload: number }) => void;
  onClose: () => void;
}

export function StarRatingPickerModal({
  open,
  overall,
  easiness,
  fulfillment,
  workload,
  onChange,
  onClose,
}: StarRatingPickerModalProps) {
  useOverlayLock(open, onClose);
  const swipe = useExpandableSheet({ onClose });
  if (!open) return null;

  const rows = [
    { key: 'overall' as const, label: '総合評価', val: overall, hint: '授業全体の満足度' },
    { key: 'easiness' as const, label: '楽単度', val: easiness, hint: '単位の取りやすさ' },
    { key: 'fulfillment' as const, label: '講義充実度', val: fulfillment, hint: '内容・わかりやすさ' },
    { key: 'workload' as const, label: '課題の少なさ', val: workload, hint: '★5ほど課題が少ない' },
  ];

  const update = (key: 'overall' | 'easiness' | 'fulfillment' | 'workload', val: number) => {
    onChange({
      overall: key === 'overall' ? val : overall,
      easiness: key === 'easiness' ? val : easiness,
      fulfillment: key === 'fulfillment' ? val : fulfillment,
      workload: key === 'workload' ? val : workload,
    });
  };

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[70]')}>
        <div onClick={swipe.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[74dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <h4 className="kn-title">星評価を選択</h4>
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
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3 bg-[var(--kn-bg)]"
          >
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div key={row.key} className="kn-section-card p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)] shrink-0">{row.label}</span>
                    <span className="text-[11px] text-[var(--kn-text-muted)] truncate">{row.hint}</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        aria-pressed={star <= row.val}
                        onClick={() => update(row.key, star)}
                        className={`min-h-[40px] py-2 rounded-[var(--kn-radius-xs)] font-num text-[13px] font-bold transition-colors kn-press ${
                          star <= row.val
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        ★{star}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={swipe.animateClose}
              className="w-full min-h-[48px] py-3 kn-btn-primary text-[14px] kn-press"
            >
              この評価で決定
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

interface AllCourseReviewsModalProps {
  open: boolean;
  courseTitle: string;
  professor: string;
  reviews: CourseUserReview[];
  currentUserId?: string | null;
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
  onDeleteReview?: (reviewId: string) => void;
  onClose: () => void;
}

export function AllCourseReviewsModal({
  open,
  courseTitle,
  professor,
  reviews,
  currentUserId,
  byokProvider,
  byokApiKey,
  onDeleteReview,
  onClose,
}: AllCourseReviewsModalProps) {
  useOverlayLock(open, onClose);
  const swipe = useExpandableSheet({ onClose });
  const [summaryItems, setSummaryItems] = useState<ReviewFiveCriteriaSummaryItem[]>([]);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoadingSummary(true);
    void summarizeCourseReviewsFiveAxes({
      courseTitle,
      professor,
      reviews,
      byokProvider,
      byokApiKey,
    }).then((items) => {
      if (!alive) return;
      setSummaryItems(items);
      setLoadingSummary(false);
    });
    return () => {
      alive = false;
    };
  }, [open, courseTitle, professor, reviews, byokProvider, byokApiKey]);

  if (!open) return null;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[65]')}>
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
                <h3 className="kn-title font-num truncate">
                  在学生レビュー全件 · {reviews.length}件
                </h3>
                <p className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                  {courseTitle} · {professor}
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
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3.5 bg-[var(--kn-bg)]"
          >
            {/* 5-Criterion Summary */}
            <div className="kn-section-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">5項目の評価まとめ</span>
                <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                  {loadingSummary ? '集計中...' : `${reviews.length}件`}
                </span>
              </div>
              <div className="space-y-2">
                {loadingSummary && summaryItems.length === 0 ? (
                  <SkeletonLoader variant="reviewsSummary" />
                ) : (
                  summaryItems.map((item) => (
                    <div key={item.label} className="p-3 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] space-y-0.5">
                      <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">{item.label}</div>
                      <div className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed">{item.body}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* All Individual Reviews */}
            <div className="space-y-2.5">
              <div className="px-1 text-[13px] font-bold text-[var(--kn-text-primary)]">レビュー一覧</div>
              {reviews.map((rev) => {
                const canDelete = Boolean(onDeleteReview && (rev.isMine || (currentUserId && rev.authorUserId === currentUserId)));
                return (
                  <div key={rev.id} className="kn-section-card p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-muted)] font-num min-w-0">
                      <span className="font-semibold text-[var(--kn-text-primary)] truncate">{rev.authorLabel}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span>
                          総合★{rev.overall} · 楽単★{rev.easiness} · {rev.examFormat}
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(rev.id)}
                            className="min-h-[36px] px-1.5 text-[12px] text-[var(--kn-status-danger)] font-bold underline underline-offset-2 kn-press"
                          >
                            削除
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[13px] text-[var(--kn-text-primary)] leading-relaxed break-words">{rev.comment}</p>
                    <div className="text-[11px] font-num text-[var(--kn-text-muted)]">
                      出席: {rev.attendance} · {rev.createdAt}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteId)}
        title="このレビューを削除しますか？"
        message="あなたが投稿した授業評価・過去問メモを削除します。"
        confirmLabel="削除する"
        danger
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => {
          if (pendingDeleteId && onDeleteReview) {
            onDeleteReview(pendingDeleteId);
          }
          setPendingDeleteId(null);
        }}
      />
    </ModalPortal>
  );
}
