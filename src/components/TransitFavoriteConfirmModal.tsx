'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';

export interface PendingTransitFavoriteDraft {
  kind: 'station' | 'line';
  value: string;
}

interface TransitFavoriteConfirmModalProps {
  draft: PendingTransitFavoriteDraft | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Confirmation popup displayed before adding a station or rail line to favorites. */
export function TransitFavoriteConfirmModal({
  draft,
  onCancel,
  onConfirm,
}: TransitFavoriteConfirmModalProps) {
  if (!draft) return null;
  const kindLabel = draft.kind === 'station' ? '利用駅' : '対象路線';
  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="お気に入り駅・路線の追加確認"
        className="absolute inset-0 z-[70] flex items-center justify-center p-5"
      >
        <div onClick={onCancel} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div className="relative w-full max-w-[332px] bg-[var(--kn-surface)] rounded-[24px] p-5 space-y-3.5 shadow-[var(--kn-shadow-sheet)] anim-pop">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 text-[var(--kn-text-primary)]">
              <AppIcon name={draft.kind === 'station' ? 'pin' : 'train'} className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] leading-snug">
                「{draft.value}」を追加しますか？
              </h3>
              <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1 leading-relaxed">
                対応している{kindLabel}に登録すると、遅延・運転見合わせ情報を取得できた場合にプッシュ通知でお知らせします。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={onCancel}
              className="py-2.5 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-semibold transition-colors smooth-tap"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="py-2.5 rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
            >
              追加する
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
