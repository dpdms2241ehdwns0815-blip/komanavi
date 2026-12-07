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
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, maxHeightClass)}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="shrink-0 px-4 pt-2.5 pb-2.5 border-b border-line-subtle cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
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
          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar">{children}</div>
        </div>
      </div>
    </ModalPortal>
  );
}
