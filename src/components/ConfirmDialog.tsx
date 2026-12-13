'use client';

import React from 'react';
import { ModalPortal } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '実行する',
  cancelLabel = 'キャンセル',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useOverlayLock(open, onCancel);

  if (!open) return null;

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-[80] flex items-center justify-center p-5">
        <div onClick={onCancel} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-modal-autofocus="true"
          tabIndex={-1}
          className="relative w-full max-w-[330px] bg-[#FFFFFF] rounded-[26px] p-5 shadow-[0_20px_50px_rgba(25,31,40,0.16)] anim-pop space-y-3"
        >
          <h3 className="text-[16px] font-bold tracking-[-0.015em] text-ink-primary leading-snug">{title}</h3>
          <p className="text-[12.5px] text-[var(--kn-text-muted)] leading-relaxed whitespace-pre-line">{message}</p>
          <div className="grid grid-cols-2 gap-2 pt-1.5">
            <button
              type="button"
              onClick={onCancel}
              className="py-2.5 rounded-[14px] bg-surface-subtle hover:bg-[#E5E8EB] text-[13px] font-semibold text-[#333D4B] smooth-tap"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`py-2.5 rounded-[14px] text-[13px] font-bold smooth-tap ${
                danger ? 'bg-[#F04452] text-[#FFFFFF]' : 'bg-[#191F28] text-[#FFFFFF]'
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
