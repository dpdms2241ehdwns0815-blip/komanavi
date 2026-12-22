'use client';

import React from 'react';
import { TimetableMainView, TimetableRoomMarquee, formatCourseNameForDisplay } from '@/components/timetable/TimetableMainView';
import type { TimetableMainViewProps } from '@/components/timetable/TimetableMainView';
import { TimetableMainGrid } from '@/components/timetable/TimetableMainGrid';
import { TimetableOverlays } from '@/components/timetable/TimetableOverlays';
import { UnderlayRevealLayout } from '@/components/ui/UnderlayRevealLayout';
import { DAYS } from '@/data/constants';
import { evaluateAttendanceState } from '@/lib/courseRoutine';
import type { UnderlaySuggestion } from '@/lib/underlayReveal';

export type MainViewLayoutProps = Omit<TimetableMainViewProps, 'children' | 'grid' | 'trashZone'>;
export type OverlayValues = Parameters<typeof TimetableOverlays>[0]['values'];

export interface TimetableUnderlayBinding {
  suggestion: UnderlaySuggestion | null;
  onAction: (suggestion: UnderlaySuggestion) => void;
  onDismiss: () => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
}

interface TimetableChapterLayoutProps {
  mainViewProps: MainViewLayoutProps;
  overlayValues: OverlayValues;
  underlay?: TimetableUnderlayBinding;
}

