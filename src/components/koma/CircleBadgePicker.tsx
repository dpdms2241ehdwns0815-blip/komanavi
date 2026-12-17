'use client';

import React from 'react';
import {
  CIRCLE_BADGE_OPTIONS,
  getCircleBadgeClass,
  type CircleBadgeTone,
} from '@/lib/campusGroups';

interface CircleBadgePickerProps {
  enabled: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  label: string;
  onChangeLabel: (label: string) => void;
  tone: CircleBadgeTone;
  onChangeTone: (tone: CircleBadgeTone) => void;
  title?: string;
}

export function CircleBadgePicker({
  enabled,
  onToggleEnabled,
  label,
  onChangeLabel,
  tone,
  onChangeTone,
  title = 'サークルバッジ',
}: CircleBadgePickerProps) {
  const previewLabel = label.trim().slice(0, 14) || 'サークル';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2 flex-wrap">
          <span className="text-[14px] font-medium text-[var(--kn-text-primary)] whitespace-nowrap">
            {title}
          </span>
          {enabled && (
            <span className={`kn-tag px-2.5 py-0.5 shrink-0 whitespace-nowrap ${getCircleBadgeClass(tone)}`}>
              {previewLabel}
            </span>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={title}
          onClick={() => onToggleEnabled(!enabled)}
          className={`relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[2px] transition-colors smooth-tap ${
            enabled ? 'bg-[#34C759]' : 'bg-[#D1D6DB]'
          }`}
        >
          <span
            className={`inline-block h-[22px] w-[22px] rounded-full bg-[#FFFFFF] shadow-sm transition-transform duration-200 ${
              enabled ? 'translate-x-[20px]' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2.5">
          <input
            type="text"
            maxLength={14}
            value={label}
            onChange={(e) => onChangeLabel(e.target.value)}
            placeholder="バッジ名を入力"
            className="w-full rounded-xl bg-[var(--kn-surface-subtle)] px-3 py-2 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-1 focus:ring-[var(--kn-brand)]"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[var(--kn-text-secondary)] shrink-0">カラー</span>
            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {CIRCLE_BADGE_OPTIONS.map((opt) => (
                <button
                  key={opt.tone}
                  type="button"
                  aria-pressed={tone === opt.tone}
                  onClick={() => onChangeTone(opt.tone)}
                  className={`${opt.cls} rounded-lg px-2.5 py-1.5 text-[12px] font-semibold aria-pressed:ring-1 aria-pressed:ring-current transition-colors smooth-tap`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
