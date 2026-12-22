'use client';

import React from 'react';
import { DAYS } from '@/data/constants';
import { findCourseCoveringSlot, formatCoursePeriodLabel } from '@/lib/timetableSpan';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import {
  buildCourseRoutineKey,
  countUpcomingTasksWithin7Days,
  evaluateAttendanceState,
  type CourseAttendanceRecord,
  type CourseTaskItem,
} from '@/lib/courseRoutine';
import type { TimetableCourse, UniversityName } from '@/types/komanavi';

interface TimetableMainGridProps {
  timetable: TimetableCourse[];
  displayPeriods: ReadonlyArray<{ num: number; time: string }>;
  liveTimetableStatus: { jst: { dayIndex: number }; activePeriodNum: number | null };
  university: UniversityName;
  tasks: CourseTaskItem[];
  now: Date;
  getAttendanceRecord: (course: TimetableCourse) => CourseAttendanceRecord;
  resolveCourseColorIdx: (course: TimetableCourse) => number;
  courseTone: (index: number) => string;
  formatCourseNameForDisplay: (name: string) => string;
  renderRoom: (room: string) => React.ReactNode;
  firstTutorialCourseId: string | null;
  selectedCourseId: string | null;
  ttDropBounceId: string | null;
  ttDragState: {
    course: TimetableCourse;
    hoverDay: number | null;
    hoverPeriod: number | null;
    overTrash: boolean;
  } | null;
  onEmptySlotClick: (day: number, period: number, isEmptyTutorialSlot: boolean) => void;
  onCourseClick: (course: TimetableCourse) => void;
  onCoursePointerDown: (event: React.PointerEvent<HTMLButtonElement>, course: TimetableCourse) => void;
}

