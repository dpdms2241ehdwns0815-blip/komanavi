'use client';

import dynamic from 'next/dynamic';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { AppIcon } from '@/components/AppIcon';
import { DAYS, getEffectiveCourseGrade, getGradePoints, getTimetableColorSpec } from '@/data/constants';
import { formatCalendarSyncBadgeLabel } from '@/lib/calendarSync';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CourseDetailOverlay, type CourseDetailOverlayProps } from '@/components/timetable/CourseDetailOverlay';
import { TimetablePeriodDetailOverlay } from '@/components/timetable/TimetablePeriodDetailOverlay';
import { TimetableExportOverlay, type TimetableExportOverlayProps } from '@/components/timetable/TimetableExportOverlay';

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

type OverlayValues = Record<string, any> & CourseDetailOverlayProps['values'] & TimetableExportOverlayProps['values'];

export function TimetableOverlays<T extends OverlayValues>({ values }: { values: T }) {
  const {
    activeCourse,
    activeCourseByKey,
    activePlanTasks,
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
    handleRefreshLinkedExamTips,
    handleSubmitCourseCrowdReport,
    handleSyncTimetableToCalendar,
    importOpen,
    inlineReviewSummary,
    isCalendarSyncing,
    isMasterUser,
    isNativeApp,
    lastCalendarSync,
    linkedCatalog,
    notifyCourseAdded,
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
    setPendingConfirm,
    setProStatus,
    setProfProfileName,
    setReviewWriteOpen,
    setShareOpen,
    setTaskOverviewOpen,
    setToolsMenuOpen,
    setViralShareInput,
    studentCapSpec,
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
<TimetableExportOverlay values={values} />

<CourseDetailOverlay values={values} />

<TimetablePeriodDetailOverlay values={values} />

{/* Unified Tools Action Sheet Modal (Unclutters Top Header) */}
{toolsMenuOpen && (
  <ModalPortal>
    <div ref={toolsSheet.overlayRef} className={getExpandableSheetOverlayClass(toolsSheet.isFullscreen, 'z-40')}>
      <div onClick={toolsSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
      <div
        ref={toolsSheet.sheetRef}
        {...toolsSheet.bodyHandlers}
        className={`${getExpandableSheetFrameClass(toolsSheet.isFullscreen, toolsSheet.hasSheetInteracted, 'h-auto max-h-[86dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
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
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div
          ref={toolsSheet.scrollRef}
          className={`${
            toolsSheet.isFullscreen ? 'flex-1 min-h-0 overflow-y-auto' : 'overflow-y-auto'
          } no-scrollbar px-4 pt-3.5 safe-sheet-pb space-y-2`}
        >
          <button
            type="button"
            data-tutorial-target="tutorial-tools-import-btn"
            onClick={() => {
              setToolsMenuOpen(false);
              setImportOpen(true);
            }}
            className="min-h-[44px] kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors kn-press"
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
            className="min-h-[44px] kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors kn-press"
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
            className="min-h-[44px] kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors kn-press"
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
            className="min-h-[44px] kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors kn-press disabled:opacity-60"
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
          <div className="border-t border-[var(--kn-border-subtle)] pt-2">
            <button
              type="button"
              disabled={clearingAll || courses.length === 0}
              onClick={() => { setToolsMenuOpen(false); requestClearAllCourses(); }}
              aria-label={`Plan ${props.activePlan} の講義をすべて削除`}
              className="w-full min-h-[44px] px-3 text-[var(--kn-status-danger)] text-[14px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40 kn-press"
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
      notifyCourseAdded?.('manual_or_syllabus');
    }}
    onImportComplete={() => notifyCourseAdded?.('ocr_import')}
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
    <div className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-[60] flex items-center justify-center p-5">
      <div
        onClick={() => setApiKeyRequiredOpen(false)}
        className="absolute inset-0 kn-overlay-scrim anim-fade"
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
            className="min-w-[44px] h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[13px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors kn-press"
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
            className="min-w-[44px] h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors kn-press"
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
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-5">
      <div
        onClick={() => setCapOverflowPopupOpen(false)}
        className="absolute inset-0 kn-overlay-scrim anim-fade"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cap-overflow-popup-title"
        className="relative w-full max-w-[344px] bg-[var(--kn-surface-elevated)] rounded-[26px] border-0 outline-none focus:outline-none p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-4 text-center"
      >
        <div className="kn-toss-warn-orb w-12 h-12 rounded-2xl mx-auto flex items-center justify-center text-white">
          <AppIcon name="alert" className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h3 id="cap-overflow-popup-title" className="text-[16px] font-extrabold tracking-[-0.02em] text-[var(--kn-text-primary)]">
            履修CAP上限を超過しています
          </h3>
          <p className="text-[13px] leading-[1.6] text-[var(--kn-text-secondary)]">
            Plan {props.activePlan} が履修CAP上限（{studentCapSpec.basisLabel}{' '}
            <span className="font-num font-bold text-[var(--kn-text-primary)]">{effectiveCapLimit}単位</span>）を
            <span className="font-num font-bold text-[var(--kn-status-danger)]">{capOverflowCredits}単位</span>超過しています。
          </p>
        </div>
        <div className="kn-toss-soft-coral-surface rounded-2xl px-4 py-3 flex items-center justify-between text-left font-num">
          <div>
            <div className="text-[11px] font-semibold text-[var(--kn-badge-pink-ink)]">現在の登録単位</div>
            <div className="text-[18px] font-extrabold text-[var(--kn-status-danger)] tabular-nums mt-0.5">
              {totalCredits}
              <span className="text-[12px] font-semibold text-[var(--kn-badge-pink-ink)] ml-0.5">/ {effectiveCapLimit}単位</span>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full crayon-pink-badge text-[12px] font-extrabold tabular-nums">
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
            className="kn-toss-btn-gradient w-full h-[44px] rounded-[14px] text-[14px] font-bold kn-press"
          >
            単位・CAPを確認する
          </button>
          <button
            type="button"
            onClick={() => setCapOverflowPopupOpen(false)}
            className="w-full h-[44px] rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[13px] font-bold transition-colors kn-press"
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
    <div className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-[60] flex items-center justify-center p-5">
      <div
        onClick={() => setCalendarSyncPopupResult(null)}
        className="absolute inset-0 kn-overlay-scrim anim-fade"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-sync-complete-title"
        className="relative w-full max-w-[340px] bg-[var(--kn-surface-elevated)] rounded-[var(--kn-radius-sheet)] border-0 outline-none focus:outline-none p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3 text-center"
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
            className="w-full h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors kn-press"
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
