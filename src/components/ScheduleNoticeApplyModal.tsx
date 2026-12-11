'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { DAYS } from '@/data/constants';
import {
  findScheduleNoticeMatchAcrossPlans,
  parseScheduleNotice,
  type ScheduleNoticeAction,
} from '@/lib/scheduleNoticeParser';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

export interface ScheduleNoticeDraft {
  noticeText: string;
  matchedCourseId?: string;
  initialAction?: ScheduleNoticeAction;
  closeDmOnApply?: boolean;
}

export interface ScheduleNoticeApplyPayload {
  planCode: PlanCode;
  mode: 'update_existing' | 'create_new';
  action: ScheduleNoticeAction;
  courseId?: string;
  room?: string;
  newCourse?: {
    day: number;
    period: number;
    name: string;
    room: string;
    sourceUrl?: string | null;
  };
  closeDmOnApply?: boolean;
}

interface ScheduleNoticeApplyModalProps {
  draft: ScheduleNoticeDraft | null;
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  onClose: () => void;
  onApply: (payload: ScheduleNoticeApplyPayload) => void;
}

const ACTION_OPTIONS: Array<{ id: ScheduleNoticeAction; label: string }> = [
  { id: 'cancelled', label: '休講' },
  { id: 'makeup', label: '補講' },
  { id: 'room_change', label: '教室変更' },
  { id: 'normal', label: '通常に戻す' },
];

