'use client';

import type { Dispatch, SetStateAction } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass, useExpandableSheet } from '@/lib/useSwipeToClose';
import { VIRAL_CARD_IMAGE_SIZE } from '@/lib/viralCardRenderer';

export interface TimetableExportOverlayProps {
  values: {
    shareOpen: boolean;
    shareSheet: ReturnType<typeof useExpandableSheet>;
    sharePreviewUrl: string | null;
    setShareCanvasEl: Dispatch<SetStateAction<HTMLCanvasElement | null>>;
    handleDownloadShareImage: () => void;
    handleShareTimetableSheet: () => void;
  };
}

export function TimetableExportOverlay({ values }: TimetableExportOverlayProps) {
  const {
    shareOpen,
    shareSheet,
    sharePreviewUrl,
    setShareCanvasEl,
    handleDownloadShareImage,
    handleShareTimetableSheet,
  } = values;

  return shareOpen && (
    <ModalPortal>
      <div ref={shareSheet.overlayRef} className={getExpandableSheetOverlayClass(shareSheet.isFullscreen, 'z-40')}>
        <div onClick={shareSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          ref={shareSheet.sheetRef}
          {...shareSheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(shareSheet.isFullscreen, shareSheet.hasSheetInteracted, 'h-auto max-h-[88dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            shareSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={shareSheet.headerDragZoneRef}
            {...shareSheet.headerHandlers}
            className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={shareSheet.grabberProps} isFullscreen={shareSheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">時間割シェア画像</h3>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={shareSheet.animateClose}
                className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div
            ref={shareSheet.scrollRef}
            className={`${
              shareSheet.isFullscreen ? 'flex-1' : ''
            } min-h-0 overflow-hidden px-4 pt-3.5 safe-sheet-pb flex flex-col gap-3`}
          >
            <canvas ref={setShareCanvasEl} className="hidden" />
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
              {sharePreviewUrl ? (
                <Image
                  src={sharePreviewUrl}
                  alt="時間割シェア画像"
                  {...VIRAL_CARD_IMAGE_SIZE}
                  className={`w-auto h-auto max-w-full object-contain mx-auto rounded-[var(--kn-radius-md)] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] select-none ${
                    shareSheet.isFullscreen ? 'max-h-[calc(100dvh-204px)]' : 'max-h-[calc(88dvh-204px)]'
                  }`}
                />
              ) : (
                <div className="aspect-[4/5] w-full max-h-[calc(88dvh-204px)] rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[12px] text-[var(--kn-text-secondary)]">
                  画像を生成中...
                </div>
              )}
            </div>
            <div className="shrink-0">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!sharePreviewUrl}
                  onClick={handleDownloadShareImage}
                  className="min-w-[44px] h-[44px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
                >
                  PNGとして保存
                </button>
                <button
                  type="button"
                  disabled={!sharePreviewUrl}
                  onClick={handleShareTimetableSheet}
                  className="min-w-[44px] h-[44px] rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
                >
                  アプリへ共有
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
