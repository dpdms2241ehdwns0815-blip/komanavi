'use client';

import React from 'react';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

interface BottomSheetProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxHeightClass?: string;
  headerRight?: React.ReactNode;
}

/** Unified expandable bottom-sheet dialog shell inside phone frame (swipe up fullscreen / down close). */
export function BottomSheet({
  title,
  subtitle,
  onClose,
  children,
  maxHeightClass = 'max-h-[88dvh]',
  headerRight,
}: BottomSheetProps) {
  const sheet = useExpandableSheet({ onClose });

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-50')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, maxHeightClass)} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            sheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)] border-t border-[var(--kn-border-subtle)]'
          }`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="shrink-0 px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">{title}</h3>
                {subtitle && <p className="kn-meta truncate mt-0.5">{subtitle}</p>}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {headerRight}
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar safe-sheet-pb">
            {children}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
