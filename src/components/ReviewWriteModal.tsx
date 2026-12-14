'use client';

import React, { useState } from 'react';
import { isReviewBoostEnabled } from '@/config/appMode';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { StarRatingPickerModal } from '@/components/CourseReviewsSheet';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  loadLocalTalkRequestBalance,
  saveLocalTalkRequestBalance,
  saveLocalReviewRewardStatus,
  type ReviewRewardStatus,
} from '@/lib/iapService';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { EVENT_REVIEW_MIN_CHARS, moderateCourseReview } from '@/lib/reviewGuard';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { ByokAiProvider } from '@/types/komanavi';

const ATTENDANCE_CHIPS = ['毎回確認', '時々確認', '課題で代替', '確認なし'] as const;
const EXAM_FORMAT_CHIPS = ['筆記・持込不可', '筆記・持込可', 'レポート中心', 'テストなし'] as const;

interface ReviewWriteModalProps {
  courseTitle: string;
  courseCode: string;
  courseId?: string;
  userId?: string | null;
  authorLabel: string;
  currentStatus: ReviewRewardStatus;
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
  onSuccess: (result: {
    review: {
      overall: number;
      easiness: number;
      fulfillment: number;
      workload: number;
      attendance: string;
      examFormat: string;
      comment: string;
    };
    nextStatus: ReviewRewardStatus;
    rewardUnlocked: boolean;
    persistedRemotely: boolean;
  }) => void;
  onClose: () => void;
}

