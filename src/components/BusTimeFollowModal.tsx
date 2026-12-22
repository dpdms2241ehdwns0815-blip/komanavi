'use client';

import React, { useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
  computeDailyBusTriggerClock,
  type DailyBusFollow,
  type DailyBusLeadMinutes,
} from '@/lib/busDepartureReminders';
import type { ShuttleDirection, ShuttleScheduleAccuracy } from '@/lib/campusShuttleTimetable';
import { useOverlayLock } from '@/lib/overlayNavigation';

export interface BusTimeFollowDraft {
  routeId: string;
  routeName: string;
  direction: ShuttleDirection;
  origin: string;
  destination: string;
  depTimeStr: string;
  arrivalTimeStr: string;
  scheduleAccuracy: ShuttleScheduleAccuracy;
}

interface BusTimeFollowModalProps {
  draft: BusTimeFollowDraft | null;
  existingFollow: DailyBusFollow | null;
  busy?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirmFollow: (leadMinutes: DailyBusLeadMinutes) => void | Promise<void>;
  onUnfollow: () => void | Promise<void>;
}

const DAILY_LEAD_OPTIONS: ReadonlyArray<{ value: DailyBusLeadMinutes; label: string }> = [
  { value: 0, label: '定刻' },
  { value: 5, label: '5分前' },
  { value: 10, label: '10分前' },
  { value: 15, label: '15分前' },
];

/**
 * Clean centered modal for configuring a daily bus departure notification.
 */
export function BusTimeFollowModal({
  draft,
  existingFollow,
  busy = false,
  errorMessage = null,
  onCancel,
  onConfirmFollow,
  onUnfollow,
}: BusTimeFollowModalProps) {
  const active = Boolean(draft);
  useOverlayLock(active, onCancel);

  const [leadMinutes, setLeadMinutes] = useState<DailyBusLeadMinutes>(
    existingFollow?.leadMinutes ?? 5
  );

  useEffect(() => {
    if (!draft) return;
    setLeadMinutes(existingFollow?.leadMinutes ?? 5);
  }, [draft, existingFollow]);

  if (!draft) return null;

  const cleanRoute = draft.routeName.replace(/（[^）]*）/g, '').trim() || draft.routeName;
  const triggerClock = computeDailyBusTriggerClock(draft.depTimeStr, leadMinutes);
  const triggerTimeLabel =
    'error' in triggerClock ? draft.depTimeStr : triggerClock.triggerTimeStr;
  const directionLabel = draft.direction === 'inbound' ? '復路' : '往路';
  const hasArrival = Boolean(draft.arrivalTimeStr && draft.arrivalTimeStr !== draft.depTimeStr);
  const isUnchangedExisting = Boolean(
    existingFollow && existingFollow.leadMinutes === leadMinutes
  );

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${draft.depTimeStr}発のバス毎日通知設定`}
        className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-[80] flex items-center justify-center p-4"
      >
        <div onClick={onCancel} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div className="relative w-full max-w-[320px] bg-[var(--kn-surface)] rounded-[24px] p-5 space-y-4 shadow-[var(--kn-shadow-sheet)] anim-pop">
          {/* Centered Hero */}
          <div className="text-center space-y-1.5">
            <div
              className={`w-11 h-11 mx-auto rounded-2xl flex items-center justify-center ${
                existingFollow
                  ? 'bg-[#E8F3FF] text-[var(--kn-brand)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
              }`}
            >
              <AppIcon name="bell" className="w-5 h-5" />
            </div>

            <p className="text-[12px] font-medium text-[var(--kn-text-secondary)] truncate px-1 pt-0.5">
              {cleanRoute} · {directionLabel}
            </p>

            <div className="flex items-baseline justify-center gap-1.5">
              <span className="font-num tabular-nums text-[32px] font-extrabold text-[var(--kn-text-primary)] leading-none tracking-tight">
                {draft.depTimeStr}
              </span>
              <span className="text-[14px] font-bold text-[var(--kn-text-secondary)]">発</span>
              {hasArrival && (
                <span className="font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-muted)] whitespace-nowrap">
                  → {draft.arrivalTimeStr}着
                </span>
              )}
            </div>

            <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug pt-0.5">
              {existingFollow
                ? '毎日通知を設定中です'
                : 'この便の毎日通知を設定しますか？'}
            </h3>
          </div>

          {/* Timing Selector */}
          <div className="rounded-[16px] bg-[var(--kn-bg)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                通知する時間
              </span>
              <span className="font-num tabular-nums text-[13px] font-extrabold text-[var(--kn-brand)] whitespace-nowrap">
                毎日 {triggerTimeLabel}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-[12px] bg-[var(--kn-surface)]">
              {DAILY_LEAD_OPTIONS.map((opt) => {
                const selected = leadMinutes === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    disabled={busy}
                    onClick={() => setLeadMinutes(opt.value)}
                    className={`min-h-[34px] px-1 rounded-[9px] font-num text-[12px] font-bold whitespace-nowrap transition-colors kn-press ${
                      selected
                        ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="rounded-[12px] bg-[#FFEEEE] px-3 py-2 text-[12px] font-semibold text-[#D22030] text-center"
            >
              {errorMessage}
            </p>
          )}

          {/* Action Buttons */}
          {existingFollow ? (
            <div className="grid grid-cols-2 gap-2">
              {isUnchangedExisting ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onCancel}
                    className="min-h-[44px] py-2.5 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-semibold whitespace-nowrap transition-colors kn-press"
                  >
                    閉じる
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onUnfollow()}
                    className="min-h-[44px] py-2.5 rounded-[14px] bg-[#FFEEEE] hover:bg-[#FFE0E0] text-[#D22030] text-[13px] font-bold whitespace-nowrap disabled:opacity-45 transition-colors kn-press"
                  >
                    {busy ? '処理中...' : '通知を解除'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onUnfollow()}
                    className="min-h-[44px] py-2.5 rounded-[14px] bg-[#FFEEEE] hover:bg-[#FFE0E0] text-[#D22030] text-[13px] font-semibold whitespace-nowrap disabled:opacity-45 transition-colors kn-press"
                  >
                    解除する
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onConfirmFollow(leadMinutes)}
                    className="min-h-[44px] py-2.5 rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold whitespace-nowrap disabled:opacity-45 transition-colors kn-press"
                  >
                    {busy ? '保存中...' : '時間を変更'}
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="min-h-[44px] py-2.5 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-semibold whitespace-nowrap transition-colors kn-press"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onConfirmFollow(leadMinutes)}
                className="min-h-[44px] py-2.5 rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold whitespace-nowrap disabled:opacity-45 transition-colors kn-press"
              >
                {busy ? '設定中...' : '通知を設定'}
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
