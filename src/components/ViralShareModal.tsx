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
    if (outcome === 'shared') onToast?.('「画像を保存」で写真アプリに保存できます');
    else if (outcome === 'downloaded') onToast?.('高画質PNGカードを保存しました');
    else onToast?.('画像の保存に失敗しました。画像を長押しして保存してください');
  };

  const handleShareSheet = () => {
    const readyUrl = previewUrl ?? renderViralCardDataUrl(spec);
    const outcome = saveOrShareViralCardSync(spec, readyUrl, 'share');
    if (outcome === 'shared') onToast?.('シェアシートを開きました');
    else if (outcome === 'downloaded') onToast?.('高画質PNGカードを保存しました');
    else onToast?.('共有できない場合は「画像を保存」をお使いください');
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(spec.shareUrl);
      onToast?.('招待リンクをコピーしました');
    } catch {
      onToast?.(spec.shareUrl);
    }
  };

  const modalTitle =
    spec.loopId === 'campus_group_card'
      ? '募集カードを共有'
      : spec.loopId === 'course_review_card'
        ? '講義カードを保存'
        : spec.loopId === 'timetable_card'
          ? '時間割カードを保存'
          : 'サマリーカードを保存';

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-50')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/50 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'max-h-[90dvh]')}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-2.5 border-b border-line-subtle shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-ink-secondary">{spec.badgeText}</div>
                <h3 className="text-base font-bold text-ink-primary">{modalTitle}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="w-8 h-8 rounded-full bg-surface-subtle text-ink-primary flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-3">

          {previewUrl ? (
            <div className="rounded-2xl overflow-hidden border border-line-subtle bg-surface-subtle">
              <Image src={previewUrl} alt={spec.headline} {...VIRAL_CARD_IMAGE_SIZE} className="w-full h-auto block select-none" />
            </div>
          ) : (
            <div className="h-56 rounded-2xl border border-line-subtle bg-surface-subtle flex items-center justify-center text-xs text-ink-secondary">
              シェア画像を生成中...
            </div>
          )}

          <p className="text-[11px] text-ink-secondary text-center leading-snug">
            iPhone・iPadでは画像を長押しして写真に保存できます
          </p>

          <div className="space-y-2">
            <button
              type="button"
              disabled={!previewUrl}
              onClick={handleSavePng}
              className="w-full py-2.5 rounded-2xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 smooth-tap disabled:opacity-50"
            >
              <AppIcon name="image" className="w-4 h-4" />
              <span>画像として保存</span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="py-2 rounded-2xl bg-surface-subtle border border-line-subtle text-ink-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
              >
                <AppIcon name="link" className="w-3.5 h-3.5" />
                <span>リンクをコピー</span>
              </button>
              <button
                type="button"
                disabled={!previewUrl}
                onClick={handleShareSheet}
                className="py-2 rounded-2xl bg-surface-subtle border border-line-subtle text-ink-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 smooth-tap disabled:opacity-50"
              >
                <AppIcon name="share" className="w-3.5 h-3.5" />
                <span>他アプリへ共有</span>
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    </ModalPortal>
  );
}