export function ReviewWriteModal({
  courseTitle,
  courseId,
  userId,
  authorLabel,
  currentStatus,
  byokProvider,
  byokApiKey,
  onSuccess,
  onClose,
}: ReviewWriteModalProps) {
  const swipe = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);

  const [overall, setOverall] = useState(5);
  const [easiness, setEasiness] = useState(4);
  const [fulfillment, setFulfillment] = useState(5);
  const [workload, setWorkload] = useState(4);
  const [starPopupOpen, setStarPopupOpen] = useState(false);
  const [attendance, setAttendance] = useState<string>(ATTENDANCE_CHIPS[0]);
  const [examFormat, setExamFormat] = useState<string>(EXAM_FORMAT_CHIPS[0]);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [celebrationStock, setCelebrationStock] = useState<number | null>(null);

  const isFirstEventActive = isReviewBoostEnabled() && !currentStatus.rewardClaimed && currentStatus.reviewCount < 3;
  const requiredChars = isFirstEventActive ? EVENT_REVIEW_MIN_CHARS : 30;
  const trimmedLen = comment.trim().length;
  const hasRepeatSpam = /(.)\1{4,}/.test(comment.trim());

  const handleRequestSubmit = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    const mod = await moderateCourseReview({
      text: comment,
      isRewardEvent: isFirstEventActive,
      byokProvider,
      byokApiKey,
    });
    setSubmitting(false);
    if (!mod.ok) {
      setErrorMsg(mod.error ?? '入力内容をご確認ください');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmedSubmit = async () => {
    setConfirmOpen(false);
    const clean = comment.trim();
    setErrorMsg(null);
    setSubmitting(true);

    let nextCount = currentStatus.reviewCount + 1;
    let rewardUnlocked = isReviewBoostEnabled() && !currentStatus.rewardClaimed && nextCount >= 3;
    let bonusRequestStock = currentStatus.bonusRequestStock + (rewardUnlocked ? 10 : 0);
    let persistedRemotely = false;

    if (
      isSupabaseConfigured &&
      supabase &&
      userId &&
      courseId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(courseId)
    ) {
      try {
        const { data, error } = await supabase.rpc('submit_verified_review_v10', {
          p_course_id: courseId,
          p_overall: overall,
          p_easiness: easiness,
          p_fulfillment: fulfillment,
          p_workload: workload,
          p_attendance: attendance,
          p_exam_format: examFormat,
          p_comment: clean,
          p_author_label: authorLabel,
        });
        if (error) {
          setSubmitting(false);
          setErrorMsg(error.message.includes('uq_user_reviews_course_user') ? 'この講義にはすでにレビューを投稿済みです。' : error.message);
          return;
        }
        persistedRemotely = true;
        if (data && typeof data === 'object') {
          const row = data as {
            reward_unlocked?: boolean;
            review_count?: number;
            paid_iine_stock?: number;
          };
          nextCount = Number(row.review_count ?? nextCount);
          rewardUnlocked = Boolean(row.reward_unlocked);
          if (typeof row.paid_iine_stock === 'number') {
            bonusRequestStock = row.paid_iine_stock;
          }
        }
      } catch (err) {
        setSubmitting(false);
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : '送信できませんでした。もう一度試してください'
        );
        return;
      }
    }

    const curBal = loadLocalTalkRequestBalance(userId);
    const targetBonusStock = rewardUnlocked
      ? Math.max(bonusRequestStock, curBal.bonusRequestStock + 10)
      : Math.max(bonusRequestStock, curBal.bonusRequestStock);

    const nextStatus = saveLocalReviewRewardStatus(
      {
        reviewCount: nextCount,
        rewardClaimed: currentStatus.rewardClaimed || rewardUnlocked || nextCount >= 3,
        bonusRequestStock: targetBonusStock,
      },
      userId
    );
    if (rewardUnlocked) {
      saveLocalTalkRequestBalance({ bonusRequestStock: targetBonusStock }, userId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('komanavi-request-balance-changed', {
            detail: { bonusRequestStock: targetBonusStock },
          })
        );
      }
    }

    setSubmitting(false);
    onSuccess({
      review: { overall, easiness, fulfillment, workload, attendance, examFormat, comment: clean },
      nextStatus,
      rewardUnlocked,
      persistedRemotely,
    });

    if (rewardUnlocked) {
      setCelebrationStock(bonusRequestStock);
    } else {
      onClose();
    }
  };

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[60]')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[88dvh] h-[88dvh]')}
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
                  {celebrationStock !== null ? '特典獲得のお知らせ' : `授業レビューを投稿 · ${courseTitle}`}
                </h3>
                <p className="text-[10.5px] text-[var(--kn-text-muted)]">
                  {celebrationStock !== null
                    ? '初回3件のレビュー投稿を達成しました'
                    : isFirstEventActive
                      ? '50文字以上のレビュー（初回特典イベント対象）'
                      : '30文字以上のレビュー・星評価を選んで投稿'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-surface-subtle border border-line-subtle text-[var(--kn-text-muted)] text-[12px] shrink-0"
              >
                ✕
              </button>
            </div>
          </div>

          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] flex flex-col gap-3"
          >
            {celebrationStock !== null ? (
              <div className="p-5 rounded-2xl bg-[#F9FAFB] border border-line-subtle text-center space-y-3 anim-pop">
                <div className="text-[28px]">★</div>
                <div className="text-[15px] font-bold text-ink-primary">
                  講義レビューを投稿しました
                </div>
                <p className="text-[11.5px] text-[var(--kn-text-muted)] leading-relaxed">
                  後輩・同じ学部の学生の履修選びに役立てられます。ご協力ありがとうございます。
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                >
                  とじる
                </button>
              </div>
            ) : (
              <>
                {/* Clickable Star Box opening large tactile Star Picker Popup */}
                <button
                  type="button"
                  onClick={() => setStarPopupOpen(true)}
                  className="w-full p-3 rounded-2xl bg-[#F9FAFB] border border-line-subtle hover:border-[#191F28] text-left space-y-2 transition smooth-tap"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-ink-primary">星評価（タップして変更）</span>
                    <span className="text-[10px] font-bold text-[var(--kn-text-muted)]">大きな画面で選ぶ ›</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    {[
                      { label: '総合', val: overall },
                      { label: '楽単', val: easiness },
                      { label: '充実', val: fulfillment },
                      { label: '課題少', val: workload },
                    ].map((row) => (
                      <div key={row.label} className="py-1.5 px-1 rounded-xl bg-[#FFFFFF] border border-line-subtle">
                        <div className="text-[9px] text-[var(--kn-text-muted)]">{row.label}</div>
                        <div className="font-num text-[11.5px] font-bold text-ink-primary">★ {row.val}</div>
                      </div>
                    ))}
                  </div>
                </button>

                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-bold text-[var(--kn-text-muted)]">出席確認（1タップ選択）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ATTENDANCE_CHIPS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setAttendance(opt)}
                        className={`px-2.5 py-1 kn-control text-[11px] font-semibold border ${
                          attendance === opt
                            ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                            : 'bg-[#F9FAFB] border-line-subtle text-ink-primary'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-bold text-[var(--kn-text-muted)]">試験・評価形式（1タップ選択）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {EXAM_FORMAT_CHIPS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setExamFormat(opt)}
                        className={`px-2.5 py-1 kn-control text-[11px] font-semibold border ${
                          examFormat === opt
                            ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                            : 'bg-[#F9FAFB] border-line-subtle text-ink-primary'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`flex flex-col gap-1 ${swipe.isFullscreen ? 'flex-1 min-h-[180px]' : ''}`}>
                  <div className="flex items-center justify-between text-[10px] shrink-0">
                    <span className="font-bold text-[var(--kn-text-muted)]">
                      受講コメント（{requiredChars}文字以上 · AI審査対応）
                    </span>
                    <span className={`font-num font-bold ${trimmedLen >= requiredChars && !hasRepeatSpam ? 'text-[#03B26C]' : 'text-[var(--kn-text-muted)]'}`}>
                      {trimmedLen} / {requiredChars}文字
                    </span>
                  </div>
                  <textarea
                    rows={swipe.isFullscreen ? 10 : 4}
                    value={comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="試験の傾向、出席の厳しさ、課題のボリュームや対策のポイントなどを具体的に記入..."
                    className={`w-full bg-[#F9FAFB] border border-line-subtle rounded-xl p-3 focus:outline-none focus:bg-[#FFFFFF] focus:border-[#191F28] resize-none ${
                      swipe.isFullscreen ? 'flex-1 min-h-[160px] text-[14px] leading-relaxed' : 'text-[11.5px]'
                    }`}
                  />
                </div>

                {errorMsg && (
                  <p role="alert" className="px-1 text-[11.5px] font-semibold text-[#F04452] shrink-0">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleRequestSubmit()}
                  className="mt-auto shrink-0 w-full py-3.5 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[13px] font-bold disabled:opacity-50 smooth-tap"
                >
                  {submitting ? 'AI内容確認中...' : 'レビューを投稿する'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <StarRatingPickerModal
        open={starPopupOpen}
        overall={overall}
        easiness={easiness}
        fulfillment={fulfillment}
        workload={workload}
        onChange={(next) => {
          setOverall(next.overall);
          setEasiness(next.easiness);
          setFulfillment(next.fulfillment);
          setWorkload(next.workload);
        }}
        onClose={() => setStarPopupOpen(false)}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="授業レビューを投稿しますか？"
        message={`「${courseTitle}」に講義レビュー・過去問メモを投稿します。`}
        confirmLabel="投稿する"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmedSubmit()}
      />
    </ModalPortal>
  );
}
