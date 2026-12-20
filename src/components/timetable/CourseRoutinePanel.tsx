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
      ? 'bg-[#F04452]'
      : evalState.status === 'warning'
        ? 'bg-[#FE9800]'
        : 'bg-[#03B26C]';

  const lateConversionOn = attendance.latePerAbsence > 0;
  const convertedFromLate = lateConversionOn
    ? Math.floor(Math.max(0, attendance.late) / attendance.latePerAbsence)
    : 0;

  const handleAttendanceDelta = (field: 'present' | 'late' | 'absent', delta: -1 | 1) => {
    if (field === 'absent' && delta < 0 && attendance.absent <= 0 && convertedFromLate > 0) {
      onToast?.('遅刻3回分の換算欠席です。遅刻を減らすと欠席も減ります');
      return;
    }
    const prevConverted = convertedFromLate;
    const nextEval = onUpdateAttendance(course, (prev) => ({
      ...prev,
      [field]: Math.max(0, prev[field] + delta),
    }));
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
    <div className="mt-3 p-4 rounded-[18px] bg-[#F9FAFB] space-y-4">
      {/* Attendance Header */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="text-[12px] font-bold text-ink-primary">出欠・課題管理</div>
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
            onClick={() => setSettingsOpen((prev) => !prev)}
            className={`min-h-[44px] min-w-[44px] px-2 py-0.5 kn-control text-[11px] font-semibold border transition-colors whitespace-nowrap ${
              settingsOpen
                ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                : 'bg-[#FFFFFF] border-line-subtle text-ink-secondary hover:border-[#191F28]'
            }`}
          >
            設定
          </button>
        </div>
      </div>

      {/* Collapsible Settings Drawer */}
      {settingsOpen && (
        <div className="p-2.5 rounded-xl bg-[#FFFFFF] border border-line-subtle space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink-secondary">欠席上限</span>
            <div className="flex flex-wrap items-center gap-1">
              {MAX_ABSENCE_PRESETS.map((lim) => (
                <button
                  key={lim}
                  type="button"
                  onClick={() => {
                    void hapticLight();
                    onUpdateAttendance(course, (prev) => ({ ...prev, maxAbsences: lim }));
                  }}
                  className={`min-h-[44px] min-w-[44px] px-1.5 py-0.5 rounded font-num text-[11px] font-bold border transition-colors ${
                    evalState.maxAbsences === lim
                      ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                      : 'bg-[#F9FAFB] border-line-subtle text-[var(--kn-text-muted)]'
                  }`}
                >
                  {lim}回
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#F2F4F6]">
            <span className="text-[11px] font-semibold text-ink-secondary">遅刻3回 = 欠席1回</span>
            <button
              type="button"
              onClick={() => {
                void hapticLight();
                onUpdateAttendance(course, (prev) => ({
                  ...prev,
                  latePerAbsence: prev.latePerAbsence > 0 ? 0 : DEFAULT_LATE_PER_ABSENCE,
                }));
              }}
              className={`min-h-[44px] min-w-[44px] px-2.5 py-0.5 kn-control text-[11px] font-semibold font-num border transition-colors ${
                lateConversionOn
                  ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                  : 'bg-[#F9FAFB] border-line-subtle text-[var(--kn-text-muted)]'
              }`}
            >
              {lateConversionOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      )}

      {/* 3-Column Present / Late / Absent Stepper (360px safe) */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(90px,1fr))] gap-1.5">
        {(
          [
            { key: 'present' as const, label: '出席', value: attendance.present, sub: '', accent: 'text-ink-primary' },
            { key: 'late' as const, label: '遅刻', value: attendance.late, sub: '', accent: 'text-[#E45600]' },
            {
              key: 'absent' as const,
              label: '欠席',
              value: evalState.effectiveAbsences,
              sub: convertedFromLate > 0 ? `遅刻換算+${convertedFromLate}` : '',
              accent: evalState.status !== 'safe' ? 'text-[#F04452]' : 'text-ink-primary',
            },
          ]
        ).map((col) => (
          <div
            key={col.key}
            className="rounded-[12px] bg-[#FFFFFF] py-2 flex flex-col items-center gap-1 min-w-0"
          >
            <span className="text-[11px] font-bold text-[var(--kn-text-muted)]">{col.label}</span>
            <div className="grid grid-cols-[repeat(2,44px)] justify-center gap-0.5">
              <button
                type="button"
                aria-label={`${col.label}を減らす`}
                onClick={() => handleAttendanceDelta(col.key, -1)}
                className="w-[44px] h-[44px] rounded-full bg-surface-subtle text-[12px] font-bold text-ink-primary flex items-center justify-center shrink-0 smooth-tap"
              >
                −
              </button>
              <span className={`col-span-2 row-start-1 font-num text-[13px] font-bold text-center ${col.accent}`}>
                {col.value}
              </span>
              <button
                type="button"
                aria-label={`${col.label}を増やす`}
                data-tutorial-target={col.key === 'absent' ? 'tutorial-attendance-plus' : undefined}
                onClick={() => handleAttendanceDelta(col.key, 1)}
                className={`w-[44px] h-[44px] rounded-full text-[12px] font-bold flex items-center justify-center shrink-0 smooth-tap ${
                  col.key === 'absent'
                    ? 'bg-[#191F28] text-[#FFFFFF]'
                    : 'bg-surface-subtle text-ink-primary'
                }`}
              >
                ＋
              </button>
            </div>
            {col.sub && (
              <span className="font-num text-[11px] font-semibold text-[#E45600] leading-none">
                {col.sub}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* GPU-Accelerated Progress Bar */}
      <div className="w-full h-1.5 rounded-full bg-[#E5E8EB] overflow-hidden">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${barTone}`}
          style={{ transform: `scaleX(${evalState.progressRatio})` }}
        />
      </div>

      {/* Course Tasks Sub-section */}
      <div className="pt-2.5 border-t border-line-subtle space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[12px] font-bold text-ink-primary">課題・締切</span>
            <span className="font-num px-1.5 py-0.5 kn-tag crayon-neutral-badge">
              {courseTasks.filter((t) => !t.completed).length}件
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAddingTask((prev) => !prev)}
            className="min-h-[44px] min-w-[44px] px-2.5 py-1 kn-control bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold whitespace-nowrap shrink-0 smooth-tap"
          >
            {addingTask ? '閉じる' : '+ 課題を追加'}
          </button>
        </div>

        {addingTask && (
          <form onSubmit={handleCreateTask} className="p-2.5 rounded-xl bg-[#FFFFFF] border border-line-subtle space-y-2">
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="課題名・テスト範囲"
              maxLength={80}
              className="min-h-[44px] w-full px-2.5 py-1.5 rounded-lg bg-[#F9FAFB] border border-line-subtle text-[12px] text-ink-primary focus:outline-none focus:border-[#191F28]"
            />
            <div className="grid grid-cols-4 gap-1">
              {TASK_TYPES.map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setTypeDraft(tp)}
                  className={`min-h-[44px] min-w-[44px] py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                    typeDraft === tp
                      ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                      : 'bg-[#F9FAFB] border-line-subtle text-ink-secondary'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <input
                type="datetime-local"
                value={dueDraft}
                onChange={(e) => setDueDraft(e.target.value)}
                className="min-h-[44px] w-full px-2.5 py-1.5 rounded-lg bg-[#F9FAFB] border border-line-subtle font-num text-[11px] text-ink-primary focus:outline-none focus:border-[#191F28]"
              />
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">通知:</span>
                <div className="flex items-center gap-1">
                  {REMINDER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setReminderDraft(opt.id)}
                      className={`min-h-[44px] min-w-[44px] px-2 py-0.5 kn-control text-[11px] font-semibold font-num border transition-colors ${
                        reminderDraft === opt.id
                          ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                          : 'bg-[#F9FAFB] border-line-subtle text-ink-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] min-w-[44px] ml-auto px-3 py-1 kn-control bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold whitespace-nowrap smooth-tap"
                >
                  追加
                </button>
              </div>
            </div>
          </form>
        )}

        {courseTasks.length === 0 ? (
          <div className="px-2.5 py-2 rounded-xl bg-[#FFFFFF] border border-dashed border-line-subtle text-[11px] text-[var(--kn-text-muted)] text-center">
            登録済みの課題はありません
          </div>
        ) : (
          <div className="space-y-1.5">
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
                  className={`px-2.5 py-2 rounded-xl bg-[#FFFFFF] border border-line-subtle flex items-center gap-2 min-w-0 ${
                    task.completed ? 'opacity-60' : ''
                  }`}
                >
                  <button
                    type="button"
                    aria-label={task.completed ? '未完了に戻す' : '完了にする'}
                    onClick={() => {
                      void hapticLight();
                      onToggleTask(task.id);
                    }}
                    className={`w-[44px] h-[44px] rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                      task.completed
                        ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#8B95A1]'
                    }`}
                  >
                    {task.completed && <AppIcon name="check" className="w-2.5 h-2.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-surface-subtle text-ink-secondary shrink-0">
                        {task.type}
                      </span>
                      <span
                        className={`text-[11px] font-semibold text-ink-primary truncate ${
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
                    className={`font-num px-1.5 py-0.5 kn-tag whitespace-nowrap shrink-0 ${ddayTone}`}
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
                    className="min-h-[44px] min-w-[44px] p-1 text-[#8B95A1] hover:text-[#F04452] transition-colors shrink-0"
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
