'use client';

import dynamic from 'next/dynamic';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { AppIcon } from '@/components/AppIcon';
import Image from 'next/image';
import { VIRAL_CARD_IMAGE_SIZE } from '@/lib/viralCardRenderer';
import { formatCoursePeriodLabel } from '@/lib/timetableSpan';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { DAYS, getEffectiveCourseGrade, getGradePoints, getTimetableColorSpec, normalizeTimetableColorIdx } from '@/data/constants';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { formatFacultyBadgeLabel } from '@/lib/catalog/courseSearchEngine';
import { hapticLight } from '@/lib/haptics';
import { inferCourseMaxAbsences } from '@/lib/textNormalize';
import { formatCalendarSyncBadgeLabel } from '@/lib/calendarSync';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CourseDetailOverlay, type CourseDetailOverlayProps } from '@/components/timetable/CourseDetailOverlay';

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

type OverlayValues = Record<string, any> & CourseDetailOverlayProps['values'];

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

<CourseDetailOverlay values={values} />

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