export function TimetableChapterLayout({ mainViewProps, overlayValues, underlay }: TimetableChapterLayoutProps) {
  const {
    courses,
    displayPeriods,
    liveTimetableStatus,
    uni,
    tasks,
    liveNowDate,
    getAttendanceRecord,
    resolveCourseColorIdx,
    courseTone,
    firstTutorialCourseId,
    ttPressCourseId,
    ttDropBounceId,
    handleEmptySlotClick,
    handleGridCourseClick,
    handleCoursePointerDown,
    ttDragState,
    ttTrashRef,
  } = mainViewProps;

  const timetableView = (
    <TimetableMainView
      {...mainViewProps}
      grid={
        <TimetableMainGrid
          timetable={courses}
          displayPeriods={displayPeriods}
          liveTimetableStatus={liveTimetableStatus}
          university={uni}
          tasks={tasks}
          now={liveNowDate}
          getAttendanceRecord={getAttendanceRecord}
          resolveCourseColorIdx={resolveCourseColorIdx}
          courseTone={courseTone}
          formatCourseNameForDisplay={formatCourseNameForDisplay}
          renderRoom={(room) => <TimetableRoomMarquee room={room} />}
          firstTutorialCourseId={firstTutorialCourseId}
          selectedCourseId={ttPressCourseId}
          ttDropBounceId={ttDropBounceId}
          ttDragState={ttDragState}
          onEmptySlotClick={handleEmptySlotClick}
          onCourseClick={handleGridCourseClick}
          onCoursePointerDown={handleCoursePointerDown}
        />
      }
      trashZone={ttDragState && (
        <div className="absolute inset-x-0 bottom-3 px-4 flex justify-center">
          <div
            ref={ttTrashRef}
            data-tt-trash-zone="true"
            className={`w-full max-w-[360px] py-3.5 px-4 rounded-2xl border-2 flex items-center justify-center gap-2 transition-[transform,opacity] duration-150 tt-trash-slide-up ${
              ttDragState.overTrash ? 'scale-[1.04] shadow-xl' : 'shadow-xl'
            }`}
            style={{
              backgroundColor: ttDragState.overTrash ? '#D22030' : '#191F28',
              borderColor: ttDragState.overTrash ? '#A51926' : '#333D4B',
              color: '#FFFFFF',
            }}
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
            <span className="text-[12px] font-bold tracking-wide">
              {ttDragState.overTrash ? '指を離して時間割から削除' : '下にドラッグして時間割から削除'}
            </span>
          </div>
        </div>
      )}
    >
      {null}
    </TimetableMainView>
  );

  const upcomingTasks = tasks.filter((t) => !t.completed).slice(0, 6);
  const allIncompleteCount = tasks.filter((t) => !t.completed).length;
  const tabletRoutinePanel = (
    <aside
      aria-label="出欠・課題サマリー"
      className="kn-tablet-panel-stagger hidden lg:flex lg:flex-col lg:w-[356px] lg:shrink-0 lg:h-full lg:border-l lg:border-[var(--kn-border-subtle)] bg-[var(--kn-bg)] overflow-y-auto no-scrollbar px-4 py-4 gap-4"
    >
      {/* Quick Overview Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div style={{ animationDelay: '0ms' }} className="kn-tablet-kpi-pop kn-tablet-card-hover rounded-[18px] bg-[#FFFFFF] border border-[#E8ECF2] px-3 py-3.5 text-center shadow-[0_2px_10px_rgba(17,24,39,0.03)]">
          <div className="inline-flex items-center gap-1 font-num text-[20px] font-extrabold text-[var(--kn-text-primary)] leading-none tabular-nums">
            {mainViewProps.totalCredits}
          </div>
          <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] mt-1.5 flex items-center justify-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#3182F6]" aria-hidden="true" />
            <span>単位数</span>
          </div>
        </div>
        <div style={{ animationDelay: '60ms' }} className="kn-tablet-kpi-pop kn-tablet-card-hover rounded-[18px] bg-[#FFFFFF] border border-[#E8ECF2] px-3 py-3.5 text-center shadow-[0_2px_10px_rgba(17,24,39,0.03)]">
          <div className="font-num text-[20px] font-extrabold text-[var(--kn-text-primary)] leading-none tabular-nums">
            {courses.length}
          </div>
          <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] mt-1.5 flex items-center justify-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
            <span>履修科目</span>
          </div>
        </div>
        <div style={{ animationDelay: '120ms' }} className="kn-tablet-kpi-pop kn-tablet-card-hover rounded-[18px] bg-[#FFFFFF] border border-[#E8ECF2] px-3 py-3.5 text-center shadow-[0_2px_10px_rgba(17,24,39,0.03)]">
          <div className={`font-num text-[20px] font-extrabold leading-none tabular-nums ${allIncompleteCount > 0 ? 'text-[var(--kn-brand)]' : 'text-[var(--kn-text-primary)]'}`}>
            {allIncompleteCount}
          </div>
          <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] mt-1.5 flex items-center justify-center gap-1">
            <span className={`w-1.5 h-1.5 rounded-full ${allIncompleteCount > 0 ? 'bg-[#F59E0B]' : 'bg-[#CBD5E1]'}`} aria-hidden="true" />
            <span>未完了</span>
          </div>
        </div>
      </div>

      {/* Upcoming Tasks Card */}
      <section className="rounded-[22px] bg-[#FFFFFF] border border-[#E8ECF2] p-4 space-y-3 shadow-[0_2px_12px_rgba(17,24,39,0.03)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)]">未完了の課題・予定</h2>
          <button
            type="button"
            onClick={mainViewProps.onOpenTasks}
            className="text-[12px] font-semibold text-[var(--kn-brand)] hover:opacity-80 kn-press"
          >
            すべて見る
          </button>
        </div>
        {upcomingTasks.length === 0 ? (
          <div className="rounded-[16px] bg-[#F7FAFF] border border-[#E8F1FF] py-6 px-4 text-center flex flex-col items-center gap-2">
            <span className="w-9 h-9 rounded-full bg-[#E8F3FF] text-[var(--kn-brand)] flex items-center justify-center kn-tablet-kpi-pop">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <div>
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">未完了の課題はありません</div>
              <div className="text-[11px] font-medium text-[var(--kn-text-secondary)] mt-0.5">すべて順調に完了しています</div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {upcomingTasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={mainViewProps.onOpenTasks}
                className="kn-tablet-row-hover w-full text-left px-3.5 py-2.5 rounded-[14px] border border-transparent bg-[var(--kn-bg)] hover:border-[#D6E6FF] kn-press"
              >
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">{task.title}</div>
                <div className="flex items-center gap-1.5 mt-1 min-w-0">
                  {task.dueAt && (
                    <span className="font-num px-1.5 py-0.5 rounded-[6px] bg-[#EBF4FF] text-[var(--kn-brand)] text-[11px] font-bold shrink-0">
                      {task.dueAt.slice(5, 10).replace('-', '/')}
                    </span>
                  )}
                  {task.courseName && (
                    <span className="text-[11px] font-medium text-[var(--kn-text-secondary)] truncate">
                      {task.courseName}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Attendance Status Card */}
      <section className="rounded-[22px] bg-[#FFFFFF] border border-[#E8ECF2] p-4 space-y-3 shadow-[0_2px_12px_rgba(17,24,39,0.03)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)]">履修科目の出欠状況</h2>
          <span className="font-num text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#F2F4F6] text-[var(--kn-text-secondary)]">
            {courses.length}科目
          </span>
        </div>
        {courses.length === 0 ? (
          <div className="rounded-[14px] bg-[var(--kn-bg)] py-6 px-4 text-center text-[12px] font-medium text-[var(--kn-text-secondary)]">
            登録済みの講義はありません
          </div>
        ) : (
          <div className="space-y-1.5 kn-tablet-panel-stagger">
            {courses.map((course) => {
              const record = getAttendanceRecord(course);
              const attEval = evaluateAttendanceState(record);
              const statusClass =
                attEval.status === 'danger'
                  ? 'bg-[#FFF0F1] text-[#D22030]'
                  : attEval.status === 'warning'
                    ? 'bg-[#FFF6E6] text-[#B45309]'
                    : 'bg-[#ECFDF5] text-[#059669]';
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => handleGridCourseClick(course)}
                  className="kn-tablet-row-hover w-full text-left px-3 py-2.5 rounded-[14px] border border-transparent bg-[#F8FAFC] hover:border-[#D6E6FF] kn-press"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                      {formatCourseNameForDisplay(course.name)}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 font-num ${statusClass}`}>
                      欠席 {record.absent}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-[var(--kn-text-secondary)] truncate mt-0.5">
                    {DAYS[course.day] ?? ''}曜{course.period}限{course.room ? ` · ${course.room}` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );

  return (
    <div className="flex h-full w-full min-h-0 min-w-0 overflow-hidden">
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      {underlay ? (
        <UnderlayRevealLayout
          suggestion={underlay.suggestion}
          onAction={underlay.onAction}
          onDismiss={underlay.onDismiss}
          onInteractionStart={underlay.onInteractionStart}
          onInteractionEnd={underlay.onInteractionEnd}
          foregroundClassName="bg-[var(--kn-surface)]"
        >
          {timetableView}
        </UnderlayRevealLayout>
      ) : (
        timetableView
      )}
      </div>
      {tabletRoutinePanel}
      <TimetableOverlays values={overlayValues} />
    </div>
  );
}
