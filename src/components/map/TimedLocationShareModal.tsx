'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { TossActionPopup } from '@/components/TossActionPopup';
import {
  TIMED_LOCATION_DURATION_OPTIONS,
  formatTimedLocationRemaining,
  type TimedLocationDurationMinutes,
  type TimedLocationShareStatus,
} from '@/lib/timedLocationShare';

interface TimedLocationShareModalProps {
  open: boolean;
  campusLabel: string;
  radiusLabel: string;
  selectedDuration: TimedLocationDurationMinutes;
  onSelectDuration: (duration: TimedLocationDurationMinutes) => void;
  starting: boolean;
  onConfirm: (duration: TimedLocationDurationMinutes) => void;
  onClose: () => void;
}

/**
 * Prominent Disclosure & timed foreground location duration picker modal.
 * Shared verbatim by MapChapter and MyPageOverlay so location opt-in works identically everywhere.
 */
export function TimedLocationShareModal({
  open,
  campusLabel,
  radiusLabel,
  selectedDuration,
  onSelectDuration,
  starting,
  onConfirm,
  onClose,
}: TimedLocationShareModalProps) {
  if (!open) return null;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[88] flex items-center justify-center p-5"
        onClick={() => {
          if (!starting) onClose();
        }}
      >
        <div className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="時間指定で位置を共有"
          onClick={(e) => e.stopPropagation()}
          className="relative w-full min-w-0 max-w-[336px] max-h-[calc(100dvh-3rem)] overflow-x-hidden overflow-y-auto rounded-[24px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[0_20px_50px_rgba(25,31,40,0.24)] p-4 anim-pop"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="kn-title">
                時間指定で位置を共有
              </h2>
              <p className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--kn-text-muted)] max-w-full">
                <AppIcon name="pinOutline" className="w-3.5 h-3.5 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{campusLabel || 'キャンパス'}周辺 · 半径{radiusLabel}</span>
              </p>
            </div>
            <button
              type="button"
              aria-label="閉じる"
              disabled={starting}
              onClick={onClose}
              className="w-[44px] h-[44px] -mr-1 -mt-1 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>

          {/* Clean Segmented Duration Control */}
          <div className="mt-4">
            <div className="p-1 rounded-2xl bg-[var(--kn-surface-subtle)] grid grid-cols-3 gap-1">
              {TIMED_LOCATION_DURATION_OPTIONS.map((opt) => {
                const active = selectedDuration === opt.minutes;
                return (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => onSelectDuration(opt.minutes)}
                    aria-pressed={active}
                    className={`min-w-[44px] h-[44px] py-2 px-2 rounded-xl text-[13px] flex items-center justify-center transition-colors smooth-tap ${
                      active
                        ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[0_2px_8px_rgba(25,31,40,0.08)]'
                        : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] font-semibold'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scannable Prominent Disclosure Items */}
          <ul className="mt-4 space-y-2.5 border-t border-[var(--kn-border-subtle)] pt-3.5 text-[12px] leading-[1.55] text-[var(--kn-text-secondary)]">
            <li className="flex items-start gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] mt-[7px] shrink-0" />
              <div className="min-w-0 flex-1 break-words [word-break:normal] [overflow-wrap:anywhere]">
                <div className="font-semibold text-[var(--kn-text-primary)]">画面を閉じても自動更新</div>
                <div>設定時間までキャンパス周辺の現在地を更新します。</div>
              </div>
            </li>
            <li className="flex items-start gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] mt-[7px] shrink-0" />
              <div className="min-w-0 flex-1 break-words [word-break:normal] [overflow-wrap:anywhere]">
                <div className="font-semibold text-[var(--kn-text-primary)]">通知から停止</div>
                <div>共有中は通知バーに表示され、すぐ止められます。</div>
              </div>
            </li>
            <li className="flex items-start gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] mt-[7px] shrink-0" />
              <div className="min-w-0 flex-1 break-words [word-break:normal] [overflow-wrap:anywhere]">
                <div className="font-semibold text-[var(--kn-text-primary)]">自動で終了</div>
                <div>時間終了またはキャンパス外で自動停止します。</div>
              </div>
            </li>
          </ul>

          {/* Single Clear Brand CTA */}
          <div className="mt-5">
            <button
              type="button"
              disabled={starting}
              onClick={() => onConfirm(selectedDuration)}
              className="w-full h-12 py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold flex items-center justify-center disabled:opacity-50 transition-colors smooth-tap"
            >
              {starting
                ? '開始中...'
                : `${TIMED_LOCATION_DURATION_OPTIONS.find((o) => o.minutes === selectedDuration)?.label ?? '1時間'}、位置を共有する`}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

interface TimedLocationControlPopupProps {
  open: boolean;
  campusLabel: string;
  timedShareActive: boolean;
  timedStatus: TimedLocationShareStatus | null;
  tickNow: number;
  onExtend: (duration: TimedLocationDurationMinutes) => void;
  onStop: () => void;
  onClose: () => void;
}

export function TimedLocationControlPopup({
  open,
  campusLabel,
  timedShareActive,
  timedStatus,
  tickNow,
  onExtend,
  onStop,
  onClose,
}: TimedLocationControlPopupProps) {
  return (
    <TossActionPopup
      open={open}
      title="時間指定の位置共有"
      subtitle={
        timedShareActive && timedStatus
          ? `${campusLabel}周辺 · ${formatTimedLocationRemaining(timedStatus.expiresAtMs, tickNow)}`
          : `${campusLabel}周辺`
      }
      actions={[
        ...TIMED_LOCATION_DURATION_OPTIONS.map((opt) => ({
          key: `dur_${opt.minutes}`,
          label: `今から${opt.label}共有する`,
          onClick: () => onExtend(opt.minutes),
        })),
        {
          key: 'stop',
          label: '位置共有を停止する',
          tone: 'danger' as const,
          onClick: onStop,
        },
      ]}
      onClose={onClose}
    />
  );
}
