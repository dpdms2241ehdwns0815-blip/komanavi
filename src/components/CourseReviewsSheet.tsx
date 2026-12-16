'use client';

import React, { useEffect, useState } from 'react';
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
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[74dvh]')} bg-[#FFFFFF] shadow-2xl`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-5 pt-2.5 pb-3 border-b border-line-subtle shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-[15px] font-bold text-ink-primary">星評価を選択</h4>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={swipe.animateClose}
                className="w-8 h-8 rounded-full bg-surface-subtle border border-line-subtle text-[var(--kn-text-muted)] text-[12px] flex items-center justify-center smooth-tap"
              >
                ✕
              </button>
            </div>
          </div>
          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 pb-[calc(1.25rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3.5"
          >
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div key={row.key} className="p-3 rounded-2xl bg-[#F9FAFB] border border-line-subtle space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-ink-primary">{row.label}</span>
                    <span className="text-[11px] text-[var(--kn-text-muted)]">{row.hint}</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => update(row.key, star)}
                        className={`py-2 rounded-xl border font-num text-[13px] font-bold smooth-tap ${
                          star <= row.val
                            ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-line-subtle text-[var(--kn-text-muted)]'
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
              className="w-full py-3 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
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
                <h3 className="text-[15px] font-bold text-ink-primary truncate">
                  在学生レビュー全件 · {reviews.length}件
                </h3>
                <p className="text-[11px] text-[var(--kn-text-muted)] truncate">
                  {courseTitle} · {professor}
                </p>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={swipe.animateClose}
                className="w-7 h-7 rounded-full bg-surface-subtle border border-line-subtle text-[var(--kn-text-muted)] text-[12px] shrink-0"
              >
                ✕
              </button>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-3.5">
            {/* 5-Criterion Summary */}
            <div className="p-3.5 rounded-[18px] bg-[#F2F4F6] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-ink-primary">5項目の評価まとめ</span>
                <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                  {loadingSummary ? '集計中...' : `${reviews.length}件`}
                </span>
              </div>
              <div className="space-y-1.5">
                {loadingSummary && summaryItems.length === 0 ? (
                  <SkeletonLoader variant="reviewsSummary" />
                ) : (
                  summaryItems.map((item) => (
                    <div key={item.label} className="p-2.5 rounded-[12px] bg-[#FFFFFF] space-y-0.5">
                      <div className="text-[12px] font-bold text-ink-primary">{item.label}</div>
                      <div className="text-[12px] text-[#333D4B] leading-relaxed">{item.body}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* All Individual Reviews */}
            <div className="space-y-2">
              <div className="text-[13px] font-bold text-ink-primary">レビュー一覧</div>
              {reviews.map((rev) => {
                const canDelete = Boolean(onDeleteReview && (rev.isMine || (currentUserId && rev.authorUserId === currentUserId)));
                return (
                  <div key={rev.id} className="p-3 rounded-2xl bg-[#FFFFFF] border border-line-subtle space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-muted)] font-num">
                      <span className="font-semibold text-ink-primary truncate">{rev.authorLabel}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span>
                          総合★{rev.overall} · 楽単★{rev.easiness} · {rev.examFormat}
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(rev.id)}
                            className="text-[#F04452] font-bold underline"
                          >
                            削除
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[12px] text-ink-primary leading-relaxed">{rev.comment}</p>
                    <div className="text-[11px] text-[var(--kn-text-muted)]">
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
