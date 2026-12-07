'use client';

import React from 'react';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { useSwipeToClose } from '@/lib/useSwipeToClose';

interface BottomSheetProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxHeightClass?: string;
  headerRight?: React.ReactNode;
}

/** Unified bottom-sheet dialog shell inside phone frame. */
export function BottomSheet({
  title,
  subtitle,
  onClose,
  children,
  maxHeightClass = 'max-h-[88dvh]',
  headerRight,
}: BottomSheetProps) {
  const swipe = useSwipeToClose({ onClose });

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.sheetHandlers}
          className={`relative w-full max-w-[430px] ${maxHeightClass} bg-surface-card rounded-t-3xl sm:rounded-3xl border border-line-subtle flex flex-col overflow-hidden anim-up`}
        >
          <div {...swipe.handleHandlers} className="shrink-0 px-4 pt-3 pb-2.5 border-b border-line-subtle cursor-grab">
            <div className="w-9 h-1 bg-line-strong rounded-full mx-auto mb-2.5" />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-ink-primary truncate">{title}</h3>
                {subtitle && <p className="text-xs text-ink-secondary truncate mt-0.5">{subtitle}</p>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {headerRight}
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-surface-subtle text-ink-secondary hover:text-ink-primary flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">{children}</div>
        </div>
      </div>
    </ModalPortal>
  );
}
