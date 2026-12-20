'use client';

import type { Dispatch, SetStateAction } from 'react';
import { MyAiTutorPanel } from '@/components/MyAiTutorPanel';
import { splitAiTipHeading } from '@/lib/aiClient';
import { moderateCourseReview, STANDARD_REVIEW_MIN_CHARS, type InlineReviewAiSummary } from '@/lib/reviewGuard';
import type { CourseExamSignalAggregate } from '@/lib/myAiTutorService';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { QualityTier } from '@/lib/aiModelPolicy';
import type { ByokAiProvider, UniversityName } from '@/types/komanavi';

export interface CourseSearchPendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

type StateSetter<Value> = Dispatch<SetStateAction<Value>>;
type CourseSearchAiRefreshOptions = boolean | { forceRefresh?: boolean; upgrade?: boolean };
type CourseSearchReviewDraft = {
  overall: number;
  easiness: number;
  fulfillment: number;
  workload: number;
  attendance: string;
  examFormat: string;
  comment: string;
};

interface CourseSearchDetailSectionsProps {
  activeCourse: CourseCatalogItem;
  uni: UniversityName;
  setProfProfileName: StateSetter<string | null>;
  lang: 'jp' | 'en';
  setLang: StateSetter<'jp' | 'en'>;
  resolvedActiveTips: string[];
  resolvedActiveQualityTier: QualityTier;
  handleRefreshAiSummary: (
    course: CourseCatalogItem,
    options?: CourseSearchAiRefreshOptions
  ) => Promise<void>;
  crawling: boolean;
  crawlNotice: string | null;
  crawlError: { code?: string; message: string } | null;
  onNavigateToAiSettings?: () => void;
  collectiveSignal: CourseExamSignalAggregate | null;
  examTipsShowAll: boolean;
  setExamTipsShowAll: StateSetter<boolean>;
  resolvedActiveNotice: string;
  onOpenLegalReport?: (target: string) => void;
  currentUserId?: string | null;
  byokAiProvider: ByokAiProvider;
  byokApiKey: string;
  isMasterUser: boolean;
  inlineReviewSummary: InlineReviewAiSummary | null;
  isGuest: boolean;
  onDeleteCourseReview?: (courseCode: string, reviewId: string) => void;
  setPendingConfirm: StateSetter<CourseSearchPendingConfirm | null>;
  setAllReviewsOpen: StateSetter<boolean>;
  revComment: string;
  setRevComment: StateSetter<string>;
  revOverall: number;
  revEasiness: number;
  revFulfillment: number;
  revWorkload: number;
  setStarPickerOpen: StateSetter<boolean>;
  revAttendance: string;
  setRevAttendance: StateSetter<string>;
  revExamFormat: string;
  setRevExamFormat: StateSetter<string>;
  inlineModError: string | null;
  setInlineModError: StateSetter<string | null>;
  inlineChecking: boolean;
  setInlineChecking: StateSetter<boolean>;
  onAddCourseReview: (
    courseCode: string,
    review: CourseSearchReviewDraft,
    options?: { persistedRemotely?: boolean }
  ) => void;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

function stripLeadingUniversityName(text: string, universityName: string): string {
  const trimmed = text.trim();
  const uniTrimmed = universityName.trim();
  if (!trimmed || !uniTrimmed) return trimmed;
  if (!trimmed.startsWith(uniTrimmed)) return trimmed;
  return trimmed.slice(uniTrimmed.length).replace(/^[\s・·:：]+/, '').trimStart();
}

function StarRow({ score }: { score: number }) {
  const filled = Math.round(score);
  return (
    <span className="font-num text-[11px] tracking-tight text-ink-primary">
      {'★'.repeat(Math.max(0, Math.min(5, filled)))}
      <span className="text-[#D1D6DB]">{'★'.repeat(Math.max(0, 5 - filled))}</span>
    </span>
  );
}

export function CourseSearchDetailSections({
  activeCourse,
  uni,
  setProfProfileName,
  lang,
  setLang,
  resolvedActiveTips,
  resolvedActiveQualityTier,
  handleRefreshAiSummary,
  crawling,
  crawlNotice,
  crawlError,
  onNavigateToAiSettings,
  collectiveSignal,
  examTipsShowAll,
  setExamTipsShowAll,
  resolvedActiveNotice,
  onOpenLegalReport,
  currentUserId,
  byokAiProvider,
  byokApiKey,
  isMasterUser,
  inlineReviewSummary,
  isGuest,
  onDeleteCourseReview,
  setPendingConfirm,
  setAllReviewsOpen,
  revComment,
  setRevComment,
  revOverall,
  revEasiness,
  revFulfillment,
  revWorkload,
  setStarPickerOpen,
  revAttendance,
  setRevAttendance,
  revExamFormat,
  setRevExamFormat,
  inlineModError,
  setInlineModError,
  inlineChecking,
  setInlineChecking,
  onAddCourseReview,
  onRequireAuthGate,
}: CourseSearchDetailSectionsProps) {
  return (    <div className="space-y-3.5">
      {/* Multi-Criteria Course Star Ratings + Clickable Professor Profile */}
      <div className="kn-section-card p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">授業の評価</span>
          <button
            type="button"
            onClick={() => setProfProfileName(activeCourse.professor)}
            className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
          >
            教授プロフィール: {activeCourse.professor} ›
          </button>
        </div>
        <div className="font-num text-[11px] text-[var(--kn-text-secondary)]">
          {activeCourse.academicYear ?? '2026年度'}基準 · レビュー{activeCourse.userReviews.length}件 + AI要約 · {activeCourse.lastAiSyncedAt}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: '総合評価', val: activeCourse.overallRating },
            { label: '楽単度', val: activeCourse.easinessRating },
            { label: '講義の充実度', val: activeCourse.fulfillmentRating },
            { label: '課題の少なさ', val: activeCourse.workloadRating },
          ].map((metric) => (
            <div key={metric.label} className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
              <div className="text-[11px] text-[var(--kn-text-secondary)]">{metric.label}</div>
              <div className="flex items-center justify-between mt-0.5">
                <StarRow score={metric.val} />
                <span className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">
                  {metric.val > 0 ? metric.val.toFixed(1) : '—'}
                </span>
              </div>
            </div>
          ))}
        </div>
        <div className="text-[12px] text-[var(--kn-text-secondary)] pt-1">
          出席ポリシー: <span className="font-semibold text-[var(--kn-text-primary)]">{activeCourse.attendancePolicy}</span>
        </div>
      </div>

      {/* Bilingual AI Summary (Japanese / English Only) */}
      <div className="kn-section-card p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">シラバス AI 要約</span>
          <div className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-[var(--kn-radius-sm)]">
            {(['jp', 'en'] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={`px-2.5 py-0.5 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold uppercase transition-colors ${
                  lang === l
                    ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <p className="text-[13px] text-[var(--kn-text-primary)] leading-[1.68]">
          {stripLeadingUniversityName(activeCourse.summary[lang], activeCourse.universityName || uni)}
        </p>
        <div className="text-[11px] text-[var(--kn-text-secondary)] pt-2 border-t border-[var(--kn-border-subtle)]">
          評価基準: {activeCourse.evalBreakdown} · 試験: {activeCourse.examInfo}
        </div>
      </div>

      {/* App-API 8-Item Course Evaluation & Past-Exam Prep (Always shows 1-4; Expandable 5-8 via もっと見る) */}
      <div className="kn-section-card overflow-hidden">
        <div className="px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)] whitespace-nowrap">過去問傾向・AI試験対策</span>
            <span className="crayon-neutral-badge font-num px-2 py-0.5 kn-tag whitespace-nowrap shrink-0">
              {resolvedActiveTips.length || 8}項目
            </span>
            {resolvedActiveQualityTier === 'high' && (
              <span className="crayon-purple-badge px-2 py-0.5 kn-tag whitespace-nowrap shrink-0">
                分析済み
              </span>
            )}
          </div>
          {resolvedActiveQualityTier !== 'high' && resolvedActiveTips.length < 8 && (
            <button
              type="button"
              onClick={() => void handleRefreshAiSummary(activeCourse, true)}
              disabled={crawling}
              className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors smooth-tap"
            >
              {crawling ? '分析中...' : '↻ 再分析'}
            </button>
          )}
        </div>
        <div className="px-4 pb-4 pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2">
          {crawlError && (
            <div className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-1.5">
              <p className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-relaxed">
                {crawlError.message}
              </p>
              {(crawlError.code === 'DAILY_LIMIT_EXCEEDED' ||
                crawlError.code === 'BYOK_INVALID_KEY' ||
                crawlError.code === 'BYOK_QUOTA_EXCEEDED') &&
                onNavigateToAiSettings && (
                  <button
                    type="button"
                    onClick={onNavigateToAiSettings}
                    className="px-3 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
                  >
                    AI設定を開く →
                  </button>
                )}
            </div>
          )}
          {activeCourse.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {activeCourse.tags.map((t) => (
                t.startsWith('#') ? (
                  <span key={t} className="text-[11px] font-semibold text-brand">
                    {t}
                  </span>
                ) : (
                  <span key={t} className="crayon-neutral-badge px-2 py-0.5 kn-tag">
                    {t}
                  </span>
                )
              ))}
            </div>
          )}
          {crawling && resolvedActiveTips.length < 8 ? (
            <div className="py-3 text-[12px] text-[var(--kn-text-secondary)]">
              試験対策をまとめています...
            </div>
          ) : (
            <div className="space-y-2">
              {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                <div className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5">
                  <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                    今期の受講メモ {collectiveSignal.signalCount}件
                  </div>
                  {collectiveSignal.topTopics.length > 0 && (
                    <div className="text-[12px] text-[var(--kn-text-secondary)]">
                      注目トピック: {collectiveSignal.topTopics.join('・')}
                    </div>
                  )}
                  {collectiveSignal.latestCarryInRule && (
                    <div className="text-[12px] text-[var(--kn-text-secondary)]">
                      持込・試験形式: {collectiveSignal.latestCarryInRule}
                    </div>
                  )}
                </div>
              )}
              {(examTipsShowAll
                ? resolvedActiveTips
                : resolvedActiveTips.slice(0, 4)
              ).map((tip, idx) => {
                const parsed = splitAiTipHeading(tip);
                return (
                  <div
                    key={idx}
                    className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5"
                  >
                    {parsed.heading && (
                      <div className="text-[12px] font-bold text-[var(--kn-text-primary)] leading-snug">
                        {parsed.heading}
                      </div>
                    )}
                    <div className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.6]">
                      {parsed.body}
                    </div>
                  </div>
                );
              })}
              {resolvedActiveTips.length > 4 && (
                <button
                  type="button"
                  onClick={() => setExamTipsShowAll((v) => !v)}
                  className="w-full py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-[12px] font-bold text-[var(--kn-text-primary)] smooth-tap"
                >
                  {examTipsShowAll
                    ? '閉じる ∧'
                    : `残り${resolvedActiveTips.length - 4}件を見る ∨`}
                </button>
              )}
            </div>
          )}
          <div className="pt-2 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
            <div className="text-[12px] text-[var(--kn-text-secondary)] flex items-center gap-1.5 min-w-0">
              <span className="truncate">{resolvedActiveNotice}</span>
            </div>
            {onOpenLegalReport && (
              <button
                type="button"
                onClick={() => onOpenLegalReport(`${activeCourse.courseCode} ${activeCourse.title}`)}
                className="px-2.5 py-0.5 kn-control bg-[var(--kn-surface)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)] whitespace-nowrap shrink-0"
              >
                誤情報申告
              </button>
            )}
          </div>
          {crawlNotice && <div className="text-[11px] font-medium text-[var(--kn-text-primary)]">{crawlNotice}</div>}
        </div>
      </div>

      {/* Always-Open BYOK My AI Tutor */}
      <MyAiTutorPanel
        uni={uni}
        userId={currentUserId}
        courseCodeOrTitle={activeCourse.courseCode}
        courseTitle={activeCourse.title}
        professor={activeCourse.professor}
        evalBreakdown={activeCourse.evalBreakdown}
        examInfo={activeCourse.examInfo}
        pastTips={resolvedActiveTips}
        reviewComments={activeCourse.userReviews.map((r) => r.comment)}
        byokProvider={byokAiProvider}
        byokApiKey={byokApiKey}
        isMasterUser={isMasterUser}
        onNavigateToAiSettings={onNavigateToAiSettings}
      />

      {/* Reviews + Multi-Criteria Rating Form */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
            在学生レビュー・過去問メモ · {activeCourse.userReviews.length}件
          </div>
          {activeCourse.userReviews.length > 5 && (
            <button
              type="button"
              onClick={() => setAllReviewsOpen(true)}
              className="text-[11px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
            >
              全{activeCourse.userReviews.length}件・AI要約 ›
            </button>
          )}
        </div>
        {inlineReviewSummary && (
          <div className="kn-section-card p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">在学生レビューAI要約</span>
              <span className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                投稿{inlineReviewSummary.reviewCount}件から集計
              </span>
            </div>
            <p className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-[1.55]">
              {inlineReviewSummary.headline}
            </p>
            <div className="text-[11px] text-[var(--kn-text-secondary)] leading-[1.55]">
              ・{inlineReviewSummary.examPoint}
            </div>
            <div className="text-[11px] text-[var(--kn-text-secondary)] leading-[1.55]">
              ・{inlineReviewSummary.attendancePoint}
            </div>
          </div>
        )}
        {activeCourse.userReviews.slice(0, isGuest ? 3 : 5).map((rev) => {
          const isMine = Boolean(
            onDeleteCourseReview && (rev.isMine || (currentUserId && rev.authorUserId === currentUserId))
          );
          return (
            <div key={rev.id} className="kn-section-card p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)] font-num">
                <span className="font-semibold text-[var(--kn-text-primary)] truncate">{rev.authorLabel}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span>
                    総合★{rev.overall} · 楽単★{rev.easiness} · {rev.examFormat}
                  </span>
                  {isMine && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          title: 'このレビューを削除しますか？',
                          message: 'あなたが投稿した授業評価・過去問メモを削除します。',
                          confirmLabel: '削除する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            onDeleteCourseReview?.(activeCourse.courseCode, rev.id);
                          },
                        })
                      }
                      className="text-[var(--kn-status-danger)] font-bold underline"
                    >
                      削除
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[13px] text-[var(--kn-text-primary)] leading-[1.58]">{rev.comment}</p>
            </div>
          );
        })}

        {activeCourse.userReviews.length > (isGuest ? 3 : 5) && (
          <button
            type="button"
            onClick={() => {
              if (isGuest) {
                onRequireAuthGate?.(
                  '全件のレビュー閲覧には在学生認証が必要です。',
                  '在学生認証が必要です'
                );
                return;
              }
              setAllReviewsOpen(true);
            }}
            className="w-full py-2.5 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
          >
            レビューをすべて見る ({activeCourse.userReviews.length}) ›
          </button>
        )}

        <div className="kn-section-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
              授業評価・対策メモを投稿 · {STANDARD_REVIEW_MIN_CHARS}文字以上
            </span>
            <span
              className={`font-num text-[11px] font-semibold ${
                revComment.trim().length >= STANDARD_REVIEW_MIN_CHARS
                  ? 'text-[var(--kn-status-success)]'
                  : 'text-[var(--kn-text-secondary)]'
              }`}
            >
              {revComment.trim().length}/{STANDARD_REVIEW_MIN_CHARS}文字
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStarPickerOpen(true)}
            className="w-full p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-left transition-colors space-y-2 smooth-tap"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[var(--kn-text-primary)]">評価スコア設定</span>
              <span className="font-bold text-[var(--kn-text-primary)] underline">星評価を変更 ›</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-num text-[11px]">
              <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                <span className="text-[var(--kn-text-secondary)]">総合評価</span>
                <span className="font-bold text-[var(--kn-text-primary)]">★{revOverall}</span>
              </div>
              <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                <span className="text-[var(--kn-text-secondary)]">楽単度</span>
                <span className="font-bold text-[var(--kn-text-primary)]">★{revEasiness}</span>
              </div>
              <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                <span className="text-[var(--kn-text-secondary)]">講義充実</span>
                <span className="font-bold text-[var(--kn-text-primary)]">★{revFulfillment}</span>
              </div>
              <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                <span className="text-[var(--kn-text-secondary)]">課題の少なさ</span>
                <span className="font-bold text-[var(--kn-text-primary)]">★{revWorkload}</span>
              </div>
            </div>
          </button>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={revAttendance}
              onChange={(e) => setRevAttendance(e.target.value)}
              className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none"
            >
              <option value="毎回確認">出席: 毎回確認</option>
              <option value="時々確認">出席: 時々確認</option>
              <option value="課題で代替">出席: 課題代替</option>
              <option value="自由・確認なし">出席: 確認なし</option>
            </select>
            <input
              type="text"
              value={revExamFormat}
              onChange={(e) => setRevExamFormat(e.target.value)}
              placeholder="試験形式"
              className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
            />
          </div>
          <textarea
            rows={2}
            value={revComment}
            onChange={(e) => {
              setRevComment(e.target.value);
              if (inlineModError) setInlineModError(null);
            }}
            placeholder={`レビューを入力 (${STANDARD_REVIEW_MIN_CHARS}文字以上)`}
            className="w-full bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-3 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:ring-1 focus:ring-[var(--kn-border-focus)] resize-none"
          />
          {inlineModError && (
            <p role="alert" className="px-1 text-[12px] font-semibold text-[#D22030]">
              {inlineModError}
            </p>
          )}
          <button
            type="button"
            disabled={inlineChecking}
            onClick={async () => {
              if (isGuest) {
                onRequireAuthGate?.(
                  'レビュー投稿には在学生認証が必要です。',
                  '在学生認証が必要です'
                );
                return;
              }
              setInlineModError(null);
              setInlineChecking(true);
              const check = await moderateCourseReview({
                text: revComment,
                isRewardEvent: false,
                byokProvider: byokAiProvider,
                byokApiKey,
              });
              setInlineChecking(false);
              if (!check.ok) {
                setInlineModError(check.error ?? 'レビュー内容を見直してください。');
                return;
              }
              const payload = {
                overall: revOverall,
                easiness: revEasiness,
                fulfillment: revFulfillment,
                workload: revWorkload,
                attendance: revAttendance,
                examFormat: revExamFormat,
                comment: revComment.trim(),
              };
              setPendingConfirm({
                title: 'このレビューを投稿しますか？',
                message: `${activeCourse.title}の授業評価・対策メモを在学生全体に公開します。`,
                confirmLabel: '投稿する',
                onConfirm: () => {
                  setPendingConfirm(null);
                  onAddCourseReview(activeCourse.courseCode, payload);
                  setRevComment('');
                },
              });
            }}
            className="w-full h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold disabled:opacity-60 transition-colors smooth-tap"
          >
            {inlineChecking ? 'AI内容チェック中...' : '投稿する'}
          </button>
        </div>
      </div>
    </div>
  );
}
