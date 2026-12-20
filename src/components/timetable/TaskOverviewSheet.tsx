'use client';

import React, { useMemo, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { computeTaskDDay, sortCourseTasks, type CourseTaskItem } from '@/lib/courseRoutine';
import { hapticLight } from '@/lib/haptics';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

type TaskFilter = 'all' | 'incomplete' | 'completed';

interface TaskOverviewSheetProps {
  open: boolean;
  onClose: () => void;
  activePlan: PlanCode;
  tasks: readonly CourseTaskItem[];
  courseByKey: ReadonlyMap<string, TimetableCourse>;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onJumpToCourse: (courseId: string) => void;
}

function formatTaskDue(dueAt: string): string {
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Bottom sheet displaying all active-plan tasks sorted by D-Day with 1-tap complete, delete, and course jump. */
export function TaskOverviewSheet({
  open,
  onClose,
  activePlan,
  tasks,
  courseByKey,
  onToggleTask,
  onDeleteTask,
  onJumpToCourse,
}: TaskOverviewSheetProps) {
  const [filter, setFilter] = useState<TaskFilter>('incomplete');
  const sheet = useExpandableSheet({ onClose });
  useOverlayLock(open, onClose);

  const sortedTasks = useMemo(() => sortCourseTasks(tasks), [tasks]);
  const counts = useMemo(() => {
    const incomplete = sortedTasks.filter((t) => !t.completed).length;
    return {
      all: sortedTasks.length,
      incomplete,
      completed: sortedTasks.length - incomplete,
    };
  }, [sortedTasks]);

  const visibleTasks = useMemo(() => {
    if (filter === 'incomplete') return sortedTasks.filter((t) => !t.completed);
    if (filter === 'completed') return sortedTasks.filter((t) => t.completed);
    return sortedTasks;
  }, [sortedTasks, filter]);

  if (!open) return null;

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-40')}>
        <div onClick={sheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[76dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">
                  課題・締切一覧 · Plan {activePlan}
                </h3>
                <p className="font-num text-[12px] text-[var(--kn-text-secondary)] mt-0.5">
                  未完了 {counts.incomplete}件 · 締切順
                </p>
              </div>
              <button
                type="button"
                onClick={sheet.animateClose}
                aria-label="閉じる"
                className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>

            <SegmentedTabs
              className="mt-3 font-num"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `すべて (${counts.all})` },
                { value: 'incomplete', label: `未完了 (${counts.incomplete})` },
                { value: 'completed', label: `完了済み (${counts.completed})` },
              ]}
            />
          </div>

          <div
            ref={sheet.scrollRef}
            className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto no-scrollbar px-4 py-3.5 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-2.5 bg-[var(--kn-bg)]"
          >
            {visibleTasks.length === 0 ? (
              <EmptyStateCard
                borderless
                icon="calendar"
                title={
                  filter === 'completed'
                    ? '完了した課題はまだありません'
                    : '予定されている課題はありません'
                }
              />
            ) : (
              visibleTasks.map((task) => {
                const course = courseByKey.get(task.courseKey);
                const dday = computeTaskDDay(task.dueAt);
                const ddayBadgeClass = task.completed
                  ? 'crayon-neutral-badge opacity-80'
                  : dday.isOverdue || dday.isDueToday
                    ? 'crayon-pink-badge'
                    : dday.diffDays === 1
                      ? 'crayon-yellow-badge'
                      : 'crayon-blue-badge';

                return (
                  <div
                    key={task.id}
                    className={`kn-section-card p-3.5 flex items-start gap-2.5 min-w-0 ${
                      task.completed ? 'opacity-65' : ''
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={task.completed ? '未完了に戻す' : '完了にする'}
                      onClick={() => {
                        void hapticLight();
                        onToggleTask(task.id);
                      }}
                      className="w-[40px] h-[40px] -ml-1.5 -mt-1 flex items-center justify-center shrink-0 kn-press"
                    >
                      <span
                        aria-hidden="true"
                        className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                          task.completed
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                            : 'border-[1.5px] border-[var(--kn-border-strong)] bg-[var(--kn-surface)]'
                        }`}
                      >
                        {task.completed && <AppIcon name="check" className="w-3 h-3" />}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[14px] font-bold text-[var(--kn-text-primary)] truncate ${
                            task.completed ? 'line-through' : ''
                          }`}
                        >
                          {task.title}
                        </span>
                        <span
                          className={`font-num px-2 py-0.5 kn-tag whitespace-nowrap shrink-0 ${ddayBadgeClass}`}
                        >
                          {task.completed ? '完了' : dday.label}
                        </span>
                      </div>

                      <div className="flex items-center flex-wrap gap-1.5 text-[11px]">
                        <button
                          type="button"
                          disabled={!course}
                          onClick={() => {
                            if (!course) return;
                            onClose();
                            onJumpToCourse(course.id);
                          }}
                          className="min-h-[36px] max-w-full px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-semibold disabled:opacity-60 truncate transition-colors kn-press"
                        >
                          {course?.name ?? task.courseName ?? '講義'} ›
                        </button>
                        <span className="px-2 py-0.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] font-semibold text-[var(--kn-text-secondary)]">
                          {task.type}
                        </span>
                        <span className="font-num text-[var(--kn-text-muted)]">{formatTaskDue(task.dueAt)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label="課題を削除"
                      onClick={() => {
                        void hapticLight();
                        onDeleteTask(task.id);
                      }}
                      className="w-[40px] h-[40px] -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-[var(--kn-text-muted)] hover:text-[var(--kn-status-danger)] hover:bg-[var(--kn-surface-subtle)] transition-colors shrink-0 kn-press"
                    >
                      <AppIcon name="close" className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
