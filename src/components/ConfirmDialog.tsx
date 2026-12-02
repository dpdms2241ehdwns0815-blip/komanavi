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
        <div onClick={onCancel} className="absolute inset-0 bg-[#111111]/40 backdrop-blur-[2px] anim-fade" />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="relative w-full max-w-[340px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-2xl anim-pop space-y-3.5"
        >
          <h3 className="text-[15px] font-bold text-[#111111] leading-snug">{title}</h3>
          <p className="text-[12px] text-[#71717A] leading-relaxed whitespace-pre-line">{message}</p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] smooth-tap"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`py-2.5 rounded-2xl text-[12px] font-bold smooth-tap ${
                danger ? 'bg-[#EF4444] text-[#FFFFFF]' : 'bg-[#111111] text-[#FFFFFF]'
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
