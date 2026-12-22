'use client';

import dynamic from 'next/dynamic';
import { useEffect, type ComponentProps, type Dispatch, type HTMLAttributes, type RefObject, type SetStateAction } from 'react';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass, useExpandableSheet } from '@/lib/useSwipeToClose';
import { AppIcon } from '@/components/AppIcon';
import { UnderlayRevealLayout } from '@/components/ui/UnderlayRevealLayout';
import { useUnderlayReveal } from '@/hooks/useUnderlayReveal';
import { getActiveOverlayCount } from '@/lib/overlayNavigation';
import {
  DEFAULT_UNDERLAY_DEBOUNCE_MS,
  buildRoutineCompletedUnderlaySuggestion,
} from '@/lib/underlayReveal';
import { courseSlotsOverlap, formatCoursePeriodLabel, getCourseSpanPeriods } from '@/lib/timetableSpan';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { buildGoogleCalendarCourseUrl } from '@/lib/native';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { CourseRoutinePanel } from '@/components/timetable/CourseRoutinePanel';
import { COURSE_CATEGORIES, DAYS, pickDistinctDayColor } from '@/data/constants';
import { formatCourseReportLabel, normalizeCourseCrowdTitle, type CourseCancelCrowdSummaryRow, type CourseCancelReportType } from '@/lib/courseCancelReportService';
import type { CourseCategory, GradeLabel, TimetableCourse } from '@/types/komanavi';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { splitAiTipHeading } from '@/lib/aiClient';
import type { CourseExamSignalAggregate } from '@/lib/myAiTutorService';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { InlineReviewAiSummary } from '@/lib/reviewGuard';
import type { QualityTier } from '@/lib/aiModelPolicy';
import type { CourseAttendanceRecord, CourseRoutineStore, CourseTaskItem } from '@/lib/courseRoutine';
import type { NewTaskDraft } from '@/hooks/useCourseRoutine';
import type { TimetableChapterProps } from '@/components/TimetableChapter';
import type { getClassHours } from '@/data/classHours';

const MyAiTutorPanel = dynamic(
  () => import('@/components/MyAiTutorPanel').then((m) => m.MyAiTutorPanel),
  { ssr: false }
);

export interface CourseDetailOverlayProps {
  values: {
    activeCourse: TimetableCourse | null;
    activePlanTasks: CourseTaskItem[];
    allReviewsOpen: boolean;
    apiKeyRequiredOpen: boolean;
    archiveOpen: boolean;
    classHours: ReturnType<typeof getClassHours>;
    collectiveSignal: CourseExamSignalAggregate | null;
    courseCrowdSummaries: CourseCancelCrowdSummaryRow[];
    courseSheet: ReturnType<typeof useExpandableSheet>;
    courseTone: (index: number) => string;
    courses: TimetableCourse[];
    crowdReportDetail: string;
    crowdReportSubmitting: boolean;
    deleteTask: (taskId: string) => void;
    detailScrollBodyRef: RefObject<HTMLDivElement | null>;
    detailTab: 'manage' | 'ai' | 'reviews';
    detailTabAnimClass?: string;
    detailTabSwipe: HTMLAttributes<HTMLDivElement>;
    examTipsError: { code?: string; message: string } | null;
    examTipsRefreshing: boolean;
    examTipsShowAll: boolean;
    getAttendanceRecord: (course: TimetableCourse) => CourseAttendanceRecord;
    gradeTab: 'goal' | 'actual';
    handleRefreshLinkedExamTips: (options?: boolean | { forceRefresh?: boolean; upgrade?: boolean }) => Promise<void>;
    handleSubmitCourseCrowdReport: (reportType: CourseCancelReportType) => Promise<void>;
    inlineReviewSummary: InlineReviewAiSummary | null;
    isMasterUser: boolean;
    linkedCatalog: CourseCatalogItem | null;
    palette: string[];
    pendingConfirm: { title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void } | null;
    profProfileName: string | null;
    props: TimetableChapterProps;
    resolvedExamQualityTier: QualityTier;
    resolvedExamTips: string[];
    resolvedTipsNotice: string;
    resolveCourseColorIdx: (course: TimetableCourse) => number;
    reviewWriteOpen: boolean;
    routineStore: CourseRoutineStore;
    scaleSpec: { label: string; max: number; grades: { label: GradeLabel; pts: number | null }[] };
    selectDetailTab: (nextTab: 'manage' | 'ai' | 'reviews') => void;
    setAllReviewsOpen: Dispatch<SetStateAction<boolean>>;
    setArchiveOpen: Dispatch<SetStateAction<boolean>>;
    setCrowdReportDetail: Dispatch<SetStateAction<string>>;
    setDetailCourseId: Dispatch<SetStateAction<string | null>>;
    setExamTipsShowAll: Dispatch<SetStateAction<boolean>>;
    setGradeTab: Dispatch<SetStateAction<'goal' | 'actual'>>;
    setPendingConfirm: Dispatch<SetStateAction<{ title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void } | null>>;
    setProfProfileName: Dispatch<SetStateAction<string | null>>;
    setReviewWriteOpen: Dispatch<SetStateAction<boolean>>;
    setTaskOverviewOpen: Dispatch<SetStateAction<boolean>>;
    updateCourseAttendance: ComponentProps<typeof CourseRoutinePanel>['onUpdateAttendance'];
    addTask: (course: TimetableCourse, draft: NewTaskDraft) => CourseTaskItem | null;
    toggleTaskCompleted: (taskId: string) => void;
  };
}