export function TimetableMainGrid({
  timetable,
  displayPeriods,
  liveTimetableStatus,
  university,
  tasks,
  now,
  getAttendanceRecord,
  resolveCourseColorIdx,
  courseTone,
  formatCourseNameForDisplay,
  renderRoom,
  firstTutorialCourseId,
  selectedCourseId,
  ttDropBounceId,
  ttDragState,
  onEmptySlotClick,
  onCourseClick,
  onCoursePointerDown,
}: TimetableMainGridProps) {
  return (
        <div className="w-full grow shrink-0 flex flex-col">
          <div className="grid grid-cols-[34px_repeat(5,minmax(0,1fr))] md:grid-cols-[50px_repeat(5,minmax(0,1fr))] border-b border-[#F2F4F6] bg-[#FFFFFF] shrink-0">
            <div className="w-full py-1 md:py-2 text-center font-num text-[11px] md:text-[12px] font-semibold text-[var(--kn-text-secondary)]">限</div>
            {DAYS.map((d, idx) => {
              const isTodayJst = idx === liveTimetableStatus.jst.dayIndex;
              return (
                <div
                  key={d}
                  className="py-1 md:py-2 text-center text-[13px] md:text-[14px] font-bold border-l border-[#F2F4F6] flex items-center justify-center"
                >
                  <span
                    aria-current={isTodayJst ? 'date' : undefined}
                    title={isTodayJst ? '今日' : undefined}
                    className={`inline-grid h-5 min-w-5 px-1 place-items-center rounded-full ${
                      isTodayJst ? 'bg-[#ECFDF5] text-[#059669]' : 'text-[var(--kn-text-secondary)]'
                    }`}
                  >{d}</span>
                </div>
              );
            })}
          </div>

          <div
            className="grow shrink-0 grid grid-cols-[34px_repeat(5,minmax(0,1fr))] md:grid-cols-[50px_repeat(5,minmax(0,1fr))]"
            style={{ gridTemplateRows: `repeat(${displayPeriods.length}, minmax(50px, 1fr))` }}
          >
            {displayPeriods.map((per, rowIdx) => {
              const isCurrentPeriod = per.num === liveTimetableStatus.activePeriodNum;
              return (
              <React.Fragment key={per.num}>
                <div
                  style={{ gridColumn: 1, gridRow: rowIdx + 1 }}
                  className={`w-full py-1 flex flex-col items-center justify-center overflow-hidden ${
                    isCurrentPeriod ? 'bg-[#ECFDF5]' : 'bg-[#FFFFFF]'
                  } ${
                    rowIdx > 0 ? 'border-t border-[#F2F4F6]' : ''
                  }`}
                >
                  <span className={`font-num text-[11px] leading-none font-bold ${isCurrentPeriod ? 'text-[#059669]' : 'text-[var(--kn-text-primary)]'}`}>{per.num}</span>
                  <span className={`font-num text-[11px] leading-none tracking-[-0.04em] whitespace-nowrap mt-1 ${isCurrentPeriod ? 'text-[#059669]' : 'text-[var(--kn-text-secondary)]'}`}>
                    {per.time}
                  </span>
                </div>

                {DAYS.map((dayLabel, dayIdx) => {
                  const hit = findCourseCoveringSlot(timetable, dayIdx, per.num);
                  if (hit && !hit.isAnchor) {
                    return null;
                  }
                  const c = hit?.course ?? null;
                  const rowSpan = c ? Math.min(hit?.spanPeriods ?? 1, displayPeriods.length - rowIdx) : 1;
                  const isHoverTarget =
                    ttDragState !== null &&
                    !ttDragState.overTrash &&
                    ttDragState.hoverDay === dayIdx &&
                    ttDragState.hoverPeriod === per.num &&
                    (ttDragState.course.day !== dayIdx || ttDragState.course.period !== per.num);

                  if (!c) {
                    const isEmptyTutorialSlot = timetable.length === 0 && dayIdx === 0 && per.num === 2;
                    return (
                      <button
                        key={`${dayLabel}-${per.num}`}
                        data-tt-cell="true"
                        data-tt-day={dayIdx}
                        data-tt-period={per.num}
                        data-tutorial-target={isEmptyTutorialSlot ? 'tutorial-timetable-course' : undefined}
                        data-tutorial-empty-slot={isEmptyTutorialSlot ? 'true' : undefined}
                        style={{ gridColumn: dayIdx + 2, gridRow: rowIdx + 1 }}
                        onClick={() => onEmptySlotClick(dayIdx, per.num, isEmptyTutorialSlot)}
                        aria-label={`${dayLabel}曜${per.num}限に講義追加`}
                        className={`border-l border-[#F2F4F6] ${
                          rowIdx > 0 ? 'border-t' : ''
                        } flex items-center justify-center transition-colors duration-150 ${
                          isHoverTarget
                            ? 'bg-[#191F28]/10 ring-2 ring-inset ring-[var(--kn-border-focus)] text-[var(--kn-text-primary)]'
                            : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-bg)]'
                        }`}
                      >
                        {isHoverTarget ? (
                          <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                            移動
                          </span>
                        ) : (
                          <span className="text-[14px] font-medium text-[#D1D6DB]">+</span>
                        )}
                      </button>
                    );
                  }

                  const tone = courseTone(resolveCourseColorIdx(c));
                  const roomLabel = cleanRoomLabel(c.room);
                  const showRoom = Boolean(roomLabel && roomLabel !== '未定');
                  const isDraggingThis = ttDragState?.course.id === c.id;
                  const isPressingThis = selectedCourseId === c.id && !ttDragState;
                  const isBounceTarget = ttDropBounceId === c.id;
                  const routineKey = buildCourseRoutineKey(c, university);
                  const attEval = evaluateAttendanceState(getAttendanceRecord(c));
                  const upcomingTaskCount = countUpcomingTasksWithin7Days(tasks, routineKey, now);

                  return (
                    <button
                      type="button"
                      aria-label={`${dayLabel}曜${formatCoursePeriodLabel(c)} ${c.name} · ${roomLabel || '教室未定'}`}
                      key={`${dayLabel}-${per.num}`}
                      data-tt-cell="true"
                      data-tt-day={dayIdx}
                      data-tt-period={per.num}
                      data-tutorial-target={c.id === firstTutorialCourseId ? 'tutorial-timetable-course' : undefined}
                      data-tutorial-empty-slot="false"
                      style={{
                        gridColumn: dayIdx + 2,
                        gridRow: `${rowIdx + 1} / span ${rowSpan}`,
                      }}
                      onPointerDown={(e) => onCoursePointerDown(e, c)}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={() => onCourseClick(c)}
                      className={`border-l border-[#F2F4F6] ${
                        rowIdx > 0 ? 'border-t' : ''
                      } p-[2px] cursor-pointer relative select-none transition-transform duration-150 ${
                        isPressingThis ? 'scale-[0.95]' : ''
                      } ${isHoverTarget ? 'scale-[1.04] z-10' : ''} ${isBounceTarget ? 'tt-drop-pop' : ''}`}
                    >
                      <div
                        className={`${tone} rounded-[12px] border-0 shadow-none relative flex h-full w-full min-w-0 flex-col items-stretch gap-0.5 px-1.5 py-1.5 md:px-2.5 md:py-2 md:min-h-[82px] text-left kn-press transition-opacity duration-150 ${
                          c.status === 'cancelled'
                            ? 'opacity-65 ring-1 ring-[#F04452]/60'
                            : c.status === 'makeup'
                              ? 'ring-1 ring-brand/60'
                              : ''
                        } ${isDraggingThis ? 'opacity-25 scale-95 ring-1 ring-dashed ring-[#6B7684]' : ''} ${
                          isHoverTarget ? 'ring-2 ring-[#191F28] shadow-md' : ''
                        }`}
                      >
                        {(attEval.status !== 'safe' || upcomingTaskCount > 0) && (
                          <div className="absolute top-1 right-1 flex items-center gap-0.5 pointer-events-none">
                            {attEval.status !== 'safe' && (
                              <span
                                title={attEval.badgeText}
                                className={`w-1.5 h-1.5 rounded-full ${
                                  attEval.status === 'danger' ? 'bg-[#F04452]' : 'bg-[#FE9800]'
                                }`}
                              />
                            )}
                            {upcomingTaskCount > 0 && (
                              <span className="font-num text-[11px] leading-none px-1 py-[1.5px] rounded bg-[#191F28] text-[#FFFFFF]">
                                {upcomingTaskCount > 9 ? '9+' : upcomingTaskCount}
                              </span>
                            )}
                          </div>
                        )}
                        <div className={`space-y-0.5 ${attEval.status !== 'safe' || upcomingTaskCount > 0 ? 'pt-2' : ''}`}>
                          {rowSpan > 1 && (
                            <div className="font-num text-[11px] font-bold kn-course-room leading-none text-left">
                              {formatCoursePeriodLabel(c)}
                            </div>
                          )}
                          <div
                            className={`kn-course-title text-left font-semibold text-[11px] md:text-[13px] leading-[1.3] md:leading-[1.38] tracking-[-0.02em] text-[#191F28] ${
                              rowSpan > 1 ? 'line-clamp-4' : showRoom ? 'line-clamp-2 md:line-clamp-3' : 'line-clamp-3'
                            } ${
                              c.status === 'cancelled' ? 'line-through' : ''
                            }`}
                          >
                            {formatCourseNameForDisplay(c.name)}
                          </div>
                          {c.prof && c.prof !== '未定' && (
                            <div className="hidden md:block text-[11px] leading-tight text-[#4E5968] truncate">
                              {c.prof}
                            </div>
                          )}
                        </div>
                        {(isHoverTarget || showRoom) && (
                          <div className="mt-auto">
                            {isHoverTarget ? (
                              <span className="font-num px-1.5 py-0.5 kn-tag bg-[#191F28] text-[#FFFFFF]">
                                入替
                              </span>
                            ) : (
                              showRoom && renderRoom(roomLabel)
                            )}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </React.Fragment>
              );
            })}
          </div>
        </div>
  );
}
