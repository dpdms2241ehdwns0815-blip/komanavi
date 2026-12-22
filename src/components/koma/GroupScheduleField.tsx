'use client';

import { useEffect } from 'react';
import { meetupDate } from '@/lib/meetupDate';
import { weekdays, modes, type Mode, parseDraft, groupSchedule } from '@/lib/groupSchedule';

export function GroupScheduleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { mode, selection, start, end, legacy } = parseDraft(value);
  const today = meetupDate().iso;

  const update = (next: Mode, days = selection, from = start, to = end) =>
    onChange(next === 'free' ? '' : ['schedule', next, days, from, to].join('|'));

  // Prevent stale draft dates from earlier days triggering native past-date validation tooltips
  useEffect(() => {
    if (mode === 'once' && selection && selection < today) {
      onChange(['schedule', 'once', today, start, end].join('|'));
    }
  }, [mode, selection, today, start, end, onChange]);

  const result = groupSchedule(value, today);
  const safeDateValue = mode === 'once' && (!selection || selection < today) ? today : selection;

  return (
    <fieldset className="kn-schedule min-w-0">
      <legend className="sr-only">活動日時</legend>

      <div className="flex items-center justify-between gap-3 py-3">
        <span className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0">活動日時</span>
        <div className="kn-schedule-modes">
          {(Object.keys(modes) as Mode[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === mode}
              onClick={() => {
                if (key !== mode || legacy) update(key, key === 'once' ? today : '');
              }}
            >
              {modes[key]}
            </button>
          ))}
        </div>
      </div>

      {legacy && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="mb-2.5 px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[12px] font-medium text-[var(--kn-text-secondary)]"
        >
          {legacy} ×
        </button>
      )}

      {mode === 'once' && (
        <label className="flex items-center justify-between gap-3 py-3 border-t border-[var(--kn-border-subtle)]">
          <span className="text-[14px] font-medium text-[var(--kn-text-secondary)] shrink-0">日付</span>
          <input
            type="date"
            aria-label="活動日"
            min={today}
            value={safeDateValue}
            onChange={(e) => update(mode, e.target.value)}
            className="h-[42px] min-w-[164px] px-3 rounded-[10px] bg-[var(--kn-surface-subtle)] border border-transparent text-[14px] font-medium font-num text-[var(--kn-text-primary)] text-left outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
          />
        </label>
      )}

      {mode === 'weekly' && (
        <div className="py-3 border-t border-[var(--kn-border-subtle)] space-y-2.5">
          <span className="block text-[13px] font-medium text-[var(--kn-text-secondary)]">曜日を選択</span>
          <div className="kn-weekdays !py-0">
            {weekdays.map((day) => (
              <button
                key={day}
                type="button"
                aria-label={day + '曜日'}
                aria-pressed={selection.includes(day)}
                onClick={() =>
                  update(mode, selection.includes(day) ? selection.replace(day, '') : selection + day)
                }
                className="text-[13px] font-semibold transition-colors smooth-tap"
              >
                {day}
              </button>
            ))}
          </div>
        </div>
      )}

      {mode !== 'free' && (
        <div className="py-3 border-t border-[var(--kn-border-subtle)] space-y-2.5">
          <span className="block text-[14px] font-medium text-[var(--kn-text-secondary)]">
            時間（任意）
          </span>
          <div className="flex items-center gap-2">
            <input
              type="time"
              aria-label="開始時刻"
              value={start}
              onChange={(e) => update(mode, selection, e.target.value)}
              className="flex-1 min-w-0 h-[42px] px-3 rounded-[10px] bg-[var(--kn-surface-subtle)] border border-transparent text-[14px] font-medium font-num text-[var(--kn-text-primary)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <span aria-hidden="true" className="text-[13px] text-[var(--kn-text-muted)] shrink-0">
              〜
            </span>
            <input
              type="time"
              aria-label="終了時刻"
              value={end}
              onChange={(e) => update(mode, selection, start, e.target.value)}
              className="flex-1 min-w-0 h-[42px] px-3 rounded-[10px] bg-[var(--kn-surface-subtle)] border border-transparent text-[14px] font-medium font-num text-[var(--kn-text-primary)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
          </div>
          {(result.label || result.error) && (
            <p
              aria-live="polite"
              className={`text-[12px] font-medium leading-snug ${
                result.error ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-text-muted)]'
              }`}
            >
              {result.error || result.label}
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
