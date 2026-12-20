'use client';

import React from 'react';
import { ModalPortal } from '@/components/ModalPortal';

export interface TossActionPopupItem {
  key: string;
  label: string;
  badge?: string;
  tone?: 'default' | 'accent' | 'danger' | 'warning';
  disabled?: boolean;
  onClick: () => void;
}

interface TossActionPopupProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  badge?: string;
  topSlot?: React.ReactNode;
  actions: TossActionPopupItem[];
  extraRowsSlot?: React.ReactNode;
  footerNote?: string;
  cancelLabel?: string;
  dataAttr?: Record<string, string>;
  onClose: () => void;
}

export function TossActionPopup({
  open,
  title,
  subtitle,
  badge,
  topSlot,
  actions,
  extraRowsSlot,
  footerNote,
  cancelLabel = '閉じる',
  dataAttr,
  onClose,
}: TossActionPopupProps) {
  if (!open) return null;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[95] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          {...(dataAttr ?? {})}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className="relative flex flex-col w-full max-w-[308px] max-h-[min(85dvh,640px)] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)] overflow-hidden anim-pop"
        >
          {(title || subtitle || badge) && (
            <div className="shrink-0 px-4 pt-4 pb-3 border-b border-[var(--kn-border-subtle)] space-y-0.5">
              <div className="flex items-center justify-between gap-2 min-w-0">
                {title && (
                  <div className="text-[15px] font-bold tracking-[-0.01em] text-[var(--kn-text-primary)] truncate">
                    {title}
                  </div>
                )}
                {badge && (
                  <span className="font-num tabular-nums px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                    {badge}
                  </span>
                )}
              </div>
              {subtitle && (
                <div className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2 break-words">
                  {subtitle}
                </div>
              )}
            </div>
          )}

          {topSlot && (
            <div className="shrink-0 px-4 py-2.5 border-b border-[var(--kn-border-subtle)]">
              {topSlot}
            </div>
          )}

          <div className="divide-y divide-[var(--kn-border-subtle)] overflow-y-auto min-h-0">
            {actions.map((item) => {
              const toneClass =
                item.tone === 'danger'
                  ? 'text-[var(--kn-status-danger)] font-bold hover:bg-[var(--kn-badge-pink-bg)]'
                  : item.tone === 'accent'
                    ? 'text-[var(--kn-link)] font-bold hover:bg-[var(--kn-surface-subtle)]'
                    : item.tone === 'warning'
                      ? 'text-[var(--kn-status-warning)] font-bold hover:bg-[var(--kn-surface-subtle)]'
                      : 'text-[var(--kn-text-primary)] font-semibold hover:bg-[var(--kn-surface-subtle)]';
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.disabled}
                  onClick={item.onClick}
                  className={`w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left text-[14px] transition-colors kn-press disabled:opacity-40 ${toneClass}`}
                >
                  <span className="min-w-0 truncate">{item.label}</span>
                  {item.badge && (
                    <span className="font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
            {extraRowsSlot}
          </div>

          {footerNote && (
            <div className="shrink-0 px-4 py-2.5 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] text-[11px] text-[var(--kn-text-secondary)] leading-snug">
              {footerNote}
            </div>
          )}

          <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] px-4 py-2.5 text-center text-[13px] font-semibold text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] transition-colors kn-press"
            >
              {cancelLabel}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
