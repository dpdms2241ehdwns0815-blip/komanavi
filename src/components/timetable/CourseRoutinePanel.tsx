'use client';

import React, { useMemo, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import {
  buildCourseRoutineKey,
  computeTaskDDay,
  DEFAULT_LATE_PER_ABSENCE,
  evaluateAttendanceState,
  sortCourseTasks,
  type CourseAttendanceRecord,
  type CourseTaskItem,
  type TaskReminderOption,
  type TaskType,
} from '@/lib/courseRoutine';
import type { NewTaskDraft } from '@/hooks/useCourseRoutine';
import { hapticLight, hapticWarning } from '@/lib/haptics';
import type { TimetableCourse, UniversityName } from '@/types/komanavi';

const TASK_TYPES: readonly TaskType[] = ['課題', 'テスト', '発表', 'その他'];
const REMINDER_OPTIONS: readonly { id: TaskReminderOption; label: string }[] = [
  { id: '24h', label: '24h前' },
  { id: '3h', label: '3h前' },
  { id: 'none', label: 'なし' },
];
const MAX_ABSENCE_PRESETS = [2, 3, 4, 5, 6] as const;

function buildDefaultDueLocalValue(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59`;
}

function formatDueShort(dueAt: string): string {
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface CourseRoutinePanelProps {
  course: TimetableCourse;
  uni: UniversityName;
  attendance: CourseAttendanceRecord;
  tasks: readonly CourseTaskItem[];
  onUpdateAttendance: (
    course: TimetableCourse,
    updater: (prev: CourseAttendanceRecord) => CourseAttendanceRecord
  ) => ReturnType<typeof evaluateAttendanceState>;
  onAddTask: (course: TimetableCourse, draft: NewTaskDraft) => CourseTaskItem | null;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onAttendanceRecorded?: () => void;
  onTaskCompleted?: (taskId: string) => void;
  onToast?: (msg: string) => void;
}

/** Compact attendance/late/absence tracker and per-course D-Day task checklist inside course detail. */
export function CourseRoutinePanel({
  course,
  uni,
  attendance,
  tasks,
  onUpdateAttendance,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAttendanceRecorded,
  onTaskCompleted,
  onToast,
}: CourseRoutinePanelProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [typeDraft, setTypeDraft] = useState<TaskType>('課題');
  const [dueDraft, setDueDraft] = useState<string>(buildDefaultDueLocalValue);
  const [reminderDraft, setReminderDraft] = useState<TaskReminderOption>('24h');

  const courseKey = useMemo(() => buildCourseRoutineKey(course, uni), [course, uni]);
  const evalState = useMemo(() => evaluateAttendanceState(attendance), [attendance]);

  const courseTasks = useMemo(
    () => sortCourseTasks(tasks.filter((t) => t.courseKey === courseKey)),
    [tasks, courseKey]
  );

  const badgeTone =
    evalState.status === 'danger'
      ? 'crayon-pink-badge'
      : evalState.status === 'warning'
        ? 'crayon-yellow-badge'
        : 'crayon-green-badge';

  const barTone =
    evalState.status === 'danger'
      ? 'bg-[var(--kn-status-danger)]'
      : evalState.status === 'warning'
        ? 'bg-[var(--kn-status-warning)]'
        : 'bg-[var(--kn-status-success)]';

  const lateConversionOn = attendance.latePerAbsence > 0;
  const convertedFromLate = lateConversionOn
    ? Math.floor(Math.max(0, attendance.late) / attendance.latePerAbsence)
    : 0;

  const handleAttendanceDelta = (field: 'present' | 'late' | 'absent', delta: -1 | 1) => {
    if (field === 'absent' && delta < 0 && attendance.absent <= 0 && convertedFromLate > 0) {
      onToast?.('遅刻3回分の換算欠席です。遅刻を減らすと欠席も減ります');
      return;
    }
    if (delta < 0 && attendance[field] <= 0) return;
    const prevConverted = convertedFromLate;
    const nextEval = onUpdateAttendance(course, (prev) => ({
      ...prev,
      [field]: Math.max(0, prev[field] + delta),
    }));
    onAttendanceRecorded?.();
    if (field === 'late' && delta > 0 && lateConversionOn) {
      const nextConverted = Math.floor((attendance.late + 1) / attendance.latePerAbsence);
      if (nextConverted > prevConverted) {
        onToast?.('遅刻3回に達したため欠席カウントが+1されました');
      }
    }
    if (delta > 0 && (nextEval.status === 'warning' || nextEval.status === 'danger')) {
      void hapticWarning();
    } else {
      void hapticLight();
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedDue = new Date(dueDraft);
    const isoDue = Number.isNaN(parsedDue.getTime())
      ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      : parsedDue.toISOString();
    const created = onAddTask(course, {
      title: titleDraft,
      type: typeDraft,
      dueAt: isoDue,
      reminder: reminderDraft,
    });
    if (!created) {
      onToast?.('課題タイトルを入力してください');
      return;
    }
    void hapticLight();
    setTitleDraft('');
    setDueDraft(buildDefaultDueLocalValue());
    setAddingTask(false);
  };

  return (
    <div className="mt-3 p-4 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] space-y-4">
      {/* Attendance Header */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">出欠・課題管理</div>
          <div className="font-num text-[11px] text-[var(--kn-text-muted)] truncate mt-0.5">
            換算欠席 {evalState.effectiveAbsences} / 上限 {evalState.maxAbsences}回
            {lateConversionOn ? ' · 遅刻3回=欠席1' : ''}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`font-num px-2 py-0.5 kn-tag whitespace-nowrap ${badgeTone}`}
          >
            {evalState.badgeText}
          </span>
          <button
            type="button"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((prev) => !prev)}
            className={`px-3 py-1 kn-control text-[11px] font-semibold transition-colors whitespace-nowrap kn-press ${
              settingsOpen
                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
            }`}
          >
            設定
          </button>
        </div>
      </div>

      {/* Collapsible Settings Drawer */}
      {settingsOpen && (
        <div className="p-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">欠席上限</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {MAX_ABSENCE_PRESETS.map((lim) => (
                <button
                  key={lim}
                  type="button"
                  aria-pressed={evalState.maxAbsences === lim}
                  onClick={() => {
                    void hapticLight();
                    onUpdateAttendance(course, (prev) => ({ ...prev, maxAbsences: lim }));
                  }}
                  className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold transition-colors kn-press ${
                    evalState.maxAbsences === lim
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  {lim}回
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
            <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">遅刻3回 = 欠席1回</span>
            <button
              type="button"
              role="switch"
              aria-checked={lateConversionOn}
              onClick={() => {
                void hapticLight();
                onUpdateAttendance(course, (prev) => ({
                  ...prev,
                  latePerAbsence: prev.latePerAbsence > 0 ? 0 : DEFAULT_LATE_PER_ABSENCE,
                }));
              }}
              className={`px-3 py-1 kn-control text-[11px] font-bold font-num transition-colors kn-press ${
                lateConversionOn
                  ? 'bg-[var(--kn-switch-on)] text-[var(--kn-brand-ink)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
              }`}
            >
              {lateConversionOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      )}

      {/* 3-Column Present / Late / Absent Stepper (360px safe) */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(90px,1fr))] gap-2">
        {(
          [
            { key: 'present' as const, label: '出席', value: attendance.present, sub: '', accent: 'text-[var(--kn-text-primary)]' },
            { key: 'late' as const, label: '遅刻', value: attendance.late, sub: '', accent: 'text-[var(--kn-status-warning)]' },
            {
              key: 'absent' as const,
              label: '欠席',
              value: evalState.effectiveAbsences,
              sub: convertedFromLate > 0 ? `遅刻換算+${convertedFromLate}` : '',
              accent: evalState.status !== 'safe' ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-text-primary)]',
            },
          ]
        ).map((col) => (
          <div
            key={col.key}
            className="rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] py-2.5 px-1 flex flex-col items-center gap-1 min-w-0"
          >
            <span className="text-[11px] font-bold text-[var(--kn-text-muted)]">{col.label}</span>
            <div className="grid grid-cols-[repeat(2,44px)] justify-center gap-0.5">
              <button
                type="button"
                aria-label={`${col.label}を減らす`}
                onClick={() => handleAttendanceDelta(col.key, -1)}
                className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
              >
                −
              </button>
              <span className={`col-span-2 row-start-1 font-num text-[14px] font-bold text-center ${col.accent}`}>
                {col.value}
              </span>
              <button
                type="button"
                aria-label={`${col.label}を増やす`}
                data-tutorial-target={col.key === 'absent' ? 'tutorial-attendance-plus' : undefined}
                onClick={() => handleAttendanceDelta(col.key, 1)}
                className={`w-[44px] h-[44px] rounded-full text-[13px] font-bold flex items-center justify-center shrink-0 transition-colors kn-press ${
                  col.key === 'absent'
                    ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                    : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                }`}
              >
                ＋
              </button>
            </div>
            {col.sub && (
              <span className="font-num text-[11px] font-semibold text-[var(--kn-status-warning)] leading-none">
                {col.sub}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* GPU-Accelerated Progress Bar */}
      <div className="w-full h-1.5 rounded-full bg-[var(--kn-surface-hover)] overflow-hidden">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${barTone}`}
          style={{ transform: `scaleX(${evalState.progressRatio})` }}
        />
      </div>

      {/* Course Tasks Sub-section */}
      <div className="pt-3 border-t border-[var(--kn-border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">課題・締切</span>
            <span className="font-num px-2 py-0.5 kn-tag crayon-neutral-badge">
              {courseTasks.filter((t) => !t.completed).length}件
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAddingTask((prev) => !prev)}
            className={`px-3 py-1 kn-control text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors kn-press ${
              addingTask
                ? 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'
                : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
            }`}
          >
            {addingTask ? '閉じる' : '+ 課題を追加'}
          </button>
        </div>

        {addingTask && (
          <form onSubmit={handleCreateTask} className="p-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] space-y-2.5">
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="課題名・テスト範囲"
              maxLength={80}
              className="kn-input min-h-[44px] w-full px-3 py-2 text-[14px]"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {TASK_TYPES.map((tp) => (
                <button
                  key={tp}
                  type="button"
                  aria-pressed={typeDraft === tp}
                  onClick={() => setTypeDraft(tp)}
                  className={`py-1.5 rounded-[var(--kn-radius-xs)] text-[12px] font-bold transition-colors kn-press ${
                    typeDraft === tp
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <input
                type="datetime-local"
                value={dueDraft}
                onChange={(e) => setDueDraft(e.target.value)}
                className="kn-input min-h-[44px] w-full px-3 py-2 font-num text-[14px]"
              />
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <span className="text-[12px] font-semibold text-[var(--kn-text-muted)] shrink-0">通知:</span>
                <div className="flex items-center gap-1">
                  {REMINDER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={reminderDraft === opt.id}
                      onClick={() => setReminderDraft(opt.id)}
                      className={`px-2.5 py-1 kn-control text-[11px] font-semibold font-num transition-colors kn-press ${
                        reminderDraft === opt.id
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="ml-auto px-3.5 py-1.5 kn-btn-primary text-[12px] whitespace-nowrap kn-press"
                >
                  追加
                </button>
              </div>
            </div>
          </form>
        )}

        {courseTasks.length === 0 ? (
          <div className="px-3 py-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] text-[12px] text-[var(--kn-text-muted)] text-center">
            登録済みの課題はありません
          </div>
        ) : (
          <div className="space-y-2">
            {courseTasks.map((task) => {
              const dday = computeTaskDDay(task.dueAt);
              const ddayTone = task.completed
                ? 'crayon-neutral-badge opacity-80'
                : dday.isOverdue || dday.isDueToday
                  ? 'crayon-pink-badge'
                  : dday.diffDays === 1
                    ? 'crayon-yellow-badge'
                    : 'crayon-blue-badge';

              return (
                <div
                  key={task.id}
                  className={`px-3 py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] flex items-center gap-2 min-w-0 ${
                    task.completed ? 'opacity-60' : ''
                  }`}
                >
                  <button
                    type="button"
                    aria-label={task.completed ? '未完了に戻す' : '完了にする'}
                    onClick={() => {
                      void hapticLight();
                      const markingComplete = !task.completed;
                      onToggleTask(task.id);
                      if (markingComplete) {
                        onTaskCompleted?.(task.id);
                      }
                    }}
                    className="w-[40px] h-[40px] -ml-1.5 flex items-center justify-center shrink-0 kn-press"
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
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        {task.type}
                      </span>
                      <span
                        className={`text-[12px] font-semibold text-[var(--kn-text-primary)] truncate ${
                          task.completed ? 'line-through' : ''
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 font-num text-[11px] text-[var(--kn-text-muted)]">
                      <span>{formatDueShort(task.dueAt)}</span>
                      {task.reminder !== 'none' && !task.completed && (
                        <span>· 通知{task.reminder === '24h' ? '24h前' : '3h前'}</span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`font-num px-2 py-0.5 kn-tag whitespace-nowrap shrink-0 ${ddayTone}`}
                  >
                    {task.completed ? '完了' : dday.label}
                  </span>
                  <button
                    type="button"
                    aria-label="課題を削除"
                    onClick={() => {
                      void hapticLight();
                      onDeleteTask(task.id);
                    }}
                    className="w-[40px] h-[40px] -mr-1.5 rounded-full flex items-center justify-center text-[var(--kn-text-muted)] hover:text-[var(--kn-status-danger)] hover:bg-[var(--kn-surface-subtle)] transition-colors shrink-0 kn-press"
                  >
                    <AppIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
