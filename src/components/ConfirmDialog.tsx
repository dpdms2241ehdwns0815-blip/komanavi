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
        <div onClick={onCancel} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="relative w-full max-w-[330px] bg-[#FFFFFF] rounded-[26px] p-5 shadow-[0_20px_50px_rgba(17,17,17,0.16)] anim-pop space-y-3"
        >
          <h3 className="text-[16px] font-bold tracking-[-0.015em] text-[#111111] leading-snug">{title}</h3>
          <p className="text-[12.5px] text-[#71717A] leading-relaxed whitespace-pre-line">{message}</p>
          <div className="grid grid-cols-2 gap-2 pt-1.5">
            <button
              type="button"
              onClick={onCancel}
              className="py-2.5 rounded-[14px] bg-[#F4F4F5] hover:bg-[#EAEAEF] text-[13px] font-semibold text-[#3F3F46] smooth-tap"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`py-2.5 rounded-[14px] text-[13px] font-bold smooth-tap ${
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
