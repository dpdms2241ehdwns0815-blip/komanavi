'use client';

import type { ComponentProps, Dispatch, SetStateAction } from 'react';
import { DAYS, pickDistinctDayColor } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { AppIcon } from '@/components/AppIcon';
import { CourseSearchDetailSections } from '@/components/course/CourseSearchDetailSections';
import { CourseSearchResultsView } from '@/components/course/CourseSearchResultsView';
import { CourseSearchFilterSection } from '@/components/course/CourseSearchFilterSection';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { buildGoogleCalendarCourseUrl } from '@/lib/native';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import type { useExpandableSheet } from '@/lib/useSwipeToClose';
import type { PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

type StateSetter<Value> = Dispatch<SetStateAction<Value>>;
type FilterSectionProps = ComponentProps<typeof CourseSearchFilterSection>;
type ResultsViewProps = ComponentProps<typeof CourseSearchResultsView>;
type DetailSectionsProps = ComponentProps<typeof CourseSearchDetailSections>;
type DetailProps = Omit<DetailSectionsProps, 'activeCourse' | 'uni' | 'setProfProfileName'>;

interface ManualCourseFormState {
  open: boolean; setOpen: StateSetter<boolean>;
  title: string; setTitle: StateSetter<string>;
  day: number; setDay: StateSetter<number>;
  period: number; setPeriod: StateSetter<number>;
  spanPeriods: number; setSpanPeriods: StateSetter<number>;
  professor: string; setProfessor: StateSetter<string>;
  room: string; setRoom: StateSetter<string>;
  credits: number; setCredits: StateSetter<number>;
}

interface CourseSearchSheetPanelProps {
  swipe: ReturnType<typeof useExpandableSheet>;
  activeCourse: CourseCatalogItem | null;
  uni: UniversityName;
  onToast?: (message: string) => void;
  hasTimetableSlot: boolean | null;
  officialSyllabusUrl?: string;
  setProfProfileName: StateSetter<string | null>;
  setSelectedCode: StateSetter<string | null>;
  setCrawlNotice: StateSetter<string | null>;
  filterProps: FilterSectionProps;
  resultsProps: ResultsViewProps;
  detailProps: DetailProps;
  manualCourse: ManualCourseFormState;
  ownUniCatalog: CourseCatalogItem[];
  usingCatalogFallback: boolean | undefined;
  onOpenTimetableImport?: () => void;
  onAddToTimetable: (course: Omit<TimetableCourse, 'id'>) => void;
  onClose: () => void;
  activePlan: PlanCode;
  detailSpanPeriods: number;
  setDetailSpanPeriods: StateSetter<number>;
}

export function CourseSearchSheetPanel({
  swipe, activeCourse, uni, onToast, hasTimetableSlot, officialSyllabusUrl,
  setProfProfileName, setSelectedCode, setCrawlNotice, filterProps, resultsProps, detailProps,
  manualCourse, ownUniCatalog, usingCatalogFallback, onOpenTimetableImport, onAddToTimetable,
  onClose, activePlan, detailSpanPeriods, setDetailSpanPeriods,
}: CourseSearchSheetPanelProps) {
  const { open: manualOpen, setOpen: setManualOpen, title: manualTitle, setTitle: setManualTitle,
    day: manualDay, setDay: setManualDay, period: manualPeriod, setPeriod: setManualPeriod,
    spanPeriods: manualSpanPeriods, setSpanPeriods: setManualSpanPeriods,
    professor: manualProf, setProfessor: setManualProf, room: manualRoom, setRoom: setManualRoom,
    credits: manualCredits, setCredits: setManualCredits } = manualCourse;
  const { filtered, query, onQueryChange: setQuery } = resultsProps;
  const { studentFaculty, facultyScope, onFacultyScopeChange: setFacultyScope, v10Filter,
    onV10FilterChange: setV10Filter, tagFilter, onTagFilterChange: setTagFilter, sortBy,
    onSortByChange: setSortBy, availableV10Chips, availableExtraTagChips, v10Loading } = filterProps;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-50')}>
        <div onClick={swipe.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[80dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            swipe.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className={`px-4 pt-2 ${activeCourse ? 'pb-3 border-b border-[var(--kn-border-subtle)]' : 'pb-2'} shrink-0 cursor-grab active:cursor-grabbing select-none`}
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (activeCourse) {
                      setSelectedCode(null);
                      setCrawlNotice(null);
                    } else {
                      swipe.animateClose();
                    }
                  }}
                  aria-label={activeCourse ? '検索結果一覧へ戻る' : '検索を閉じる'}
                  className="w-[44px] h-[44px] -ml-1.5 rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h3 className="kn-title truncate">
                    {activeCourse ? activeCourse.title : '講義・先生を探す'}
                  </h3>
                {activeCourse ? (
                  <div className="text-[12px] text-[var(--kn-text-secondary)] flex items-center gap-2 flex-wrap mt-1">
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.professor)}
                      className="min-h-[44px] min-w-[44px] font-semibold text-[var(--kn-text-primary)] underline underline-offset-2 hover:opacity-75 inline-flex items-center gap-0.5 smooth-tap"
                    >
                      <span>{activeCourse.professor}</span>
                      <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(activeCourse.courseCode);
                        } catch {
                          onToast?.(`科目コード: ${activeCourse.courseCode}`);
                        }
                      }}
                      className="min-h-[44px] min-w-[44px] font-num px-2 py-0.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 smooth-tap"
                    >
                      <span>{activeCourse.courseCode}</span>
                      <AppIcon name="copy" className="w-3 h-3 text-[var(--kn-text-secondary)]" />
                    </button>
                    {hasTimetableSlot && <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const url = buildGoogleCalendarCourseUrl(activeCourse.universityName || uni, {
                          day: activeCourse.day,
                          period: activeCourse.period,
                          name: activeCourse.title,
                          room: activeCourse.room,
                          prof: activeCourse.professor,
                          examInfo: activeCourse.examInfo,
                        });
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                      className="min-h-[44px] min-w-[44px] px-2 py-0.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 transition-colors smooth-tap"
                    >
                      <AppIcon name="calendar" className="w-3 h-3" />
                      <span>カレンダー追加</span>
                    </button>}
                    {officialSyllabusUrl && (
                      <a href={officialSyllabusUrl} target="_blank" rel="noopener noreferrer" className="min-h-[44px] min-w-[44px] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-0.5 hover:underline">
                        <span>公式シラバス</span>
                        <AppIcon name="externalLink" className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="kn-meta truncate mt-0.5">
                    科目・先生・コードで検索 · <span className="font-num">{filtered.length.toLocaleString()}</span>件
                  </p>
                )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!activeCourse && (
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className={`min-h-[44px] min-w-[44px] px-3 py-1.5 kn-control text-[12px] font-bold inline-flex items-center gap-1 transition-colors smooth-tap ${
                      manualOpen
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="edit" className="w-3 h-3" />
                    <span>{manualOpen ? '手入力を閉じる' : '+ 手入力'}</span>
                  </button>
                )}
                {activeCourse && (
                  <button
                    onClick={() => {
                      setSelectedCode(null);
                      setCrawlNotice(null);
                    }}
                    className="min-h-[44px] min-w-[44px] px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-0.5 transition-colors smooth-tap"
                  >
                    <AppIcon name="chevronLeft" className="w-3.5 h-3.5" />
                    <span>一覧</span>
                  </button>
                )}
                <button
                  onClick={swipe.animateClose}
                  aria-label="閉じる"
                  className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {!activeCourse && (
            <div className="px-4 pt-1 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 space-y-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="講義名・教授名・コード"
                className="kn-input w-full h-[44px] px-3.5 text-[13px]"
              />
              <CourseSearchFilterSection
                studentFaculty={studentFaculty}
                facultyScope={facultyScope}
                onFacultyScopeChange={setFacultyScope}
                v10Filter={v10Filter}
                onV10FilterChange={setV10Filter}
                tagFilter={tagFilter}
                onTagFilterChange={setTagFilter}
                sortBy={sortBy}
                onSortByChange={setSortBy}
                availableV10Chips={availableV10Chips}
                availableExtraTagChips={availableExtraTagChips}
                v10Loading={v10Loading}
              />
            </div>
          )}

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pt-3 safe-sheet-pb space-y-3 bg-[var(--kn-bg)]">
            {!activeCourse && (ownUniCatalog.length === 0 || usingCatalogFallback || manualOpen) && (
              <div className="kn-section-card p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                      <AppIcon name="camera" className="w-4 h-4" />
                      <span>時間割OCR / 授業手動登録</span>
                    </div>
                    <p className="text-[11px] text-[var(--kn-text-secondary)] leading-relaxed mt-1">
                      {ownUniCatalog.length === 0
                        ? 'シラバスが見つかりません。画像読取や手入力で追加できます'
                        : usingCatalogFallback
                          ? 'オフラインのため検索できません。手入力で追加できます'
                          : '曜日・時限を指定して授業を登録できます'}
                    </p>
                    {officialSyllabusUrl && (
                      <a href={officialSyllabusUrl} target="_blank" rel="noopener noreferrer" className="min-h-[44px] min-w-[44px] text-[11px] font-semibold text-[var(--kn-text-primary)] underline mt-1 inline-block">
                        公式シラバス ↗
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onOpenTimetableImport && (
                    <button
                      type="button"
                      onClick={onOpenTimetableImport}
                      className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="camera" className="w-3.5 h-3.5" />
                      <span>スクショから登録</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold transition-colors inline-flex items-center gap-1.5 smooth-tap"
                  >
                    <AppIcon name="edit" className="w-3.5 h-3.5" />
                    <span>{manualOpen ? '手入力を閉じる' : '手入力で追加'}</span>
                  </button>
                </div>
                {manualOpen && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const title = manualTitle.trim();
                      if (!title) return;
                      onAddToTimetable({
                        day: manualDay,
                        period: manualPeriod,
                        ...(manualSpanPeriods > 1 ? { spanPeriods: manualSpanPeriods } : {}),
                        name: title,
                        room: manualRoom.trim() || '未定',
                        prof: manualProf.trim() || '担当教員未設定',
                        credits: manualCredits || 2,
                        colorIdx: pickDistinctDayColor([], manualDay, [], {
                          period: manualPeriod,
                          spanPeriods: manualSpanPeriods,
                          seedKey: title,
                        }),
                        grade: 'A',
                        category: '専門選択',
                        courseCode: `MAN-${Date.now().toString(36).toUpperCase()}`,
                        absences: 0,
                        examInfo: '手動登録',
                        reviews: [],
                      });
                      setManualTitle('');
                      setManualProf('');
                      setManualRoom('');
                      setManualSpanPeriods(1);
                      setManualOpen(false);
                      onClose();
                    }}
                    className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2"
                  >
                    <input
                      type="text"
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      placeholder="授業名"
                      className="min-h-[44px] w-full bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-3 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={manualDay}
                        onChange={(e) => setManualDay(Number(e.target.value))}
                        className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none"
                      >
                        {DAYS.slice(0, 6).map((d, idx) => (
                          <option key={d} value={idx}>
                            {d}曜
                          </option>
                        ))}
                      </select>
                      <select
                        value={manualPeriod}
                        onChange={(e) => setManualPeriod(Number(e.target.value))}
                        className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none"
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                          <option key={p} value={p}>
                            {p}限
                          </option>
                        ))}
                      </select>
                      <select
                        value={manualSpanPeriods}
                        onChange={(e) => setManualSpanPeriods(Number(e.target.value))}
                        aria-label="連続コマ数"
                        className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none"
                      >
                        <option value={1}>1コマ</option>
                        <option value={2}>2コマ連続</option>
                        <option value={3}>3コマ連続</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={manualProf}
                        onChange={(e) => setManualProf(e.target.value)}
                        placeholder="担当教員"
                        className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={manualRoom}
                        onChange={(e) => setManualRoom(e.target.value)}
                        placeholder="教室"
                        className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                      />
                      <input
                        type="number"
                        min={0.5}
                        max={8}
                        step={0.5}
                        value={manualCredits}
                        onChange={(e) => setManualCredits(Number(e.target.value) || 2)}
                        className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none"
                        placeholder="単位"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!manualTitle.trim()}
                      className="w-full h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] disabled:opacity-45 text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                    >
                      + Plan {activePlan} に手動追加
                    </button>
                  </form>
                )}
              </div>
            )}
            {!activeCourse ? (
              <>
                {/* Empty state offers 全学部の講義から探す as a one-tap faculty-scope fallback. */}
                <CourseSearchResultsView {...resultsProps} />
              </>
            ) : (
              <CourseSearchDetailSections {...detailProps} activeCourse={activeCourse} uni={uni} setProfProfileName={setProfProfileName} />
            )}
          </div>

          {activeCourse && (
            <div className="px-4 pt-3 safe-sheet-pb border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)] shrink-0 space-y-2">
              {hasTimetableSlot && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                    連続コマ選択
                  </span>
                  <div className="flex items-center gap-1">
                    {([1, 2, 3] as const).map((spanOpt) => (
                      <button
                        key={spanOpt}
                        type="button"
                        onClick={() => setDetailSpanPeriods(spanOpt)}
                        className={`min-h-[44px] min-w-[44px] px-2.5 py-1 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold transition-colors smooth-tap ${
                          detailSpanPeriods === spanOpt
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {spanOpt === 1
                          ? `${activeCourse.period}限のみ`
                          : `${activeCourse.period}〜${activeCourse.period + spanOpt - 1}限`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button
                data-tutorial-target="tutorial-course-add-btn"
                onClick={() => {
                  if (!hasTimetableSlot) {
                    setManualTitle(activeCourse.title);
                    setManualProf(activeCourse.professor);
                    setManualRoom(cleanRoomLabel(activeCourse.room));
                    setManualCredits(activeCourse.credits || 2);
                    setManualOpen(true);
                    setSelectedCode(null);
                    return;
                  }
                  onAddToTimetable({
                    day: activeCourse.day,
                    period: activeCourse.period,
                    ...(detailSpanPeriods > 1 ? { spanPeriods: detailSpanPeriods } : {}),
                    name: activeCourse.title,
                    room: cleanRoomLabel(activeCourse.room) || '未定',
                    prof: activeCourse.professor,
                    credits: activeCourse.credits,
                    colorIdx: pickDistinctDayColor([], activeCourse.day, [], {
                      period: activeCourse.period,
                      spanPeriods: detailSpanPeriods,
                      seedKey: activeCourse.title,
                    }),
                    grade: 'A+',
                    category: activeCourse.category,
                    courseCode: activeCourse.courseCode,
                    absences: 0,
                    examInfo: activeCourse.examInfo,
                    reviews: activeCourse.userReviews.map((r) => r.comment),
                  });
                  onClose();
                }}
                className="w-full h-[44px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap"
              >
                {hasTimetableSlot
                  ? detailSpanPeriods > 1
                    ? `Plan ${activePlan} · ${DAYS[activeCourse.day]}${activeCourse.period}〜${activeCourse.period + detailSpanPeriods - 1}限 に追加`
                    : `Plan ${activePlan} · ${DAYS[activeCourse.day]}${activeCourse.period}限 に追加`
                  : '曜日・時限を指定して追加'}
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
