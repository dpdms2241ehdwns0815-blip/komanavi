'use client';

import React from 'react';
import { TimetableMainView, TimetableRoomMarquee, formatCourseNameForDisplay } from '@/components/timetable/TimetableMainView';
import type { TimetableMainViewProps } from '@/components/timetable/TimetableMainView';
import { TimetableMainGrid } from '@/components/timetable/TimetableMainGrid';
import { TimetableOverlays } from '@/components/timetable/TimetableOverlays';
import { UnderlayRevealLayout } from '@/components/ui/UnderlayRevealLayout';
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

  return (
    <>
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
      <TimetableOverlays values={overlayValues} />
    </>
  );
}