export function ScheduleNoticeApplyModal({
  draft,
  plans,
  activePlan,
  onClose,
  onApply,
}: ScheduleNoticeApplyModalProps) {
  const sheet = useExpandableSheet({ onClose });

  const parsed = useMemo(
    () => (draft ? parseScheduleNotice(draft.noticeText) : null),
    [draft]
  );

  const initialMatch = useMemo(() => {
    if (!draft) return null;
    if (draft.matchedCourseId) {
      const order: PlanCode[] = [activePlan, ...(['A', 'B', 'C'] as const).filter((p) => p !== activePlan)];
      for (const p of order) {
        const found = (plans[p] ?? []).find((c) => c.id === draft.matchedCourseId);
        if (found) {
          return { planCode: p, course: found, matchReason: 'title' as const };
        }
      }
    }
    return findScheduleNoticeMatchAcrossPlans(plans, activePlan, draft.noticeText);
  }, [draft, plans, activePlan]);

  const [selectedPlan, setSelectedPlan] = useState<PlanCode>(activePlan);
  const [selectedAction, setSelectedAction] = useState<ScheduleNoticeAction>('cancelled');
  const [targetMode, setTargetMode] = useState<'update_existing' | 'create_new'>('update_existing');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [roomInput, setRoomInput] = useState<string>('');
  const [newDay, setNewDay] = useState<number>(0);
  const [newPeriod, setNewPeriod] = useState<number>(1);
  const [newCourseName, setNewCourseName] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!draft || !parsed) return;
    const planCode = initialMatch?.planCode ?? activePlan;
    const planCourses = plans[planCode] ?? [];
    const matchedCourse = initialMatch?.course ?? planCourses[0] ?? null;

    setSelectedPlan(planCode);
    setSelectedAction(draft.initialAction ?? parsed.action);
    setTargetMode(planCourses.length > 0 ? 'update_existing' : 'create_new');
    setSelectedCourseId(matchedCourse?.id ?? '');
    setRoomInput(parsed.extractedRoom ?? (matchedCourse?.room && matchedCourse.room !== '未定' ? matchedCourse.room : ''));
    setNewDay(parsed.day ?? 0);
    setNewPeriod(parsed.period ?? 1);
    setNewCourseName(parsed.suggestedCourseName || '');
    setFormError(null);
  }, [draft, parsed, initialMatch, activePlan, plans]);

  if (!draft || !parsed) return null;

  const coursesInPlan = plans[selectedPlan] ?? [];
  const selectedCourse = coursesInPlan.find((c) => c.id === selectedCourseId) ?? null;
  const occupyingNewSlotCourse = coursesInPlan.find((c) => c.day === newDay && c.period === newPeriod) ?? null;
  const displayNoticeText = draft.noticeText.replace(/https?:\/\/[^\s]+/gi, '').trim();

  const handlePlanChange = (nextPlan: PlanCode) => {
    setSelectedPlan(nextPlan);
    setFormError(null);
    const list = plans[nextPlan] ?? [];
    if (list.length === 0) {
      setSelectedCourseId('');
      setTargetMode('create_new');
      return;
    }
    const localMatch = initialMatch?.planCode === nextPlan ? initialMatch.course : list[0];
    setSelectedCourseId(localMatch.id);
    if (targetMode === 'update_existing' && !parsed.extractedRoom) {
      setRoomInput(localMatch.room && localMatch.room !== '未定' ? localMatch.room : '');
    }
  };

  const handleCourseSelect = (course: TimetableCourse) => {
    setSelectedCourseId(course.id);
    setFormError(null);
    if (!parsed.extractedRoom) {
      setRoomInput(course.room && course.room !== '未定' ? course.room : '');
    }
  };

  const handleSubmit = () => {
    setFormError(null);
    if (targetMode === 'update_existing') {
      if (!selectedCourse) {
        setFormError('反映する講義を選択してください');
        return;
      }
      if (selectedAction === 'room_change' && !roomInput.trim()) {
        setFormError('変更後の教室名を入力してください');
        return;
      }
      onApply({
        planCode: selectedPlan,
        mode: 'update_existing',
        action: selectedAction,
        courseId: selectedCourse.id,
        room: roomInput.trim(),
        closeDmOnApply: draft.closeDmOnApply,
      });
      return;
    }

    const cleanName = newCourseName.trim();
    if (!cleanName) {
      setFormError('講義名を入力してください');
      return;
    }
    if (selectedAction === 'room_change' && !roomInput.trim()) {
      setFormError('変更後の教室名を入力してください');
      return;
    }
    onApply({
      planCode: selectedPlan,
      mode: 'create_new',
      action: selectedAction,
      newCourse: {
        day: newDay,
        period: newPeriod,
        name: cleanName,
        room: roomInput.trim() || '未定',
        sourceUrl: parsed.sourceUrl,
      },
      closeDmOnApply: draft.closeDmOnApply,
    });
  };

  const showRoomInput =
    selectedAction === 'room_change' || selectedAction === 'makeup' || targetMode === 'create_new';

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[60]')}>
        <div onClick={onClose} className="absolute inset-0 bg-black/35 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'max-h-[88dvh]')}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] flex items-center justify-center shrink-0">
                  <AppIcon name="calendar" className="w-4 h-4 text-[var(--kn-text-primary)]" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">時間割に反映</h3>
                  <p className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                    休講・補講・教室変更を時間割へ即時反映
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 space-y-4">
            <div className="p-3 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] space-y-1">
              <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">通知内容</div>
              <p className="text-[12.5px] text-[var(--kn-text-primary)] leading-relaxed line-clamp-3 break-words">
                {displayNoticeText || draft.noticeText}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] font-bold text-[var(--kn-text-secondary)]">反映するステータス</div>
              <div className="grid grid-cols-4 gap-1.5">
                {ACTION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSelectedAction(opt.id);
                      setFormError(null);
                    }}
                    className={`h-9 px-2 rounded-xl border text-[11.5px] font-bold whitespace-nowrap transition-colors smooth-tap ${
                      selectedAction === opt.id
                        ? 'bg-[var(--kn-text-primary)] border-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-bold text-[var(--kn-text-secondary)]">対象プラン</span>
                <div className="inline-flex items-center gap-1 bg-[var(--kn-surface-subtle)] p-0.5 rounded-full">
                  {(['A', 'B', 'C'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handlePlanChange(p)}
                      className={`px-2.5 py-1 rounded-full font-num text-[11px] font-bold transition-colors smooth-tap ${
                        selectedPlan === p
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                          : 'text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      Plan {p} ({(plans[p] ?? []).length})
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5 bg-[var(--kn-surface-subtle)] p-1 rounded-xl">
                <button
                  type="button"
                  disabled={coursesInPlan.length === 0}
                  onClick={() => {
                    setTargetMode('update_existing');
                    setFormError(null);
                  }}
                  className={`h-8 rounded-lg text-[11.5px] font-bold transition-colors smooth-tap disabled:opacity-45 ${
                    targetMode === 'update_existing'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'text-[var(--kn-text-secondary)]'
                  }`}
                >
                  登録済みの講義に反映
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTargetMode('create_new');
                    setFormError(null);
                  }}
                  className={`h-8 rounded-lg text-[11.5px] font-bold transition-colors smooth-tap ${
                    targetMode === 'create_new'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'text-[var(--kn-text-secondary)]'
                  }`}
                >
                  + 新しいコマに追加
                </button>
              </div>

              {targetMode === 'update_existing' ? (
                coursesInPlan.length === 0 ? (
                  <div className="p-3 rounded-2xl bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-secondary)]">
                    Plan {selectedPlan} にまだ講義が登録されていません。「+ 新しいコマに追加」から登録して反映できます。
                  </div>
                ) : (
                  <div className="max-h-[190px] overflow-y-auto no-scrollbar rounded-2xl border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)]">
                    {coursesInPlan.map((c) => {
                      const active = selectedCourseId === c.id;
                      const isAutoMatched = initialMatch?.planCode === selectedPlan && initialMatch.course.id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleCourseSelect(c)}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                            active ? 'bg-[var(--kn-surface-subtle)]' : 'hover:bg-[var(--kn-surface-hover)]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-num text-[11px] font-bold text-[var(--kn-text-secondary)] shrink-0">
                                {DAYS[c.day] ?? '月'}{c.period}
                              </span>
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                                {c.name}
                              </span>
                              {isAutoMatched && (
                                <span className="px-1.5 py-[1px] rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[10px] font-bold shrink-0">
                                  自動一致
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--kn-text-muted)] truncate mt-0.5">
                              {c.room || '教室未定'}
                              {c.status === 'cancelled' ? ' · 現在: 休講' : c.status === 'makeup' ? ' · 現在: 補講' : ''}
                            </div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              active
                                ? 'border-[var(--kn-brand)] bg-[var(--kn-brand)]'
                                : 'border-[var(--kn-border-strong)] bg-[var(--kn-surface)]'
                            }`}
                          >
                            {active && <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand-ink)]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="p-3.5 rounded-2xl border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">
                      講義名
                    </label>
                    <input
                      type="text"
                      value={newCourseName}
                      onChange={(e) => {
                        setNewCourseName(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="例：憲法Ⅰ（補講）"
                      className="w-full h-10 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-3 text-[13px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">曜日</label>
                      <select
                        value={newDay}
                        onChange={(e) => setNewDay(Number(e.target.value))}
                        className="w-full h-9 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-2.5 text-[12.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:border-[var(--kn-border-focus)]"
                      >
                        {DAYS.map((d, idx) => (
                          <option key={d} value={idx}>
                            {d}曜
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">時限</label>
                      <select
                        value={newPeriod}
                        onChange={(e) => setNewPeriod(Number(e.target.value))}
                        className="w-full h-9 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-2.5 text-[12.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:border-[var(--kn-border-focus)]"
                      >
                        {[1, 2, 3, 4, 5, 6].map((p) => (
                          <option key={p} value={p}>
                            {p}限
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {occupyingNewSlotCourse && (
                    <div className="text-[11px] text-[var(--kn-status-warning)] font-semibold">
                      ※ {DAYS[newDay]}曜{newPeriod}限の「{occupyingNewSlotCourse.name}」と置き換わります
                    </div>
                  )}
                </div>
              )}
            </div>

            {showRoomInput && (
              <div className="space-y-1">
                <label className="block text-[11.5px] font-bold text-[var(--kn-text-secondary)]">
                  {selectedAction === 'room_change' ? '変更後の教室' : '教室（任意）'}
                </label>
                <input
                  type="text"
                  value={roomInput}
                  onChange={(e) => {
                    setRoomInput(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="例：以学館1号ホール / 1号館202"
                  className="w-full h-10 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-3 text-[13px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                />
              </div>
            )}

            {formError && (
              <p className="text-[12px] font-semibold text-[var(--kn-status-danger)]">{formError}</p>
            )}
          </div>

          <div className="px-4 pt-3 safe-sheet-pb sm:pb-3.5 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-11 rounded-2xl bg-[var(--kn-surface-subtle)] text-[13px] font-bold text-[var(--kn-text-secondary)] smooth-tap"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="flex-1 h-11 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13.5px] font-bold smooth-tap"
            >
              時間割に反映する
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
