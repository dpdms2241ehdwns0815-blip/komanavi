'use client';

import React from 'react';
import { pickDistinctDayColor } from '@/data/constants';
import { hapticLight } from '@/lib/haptics';
import { formatCoursePeriodLabel } from '@/lib/timetableSpan';
import { toTimetableCoursePayload } from '@/lib/timetableParser';
import { matchExtractedSlotsToCatalog, type ExtractedTimetableSlot, type MatchedTimetableReviewItem } from '@/lib/timetableMatcher';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

interface TimetableImportManualFormProps {
  activePlan: PlanCode;
  dayLabels: readonly string[];
  quickTitle: string;
  setQuickTitle: React.Dispatch<React.SetStateAction<string>>;
  quickDay: number;
  setQuickDay: React.Dispatch<React.SetStateAction<number>>;
  quickPeriod: number;
  setQuickPeriod: React.Dispatch<React.SetStateAction<number>>;
  quickSpanPeriods: number;
  setQuickSpanPeriods: React.Dispatch<React.SetStateAction<number>>;
  quickRoom: string;
  setQuickRoom: React.Dispatch<React.SetStateAction<string>>;
  quickProf: string;
  setQuickProf: React.Dispatch<React.SetStateAction<string>>;
  quickCredits: number;
  setQuickCredits: React.Dispatch<React.SetStateAction<number>>;
  onQuickAddCourse?: (course: Omit<TimetableCourse, 'id'>) => void;
  setReviewItems: React.Dispatch<React.SetStateAction<MatchedTimetableReviewItem[]>>;
  setStatusNote: React.Dispatch<React.SetStateAction<string | null>>;
}

export function TimetableImportManualForm({
  activePlan,
  dayLabels: DAY_LABELS_WITH_SAT,
  quickTitle,
  setQuickTitle,
  quickDay,
  setQuickDay,
  quickPeriod,
  setQuickPeriod,
  quickSpanPeriods,
  setQuickSpanPeriods,
  quickRoom,
  setQuickRoom,
  quickProf,
  setQuickProf,
  quickCredits,
  setQuickCredits,
  onQuickAddCourse,
  setReviewItems,
  setStatusNote,
}: TimetableImportManualFormProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const cleanTitle = quickTitle.trim();
        if (!cleanTitle) return;
        void hapticLight();
        const basePayload = toTimetableCoursePayload({
          day: quickDay,
          period: quickPeriod,
          name: cleanTitle,
          room: quickRoom.trim() || '未定',
          prof: quickProf.trim() || '担当教員',
          credits: Math.max(1, Math.min(8, Number(quickCredits) || 2)),
          category: '専門選択',
          colorIdx: pickDistinctDayColor([], quickDay, [], {
            period: quickPeriod,
            spanPeriods: quickSpanPeriods,
            seedKey: cleanTitle,
          }),
        });
        const nextCourse: Omit<TimetableCourse, 'id'> = {
          ...basePayload,
          ...(quickSpanPeriods > 1 ? { spanPeriods: quickSpanPeriods } : {}),
        };
        if (onQuickAddCourse) {
          onQuickAddCourse(nextCourse);
          setQuickTitle('');
          setQuickRoom('');
          setQuickProf('');
          setQuickSpanPeriods(1);
        } else {
          const extractedSlot: ExtractedTimetableSlot = {
            day: quickDay,
            period: quickPeriod,
            spanPeriods: quickSpanPeriods,
            rawTitle: cleanTitle,
            rawProfessor: quickProf.trim() || '担当教員',
            rawRoom: quickRoom.trim() || '未定',
            credits: Number(quickCredits) || 2,
          };
          const appended = matchExtractedSlotsToCatalog([extractedSlot], []);
          setReviewItems((prev) => [...prev, ...appended]);
          setQuickTitle('');
          setQuickRoom('');
          setQuickProf('');
          setQuickSpanPeriods(1);
          setStatusNote(`「${cleanTitle}」（${DAY_LABELS_WITH_SAT[quickDay]}曜${formatCoursePeriodLabel({ period: quickPeriod, spanPeriods: quickSpanPeriods })}）を登録候補に追加しました。`);
        }
      }}
      className="p-3.5 rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">手入力で追加</span>
        <span className="font-num text-[11px] font-bold text-ink-secondary">
          {DAY_LABELS_WITH_SAT[quickDay]}曜 {formatCoursePeriodLabel({ period: quickPeriod, spanPeriods: quickSpanPeriods })}
        </span>
      </div>
      <input
        type="text"
        value={quickTitle}
        onChange={(e) => setQuickTitle(e.target.value)}
        placeholder="授業名"
        className="min-h-[44px] w-full px-3 py-2.5 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[13px] font-bold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
      />
      <div className="grid grid-cols-3 gap-1.5">
        <select
          value={quickDay}
          onChange={(e) => setQuickDay(Number(e.target.value))}
          aria-label="曜日"
          className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-2 py-2 text-[12px] font-bold text-[var(--kn-text-primary)]"
        >
          {DAY_LABELS_WITH_SAT.map((d, di) => (
            <option key={d} value={di}>{d}曜</option>
          ))}
        </select>
        <select
          value={quickPeriod}
          onChange={(e) => setQuickPeriod(Number(e.target.value))}
          aria-label="開始時限"
          className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-2 py-2 text-[12px] font-bold text-[var(--kn-text-primary)]"
        >
          {[1, 2, 3, 4, 5, 6, 7].map((p) => (
            <option key={p} value={p}>{p}限</option>
          ))}
        </select>
        <select
          value={quickSpanPeriods}
          onChange={(e) => setQuickSpanPeriods(Number(e.target.value))}
          aria-label="連続コマ数"
          className="min-h-[44px] min-w-[44px] bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-2 py-2 text-[12px] font-bold text-[var(--kn-text-primary)]"
        >
          <option value={1}>1コマ</option>
          <option value={2}>2コマ連続</option>
          <option value={3}>3コマ連続</option>
        </select>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <input
          type="text"
          value={quickRoom}
          onChange={(e) => setQuickRoom(e.target.value)}
          placeholder="教室"
          className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
        />
        <input
          type="text"
          value={quickProf}
          onChange={(e) => setQuickProf(e.target.value)}
          placeholder="担当教員"
          className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
        />
        <input
          type="number"
          min={1}
          max={8}
          value={quickCredits}
          onChange={(e) => setQuickCredits(Number(e.target.value) || 2)}
          placeholder="単位"
          className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
        />
      </div>
      <button
        type="submit"
        disabled={!quickTitle.trim()}
        className="min-h-[44px] w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] disabled:bg-[var(--kn-border-subtle)] disabled:text-[var(--kn-text-secondary)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
      >
        Plan {activePlan} にそのまま追加
      </button>
    </form>
  );
}
