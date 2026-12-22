'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  buildViralCardSpec,
  VIRAL_CARD_IMAGE_SIZE,
  isIosDevice,
  prewarmViralCardAssets,
  renderViralCardDataUrl,
  renderViralCardDataUrlAsync,
  saveOrShareViralCardSync,
  type ViralCardInput,
} from '@/lib/viralCardRenderer';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

interface ViralShareModalProps {
  input: ViralCardInput | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export function ViralShareModal({ input, onClose, onToast }: ViralShareModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const sheet = useExpandableSheet({ onClose });

  useOverlayLock(Boolean(input), onClose);

  useEffect(() => {
    prewarmViralCardAssets();
  }, []);

  const spec = useMemo(() => (input ? buildViralCardSpec(input) : null), [input]);

  useEffect(() => {
    if (!spec) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    void renderViralCardDataUrlAsync(spec).then((url) => {
      if (!cancelled && url) {
        setPreviewUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [spec]);

  if (!spec) return null;

  // Synchronous click handlers preserve User Activation on Samsung Internet & iOS Safari
  const handleSavePng = () => {
    const readyUrl = previewUrl ?? renderViralCardDataUrl(spec);
    const mode = isIosDevice() ? 'share' : 'download';
    const outcome = saveOrShareViralCardSync(spec, readyUrl, mode);
    if (outcome === 'downloaded') onToast?.('画像を保存しました');
    else if (outcome === 'failed') onToast?.('保存できませんでした。画像を長押しして保存してください');
  };

  const handleShareSheet = () => {
    const readyUrl = previewUrl ?? renderViralCardDataUrl(spec);
    const outcome = saveOrShareViralCardSync(spec, readyUrl, 'share');
    if (outcome === 'failed') onToast?.('共有できないときは「画像を保存」を使ってください');
  };

  const modalTitle =
    spec.loopId === 'campus_group_card'
      ? '募集シェア画像'
      : spec.loopId === 'course_review_card'
        ? '講義シェア画像'
        : spec.loopId === 'timetable_card'
          ? '時間割シェア画像'
          : spec.loopId === 'gpa_milestone_card'
            ? '成績・GPAシェア画像'
            : 'シェア画像';

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-50')}>
        <div onClick={sheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-auto max-h-[88dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            sheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">{modalTitle}</h3>
              </div>
              <button
                type="button"
                onClick={sheet.animateClose}
                aria-label="閉じる"
                className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div
            ref={sheet.scrollRef}
            className={`${
              sheet.isFullscreen ? 'flex-1' : ''
            } min-h-0 overflow-hidden px-4 pt-3.5 safe-sheet-pb flex flex-col gap-3`}
          >
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
              {previewUrl ? (
                <Image
                  src={previewUrl}
                  alt={spec.headline}
                  {...VIRAL_CARD_IMAGE_SIZE}
                  className={`w-auto h-auto max-w-full object-contain mx-auto rounded-[var(--kn-radius-md)] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] select-none ${
                    sheet.isFullscreen ? 'max-h-[calc(100dvh-204px)]' : 'max-h-[calc(88dvh-204px)]'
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
                  disabled={!previewUrl}
                  onClick={handleSavePng}
                  className="h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
                >
                  PNGとして保存
                </button>
                <button
                  type="button"
                  disabled={!previewUrl}
                  onClick={handleShareSheet}
                  className="h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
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
