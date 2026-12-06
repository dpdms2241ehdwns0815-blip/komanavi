'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  buildViralCardSpec,
  VIRAL_CARD_IMAGE_SIZE,
  isIosDevice,
  renderViralCardDataUrl,
  renderViralCardDataUrlAsync,
  saveOrShareViralCardSync,
  type ViralCardInput,
} from '@/lib/viralCardRenderer';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { useOverlayLock } from '@/lib/overlayNavigation';

interface ViralShareModalProps {
  input: ViralCardInput | null;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export function ViralShareModal({ input, onClose, onToast }: ViralShareModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useOverlayLock(Boolean(input), onClose);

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

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="absolute inset-0 z-50 bg-[#111111]/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[420px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 border border-[#E4E4E7] max-h-[90%] overflow-y-auto no-scrollbar"
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] font-bold tracking-wider uppercase text-[#71717A]">{spec.badgeText}</div>
              <h3 className="text-[14.5px] font-bold text-[#111111]">成績・GPAカードを保存 (.PNG)</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] text-[12px] font-bold"
            >
              ✕
            </button>
          </div>

          {previewUrl ? (
            <div className="rounded-2xl overflow-hidden border border-[#E4E4E7] bg-[#FAFAFA]">
              <Image src={previewUrl} alt={spec.headline} {...VIRAL_CARD_IMAGE_SIZE} className="w-full h-auto block select-none" />
            </div>
          ) : (
            <div className="h-56 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] flex items-center justify-center text-[11px] text-[#71717A]">
              高画質プレビューを生成中...
            </div>
          )}

          <p className="text-[10px] text-[#71717A] text-center leading-tight">
            ※ iPhone/iPadでは画像を長押しして「写真に追加」もできます
          </p>

          <div className="space-y-2">
            <button
              type="button"
              disabled={!previewUrl}
              onClick={handleSavePng}
              className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap disabled:opacity-50"
            >
              <AppIcon name="image" className="w-4 h-4" />
              <span>画像として保存 (.PNG)</span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
              >
                <AppIcon name="link" className="w-3.5 h-3.5" />
                <span>リンクをコピー</span>
              </button>
              <button
                type="button"
                disabled={!previewUrl}
                onClick={handleShareSheet}
                className="py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap disabled:opacity-50"
              >
                <AppIcon name="share" className="w-3.5 h-3.5" />
                <span>他アプリへ共有</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
