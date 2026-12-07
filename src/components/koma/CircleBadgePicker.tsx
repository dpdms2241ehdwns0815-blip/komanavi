'use client';

import React from 'react';
import {
  CIRCLE_BADGE_OPTIONS,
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
  blue: { hex: '#3B82F6', name: 'ブルー' },
  green: { hex: '#10B981', name: 'グリーン' },
  yellow: { hex: '#EAB308', name: 'イエロー' },
  amber: { hex: '#F59E0B', name: 'アンバー' },
  purple: { hex: '#8B5CF6', name: 'パープル' },
  pink: { hex: '#EC4899', name: 'ピンク' },
  neutral: { hex: '#71717A', name: 'グレー' },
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
  const activeDotHex = TONE_DOT_COLORS[tone]?.hex ?? '#71717A';

  return (
    <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-[11.5px] font-bold text-[#111111]">{title}</span>
          {enabled && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#52525B] truncate">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: activeDotHex }}
                aria-hidden="true"
              />
              <span className="truncate">{previewLabel}</span>
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onToggleEnabled(!enabled)}
          className={`px-3 py-1 rounded-full text-[10.5px] font-bold border shrink-0 smooth-tap ${
            enabled
              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
              : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
          }`}
        >
          {enabled ? 'ON' : 'OFF'}
        </button>
      </div>

      {enabled && (
        <div className="space-y-2 pt-2 border-t border-[#E4E4E7]">
          <div className="flex items-center gap-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] px-2.5 py-2 focus-within:border-[#111111]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#111111] shrink-0" aria-hidden="true" />
            <input
              type="text"
              maxLength={14}
              value={label}
              onChange={(e) => onChangeLabel(e.target.value)}
              placeholder="直接入力（例: 新歓中 / 文化系 / ゼミ）"
              className="flex-1 min-w-0 bg-transparent text-[11.5px] text-[#111111] placeholder:text-[#A1A1AA] outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[10px] font-semibold text-[#71717A]">ドットの色</span>
            <div className="flex items-center gap-2.5">
              {CIRCLE_BADGE_OPTIONS.map((opt) => {
                const dot = TONE_DOT_COLORS[opt.tone] ?? { hex: '#71717A', name: opt.label };
                const selected = tone === opt.tone;
                return (
                  <button
                    key={opt.tone}
                    type="button"
                    aria-label={dot.name}
                    title={dot.name}
                    onClick={() => onChangeTone(opt.tone)}
                    className={`w-4 h-4 rounded-full transition smooth-tap ${
                      selected ? 'ring-2 ring-[#111111] ring-offset-2 scale-110' : 'opacity-80 hover:opacity-100'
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
