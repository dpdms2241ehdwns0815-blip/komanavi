'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { clampZoomValue, PHOTO_ZOOM_MAX_SCALE, PHOTO_ZOOM_MIN_SCALE, usePhotoZoom } from '@/hooks/usePhotoZoom';
import { saveMediaUrlFile } from '@/lib/nativeFileSaver';
import type { KomaPhotoItem } from '@/types/komanavi';

export interface ChatLightboxItem {
  url?: string;
  scene?: KomaPhotoItem['scene'];
  fileName?: string;
}

interface ChatPhotoLightboxProps {
  items: ChatLightboxItem[];
  initialIndex?: number;
  onClose: () => void;
}

const MIN_SCALE = PHOTO_ZOOM_MIN_SCALE;
const MAX_SCALE = PHOTO_ZOOM_MAX_SCALE;

/**
 * Fullscreen photo & album lightbox with isolated pinch/wheel/double-tap/double-click zoom.
 * Uses `touch-action: none` on the stage so mobile browsers never zoom the
 * underlying app viewport (preventing the whole app staying zoomed after Back).
 */
export function ChatPhotoLightbox({
  items,
  initialIndex = 0,
  onClose,
}: ChatPhotoLightboxProps) {
  const safeInitial = clampZoomValue(initialIndex, 0, Math.max(0, items.length - 1));
  const [index, setIndex] = useState(safeInitial);
  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const handleSaveCurrent = useCallback(async () => {
    const target = items[index] ?? items[0];
    if (!target?.url || saveState === 'saving') return;
    setSaveState('saving');
    const safeName = (target.fileName || `komanavi-photo-${index + 1}.webp`).replace(/[^\w.\-]/g, '_');
    const ok = await saveMediaUrlFile({
      url: target.url,
      filename: safeName.includes('.') ? safeName : `${safeName}.webp`,
      showNativeToast: true,
    });
    setSaveState(ok ? 'saved' : 'error');
    window.setTimeout(() => setSaveState('idle'), 2000);
  }, [index, items, saveState]);

  const current = items[index] ?? items[0];

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (items.length <= 1) return;
      const clamped = clampZoomValue(nextIdx, 0, items.length - 1);
      if (clamped === index) return;
      setIndex(clamped);
      setDismissOffsetY(0);
    },
    [index, items.length]
  );

  const zoom = usePhotoZoom({
    resetKey: index,
    onHorizontalSwipe: useCallback(
      (dir: 'next' | 'prev') => {
        if (dir === 'next' && index < items.length - 1) goToIndex(index + 1);
        else if (dir === 'prev' && index > 0) goToIndex(index - 1);
      },
      [goToIndex, index, items.length]
    ),
    onVerticalDismissMove: setDismissOffsetY,
    onVerticalDismissEnd: useCallback(() => {
      onClose();
    }, [onClose]),
  });

  const { scale, offset, isAnimating, resetZoom, applyZoomStep, toggleZoomAtPoint, stageRef, handlers } = zoom;

  // Keyboard navigation (Esc, Left/Right, +/-)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        goToIndex(index + 1);
      } else if (e.key === 'ArrowLeft') {
        goToIndex(index - 1);
      } else if (e.key === '+' || e.key === '=') {
        applyZoomStep(scale + 0.5);
      } else if (e.key === '-') {
        applyZoomStep(scale - 0.5);
      } else if (e.key === '0') {
        resetZoom(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyZoomStep, goToIndex, index, onClose, resetZoom, scale]);

  const bgOpacity = clampZoomValue(1 - dismissOffsetY / 280, 0.45, 1);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col text-white select-none kn-lightbox-enter"
      style={{ backgroundColor: `rgba(17, 20, 26, ${bgOpacity})` }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 pt-[max(14px,env(safe-area-inset-top,14px))] pb-2.5 shrink-0 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13px] font-bold text-white/90 truncate">
            {items.length > 1 ? `写真 ${index + 1} / ${items.length}` : '写真'}
          </span>
          {scale > 1.02 && (
            <span className="px-2 py-0.5 rounded-full bg-white/15 text-[11px] font-num font-bold text-white/90">
              {Math.round(scale * 100)}%
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {current?.url && (
            <button
              type="button"
              onClick={() => void handleSaveCurrent()}
              disabled={saveState === 'saving'}
              aria-label="画像を保存"
              className="h-9 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 smooth-tap"
            >
              {saveState === 'saved' ? (
                <AppIcon name="check" className="w-3.5 h-3.5" />
              ) : (
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
                </svg>
              )}
              <span>
                {saveState === 'saving'
                  ? '保存中'
                  : saveState === 'saved'
                    ? '保存済'
                    : saveState === 'error'
                      ? '失敗'
                      : '保存'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center smooth-tap"
          >
            <AppIcon name="close" className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Interactive Zoom Stage (`touch-action: none` isolates gestures from browser page zoom) */}
      <div
        ref={stageRef}
        {...handlers}
        style={{ touchAction: 'none' }}
        className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden px-2 ${
          zoom.isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
      >
        {items.length > 1 && index > 0 && scale <= 1.02 && (
          <button
            type="button"
            aria-label="前の写真"
            onClick={(e) => {
              e.stopPropagation();
              goToIndex(index - 1);
            }}
            className="absolute left-3 z-10 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-5 h-5" />
          </button>
        )}

        <div
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y + dismissOffsetY}px, 0) scale(${scale})`,
            transition: isAnimating
              ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'none',
            willChange: 'transform',
          }}
          className="w-full h-full flex items-center justify-center"
        >
          {current?.url ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={current.url}
              alt={current.fileName || '表示画像'}
              draggable={false}
              className="max-w-full max-h-full w-auto h-auto object-contain rounded-xl pointer-events-none"
            />
          ) : (
            <EditorialPhoto scene={current?.scene ?? 'vinyl_corner'} caption="" />
          )}
        </div>

        {items.length > 1 && index < items.length - 1 && scale <= 1.02 && (
          <button
            type="button"
            aria-label="次の写真"
            onClick={(e) => {
              e.stopPropagation();
              goToIndex(index + 1);
            }}
            className="absolute right-3 z-10 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center smooth-tap"
          >
            <AppIcon name="chevronRight" className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Controls: Zoom Pill + Album Thumbnail Strip */}
      <div className="shrink-0 px-4 pt-2 pb-[max(14px,env(safe-area-inset-bottom,14px))] flex flex-col items-center gap-2.5 z-10">
        {items.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5 no-scrollbar">
            {items.map((item, i) => (
              <button
                key={`${item.url ?? 'scene'}-${i}`}
                type="button"
                aria-label={`${i + 1}枚目の写真`}
                onClick={() => goToIndex(i)}
                className={`w-11 h-11 rounded-lg overflow-hidden shrink-0 border-2 transition-[border-color,opacity,transform] duration-150 smooth-tap ${
                  i === index ? 'border-white scale-105 opacity-100' : 'border-transparent opacity-55 hover:opacity-85'
                }`}
              >
                {item.url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={item.url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-white/20" />
                )}
              </button>
            ))}
          </div>
        )}

        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.16)' }} className="inline-flex items-center gap-1 rounded-full px-2 py-1">
          <button
            type="button"
            aria-label="縮小"
            disabled={scale <= MIN_SCALE}
            onClick={() => applyZoomStep(scale - 0.5)}
            className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center text-[16px] font-bold smooth-tap"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => toggleZoomAtPoint()}
            className="px-2.5 h-8 rounded-full hover:bg-white/15 text-[12px] font-num font-bold tabular-nums smooth-tap"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            aria-label="拡大"
            disabled={scale >= MAX_SCALE}
            onClick={() => applyZoomStep(scale + 0.5)}
            className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center text-[16px] font-bold smooth-tap"
          >
            ＋
          </button>
        </div>
      </div>
    </div>
  );
}
