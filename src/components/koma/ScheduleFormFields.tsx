'use client';

import React, { useState } from 'react';

const MONTH_OPTIONS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'] as const;
const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => String(i + 1));
const WEEKDAY_OPTIONS = ['月', '火', '水', '木', '金', '土', '日'] as const;
const TIME_PRESETS = [
  '10:40〜12:10（2限）',
  '12:15〜13:00（昼休み）',
  '13:00〜14:30（3限）',
  '14:40〜16:10（4限）',
  '16:20〜17:50（5限）',
  '18:00〜19:30（放課後）',
  '時間相談',
  '直接入力',
] as const;
const CAPACITY_OPTIONS = [3, 4, 5, 6, 8, 10, 15, 20, 30] as const;

interface ScheduleFormFieldsProps {
  title: string;
  onChangeTitle: (v: string) => void;
  titlePlaceholder: string;
  dateMonth: string;
  onChangeDateMonth: (v: string) => void;
  dateDay: string;
  onChangeDateDay: (v: string) => void;
  dateWeekday: string;
  onChangeDateWeekday: (v: string) => void;
  timeLabel: string;
  onChangeTimeLabel: (v: string) => void;
  maxParticipants: number;
  onChangeMaxParticipants: (v: number) => void;
  location: string;
  onChangeLocation: (v: string) => void;
  locationPlaceholder?: string;
}

/** Shared selector-first schedule / meetup form used across Club Detail and Chat modals. */
export function ScheduleFormFields({
  title,
  onChangeTitle,
  titlePlaceholder,
  dateMonth,
  onChangeDateMonth,
  dateDay,
  onChangeDateDay,
  dateWeekday,
  onChangeDateWeekday,
  timeLabel,
  onChangeTimeLabel,
  maxParticipants,
  onChangeMaxParticipants,
  location,
  onChangeLocation,
  locationPlaceholder = '場所を入力（例: 中央図書館 2F ラウンジ）',
}: ScheduleFormFieldsProps) {
  const isPresetTime = TIME_PRESETS.slice(0, -1).includes(timeLabel as (typeof TIME_PRESETS)[number]);
  const [customTimeMode, setCustomTimeMode] = useState(!isPresetTime && Boolean(timeLabel));
  const selectedTimeValue = customTimeMode || !isPresetTime ? '直接入力' : timeLabel;

  return (
    <div className="space-y-3.5">
      <div className="space-y-1.5">
        <label className="block text-[12px] font-semibold text-ink-secondary">予定タイトル</label>
        <input
          type="text"
          maxLength={40}
          value={title}
          onChange={(e) => onChangeTitle(e.target.value)}
          placeholder={titlePlaceholder}
          className="w-full rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3.5 py-2.5 text-[13.5px] text-ink-primary placeholder:text-[#8B95A1] outline-none transition"
        />
      </div>

      <div className="space-y-1.5">
        <label className="block text-[12px] font-semibold text-ink-secondary">日付 · 曜日</label>
        <div className="grid grid-cols-3 gap-2">
          <select
            aria-label="月"
            value={dateMonth}
            onChange={(e) => onChangeDateMonth(e.target.value)}
            className="rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2.5 text-[13px] font-semibold text-ink-primary outline-none transition"
          >
            {MONTH_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            aria-label="日"
            value={dateDay}
            onChange={(e) => onChangeDateDay(e.target.value)}
            className="rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2.5 text-[13px] font-semibold text-ink-primary outline-none transition"
          >
            {DAY_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {d}日
              </option>
            ))}
          </select>
          <select
            aria-label="曜日"
            value={dateWeekday}
            onChange={(e) => onChangeDateWeekday(e.target.value)}
            className="rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2.5 text-[13px] font-semibold text-ink-primary outline-none transition"
          >
            {WEEKDAY_OPTIONS.map((w) => (
              <option key={w} value={w}>
                {w}曜
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <label className="block text-[12px] font-semibold text-ink-secondary">時刻</label>
          <select
            aria-label="時刻"
            value={selectedTimeValue}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '直接入力') {
                setCustomTimeMode(true);
                onChangeTimeLabel('');
              } else {
                setCustomTimeMode(false);
                onChangeTimeLabel(val);
              }
            }}
            className="w-full rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2.5 text-[13px] font-semibold text-ink-primary outline-none transition"
          >
            {TIME_PRESETS.map((tp) => (
              <option key={tp} value={tp}>
                {tp}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[12px] font-semibold text-ink-secondary">募集人数</label>
          <select
            aria-label="募集人数"
            value={CAPACITY_OPTIONS.includes(maxParticipants as (typeof CAPACITY_OPTIONS)[number]) ? maxParticipants : 6}
            onChange={(e) => onChangeMaxParticipants(Number(e.target.value) || 6)}
            className="w-full rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2.5 text-[13px] font-num font-semibold text-ink-primary outline-none transition"
          >
            {CAPACITY_OPTIONS.map((cap) => (
              <option key={cap} value={cap}>
                {cap}名
              </option>
            ))}
          </select>
        </div>
      </div>

      {customTimeMode && (
        <input
          type="text"
          maxLength={24}
          value={timeLabel}
          onChange={(e) => onChangeTimeLabel(e.target.value)}
          placeholder="時間を入力（例: 15:00〜16:30）"
          className="w-full rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3.5 py-2.5 text-[13px] text-ink-primary placeholder:text-[#8B95A1] outline-none transition"
        />
      )}

      <div className="space-y-1.5">
        <label className="block text-[12px] font-semibold text-ink-secondary">集合場所</label>
        <input
          type="text"
          maxLength={48}
          value={location}
          onChange={(e) => onChangeLocation(e.target.value)}
          placeholder={locationPlaceholder}
          className="w-full rounded-[14px] bg-surface-subtle focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3.5 py-2.5 text-[13px] text-ink-primary placeholder:text-[#8B95A1] outline-none transition"
        />
      </div>
    </div>
  );
}
