'use client';

import React, { useMemo, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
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
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/30 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'max-h-[84dvh]')}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-5 pt-3 pb-2.5 border-b border-line-subtle shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-ink-primary truncate">
                  課題・締切一覧 · Plan {activePlan}
                </h3>
                <p className="text-[10.5px] text-[var(--kn-text-muted)] mt-0.5">
                  未完了 {counts.incomplete}件 · 締切が近い順に表示
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="w-8 h-8 rounded-full bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all' as const, label: `すべて (${counts.all})` },
                  { id: 'incomplete' as const, label: `未完了 (${counts.incomplete})` },
                  { id: 'completed' as const, label: `完了済み (${counts.completed})` },
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`py-1.5 px-2 rounded-xl font-num text-[11px] font-bold whitespace-nowrap border transition-colors ${
                    filter === tab.id
                      ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                      : 'bg-[#F9FAFB] border-line-subtle text-ink-secondary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div
            ref={sheet.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 py-3 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-2"
          >
            {visibleTasks.length === 0 ? (
              <div className="py-10 px-4 text-center rounded-2xl bg-[#F9FAFB] border border-dashed border-line-subtle">
                <p className="text-[12.5px] font-bold text-ink-primary">
                  {filter === 'completed'
                    ? '完了済みの課題はまだありません'
                    : '未完了の課題はありません'}
                </p>
                <p className="text-[11px] text-[var(--kn-text-muted)] mt-1 leading-relaxed">
                  時間割の講義カードをタップして「+ 課題を追加」から登録できます
                </p>
              </div>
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
                    className={`p-3 rounded-2xl bg-[#FFFFFF] border border-line-subtle flex items-start gap-2.5 min-w-0 ${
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
                      className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        task.completed
                          ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#8B95A1]'
                      }`}
                    >
                      {task.completed && <AppIcon name="check" className="w-3 h-3" />}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-[12.5px] font-bold text-ink-primary truncate ${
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

                      <div className="flex items-center flex-wrap gap-1.5 text-[10px]">
                        <button
                          type="button"
                          disabled={!course}
                          onClick={() => {
                            if (!course) return;
                            onClose();
                            onJumpToCourse(course.id);
                          }}
                          className="px-2 py-0.5 kn-control bg-[var(--kn-surface-subtle)] text-ink-primary font-semibold hover:bg-[#E5E8EB] disabled:opacity-60 truncate max-w-[160px]"
                        >
                          {course?.name ?? task.courseName ?? '講義'} ›
                        </button>
                        <span className="px-1.5 py-0.5 rounded bg-[#F9FAFB] border border-line-subtle font-semibold text-ink-secondary">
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
                      className="p-1 text-[#8B95A1] hover:text-[#F04452] transition-colors shrink-0"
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
