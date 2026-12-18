'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { AppIcon } from '@/components/AppIcon';
import Image from 'next/image';
import { VIRAL_CARD_IMAGE_SIZE } from '@/lib/viralCardRenderer';
import { courseSlotsOverlap, formatCoursePeriodLabel, getCourseSpanPeriods } from '@/lib/timetableSpan';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { buildGoogleCalendarCourseUrl } from '@/lib/native';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { CourseRoutinePanel } from '@/components/timetable/CourseRoutinePanel';
import { COURSE_CATEGORIES, DAYS, getEffectiveCourseGrade, getGradePoints, getTimetableColorSpec, normalizeTimetableColorIdx, pickDistinctDayColor } from '@/data/constants';
import { formatCourseReportLabel, normalizeCourseCrowdTitle } from '@/lib/courseCancelReportService';
import type { CourseCategory, GradeLabel } from '@/types/komanavi';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { splitAiTipHeading } from '@/lib/aiClient';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { formatFacultyBadgeLabel } from '@/lib/catalog/courseSearchEngine';
import { hapticLight } from '@/lib/haptics';
import { inferCourseMaxAbsences } from '@/lib/textNormalize';
import { formatCalendarSyncBadgeLabel } from '@/lib/calendarSync';
import { ConfirmDialog } from '@/components/ConfirmDialog';

const CourseArchiveSheet = dynamic(
  () => import('@/components/CourseArchiveSheet').then((m) => m.CourseArchiveSheet),
  { ssr: false }
);

const AllCourseReviewsModal = dynamic(
  () => import('@/components/CourseReviewsSheet').then((m) => m.AllCourseReviewsModal),
  { ssr: false }
);

const GpaSimulatorModal = dynamic(
  () => import('@/components/GpaSimulatorModal').then((m) => m.GpaSimulatorModal),
  { ssr: false }
);

const MyAiTutorPanel = dynamic(
  () => import('@/components/MyAiTutorPanel').then((m) => m.MyAiTutorPanel),
  { ssr: false }
);

const ProfessorProfileModal = dynamic(
  () => import('@/components/ProfessorProfileModal').then((m) => m.ProfessorProfileModal),
  { ssr: false }
);

const TaskOverviewSheet = dynamic(
  () => import('@/components/timetable/TaskOverviewSheet').then((m) => m.TaskOverviewSheet),
  { ssr: false }
);

const ReviewWriteModal = dynamic(
  () => import('@/components/ReviewWriteModal').then((m) => m.ReviewWriteModal),
  { ssr: false }
);

const TimetableImportModal = dynamic(
  () => import('@/components/TimetableImportModal').then((m) => m.TimetableImportModal),
  { ssr: false }
);

const ViralShareModal = dynamic(
  () => import('@/components/ViralShareModal').then((m) => m.ViralShareModal),
  { ssr: false }
);

type OverlayValues = Record<string, any>;

