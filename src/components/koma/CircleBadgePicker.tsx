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
    <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
          <span className="text-[14px] font-medium text-ink-primary whitespace-nowrap">{title}</span>
          {enabled && (
            <span className={`kn-tag px-2.5 py-0.5 shrink-0 whitespace-nowrap ${getCircleBadgeClass(tone)}`}>{previewLabel}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onToggleEnabled(!enabled)}
          className={`px-3 py-1 kn-control text-[11px] font-bold border shrink-0 smooth-tap ${
            enabled
              ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
              : 'bg-[#FFFFFF] border-line-subtle text-ink-primary'
          }`}
        >
          {enabled ? 'ON' : 'OFF'}
        </button>
      </div>

      {enabled && (
        <div className="space-y-2 pt-2 border-t border-line-subtle">
          <div className="flex items-center gap-2 rounded-xl bg-[#FFFFFF] border border-line-subtle px-2.5 py-2 focus-within:border-[#191F28]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#191F28] shrink-0" aria-hidden="true" />
            <input
              type="text"
              maxLength={14}
              value={label}
              onChange={(e) => onChangeLabel(e.target.value)}
              placeholder="例　新歓中"
              className="flex-1 min-w-0 bg-transparent text-[15px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[13px] font-medium text-ink-secondary">色</span>
            <div className="flex items-center gap-2">
              {CIRCLE_BADGE_OPTIONS.map(opt => (
                <button key={opt.tone} type="button" aria-pressed={tone === opt.tone}
                  onClick={() => onChangeTone(opt.tone)}
                  className={opt.cls + ' rounded-xl px-3 py-2 text-[13px] font-semibold aria-pressed:ring-1 aria-pressed:ring-current'}>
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