export function CourseDetailOverlay({ values }: CourseDetailOverlayProps) {
  const {
    activeCourse,
    classHours,
    collectiveSignal,
    courseCrowdSummaries,
    courseSheet,
    courseTone,
    courses,
    crowdReportDetail,
    crowdReportSubmitting,
    deleteTask,
    detailScrollBodyRef,
    detailTab,
    detailTabAnimClass = '',
    detailTabSwipe,
    examTipsError,
    examTipsRefreshing,
    examTipsShowAll,
    getAttendanceRecord,
    gradeTab,
    handleRefreshLinkedExamTips,
    handleSubmitCourseCrowdReport,
    inlineReviewSummary,
    isMasterUser,
    linkedCatalog,
    palette,
    props,
    resolvedExamQualityTier,
    resolvedExamTips,
    resolvedTipsNotice,
    resolveCourseColorIdx,
    routineStore,
    scaleSpec,
    selectDetailTab,
    setAllReviewsOpen,
    setArchiveOpen,
    setCrowdReportDetail,
    setDetailCourseId,
    setExamTipsShowAll,
    setGradeTab,
    setPendingConfirm,
    setProfProfileName,
    setReviewWriteOpen,
    setTaskOverviewOpen,
    updateCourseAttendance,
    addTask,
    toggleTaskCompleted,
  } = values;

  const hasChildOverlay = Boolean(
    !activeCourse ||
      detailTab !== 'manage' ||
      values.archiveOpen ||
      values.reviewWriteOpen ||
      values.allReviewsOpen ||
      values.pendingConfirm ||
      values.profProfileName ||
      values.apiKeyRequiredOpen
  );
  const {
    activeSuggestion: routineUnderlaySuggestion,
    trigger: triggerRoutineUnderlayRaw,
    dismiss: dismissRoutineUnderlay,
    triggerAction: triggerRoutineUnderlayAction,
    pauseAutoDismiss: pauseRoutineUnderlay,
    resumeAutoDismiss: resumeRoutineUnderlay,
  } = useUnderlayReveal({
    tutorialActive: Boolean(props.tutorialActive),
    hasBlockingOverlay: hasChildOverlay,
    getHasBlockingOverlay: () => getActiveOverlayCount() > 1,
  });

  useEffect(() => {
    dismissRoutineUnderlay();
  }, [activeCourse?.id, detailTab, dismissRoutineUnderlay]);

  const planTasks = values.activePlanTasks;
  const triggerRoutineUnderlay = (
    kind: 'task_completed' | 'attendance_recorded',
    completedTaskId?: string
  ) => {
    const remainingIncompleteCount = planTasks.filter(
      (t) => !t.completed && t.id !== completedTaskId
    ).length;
    const suggestion = buildRoutineCompletedUnderlaySuggestion({
      kind,
      remainingIncompleteCount,
    });
    triggerRoutineUnderlayRaw(
      suggestion,
      kind === 'attendance_recorded'
        ? { debounceMs: DEFAULT_UNDERLAY_DEBOUNCE_MS }
        : undefined
    );
  };

  return (
    <>
{/* Course Detail Modal with Unified 3-Part Flex Layout & Balanced AI Tutor */}
{activeCourse && (
  <ModalPortal>
    <div ref={courseSheet.overlayRef} className={getExpandableSheetOverlayClass(courseSheet.isFullscreen, 'z-40')}>
    <div onClick={courseSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
    <div
      ref={courseSheet.sheetRef}
      {...courseSheet.bodyHandlers}
      className={`${getExpandableSheetFrameClass(courseSheet.isFullscreen, courseSheet.hasSheetInteracted, 'h-[80dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
        courseSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
      }`}
    >
      <UnderlayRevealLayout
        suggestion={routineUnderlaySuggestion}
        onAction={() =>
          triggerRoutineUnderlayAction((item) => {
            if (item.actionId === 'open_task_overview') {
              setDetailCourseId(null);
              setTaskOverviewOpen(true);
            } else {
              courseSheet.animateClose();
            }
          })
        }
        onDismiss={dismissRoutineUnderlay}
        onInteractionStart={pauseRoutineUnderlay}
        onInteractionEnd={resumeRoutineUnderlay}
        useSafeAreaBottom
        foregroundClassName="bg-[var(--kn-surface-elevated)]"
      >
      {/* Fixed Top Header (shrink-0) */}
      <div
        ref={courseSheet.headerDragZoneRef}
        {...courseSheet.headerHandlers}
        className="shrink-0 px-4 pt-1 pb-1.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)] cursor-grab active:cursor-grabbing select-none"
      >
        <SheetGrabberBar grabberProps={courseSheet.grabberProps} isFullscreen={courseSheet.isFullscreen} />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span
              className={`inline-block font-num px-2.5 py-0.5 kn-tag whitespace-nowrap shrink-0 ${
                courseTone(resolveCourseColorIdx(activeCourse))
              }`}
            >
              {['月', '火', '水', '木', '金', '土'][activeCourse.day] ?? '月'}曜 {formatCoursePeriodLabel(activeCourse)} · {activeCourse.credits}単位
            </span>
            <h3 className="kn-title mt-0.5 [overflow-wrap:anywhere]">{activeCourse.name}</h3>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 transition-colors kn-press"
            >
              まとめ
            </button>
            <button
              type="button"
              onClick={courseSheet.animateClose}
              aria-label="閉じる"
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors kn-press"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--kn-text-secondary)]">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1">
            <span className="max-w-full [overflow-wrap:anywhere]">{cleanRoomLabel(activeCourse.room) || '教室未定'} ·</span>
            <button
              type="button"
              onClick={() => setProfProfileName(activeCourse.prof)}
              className="min-h-7 min-w-[44px] max-w-full text-left [overflow-wrap:anywhere] font-semibold text-[var(--kn-text-primary)] hover:opacity-75 kn-press"
            >
              {activeCourse.prof} ›
            </button>
          </div>
          <div className="inline-flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-[var(--kn-radius-sm)] shrink-0">
            {([
              { id: 'normal', label: '通常' },
              { id: 'cancelled', label: '休講' },
              { id: 'makeup', label: '補講' },
            ] as const).map((st) => {
              const isActiveStatus = (activeCourse.status ?? 'normal') === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => props.onUpdateCourse(activeCourse.id, { status: st.id })}
                  className={`px-2 py-0.5 kn-control text-[11px] font-semibold whitespace-nowrap transition-colors kn-press ${
                    isActiveStatus
                      ? st.id === 'cancelled'
                        ? 'crayon-pink-badge'
                        : st.id === 'makeup'
                          ? 'crayon-blue-badge'
                          : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const span = getCourseSpanPeriods(activeCourse);
              const startT = classHours?.[activeCourse.period - 1]?.[0];
              const endT = classHours?.[activeCourse.period + span - 2]?.[1] ?? classHours?.[activeCourse.period - 1]?.[1];
              const calRange: readonly [string, string] | undefined = startT && endT ? [startT, endT] : classHours?.[activeCourse.period - 1];
              const url = buildGoogleCalendarCourseUrl(props.uni, activeCourse, calRange);
              window.open(url, '_blank', 'noopener,noreferrer');
            }}
            className="px-2.5 py-0.5 kn-control text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors kn-press"
          >
            <AppIcon name="calendar" className="w-3 h-3" />
            <span>カレンダー追加 ↗</span>
          </button>
          {(activeCourse.syllabusUrl || linkedCatalog?.syllabusUrl) && (
            <a
              href={activeCourse.syllabusUrl || linkedCatalog?.syllabusUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="px-2.5 py-0.5 kn-control text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors kn-press"
            >
              <AppIcon name="book" className="w-3 h-3" />
              <span>公式シラバス ↗</span>
            </a>
          )}
        </div>
        <div className="mt-1.5">
          <SegmentedTabs
            value={detailTab}
            onChange={selectDetailTab}
            options={[
              { value: 'manage' as const, label: '管理', tutorialTarget: 'tutorial-detail-tab-manage' },
              { value: 'ai' as const, label: 'AI対策', tutorialTarget: 'tutorial-detail-tab-ai' },
              {
                value: 'reviews' as const,
                label:
                  (linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length) > 0
                    ? `レビュー · ${linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length}`
                    : 'レビュー',
                tutorialTarget: 'tutorial-detail-tab-reviews',
              },
            ]}
          />
        </div>
      </div>

      {/* Scrollable Body (3 Focused Tabs: 管理 / AI対策 / レビュー with horizontal swipe) */}
      <div
        ref={(node) => {
          detailScrollBodyRef.current = node;
          courseSheet.scrollRef(node);
        }}
        {...detailTabSwipe}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar px-4 pt-3.5 safe-sheet-pb sm:pb-5"
      >
      <div key={detailTab} data-community-panel="" className={`space-y-3.5 will-change-transform ${detailTabAnimClass}`}>
      {detailTab === 'manage' && (
        <>
          <CourseRoutinePanel
            course={activeCourse}
            uni={props.uni}
            attendance={getAttendanceRecord(activeCourse)}
            tasks={routineStore.tasks}
            onUpdateAttendance={updateCourseAttendance}
            onAddTask={addTask}
            onToggleTask={toggleTaskCompleted}
            onDeleteTask={deleteTask}
            onAttendanceRecorded={() => triggerRoutineUnderlay('attendance_recorded')}
            onTaskCompleted={(taskId) => triggerRoutineUnderlay('task_completed', taskId)}
            onToast={props.onToast}
          />

          <div className="kn-card-subtle p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                休講・教室変更を共有（今日の学生報告）
              </span>
              <span className="font-num text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                {DAYS[activeCourse.day] ?? '月'}曜{formatCoursePeriodLabel(activeCourse)}
              </span>
            </div>
            {(() => {
              const normActive = normalizeCourseCrowdTitle(activeCourse.name);
              const matchedCrowd = courseCrowdSummaries.filter((row: typeof courseCrowdSummaries[number]) => {
                const sameSlot = row.dayOfWeek === activeCourse.day && row.period === activeCourse.period;
                const normRow = normalizeCourseCrowdTitle(row.courseTitle);
                const sameTitle =
                  normRow.length >= 2 &&
                  normActive.length >= 2 &&
                  (normRow.includes(normActive) || normActive.includes(normRow));
                return sameSlot || sameTitle;
              });
              if (matchedCrowd.length === 0) {
                return null;
              }
              return (
                <div className="space-y-1.5">
                  {matchedCrowd.slice(0, 3).map((row: typeof courseCrowdSummaries[number]) => (
                    <div
                      key={`${row.dayOfWeek}-${row.period}-${row.courseTitle}-${row.reportType}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold crayon-blue-badge">
                            {formatCourseReportLabel(row.reportType)}
                          </span>
                          <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                            {row.courseTitle}
                          </span>
                        </div>
                        {row.latestDetail && (
                          <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 break-words">
                            {row.latestDetail}
                          </p>
                        )}
                      </div>
                      <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
                        {row.reportCount}名報告
                      </span>
                    </div>
                  ))}
                </div>
              );
            })()}
            <input
              type="text"
              value={crowdReportDetail}
              onChange={(e) => setCrowdReportDetail(e.target.value)}
              maxLength={80}
              placeholder="補足メモ"
              className="w-full h-[44px] px-3 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)]"
            />
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { type: 'cancelled', label: '休講を報告' },
                  { type: 'makeup', label: '補講を報告' },
                  { type: 'room_change', label: '教室変更' },
                ] as const
              ).map((item) => (
                <button
                  key={item.type}
                  type="button"
                  disabled={crowdReportSubmitting}
                  onClick={() => void handleSubmitCourseCrowdReport(item.type)}
                  className="h-9 px-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] kn-press disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="kn-card-subtle p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] p-0.5">
                {([
                  { id: 'goal' as const, label: '目標成績' },
                  { id: 'actual' as const, label: '確定成績' },
                ]).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setGradeTab(t.id)}
                    className={`px-2.5 py-1 kn-control text-[11px] font-bold transition-colors kn-press ${
                      gradeTab === t.id
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 font-num text-[11px]">
                <span className="text-[var(--kn-text-secondary)]">
                  目標: <strong className="text-[var(--kn-text-primary)]">{activeCourse.grade}</strong>
                </span>
                {activeCourse.actualGrade && (
                  <span className="px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                    確定 {activeCourse.actualGrade}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {scaleSpec.grades.map((g: typeof scaleSpec.grades[number]) => {
                const selectedGrade = gradeTab === 'actual' ? activeCourse.actualGrade : activeCourse.grade;
                const active = selectedGrade === g.label;
                return (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() =>
                      props.onUpdateCourse(
                        activeCourse.id,
                        gradeTab === 'actual'
                          ? {
                              actualGrade: g.label as GradeLabel,
                              passFail: g.pts === null,
                            }
                          : {
                              grade: g.label as GradeLabel,
                              passFail: g.pts === null,
                            }
                      )
                    }
                    className={`min-h-[44px] min-w-[44px] py-2 rounded-[var(--kn-radius-sm)] text-center transition-colors kn-press ${
                      active
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <div className="font-num text-[12px] font-bold">{g.label}</div>
                    <div className={`font-num text-[11px] ${active ? 'opacity-80' : 'text-[var(--kn-text-secondary)]'}`}>
                      {g.pts === null ? '除外' : g.pts.toFixed(1)}
                    </div>
                  </button>
                );
              })}
            </div>

            {gradeTab === 'actual' && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                <span>確定成績を入力するとGPA計算に優先反映されます</span>
                {activeCourse.actualGrade && (
                  <button
                    type="button"
                    onClick={() => props.onUpdateCourse(activeCourse.id, { actualGrade: undefined })}
                    className="text-[var(--kn-text-primary)] font-semibold underline shrink-0"
                  >
                    確定を解除
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
              <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                科目区分 · {scaleSpec.label}
              </span>
              <select
                value={activeCourse.category ?? '専門選択'}
                onChange={(e) =>
                  props.onUpdateCourse(activeCourse.id, { category: e.target.value as CourseCategory })
                }
                className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none"
              >
                {COURSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
              <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                連続コマ数
              </span>
              <div className="flex items-center gap-1">
                {([1, 2, 3] as const).map((spanOpt) => {
                  const currentSpan = getCourseSpanPeriods(activeCourse);
                  const wouldExceed = activeCourse.period + spanOpt - 1 > 14;
                  const hasCollision =
                    !wouldExceed &&
                    spanOpt > currentSpan &&
                    courses.some(
                      (other: typeof courses[number]) =>
                        other.id !== activeCourse.id &&
                        courseSlotsOverlap(other, {
                          day: activeCourse.day,
                          period: activeCourse.period,
                          spanPeriods: spanOpt,
                        })
                    );
                  const disabled = wouldExceed || hasCollision;
                  return (
                    <button
                      key={spanOpt}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        props.onUpdateCourse(activeCourse.id, { spanPeriods: spanOpt });
                      }}
                      className={`px-2.5 py-1 kn-control font-num text-[11px] font-bold transition-colors kn-press disabled:opacity-40 ${
                        currentSpan === spanOpt
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {spanOpt}コマ
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="kn-card-subtle p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">ブロックカラー</span>
                <span className={`font-num px-2 py-0.5 kn-tag inline-flex items-center gap-1 ${activeCourse.colorLocked ? 'crayon-yellow-badge' : 'crayon-neutral-badge'}`}>
                  {activeCourse.colorLocked && <AppIcon name="lock" className="w-2.5 h-2.5" />}
                  <span>{activeCourse.colorLocked ? '固定中' : '自動'}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (activeCourse.colorLocked) {
                    props.onUpdateCourse(activeCourse.id, {
                      colorLocked: false,
                      colorIdx: pickDistinctDayColor(
                        courses.filter((x: typeof courses[number]) => x.id !== activeCourse.id),
                        activeCourse.day,
                        [],
                        {
                          period: activeCourse.period,
                          spanPeriods: activeCourse.spanPeriods,
                          seedKey: activeCourse.name,
                        }
                      ),
                    });
                  } else {
                    props.onUpdateCourse(activeCourse.id, { colorLocked: true });
                  }
                }}
                className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] underline shrink-0"
              >
                {activeCourse.colorLocked ? '自動に戻す' : '色を固定'}
              </button>
            </div>
            <div className="grid grid-cols-8 gap-1.5">
              {palette.map((color: typeof palette[number], index: number) => (
                <button
                  key={index}
                  onClick={() => props.onUpdateCourse(activeCourse.id, { colorIdx: index, colorLocked: true })}
                  aria-label={`カラー ${index + 1}`}
                  className={`h-7 ${color} kn-control border kn-press ${
                    resolveCourseColorIdx(activeCourse) === index
                      ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                      : 'border-[var(--kn-border-subtle)]'
                  }`}
                  aria-pressed={resolveCourseColorIdx(activeCourse) === index}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setPendingConfirm({
                title: `「${activeCourse.name}」を削除しますか？`,
                message: `Plan ${props.activePlan} の時間割からこの講義を削除します。`,
                confirmLabel: '削除する',
                danger: true,
                onConfirm: () => {
                  setPendingConfirm(null);
                  props.onDeleteCourse(activeCourse.id);
                  setDetailCourseId(null);
                },
              })
            }
            className="w-full h-[44px] rounded-[var(--kn-radius-md)] bg-[var(--kn-badge-pink-bg)] text-[var(--kn-status-danger)] text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors kn-press"
          >
            この講義を削除
          </button>
        </>
      )}

      {detailTab === 'ai' && (
        <>
          {/* App-API 8-item Course Evaluation & Past-Exam Prep */}
          <div className="kn-toss-soft-violet-surface rounded-[20px] overflow-hidden">
            <div className="kn-toss-ai-aurora px-3.5 py-2.5 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
                <AppIcon name="sparkles" className="w-3.5 h-3.5 text-white shrink-0" />
                <span className="text-[13px] font-extrabold text-white truncate">過去問傾向・AI試験対策</span>
                <span className="font-num px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white whitespace-nowrap shrink-0">
                  {resolvedExamTips.length || 8}項目
                </span>
                {resolvedExamQualityTier === 'high' && (
                  <span className="px-2 py-0.5 rounded-full bg-white/25 text-[11px] font-bold text-white whitespace-nowrap shrink-0">
                    分析済み
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {resolvedExamQualityTier !== 'high' && resolvedExamTips.length < 8 && (
                  <button
                    type="button"
                    disabled={examTipsRefreshing}
                    onClick={() => void handleRefreshLinkedExamTips(true)}
                    className="px-2.5 py-1 kn-control bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white disabled:opacity-50 whitespace-nowrap shrink-0 kn-press"
                  >
                    {examTipsRefreshing ? '分析中...' : '↻ 再分析'}
                  </button>
                )}
                {props.onOpenLegalReport && (
                  <button
                    type="button"
                    onClick={() => {
                      const tgt = `${linkedCatalog?.courseCode ?? activeCourse.courseCode ?? ''} ${activeCourse.name}`.trim();
                      setDetailCourseId(null);
                      props.onOpenLegalReport?.(tgt);
                    }}
                    className="text-[11px] font-semibold text-white/85 hover:text-white underline whitespace-nowrap shrink-0"
                  >
                    申告
                  </button>
                )}
              </div>
            </div>
            <div className="px-3.5 pb-3.5 pt-2.5 space-y-2">
              {examTipsError && (
                <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-1.5">
                  <p className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-relaxed">
                    {examTipsError.message}
                  </p>
                  {(examTipsError.code === 'DAILY_LIMIT_EXCEEDED' ||
                    examTipsError.code === 'BYOK_INVALID_KEY' ||
                    examTipsError.code === 'BYOK_QUOTA_EXCEEDED') &&
                    props.onNavigateToAiSettings && (
                      <button
                        type="button"
                        onClick={props.onNavigateToAiSettings}
                        className="px-3 py-1 rounded-[var(--kn-radius-xs)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold kn-press"
                      >
                        AI設定を開く →
                      </button>
                    )}
                </div>
              )}
              {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5">
                  <div className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                    今期の受講生メモを反映（{collectiveSignal.signalCount}件）
                  </div>
                  {collectiveSignal.topTopics.length > 0 && (
                    <div className="text-[11px] text-[var(--kn-text-secondary)]">
                      強調トピック: {collectiveSignal.topTopics.join('・')}
                    </div>
                  )}
                  {collectiveSignal.latestCarryInRule && (
                    <div className="text-[11px] text-[var(--kn-text-secondary)]">
                      持込・実施ルール: {collectiveSignal.latestCarryInRule}
                    </div>
                  )}
                </div>
              )}
              {examTipsRefreshing && resolvedExamTips.length < 8 ? (
                <SkeletonLoader variant="examTips" />
              ) : (
                <>
                  {(examTipsShowAll
                    ? resolvedExamTips
                    : resolvedExamTips.slice(0, 4)
                  ).map((tip: string, i: number) => {
                    const parsed = splitAiTipHeading(tip);
                    return (
                      <div
                        key={i}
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
                  {resolvedExamTips.length > 4 && (
                    <button
                      type="button"
                      data-tutorial-target="tutorial-past-exam-more"
                      onClick={() => setExamTipsShowAll((v: boolean) => !v)}
                      className="min-h-[44px] w-full py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] font-num text-[12px] font-bold text-[var(--kn-text-primary)] kn-press"
                    >
                      {examTipsShowAll
                        ? '5〜8項目を折りたたむ ∧'
                        : `もっと見る（残り${resolvedExamTips.length - 4}項目） ∨`}
                    </button>
                  )}
                </>
              )}
              <div className="text-[11px] text-[var(--kn-text-muted)] pt-0.5 truncate">
                {resolvedTipsNotice}
              </div>
            </div>
          </div>

          {/* Always-Open BYOK My AI Tutor + External AI App Handoff */}
          <MyAiTutorPanel
            uni={props.uni}
            userId={props.userId}
            courseCodeOrTitle={linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name}
            courseTitle={linkedCatalog?.title ?? activeCourse.name}
            professor={linkedCatalog?.professor ?? activeCourse.prof}
            evalBreakdown={linkedCatalog?.evalBreakdown ?? activeCourse.examInfo}
            examInfo={linkedCatalog?.examInfo ?? activeCourse.examInfo}
            pastTips={resolvedExamTips}
            reviewComments={
              linkedCatalog
                ? linkedCatalog.userReviews.map((r: typeof linkedCatalog.userReviews[number]) => r.comment)
                : activeCourse.reviews
            }
            byokProvider={props.byokAiProvider}
            byokApiKey={props.byokGeminiKey}
            isMasterUser={isMasterUser}
            tutorialActive={props.tutorialActive}
            onNavigateToAiSettings={() => {
              setDetailCourseId(null);
              props.onNavigateToAiSettings?.();
            }}
          />
        </>
      )}

      {detailTab === 'reviews' && (
        <div className="space-y-3">
          <div className="kn-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">講義評価・教授情報</div>
                <div className="font-num text-[11px] text-[var(--kn-text-secondary)] truncate">
                  {linkedCatalog
                    ? `${linkedCatalog.academicYear ?? '2026年度'}基準 · レビュー${linkedCatalog.userReviews.length}件`
                    : `試験: ${activeCourse.examInfo}`}
                </div>
              </div>
              <button
                type="button"
                data-tutorial-target="tutorial-prof-profile-btn"
                onClick={() => setProfProfileName(activeCourse.prof)}
                className="px-3 py-1 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold whitespace-nowrap shrink-0 kn-press"
              >
                教授プロフィール ›
              </button>
            </div>

            {linkedCatalog && (
              <div className="grid grid-cols-4 gap-1.5 text-center">
                {[
                  { k: '総合', v: linkedCatalog.overallRating },
                  { k: '楽単', v: linkedCatalog.easinessRating },
                  { k: '充実', v: linkedCatalog.fulfillmentRating },
                  { k: '課題少', v: linkedCatalog.workloadRating },
                ].map((s) => (
                  <div key={s.k} className="p-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
                    <div className="text-[11px] text-[var(--kn-text-secondary)]">{s.k}</div>
                    <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">★ {s.v.toFixed(1)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Student Reviews + Dynamic AI Summary */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="font-num text-[12px] font-bold text-[var(--kn-text-primary)]">
                在学生レビュー・過去問メモ · {linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length}件
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {linkedCatalog && linkedCatalog.userReviews.length > (props.isGuest ? 3 : 5) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (props.isGuest) {
                        props.onRequireAuthGate?.(
                          '授業レビューの閲覧には在学生認証が必要です。',
                          '在学生認証が必要です'
                        );
                        return;
                      }
                      setAllReviewsOpen(true);
                    }}
                    className="font-num text-[11px] font-bold text-[var(--kn-text-primary)] underline kn-press"
                  >
                    全{linkedCatalog.userReviews.length}件 ›
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (props.isGuest) {
                      props.onRequireAuthGate?.(
                        '授業レビューの投稿には在学生認証が必要です。',
                        'レビュー投稿は在学生認証が必要です'
                      );
                      return;
                    }
                    if (props.verificationTier === 'provisional_freshman') {
                      props.onOpenAcJpUpgrade?.(
                        '講義レビューの投稿は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                      );
                      return;
                    }
                    setReviewWriteOpen(true);
                  }}
                  className="px-2.5 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold kn-press"
                >
                  レビューを投稿
                </button>
              </div>
            </div>

            {inlineReviewSummary && (
              <div className="kn-card-subtle p-3.5 space-y-1.5">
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

            {linkedCatalog &&
              linkedCatalog.userReviews.slice(0, props.isGuest ? 3 : 5).map((rev: typeof linkedCatalog.userReviews[number]) => {
                const isMine = Boolean(
                  props.onDeleteCourseReview &&
                    (rev.isMine || (props.userId && rev.authorUserId === props.userId))
                );
                return (
                  <div key={rev.id} className="kn-card-subtle p-3.5 space-y-1">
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
                                  props.onDeleteCourseReview?.(linkedCatalog.courseCode, rev.id);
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
                    <p className="text-[12px] text-[var(--kn-text-primary)] leading-[1.58]">{rev.comment}</p>
                  </div>
                );
              })}

            {linkedCatalog && linkedCatalog.userReviews.length > 5 && (
              <button
                type="button"
                onClick={() => setAllReviewsOpen(true)}
                className="min-h-[44px] kn-btn-secondary w-full py-2.5 font-num text-[12px] kn-press"
              >
                すべてのレビューを見る（全{linkedCatalog.userReviews.length}件）＆ AI 5項目要約 ›
              </button>
            )}

            {(!linkedCatalog || linkedCatalog.userReviews.length === 0) && activeCourse.reviews.slice(0, 5).map((r: string, i: number) => (
              <div key={i} className="kn-card-subtle p-3 text-[12px] text-[var(--kn-text-primary)] leading-[1.58]">
                {r}
              </div>
            ))}

            {(!linkedCatalog || linkedCatalog.userReviews.length === 0) && activeCourse.reviews.length === 0 && (
              <div className="kn-card-subtle p-5 text-center space-y-2.5">
                <p className="text-[12px] text-[var(--kn-text-secondary)]">
                  まだレビューが投稿されていません
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (props.isGuest) {
                      props.onRequireAuthGate?.(
                        '授業レビューの投稿には在学生認証が必要です。',
                        'レビュー投稿は在学生認証が必要です'
                      );
                      return;
                    }
                    if (props.verificationTier === 'provisional_freshman') {
                      props.onOpenAcJpUpgrade?.(
                        '講義レビューの投稿は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                      );
                      return;
                    }
                    setReviewWriteOpen(true);
                  }}
                  className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold kn-press"
                >
                  最初のレビューを投稿する
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
      </div>
      </UnderlayRevealLayout>
    </div>
  </div>
  </ModalPortal>
)}

    </>
  );
}
