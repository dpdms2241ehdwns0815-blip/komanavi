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
      <div className="absolute inset-0 z-[80] flex items-center justify-center p-4">
        <div onClick={onCancel} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-modal-autofocus="true"
          tabIndex={-1}
          className="relative w-full max-w-[332px] bg-[var(--kn-surface)] rounded-[var(--kn-radius-sheet)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3"
        >
          <h3 className="kn-title break-words">{title}</h3>
          <p className="text-[13px] text-[var(--kn-text-secondary)] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{message}</p>
          <div className="grid grid-cols-2 gap-2 pt-1.5">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[44px] py-2.5 px-3 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[13px] font-semibold text-[var(--kn-text-primary)] [overflow-wrap:anywhere] transition-colors kn-press"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`min-h-[44px] py-2.5 px-3 rounded-[14px] text-[13px] font-bold [overflow-wrap:anywhere] kn-press ${
                danger
                  ? 'bg-[var(--kn-status-danger)] hover:opacity-90 text-[var(--kn-brand-ink)] transition-opacity'
                  : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] transition-colors'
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