export function TimetableOverlays<T extends OverlayValues>({ values }: { values: T }) {
  const {
    activeCourse,
    activeCourseByKey,
    activePlanTasks,
    addMode,
    addSlot,
    addSlotCandidates,
    addSlotFacultyScope,
    addSlotQuery,
    addSlotSheet,
    addTask,
    allReviewsOpen,
    apiKeyRequiredOpen,
    archiveOpen,
    calendarSyncPopupResult,
    capOverflowCredits,
    capOverflowPopupOpen,
    classHours,
    clearingAll,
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
    detailTabSwipe,
    effectiveCapLimit,
    examTipsError,
    examTipsRefreshing,
    examTipsShowAll,
    getActiveByokKey,
    getAttendanceRecord,
    gpa,
    gpaModalOpen,
    gradeTab,
    handleDownloadShareImage,
    handlePickSyllabus,
    handleRefreshLinkedExamTips,
    handleShareTimetableSheet,
    handleSubmitCourseCrowdReport,
    handleSyncTimetableToCalendar,
    importOpen,
    inlineReviewSummary,
    isCalendarSyncing,
    isMasterUser,
    isNativeApp,
    lastCalendarSync,
    linkedCatalog,
    newColorIdx,
    newColorLocked,
    newCredits,
    newName,
    newProf,
    newRoom,
    newSpanPeriods,
    palette,
    pendingConfirm,
    proStatus,
    profProfileName,
    props,
    requestClearAllCourses,
    resolveCourseColorIdx,
    resolvedExamQualityTier,
    resolvedExamTips,
    resolvedTipsNotice,
    reviewWriteOpen,
    routineStore,
    scaleSpec,
    selectDetailTab,
    setAddMode,
    setAddSlot,
    setAddSlotFacultyScope,
    setAddSlotQuery,
    setAllReviewsOpen,
    setApiKeyRequiredOpen,
    setArchiveOpen,
    setCalendarSyncPopupResult,
    setCapOverflowPopupOpen,
    setCrowdReportDetail,
    setDetailCourseId,
    setExamTipsShowAll,
    setGpaModalOpen,
    setGradeTab,
    setImportOpen,
    setNewColorIdx,
    setNewColorLocked,
    setNewCredits,
    setNewName,
    setNewProf,
    setNewRoom,
    setNewSpanPeriods,
    setPendingConfirm,
    setProStatus,
    setProfProfileName,
    setReviewWriteOpen,
    setShareCanvasEl,
    setShareOpen,
    setSummaryLang,
    setTaskOverviewOpen,
    setToolsMenuOpen,
    setViralShareInput,
    shareOpen,
    sharePreviewUrl,
    shareSheet,
    studentCapSpec,
    studentFaculty,
    summaryLang,
    taskOverviewOpen,
    toggleTaskCompleted,
    toolsMenuOpen,
    toolsSheet,
    totalCredits,
    updateCourseAttendance,
    viralShareInput
  } = values;
  return (
    <>
{/* Share Timetable Image Modal */}
{shareOpen && (
  <ModalPortal>
    <div ref={shareSheet.overlayRef} className={getExpandableSheetOverlayClass(shareSheet.isFullscreen, 'z-40')}>
      <div onClick={shareSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
      <div
        ref={shareSheet.sheetRef}
        {...shareSheet.bodyHandlers}
        className={`${getExpandableSheetFrameClass(shareSheet.isFullscreen, shareSheet.hasSheetInteracted, 'h-[80dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
          shareSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
        }`}
      >
        <div
          ref={shareSheet.headerDragZoneRef}
          {...shareSheet.headerHandlers}
          className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <SheetGrabberBar grabberProps={shareSheet.grabberProps} isFullscreen={shareSheet.isFullscreen} />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="kn-title truncate">時間割シェア画像</h3>
            </div>
            <button
              type="button"
              aria-label="閉じる"
              onClick={shareSheet.animateClose}
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div
          ref={shareSheet.scrollRef}
          className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb flex flex-col gap-3.5"
        >
          <canvas ref={setShareCanvasEl} className="hidden" />
          <div className={`${shareSheet.isFullscreen ? 'flex-1 min-h-0 flex items-center justify-center' : ''}`}>
            {sharePreviewUrl ? (
              <Image
                src={sharePreviewUrl}
                alt="時間割シェア画像"
                {...VIRAL_CARD_IMAGE_SIZE}
                className={`w-full h-auto object-contain mx-auto rounded-[var(--kn-radius-md)] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] select-none ${
                  shareSheet.isFullscreen ? 'max-h-[70dvh]' : 'max-h-[56dvh]'
                }`}
              />
            ) : (
              <div className="w-full h-64 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[12px] text-[var(--kn-text-secondary)]">
                画像を生成中...
              </div>
            )}
          </div>
          <div className="mt-auto shrink-0 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!sharePreviewUrl}
                onClick={handleDownloadShareImage}
                className="h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
              >
                PNGとして保存
              </button>
              <button
                type="button"
                disabled={!sharePreviewUrl}
                onClick={handleShareTimetableSheet}
                className="h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
              >
                アプリへ共有
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </ModalPortal>
)}

{/* Course Detail Modal with Unified 3-Part Flex Layout & Balanced AI Tutor */}
{activeCourse && (
  <ModalPortal>
    <div ref={courseSheet.overlayRef} className={getExpandableSheetOverlayClass(courseSheet.isFullscreen, 'z-40')}>
    <div onClick={courseSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
    <div
      ref={courseSheet.sheetRef}
      {...courseSheet.bodyHandlers}
      className={`${getExpandableSheetFrameClass(courseSheet.isFullscreen, courseSheet.hasSheetInteracted, 'h-[80dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
        courseSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
      }`}
    >
      {/* Fixed Top Header (shrink-0) */}
      <div
        ref={courseSheet.headerDragZoneRef}
        {...courseSheet.headerHandlers}
        className="shrink-0 px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)] cursor-grab active:cursor-grabbing select-none"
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
            <h3 className="kn-h2 mt-1.5 leading-[1.35]">{activeCourse.name}</h3>
            <div className="text-[12px] text-[var(--kn-text-secondary)] mt-1 flex items-center gap-1.5 flex-wrap">
              <span>{cleanRoomLabel(activeCourse.room) || '教室未定'} ·</span>
              <button
                type="button"
                onClick={() => setProfProfileName(activeCourse.prof)}
                className="font-semibold text-[var(--kn-text-primary)] hover:opacity-75 smooth-tap"
              >
                {activeCourse.prof} ›
              </button>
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
                      className={`px-2 py-0.5 kn-control text-[11px] font-semibold whitespace-nowrap transition-colors smooth-tap ${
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
                className="px-2.5 py-0.5 kn-control text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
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
                  className="px-2.5 py-0.5 kn-control text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
                >
                  <AppIcon name="book" className="w-3 h-3" />
                  <span>公式シラバス ↗</span>
                </a>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 transition-colors smooth-tap"
            >
              まとめ
            </button>
            <button
              onClick={courseSheet.animateClose}
              aria-label="閉じる"
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="mt-3">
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
      <div data-community-panel="" className="space-y-3.5 will-change-transform">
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
            onToast={props.onToast}
          />

          <div className="kn-card-subtle p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                休講・教室変更を共有（今日の学生報告）
              </span>
              <span className="text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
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
                return (
                  <p className="text-[11px] text-[var(--kn-text-muted)] leading-relaxed">
                    まだ報告はありません
                  </p>
                );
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
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EFF6FF] text-[#2563EB]">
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
              placeholder="補足メモ（任意：変更後の教室名や掲示場所など）"
              className="w-full h-9 px-3 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)]"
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
                  className="h-9 px-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] active:scale-[0.98] disabled:opacity-50"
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
                    className={`px-2.5 py-1 kn-control text-[11px] font-bold transition-colors ${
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
                    className={`py-2 rounded-[var(--kn-radius-sm)] text-center transition-colors smooth-tap ${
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
                className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none"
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
                      className={`px-2.5 py-1 kn-control font-num text-[11px] font-bold transition-colors smooth-tap disabled:opacity-40 ${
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
                  className={`h-7 ${color} kn-control border smooth-tap ${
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
            className="w-full h-10 rounded-[var(--kn-radius-md)] bg-[#FFEEEE] hover:bg-[#FFEEEE] text-[#D22030] text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors smooth-tap"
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
                <span className="text-[12.5px] font-extrabold text-white truncate">過去問傾向・AI試験対策</span>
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
                    className="px-2.5 py-1 kn-control bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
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
                        className="px-3 py-1 rounded-[var(--kn-radius-xs)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
                      >
                        AI設定を開く →
                      </button>
                    )}
                </div>
              )}
              {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5">
                  <div className="text-[11px] font-bold text-[var(--kn-text-primary)]">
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
                      className="w-full py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-[12px] font-bold text-[var(--kn-text-primary)] smooth-tap"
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
                className="px-3 py-1 kn-control bg-[#191F28] text-white text-[11px] font-bold whitespace-nowrap shrink-0 smooth-tap"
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
              <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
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
                    className="text-[11px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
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
                  className="px-2.5 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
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
                className="kn-btn-secondary w-full py-2.5 text-[12px] smooth-tap"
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
                  className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold smooth-tap"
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
    </div>
  </div>
  </ModalPortal>
)}

{/* Empty Slot Add Course Modal (Syllabus Quick-Pick with JP/KR/EN AI Summary OR Manual) */}
{addSlot && (
  <ModalPortal>
    <div ref={addSlotSheet.overlayRef} className={getExpandableSheetOverlayClass(addSlotSheet.isFullscreen, 'z-40')}>
    <div onClick={addSlotSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
    <div
      ref={addSlotSheet.sheetRef}
      {...addSlotSheet.bodyHandlers}
      className={`${getExpandableSheetFrameClass(addSlotSheet.isFullscreen, addSlotSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
        addSlotSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
      }`}
    >
      <div
        ref={addSlotSheet.headerDragZoneRef}
        {...addSlotSheet.headerHandlers}
        className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
      >
        <SheetGrabberBar grabberProps={addSlotSheet.grabberProps} isFullscreen={addSlotSheet.isFullscreen} />
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="kn-title truncate">講義を追加 · Plan {props.activePlan}</h3>
            <p className="font-num kn-meta mt-0.5">
              {DAYS[addSlot.day]}曜 {formatCoursePeriodLabel({ period: addSlot.period, spanPeriods: addMode === 'manual' ? newSpanPeriods : 1 })}
            </p>
          </div>
          <button
            type="button"
            aria-label="閉じる"
            onClick={addSlotSheet.animateClose}
            className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div
        ref={addSlotSheet.scrollRef}
        className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 safe-sheet-pb flex flex-col"
      >
      <div className="flex items-center justify-between gap-2 mb-3">
        <SegmentedTabs
          className="flex-1"
          value={addMode}
          onChange={setAddMode}
          options={[
            { value: 'syllabus', label: 'シラバス検索' },
            { value: 'manual', label: '手入力' },
          ]}
        />

        {addMode === 'syllabus' && (
          <div className="grid grid-cols-2 gap-0.5 bg-[var(--kn-surface-subtle)] p-1 rounded-[var(--kn-radius-sm)] shrink-0">
            {(['jp', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setSummaryLang(lang)}
                className={`px-2.5 py-1 kn-control font-num text-[11px] font-bold uppercase transition-colors ${
                  summaryLang === lang
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        )}
      </div>

      {addMode === 'syllabus' ? (
        <div className="space-y-2.5">
          <div className="relative">
            <AppIcon name="search" className="w-4 h-4 text-[var(--kn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={addSlotQuery}
              onChange={(e) => setAddSlotQuery(e.target.value)}
              placeholder="講義名・教授名・コードで検索..."
              className="kn-input w-full h-10 pl-10 pr-9 text-[13px]"
            />
            {addSlotQuery.trim() && (
              <button
                type="button"
                onClick={() => setAddSlotQuery('')}
                aria-label="クリア"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center"
              >
                <AppIcon name="close" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {studentFaculty ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAddSlotFacultyScope('my_faculty')}
                className={`px-3 py-1 kn-control text-[11px] font-bold transition-colors smooth-tap ${
                  addSlotFacultyScope === 'my_faculty'
                    ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {studentFaculty}・共通
              </button>
              <button
                type="button"
                onClick={() => setAddSlotFacultyScope('all')}
                className={`px-3 py-1 kn-control text-[11px] font-semibold transition-colors smooth-tap ${
                  addSlotFacultyScope === 'all'
                    ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                全学部
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="px-3 py-1 kn-control text-[11px] font-bold bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                全学部
              </span>
            </div>
          )}

          {addSlotCandidates.length === 0 ? (
            <EmptyStateCard
              emoji="🔍"
              title="一致する講義がありません"
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {addSlotFacultyScope === 'my_faculty' && studentFaculty && (
                    <button
                      type="button"
                      onClick={() => setAddSlotFacultyScope('all')}
                      className="kn-btn-primary px-4 py-2 text-[12px] font-bold smooth-tap"
                    >
                      全学部の講義から探す ›
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                      setAddMode('manual');
                    }}
                    className={`${addSlotFacultyScope === 'my_faculty' && studentFaculty ? 'px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold' : 'kn-btn-primary px-4 py-2 text-[12px] font-bold'} smooth-tap`}
                  >
                    {addSlotQuery.trim()
                      ? `「${addSlotQuery.trim()}」を手入力で追加 ›`
                      : 'このコマを手入力で追加 ›'}
                  </button>
                </div>
              }
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] text-[var(--kn-text-secondary)]">
                  未登録の科目もその場で追加できます
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                    setAddMode('manual');
                  }}
                  className="text-[12px] font-bold text-[var(--kn-text-primary)] underline shrink-0 smooth-tap"
                >
                  手入力で1秒登録 ›
                </button>
              </div>
            {addSlotCandidates.map((item: typeof addSlotCandidates[number]) => {
              const isExactSlot = item.day === addSlot.day && item.period === addSlot.period;
              const facultyBadge = formatFacultyBadgeLabel(item.facultyName, studentFaculty);
              const roomOnly = cleanRoomLabel(item.room);
              const evalText = item.evalBreakdown && item.evalBreakdown !== '公開シラバス準拠' ? item.evalBreakdown : '';
              const cleanMeta = [roomOnly, item.professor, evalText].filter(Boolean).join(' · ');
              return (
                <div
                  key={item.courseCode}
                  onClick={() => {
                    setAddSlot(null);
                    props.onOpenCourseSearch(item.title, item.courseCode);
                  }}
                  className="kn-card p-4 hover:bg-[var(--kn-bg)] cursor-pointer transition-colors space-y-2"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`${isExactSlot ? 'crayon-yellow-badge' : 'crayon-neutral-badge'} font-num px-2 py-0.5 kn-tag`}>
                          {facultyBadge ? `${facultyBadge} · ` : ''}{item.campus ? `${item.campus.replace(/キャンパス$/, '')} · ` : ''}{isExactSlot ? `${DAYS[item.day] ?? '月'}${item.period}` : `${DAYS[item.day] ?? '月'}${item.period}候補`}
                        </span>
                        {item.overallRating > 0 ? (
                          <>
                            <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                              ★ {item.overallRating.toFixed(1)}
                            </span>
                            <span className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                              楽単 {item.easinessRating.toFixed(1)}
                            </span>
                          </>
                        ) : (
                          <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                            未評価 · レビュー 0件
                          </span>
                        )}
                      </div>
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] mt-1.5 leading-snug">{item.title}</div>
                      {cleanMeta && (
                        <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                          {cleanMeta}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePickSyllabus(item);
                      }}
                      className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors smooth-tap"
                    >
                      追加
                    </button>
                  </div>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55] line-clamp-2">{item.summary[summaryLang]}</p>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {item.tags.slice(0, 3).map((tg: string) => (
                        tg.startsWith('#') ? (
                          <span key={tg} className="text-[11px] font-medium text-brand truncate max-w-[180px]">
                            {tg}
                          </span>
                        ) : (
                          <span key={tg} className="px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                            {tg}
                          </span>
                        )
                      ))}
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">詳細 ›</span>
                  </div>
                </div>
              );
            })}
            </>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            void hapticLight();
            const { maxAbsences } = inferCourseMaxAbsences({
              examInfo: '期末試験・レポート',
              reviews: [],
            });
            props.onAddCourse({
              day: addSlot.day,
              period: addSlot.period,
              ...(newSpanPeriods > 1 ? { spanPeriods: newSpanPeriods } : {}),
              name: newName.trim(),
              room: newRoom.trim() || '未定',
              prof: newProf.trim() || '担当教員',
              credits: newCredits,
              colorIdx: newColorIdx,
              ...(newColorLocked ? { colorLocked: true } : {}),
              grade: 'A+',
              absences: 0,
              maxAbsences,
              examInfo: '期末試験・レポート',
              reviews: [],
            });
            setNewName('');
            setNewRoom('');
            setNewProf('');
            setNewSpanPeriods(1);
            setNewColorLocked(false);
            setAddSlot(null);
          }}
          className={`flex flex-col ${addSlotSheet.isFullscreen ? 'flex-1 gap-4 pt-1' : 'gap-3'}`}
        >
          <input
            type="text"
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="講義名"
            className={`kn-input w-full px-3.5 font-bold ${
              addSlotSheet.isFullscreen ? 'py-3.5 text-[15px]' : 'py-3 text-[14px]'
            }`}
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="教室"
              className={`kn-input px-3 font-semibold ${
                addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
              }`}
            />
            <input
              type="text"
              value={newProf}
              onChange={(e) => setNewProf(e.target.value)}
              placeholder="担当教員"
              className={`kn-input px-3 font-semibold ${
                addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
              }`}
            />
            <select
              value={newCredits}
              onChange={(e) => setNewCredits(Number(e.target.value))}
              className={`kn-input px-2.5 font-num font-semibold ${
                addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
              }`}
            >
              <option value={2}>2単位</option>
              <option value={1}>1単位</option>
              <option value={4}>4単位</option>
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">コマ数（連続）</span>
              <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                {DAYS[addSlot.day]}曜 {formatCoursePeriodLabel({ period: addSlot.period, spanPeriods: newSpanPeriods })}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((spanOpt) => {
                const disabled = addSlot.period + spanOpt - 1 > 14;
                const rangeLabel =
                  spanOpt === 1
                    ? `${addSlot.period}限のみ`
                    : `${addSlot.period}〜${addSlot.period + spanOpt - 1}限`;
                return (
                  <button
                    key={spanOpt}
                    type="button"
                    disabled={disabled}
                    onClick={() => setNewSpanPeriods(spanOpt)}
                    className={`py-2 px-2 rounded-[var(--kn-radius-sm)] font-num text-[12px] font-bold border transition-colors smooth-tap disabled:opacity-40 ${
                      newSpanPeriods === spanOpt
                        ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] border-[var(--kn-brand)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] border-[var(--kn-border-subtle)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {spanOpt}コマ（{rangeLabel}）
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-2">ブロックカラー</div>
            <div className="grid grid-cols-4 gap-2">
              {palette.map((color: typeof palette[number], index: number) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    setNewColorIdx(index);
                    setNewColorLocked(true);
                  }}
                  className={`${addSlotSheet.isFullscreen ? 'h-9' : 'h-7'} ${color} kn-control border transition ${
                    normalizeTimetableColorIdx(newColorIdx) === index
                      ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                      : 'border-[var(--kn-border-subtle)]'
                  }`}
                  aria-label={`カラー ${index + 1}`}
                  aria-pressed={normalizeTimetableColorIdx(newColorIdx) === index}
                />
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={!newName.trim()}
            className="mt-auto shrink-0 w-full h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] disabled:opacity-45 text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap"
          >
            時間割に登録
          </button>
        </form>
      )}
      </div>
    </div>
  </div>
  </ModalPortal>
)}

{/* Unified Tools Action Sheet Modal (Unclutters Top Header) */}
{toolsMenuOpen && (
  <ModalPortal>
    <div ref={toolsSheet.overlayRef} className={getExpandableSheetOverlayClass(toolsSheet.isFullscreen, 'z-40')}>
      <div onClick={toolsSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
      <div
        ref={toolsSheet.sheetRef}
        {...toolsSheet.bodyHandlers}
        className={`${getExpandableSheetFrameClass(toolsSheet.isFullscreen, toolsSheet.hasSheetInteracted, 'h-[74dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
          toolsSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
        }`}
      >
        <div
          ref={toolsSheet.headerDragZoneRef}
          {...toolsSheet.headerHandlers}
          className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <SheetGrabberBar grabberProps={toolsSheet.grabberProps} isFullscreen={toolsSheet.isFullscreen} />
          <div className="flex items-center justify-between gap-2">
            <h3 className="kn-title">時間割管理</h3>
            <button
              type="button"
              aria-label="閉じる"
              onClick={toolsSheet.animateClose}
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div ref={toolsSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-2">
          <button
            type="button"
            data-tutorial-target="tutorial-tools-import-btn"
            onClick={() => {
              setToolsMenuOpen(false);
              setImportOpen(true);
            }}
            className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
          >
            <div className="min-w-0 pr-2">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                <AppIcon name="camera" className="w-4 h-4 shrink-0" />
                <span>時間割AI自動取込 (写真・PDF)</span>
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                スクショ・PDF・文字列からシラバス連携で一括登録
              </div>
            </div>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsMenuOpen(false);
              setShareOpen(true);
            }}
            className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
          >
            <div className="min-w-0 pr-2">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                <AppIcon name="image" className="w-4 h-4 shrink-0" />
                <span>時間割シェア画像保存 (PNG)</span>
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                選択中のプランをPNG画像で書き出し
              </div>
            </div>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              setToolsMenuOpen(false);
              const topGradeCourses = [...courses]
                .sort((a, b) => {
                  const pa = getGradePoints(getEffectiveCourseGrade(a), props.graduationSettings.gpaScale, a.passFail) ?? -1;
                  const pb = getGradePoints(getEffectiveCourseGrade(b), props.graduationSettings.gpaScale, b.passFail) ?? -1;
                  if (pb !== pa) return pb - pa;
                  return (Number(b.credits) || 0) - (Number(a.credits) || 0);
                })
                .slice(0, 3);
              setViralShareInput({
                loopId: 'gpa_milestone_card',
                universityName: props.uni,
                title: `GPA ${gpa} · 成績サマリー`,
                subtitle: `${props.uni} Plan ${props.activePlan} (${scaleSpec.label})`,
                metrics: [
                  { label: '見込/実績GPA', value: gpa },
                  { label: '登録単位', value: `${totalCredits}/${effectiveCapLimit}` },
                  { label: '履修科目数', value: `${courses.length}科目` },
                ],
                highlightColors: topGradeCourses.map((c) => getTimetableColorSpec(resolveCourseColorIdx(c))),
                highlights: topGradeCourses.map(
                  (c) => `${c.name}｜${getEffectiveCourseGrade(c)}｜${DAYS[c.day]}${c.period}・${c.credits}単位`
                ),
                planLabel: `PLAN ${props.activePlan}`,
                shareParams: { gpa, credits: String(totalCredits), plan: props.activePlan },
              });
            }}
            className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
          >
            <div className="min-w-0 pr-2">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                <AppIcon name="gradCap" className="w-4 h-4 shrink-0" />
                <span>成績・GPAカードを保存 (.PNG)</span>
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                GPAと上位3科目をPNGで保存
              </div>
            </div>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
          <button
            type="button"
            disabled={isCalendarSyncing}
            onClick={() => {
              void handleSyncTimetableToCalendar();
            }}
            className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap disabled:opacity-60"
          >
            <div className="min-w-0 pr-2">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                <AppIcon name="calendar" className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {isNativeApp ? 'カレンダーに自動連携' : 'カレンダーに出力 (.ics)'}
                </span>
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                {isNativeApp
                  ? formatCalendarSyncBadgeLabel(lastCalendarSync)
                    ? `${formatCalendarSyncBadgeLabel(lastCalendarSync)} · Apple / Google カレンダー自動更新`
                    : 'Apple / Google カレンダーへ時間割を自動登録・更新'
                  : 'Apple / Google カレンダー取込ファイルを保存'}
              </div>
            </div>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
          <div className="border-t border-[#F2F4F6] pt-2">
            <button
              type="button"
              disabled={clearingAll || courses.length === 0}
              onClick={() => { setToolsMenuOpen(false); requestClearAllCourses(); }}
              aria-label={`Plan ${props.activePlan} の講義をすべて削除`}
              className="w-full min-h-[44px] px-3 text-[#F04452] text-[14px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40 kn-press"
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              </svg>
              <span>全削除</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </ModalPortal>
)}

{importOpen && (
  <TimetableImportModal
    uni={props.uni}
    faculty={props.faculty}
    year={props.year}
    userEmail={props.userEmail}
    activePlan={props.activePlan}
    byokAiProvider={props.byokAiProvider}
    byokApiKey={props.byokGeminiKey}
    tutorialActive={props.tutorialActive}
    courseCatalog={props.courseCatalog}
    existingCourseCount={courses.length}
    onOpenCourseSearch={(q) => props.onOpenCourseSearch(q ?? '', null)}
    onQuickAddCourse={(course) => {
      props.onAddCourse(course);
      setImportOpen(false);
    }}
    onClose={() => setImportOpen(false)}
    onApplyCourses={async (imported, matchedCatalogItems) => {
      const saved = await props.onImportCourses(imported, matchedCatalogItems);
      if (saved) setImportOpen(false);
      return saved;
    }}
  />
)}

<ViralShareModal
  input={viralShareInput}
  onClose={() => setViralShareInput(null)}
  onToast={props.onToast}
/>

{gpaModalOpen && (
  <GpaSimulatorModal
    activePlan={props.activePlan}
    courses={courses}
    settings={props.graduationSettings}
    semesterArchives={props.semesterArchives}
    capBasisLabel={studentCapSpec.basisLabel}
    capBasisNote={studentCapSpec.note}
    recommendedCap={studentCapSpec.capLimit}
    onSaveSemesterArchive={props.onSaveSemesterArchive}
    onDeleteSemesterArchive={props.onDeleteSemesterArchive}
    onUpdateSettings={props.onUpdateGraduationSettings}
    onClose={() => setGpaModalOpen(false)}
  />
)}

{profProfileName && (
  <ProfessorProfileModal
    uni={props.uni}
    professorName={profProfileName}
    catalog={props.courseCatalog}
    onSelectCourse={(courseCode, courseTitle) => {
      setDetailCourseId(null);
      props.onOpenCourseSearch(courseTitle, courseCode);
    }}
    onClose={() => setProfProfileName(null)}
  />
)}

{archiveOpen && (
  <CourseArchiveSheet
    uni={props.uni}
    catalog={props.courseCatalog}
    onSelectCourse={(courseCode, courseTitle) => {
      setArchiveOpen(false);
      const matched = courses.find(
        (c: typeof courses[number]) => (c.courseCode && c.courseCode === courseCode) || c.name === courseTitle
      );
      if (matched) {
        setDetailCourseId(matched.id);
      } else {
        setDetailCourseId(null);
        props.onOpenCourseSearch(courseTitle, courseCode);
      }
    }}
    onClose={() => setArchiveOpen(false)}
  />
)}

{reviewWriteOpen && activeCourse && (
  <ReviewWriteModal
    courseTitle={activeCourse.name}
    courseCode={activeCourse.courseCode ?? linkedCatalog?.courseCode ?? activeCourse.name}
    courseId={linkedCatalog?.id}
    userId={props.userId}
    authorLabel={props.authorLabel ?? '在学生'}
    currentStatus={proStatus}
    byokProvider={props.byokAiProvider}
    byokApiKey={getActiveByokKey()}
    onSuccess={({ review, nextStatus, persistedRemotely }) => {
      setProStatus(nextStatus);
      const code = activeCourse.courseCode ?? linkedCatalog?.courseCode;
      if (code && props.onAddCourseReview) {
        props.onAddCourseReview(code, review, { persistedRemotely });
      } else {
        props.onAddReview(activeCourse.id, review.comment);
      }
    }}
    onClose={() => setReviewWriteOpen(false)}
  />
)}

{activeCourse && linkedCatalog && (
  <AllCourseReviewsModal
    open={allReviewsOpen}
    courseTitle={activeCourse.name}
    professor={activeCourse.prof}
    reviews={linkedCatalog.userReviews}
    currentUserId={props.userId}
    byokProvider={props.byokAiProvider}
    byokApiKey={getActiveByokKey()}
    onDeleteReview={
      props.onDeleteCourseReview
        ? (reviewId) => props.onDeleteCourseReview?.(linkedCatalog.courseCode, reviewId)
        : undefined
    }
    onClose={() => setAllReviewsOpen(false)}
  />
)}

{pendingConfirm && (
  <ConfirmDialog
    open
    title={pendingConfirm.title}
    message={pendingConfirm.message}
    confirmLabel={pendingConfirm.confirmLabel}
    danger={pendingConfirm.danger}
    onCancel={() => setPendingConfirm(null)}
    onConfirm={pendingConfirm.onConfirm}
  />
)}

<TaskOverviewSheet
  open={taskOverviewOpen}
  onClose={() => setTaskOverviewOpen(false)}
  activePlan={props.activePlan}
  tasks={activePlanTasks}
  courseByKey={activeCourseByKey}
  onToggleTask={toggleTaskCompleted}
  onDeleteTask={deleteTask}
  onJumpToCourse={(courseId) => setDetailCourseId(courseId)}
/>

{apiKeyRequiredOpen && (
  <ModalPortal>
    <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
      <div
        onClick={() => setApiKeyRequiredOpen(false)}
        className="absolute inset-0 bg-[#191F28]/40 anim-fade"
      />
      <div className="relative w-full max-w-[340px] bg-[var(--kn-surface-elevated)] rounded-[var(--kn-radius-sheet)] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3 text-center">
        <div className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
          <AppIcon name="key" className="w-5 h-5" />
        </div>
        <h3 className="kn-title">個人AI APIキーが未登録です</h3>
        <p className="kn-meta leading-[1.6]">
          マイAIチューターは自分のAPIキーを登録すると使えます。
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => setApiKeyRequiredOpen(false)}
            className="h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[13px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
          >
            閉じる
          </button>
          <button
            type="button"
            onClick={() => {
              setApiKeyRequiredOpen(false);
              setDetailCourseId(null);
              props.onNavigateToAiSettings?.();
            }}
            className="h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
          >
            API設定へ ›
          </button>
        </div>
      </div>
    </div>
  </ModalPortal>
)}

{capOverflowPopupOpen && capOverflowCredits > 0 && (
  <ModalPortal>
    <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
      <div
        onClick={() => setCapOverflowPopupOpen(false)}
        className="absolute inset-0 bg-[#191F28]/40 anim-fade"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cap-overflow-popup-title"
        className="relative w-full max-w-[344px] bg-[var(--kn-surface-elevated)] rounded-[26px] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-4 text-center"
      >
        <div className="kn-toss-warn-orb w-12 h-12 rounded-2xl mx-auto flex items-center justify-center text-white">
          <AppIcon name="alert" className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h3 id="cap-overflow-popup-title" className="text-[16px] font-extrabold tracking-[-0.02em] text-[var(--kn-text-primary)]">
            履修CAP上限を超過しています
          </h3>
          <p className="text-[12.5px] leading-[1.6] text-[var(--kn-text-secondary)]">
            Plan {props.activePlan} が履修CAP上限（{studentCapSpec.basisLabel}{' '}
            <span className="font-num font-bold text-[var(--kn-text-primary)]">{effectiveCapLimit}単位</span>）を
            <span className="font-num font-bold text-[#E11D48]">{capOverflowCredits}単位</span>超過しています。
          </p>
        </div>
        <div className="kn-toss-soft-coral-surface rounded-2xl px-4 py-3 flex items-center justify-between text-left font-num">
          <div>
            <div className="text-[11px] font-semibold text-[#9F1239]">現在の登録単位</div>
            <div className="text-[18px] font-extrabold text-[#BE123C] tabular-nums mt-0.5">
              {totalCredits}
              <span className="text-[12px] font-semibold text-[#9F1239] ml-0.5">/ {effectiveCapLimit}単位</span>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#FFE4E6] text-[#BE123C] text-[12px] font-extrabold tabular-nums">
            +{capOverflowCredits}単位
          </span>
        </div>
        <div className="space-y-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setCapOverflowPopupOpen(false);
              setGpaModalOpen(true);
            }}
            className="kn-toss-btn-gradient w-full h-11 rounded-[14px] text-[13.5px] font-bold smooth-tap"
          >
            単位・CAPを確認する
          </button>
          <button
            type="button"
            onClick={() => setCapOverflowPopupOpen(false)}
            className="w-full h-10 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[13px] font-bold transition-colors smooth-tap"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  </ModalPortal>
)}

{calendarSyncPopupResult && (
  <ModalPortal>
    <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
      <div
        onClick={() => setCalendarSyncPopupResult(null)}
        className="absolute inset-0 bg-[#191F28]/40 anim-fade"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-sync-complete-title"
        className="relative w-full max-w-[340px] bg-[var(--kn-surface-elevated)] rounded-[var(--kn-radius-sheet)] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3 text-center"
      >
        <div className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
          <AppIcon name="calendar" className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h3 id="calendar-sync-complete-title" className="kn-title">
            カレンダーに連携しました
          </h3>
          <p className="kn-meta leading-[1.6]">
            {calendarSyncPopupResult.fallbackIcs
              ? `${calendarSyncPopupResult.syncedCount}件の授業を含む時間割ファイル（.ics）を保存しました。ファイルを開くとApple・Googleカレンダーに取り込めます。`
              : `${calendarSyncPopupResult.syncedCount}件の授業を「${calendarSyncPopupResult.calendarName}」に自動連携しました。`}
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] font-num">
          <span>Plan {props.activePlan}</span>
          <span>·</span>
          <span>{calendarSyncPopupResult.syncedCount}件の授業</span>
        </div>
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setCalendarSyncPopupResult(null)}
            className="w-full h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  </ModalPortal>
)}
    </>
  );
}
