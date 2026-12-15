'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { clampZoomValue, usePhotoZoom } from '@/hooks/usePhotoZoom';
import { saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import type { KomaPhotoItem } from '@/types/komanavi';

export interface ChatLightboxItem {
  url?: string;
  scene?: KomaPhotoItem['scene'];
  fileName?: string;
  senderName?: string;
  timestampLabel?: string;
}

interface ChatPhotoLightboxProps {
  items: ChatLightboxItem[];
  initialIndex?: number;
  onClose: () => void;
}

function formatLightboxTimestamp(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime()) || !/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed;
  }
  const yyyy = parsed.getFullYear();
  const m = parsed.getMonth() + 1;
  const d = parsed.getDate();
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  return `${yyyy}. ${m}. ${d}. ${hh}:${mm}`;
}

/**
 * Full-bleed edge-to-edge photo lightbox preserving original aspect ratio.
 * Single tap toggles floating top/bottom chrome; double-tap or pinch zooms seamlessly.
 */
export function ChatPhotoLightbox({
  items,
  initialIndex = 0,
  onClose,
}: ChatPhotoLightboxProps) {
  useSystemBarOverride(
    true,
    { topColor: '#000000', bottomColor: '#000000' },
    { topColor: '#000000', bottomColor: '#000000' }
  );

  const safeInitial = clampZoomValue(initialIndex, 0, Math.max(0, items.length - 1));
  const [index, setIndex] = useState(safeInitial);
  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [shareDone, setShareDone] = useState(false);

  const singleTapTimerRef = useRef<number | null>(null);
  const lastStageTouchEndAtRef = useRef(0);
  const prevScaleRef = useRef(1);

  const clearSingleTapTimer = useCallback(() => {
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearSingleTapTimer(), [clearSingleTapTimer]);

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

  const handleShareCurrent = useCallback(async () => {
    const target = items[index] ?? items[0];
    if (!target?.url) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: target.fileName || '写真',
          url: target.url,
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(target.url);
        setShareDone(true);
        window.setTimeout(() => setShareDone(false), 1800);
      }
    } catch {
      // User canceled share sheet
    }
  }, [index, items]);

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

  // Cancel any pending single-tap chrome toggle if scale just changed (e.g. double-tap zoom)
  useEffect(() => {
    if (Math.abs(scale - prevScaleRef.current) > 0.01) {
      clearSingleTapTimer();
      prevScaleRef.current = scale;
    }
  }, [clearSingleTapTimer, scale]);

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

  const handleStageClick = useCallback(() => {
    if (zoom.consumeSuppressedClick()) return;
    if (singleTapTimerRef.current !== null) {
      clearSingleTapTimer();
      return;
    }
    const scaleAtTap = scale;
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      if (Math.abs(prevScaleRef.current - scaleAtTap) > 0.01) return;
      setChromeVisible((v) => !v);
    }, 230);
  }, [clearSingleTapTimer, scale, zoom]);

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      clearSingleTapTimer();
      handlers.onDoubleClick(e);
    },
    [clearSingleTapTimer, handlers]
  );

  const handleStageTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const now = Date.now();
      if (now - lastStageTouchEndAtRef.current < 320) {
        clearSingleTapTimer();
      }
      lastStageTouchEndAtRef.current = now;
      handlers.onTouchEnd(e);
    },
    [clearSingleTapTimer, handlers]
  );

  const bgOpacity = clampZoomValue(1 - dismissOffsetY / 280, 0.45, 1);
  const formattedTime = formatLightboxTimestamp(current?.timestampLabel);
  const headerTitle = current?.senderName || (items.length > 1 ? `写真 ${index + 1} / ${items.length}` : '写真');
  const headerSubtitle = [
    formattedTime,
    items.length > 1 && current?.senderName ? `${index + 1} / ${items.length}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="fixed inset-0 z-50 text-white select-none overflow-hidden kn-lightbox-enter"
      style={{ backgroundColor: `rgba(0, 0, 0, ${bgOpacity})` }}
    >
      {/* Full-Bleed Edge-to-Edge Zoom Stage (`100vw × 100dvh`, exact aspect ratio, zero padding) */}
      <div
        ref={stageRef}
        {...handlers}
        onTouchEnd={handleStageTouchEnd}
        onDoubleClick={handleStageDoubleClick}
        onClick={handleStageClick}
        style={{ touchAction: 'none' }}
        className={`absolute inset-0 flex items-center justify-center overflow-hidden ${
          zoom.isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        }`}
      >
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
              className="w-full h-full object-contain pointer-events-none"
            />
          ) : (
            <EditorialPhoto scene={current?.scene ?? 'vinyl_corner'} caption="" />
          )}
        </div>
      </div>

      {/* Prev / Next Navigation Arrows (only when multiple photos & unzoomed & chrome visible) */}
      {chromeVisible && items.length > 1 && index > 0 && scale <= 1.02 && (
        <button
          type="button"
          aria-label="前の写真"
          onClick={(e) => {
            e.stopPropagation();
            goToIndex(index - 1);
          }}
          className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center smooth-tap"
        >
          <AppIcon name="chevronLeft" className="w-5 h-5" />
        </button>
      )}
      {chromeVisible && items.length > 1 && index < items.length - 1 && scale <= 1.02 && (
        <button
          type="button"
          aria-label="次の写真"
          onClick={(e) => {
            e.stopPropagation();
            goToIndex(index + 1);
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center smooth-tap"
        >
          <AppIcon name="chevronRight" className="w-5 h-5" />
        </button>
      )}

      {/* Floating Top Bar (overlaying image with subtle gradient; toggled by single tap) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/75 via-black/35 to-transparent pt-[max(12px,env(safe-area-inset-top,12px))] pb-6 px-3 flex items-center justify-between gap-2 transition-opacity duration-200 ${
          chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-10 h-10 -ml-1 rounded-full hover:bg-white/15 text-white flex items-center justify-center shrink-0 smooth-tap"
          >
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold text-white leading-tight truncate">
              {headerTitle}
            </div>
            {headerSubtitle && (
              <div className="text-[12px] text-white/75 leading-tight mt-0.5 truncate font-num">
                {headerSubtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {scale > 1.02 && (
            <button
              type="button"
              onClick={() => resetZoom(true)}
              aria-label="拡大率をリセット"
              className="px-2.5 h-8 rounded-full bg-white/15 hover:bg-white/25 text-[12px] font-num font-bold text-white smooth-tap"
            >
              {Math.round(scale * 100)}%
            </button>
          )}
        </div>
      </div>

      {/* Floating Bottom Bar (overlaying image with subtle gradient; toggled by single tap) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/40 to-transparent pt-8 pb-[max(14px,env(safe-area-inset-bottom,14px))] px-4 flex flex-col items-center gap-3 transition-opacity duration-200 ${
          chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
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

        {(saveState === 'saved' || saveState === 'error') && (
          <div
            role="status"
            aria-live="polite"
            className="mb-1 px-4 py-2 rounded-full bg-[#191F28]/95 border border-white/15 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.4)] anim-fade"
          >
            {saveState === 'saved' && <AppIcon name="check" className="w-4 h-4 text-[#4ADE80] shrink-0" />}
            <span>{saveState === 'saved' ? '画像を保存しました' : '画像を保存できませんでした'}</span>
          </div>
        )}

        <div className="w-full max-w-[360px] flex items-center justify-around">
          {current?.url && (
            <button
              type="button"
              onClick={() => void handleSaveCurrent()}
              disabled={saveState === 'saving'}
              aria-label="画像を保存"
              className="w-12 h-11 rounded-full hover:bg-white/15 text-white flex flex-col items-center justify-center gap-0.5 disabled:opacity-50 smooth-tap"
            >
              {saveState === 'saved' ? (
                <AppIcon name="check" className="w-5 h-5 text-[#4ADE80]" />
              ) : (
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
                  <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
                </svg>
              )}
              {saveState !== 'idle' && (
                <span className="text-[11px] font-semibold leading-none text-white/85">
                  {saveState === 'saving' ? '保存中' : saveState === 'saved' ? '保存済' : '失敗'}
                </span>
              )}
            </button>
          )}

          {current?.url && (
            <button
              type="button"
              onClick={() => void handleShareCurrent()}
              aria-label="画像を共有"
              className="w-12 h-11 rounded-full hover:bg-white/15 text-white flex flex-col items-center justify-center gap-0.5 smooth-tap"
            >
              {shareDone ? (
                <AppIcon name="check" className="w-5 h-5 text-[#4ADE80]" />
              ) : (
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7" />
                  <polyline points="16 6 12 2 8 6" />
                  <line x1="12" y1="2" x2="12" y2="15" />
                </svg>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => toggleZoomAtPoint()}
            aria-label={scale > 1.1 ? '等倍に戻す' : '拡大表示'}
            className="w-12 h-11 rounded-full hover:bg-white/15 text-white flex items-center justify-center smooth-tap"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
              {scale > 1.1 ? (
                <line x1="8" y1="11" x2="14" y2="11" />
              ) : (
                <>
                  <line x1="11" y1="8" x2="11" y2="14" />
                  <line x1="8" y1="11" x2="14" y2="11" />
                </>
              )}
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
