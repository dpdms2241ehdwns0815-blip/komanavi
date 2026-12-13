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

const TONE_DOT_COLORS: Record<CircleBadgeTone, { hex: string; name: string }> = {
  blue: { hex: '#0055FE', name: 'ブルー' },
  green: { hex: '#03B26C', name: 'グリーン' },
  yellow: { hex: '#FFC342', name: 'イエロー' },
  amber: { hex: '#FE9800', name: 'アンバー' },
  purple: { hex: '#A234C7', name: 'パープル' },
  pink: { hex: '#F04452', name: 'ピンク' },
  neutral: { hex: '#6B7684', name: 'グレー' },
};

/** Clean dot-only Circle Badge editor: colored dots for tone + unified black-dot direct input. */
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
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-[11.5px] font-bold text-ink-primary">{title}</span>
          {enabled && (
            <span className={`kn-tag px-2.5 py-0.5 truncate ${getCircleBadgeClass(tone)}`}>{previewLabel}</span>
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
              placeholder="直接入力（例: 新歓中 / 文化系 / ゼミ）"
              className="flex-1 min-w-0 bg-transparent text-[11.5px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[10px] font-semibold text-[var(--kn-text-muted)]">ドットの色</span>
            <div className="flex items-center gap-2.5">
              {CIRCLE_BADGE_OPTIONS.map((opt) => {
                const dot = TONE_DOT_COLORS[opt.tone] ?? { hex: '#6B7684', name: opt.label };
                const selected = tone === opt.tone;
                return (
                  <button
                    key={opt.tone}
                    type="button"
                    aria-label={dot.name}
                    title={dot.name}
                    onClick={() => onChangeTone(opt.tone)}
                    className={`w-4 h-4 rounded-full transition smooth-tap ${
                      selected ? 'ring-2 ring-[#191F28] ring-offset-2 scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: dot.hex }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
