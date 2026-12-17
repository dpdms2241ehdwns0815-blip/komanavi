'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { CachedNativeImg } from '@/components/CachedImage';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { ModalPortal } from '@/components/ModalPortal';
import { PhotoStageSurface } from '@/components/ZoomablePhotoStage';
import { clampZoomValue, usePhotoZoom } from '@/hooks/usePhotoZoom';
import { saveMediaUrlFile } from '@/lib/nativeFileSaver';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import type { KomaPhotoItem } from '@/types/komanavi';

export interface PhotoLightboxItem {
  id?: string;
  url?: string;
  fallbackUrl?: string;
  doodleSrc?: string;
  doodleAlt?: string;
  doodleBadge?: string;
  scene?: KomaPhotoItem['scene'];
  alt?: string;
  width?: number;
  height?: number;
  title?: string;
  subtitle?: string;
  caption?: React.ReactNode;
  metaText?: string;
  badge?: string;
  fileName?: string;
  filterClassName?: string;
}

export interface PhotoLightboxProps {
  open: boolean;
  items: PhotoLightboxItem[];
  index?: number;
  initialIndex?: number;
  onChangeIndex?: (nextIndex: number) => void;
  onClose: () => void;
  ariaLabel?: string;
  chromeMode?: 'bar' | 'floating';
  closeButtonStyle?: 'close-x' | 'back-arrow';
  allowSave?: boolean;
  allowShare?: boolean;
  showZoomControl?: boolean;
  getSaveFileName?: (item: PhotoLightboxItem, index: number) => string;
  indicatorMode?: 'thumbnails' | 'dots' | 'none';
  defaultTitle?: string;
  defaultSubtitle?: string;
  portal?: boolean;
  registerOverlayLock?: boolean;
  stagePadding?: 'none' | 'md';
  imageClassName?: string;
  backdropTone?: 'solid' | 'translucent';
  loopNavigation?: boolean;
}

const stopNavGesture = (e: React.SyntheticEvent) => {
  e.stopPropagation();
};

/**
 * Single unified fullscreen photo/avatar lightbox shared across Board, Feed, Chat, KomaTomo, and MyPage.
 * Enforces an uncollapsible `flex-col` + `PhotoStageSurface` (`absolute inset-0`) stage and `CachedNativeImg`
 * with pinch/double-tap/wheel zoom, vertical swipe-to-dismiss, horizontal navigation, and save/share controls.
 */
export function PhotoLightbox({
  open,
  items,
  index: controlledIndex,
  initialIndex = 0,
  onChangeIndex,
  onClose,
  ariaLabel = '画像の拡大表示',
  chromeMode = 'bar',
  closeButtonStyle = 'close-x',
  allowSave = false,
  allowShare = false,
  showZoomControl = false,
  getSaveFileName,
  indicatorMode = 'dots',
  defaultTitle,
  defaultSubtitle,
  portal = true,
  registerOverlayLock = true,
  stagePadding = 'none',
  imageClassName = '',
  backdropTone = 'solid',
  loopNavigation = false,
}: PhotoLightboxProps) {
  const isControlled = typeof controlledIndex === 'number';
  const maxIndex = Math.max(0, items.length - 1);
  const [uncontrolledIndex, setUncontrolledIndex] = useState(() =>
    clampZoomValue(initialIndex, 0, maxIndex)
  );
  const rawIndex = isControlled ? controlledIndex! : uncontrolledIndex;
  const safeIdx = clampZoomValue(rawIndex, 0, maxIndex);
  const current = items[safeIdx] ?? items[0];

  useEffect(() => {
    if (!open || isControlled) return;
    setUncontrolledIndex(clampZoomValue(initialIndex, 0, maxIndex));
  }, [initialIndex, isControlled, maxIndex, open]);

  useOverlayLock(open && registerOverlayLock, onClose);
  useSystemBarOverride(
    open,
    { topColor: '#000000', bottomColor: '#000000', dark: true },
    { topColor: '#000000', bottomColor: '#000000', dark: true }
  );

  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [shareDone, setShareDone] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const lastStageTouchEndAtRef = useRef(0);
  const prevScaleRef = useRef(1);

  const clearSingleTapTimer = useCallback(() => {
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearSingleTapTimer();
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [clearSingleTapTimer]);

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (items.length <= 1) return;
      const resolved = loopNavigation
        ? ((nextIdx % items.length) + items.length) % items.length
        : clampZoomValue(nextIdx, 0, items.length - 1);
      if (resolved === safeIdx) return;
      setDismissOffsetY(0);
      if (!isControlled) setUncontrolledIndex(resolved);
      onChangeIndex?.(resolved);
    },
    [isControlled, items.length, loopNavigation, onChangeIndex, safeIdx]
  );

  const activeMediaKey =
    current?.id ??
    `${safeIdx}:${current?.url || current?.fallbackUrl || current?.doodleSrc || current?.scene || ''}`;

  const zoom = usePhotoZoom({
    resetKey: `${open ? '1' : '0'}:${activeMediaKey}`,
    disabled: !open,
    onHorizontalSwipe: useCallback(
      (dir: 'next' | 'prev') => {
        if (items.length <= 1) return;
        if (dir === 'next' && safeIdx < items.length - 1) goToIndex(safeIdx + 1);
        else if (dir === 'prev' && safeIdx > 0) goToIndex(safeIdx - 1);
      },
      [goToIndex, items.length, safeIdx]
    ),
    onVerticalDismissMove: setDismissOffsetY,
    onVerticalDismissEnd: useCallback(() => {
      setDismissOffsetY(0);
      onClose();
    }, [onClose]),
  });

  const { scale, resetZoom, applyZoomStep, toggleZoomAtPoint, handlers } = zoom;

  useEffect(() => {
    if (!open) {
      setDismissOffsetY(0);
      setChromeVisible(true);
      setSaveState('idle');
      return;
    }
    if (Math.abs(scale - prevScaleRef.current) > 0.01) {
      clearSingleTapTimer();
      prevScaleRef.current = scale;
    }
  }, [clearSingleTapTimer, open, scale]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        goToIndex(safeIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        goToIndex(safeIdx - 1);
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
  }, [applyZoomStep, goToIndex, onClose, open, resetZoom, safeIdx, scale]);

  const activeImageSrc = current?.url || current?.fallbackUrl || '';

  const handleSaveCurrent = useCallback(async () => {
    if (!activeImageSrc || saveState === 'saving') return;
    setSaveState('saving');
    const rawName =
      getSaveFileName?.(current, safeIdx) ||
      current?.fileName ||
      `komanavi-photo-${safeIdx + 1}.webp`;
    const safeName = rawName.replace(/[^\w.\-]/g, '_');
    const ok = await saveMediaUrlFile({
      url: activeImageSrc,
      filename: safeName.includes('.') ? safeName : `${safeName}.webp`,
      showNativeToast: true,
    });
    setSaveState(ok ? 'saved' : 'error');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => setSaveState('idle'), 2000);
  }, [activeImageSrc, current, getSaveFileName, safeIdx, saveState]);

  const handleShareCurrent = useCallback(async () => {
    if (!activeImageSrc) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: current?.fileName || current?.title || defaultTitle || '写真',
          url: activeImageSrc,
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeImageSrc);
        setShareDone(true);
        window.setTimeout(() => setShareDone(false), 1800);
      }
    } catch {
      // User canceled share sheet
    }
  }, [activeImageSrc, current, defaultTitle]);

  const handleStageClick = useCallback(() => {
    if (chromeMode !== 'floating') return;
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
  }, [chromeMode, clearSingleTapTimer, scale]);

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

  if (!open || items.length === 0 || !current) return null;

  const isFloating = chromeMode === 'floating';
  const baseAlpha = backdropTone === 'translucent' ? 0.95 : 1;
  const bgOpacity = clampZoomValue(baseAlpha - dismissOffsetY / 280, 0.45, baseAlpha);
  const resolvedTitle = current.title ?? defaultTitle;
  const resolvedSubtitle = current.subtitle ?? defaultSubtitle;
  const hasPrevArrow = items.length > 1 && (loopNavigation || safeIdx > 0) && !zoom.isZoomed;
  const hasNextArrow = items.length > 1 && (loopNavigation || safeIdx < items.length - 1) && !zoom.isZoomed;
  const showArrows = hasPrevArrow || hasNextArrow;

  const stageNode = (
    <div
      className={`relative flex-1 min-h-0 w-full flex flex-col items-center justify-center overflow-hidden select-none ${
        stagePadding === 'md' ? 'p-4' : ''
      }`}
    >
      <PhotoStageSurface
        zoom={zoom}
        extraTranslateY={dismissOffsetY}
        showZoomBadge={false}
        onStageClick={handleStageClick}
        onStageDoubleClick={handleStageDoubleClick}
        onStageTouchEnd={handleStageTouchEnd}
        className={isFloating ? (zoom.isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer') : ''}
      >
        {activeImageSrc ? (
          <div className="w-full h-full flex items-center justify-center pointer-events-none">
            <CachedNativeImg
              data-testid="photo-lightbox-image"
              src={activeImageSrc}
              alt={current.alt || current.fileName || '拡大画像'}
              width={current.width}
              height={current.height}
              draggable={false}
              className={`max-w-full max-h-full w-auto h-auto object-contain pointer-events-none select-none ${imageClassName} ${current.filterClassName ?? ''}`}
            />
          </div>
        ) : current.doodleSrc ? (
          <div className="flex flex-col items-center gap-3 pointer-events-none">
            <div className="w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] rounded-full bg-[#FFFFFF] border-4 border-white/20 shadow-2xl flex items-center justify-center overflow-hidden p-5">
              <Image
                data-testid="photo-lightbox-image"
                src={current.doodleSrc}
                alt={current.doodleAlt || current.alt || 'キャラクターアイコン'}
                width={260}
                height={260}
                className="w-full h-full object-contain select-none"
              />
            </div>
            {current.doodleBadge && (
              <span className="px-3 py-1 kn-tag bg-white/15 text-white/90 text-[12px]">
                {current.doodleBadge}
              </span>
            )}
          </div>
        ) : (
          <div
            data-testid="photo-lightbox-image"
            className="relative aspect-[4/5] w-full max-w-[min(100%,440px)] rounded-3xl overflow-hidden border border-white/15 shadow-2xl pointer-events-none"
          >
            <EditorialPhoto scene={current.scene ?? 'vinyl_corner'} caption={typeof current.caption === 'string' ? current.caption : ''} />
          </div>
        )}
      </PhotoStageSurface>

      {showArrows && (!isFloating || chromeVisible) && (
        <>
          {hasPrevArrow && (
            <div
              onTouchStart={stopNavGesture}
              onTouchMove={stopNavGesture}
              onTouchEnd={stopNavGesture}
              onTouchCancel={stopNavGesture}
              onPointerDown={stopNavGesture}
              onPointerMove={stopNavGesture}
              onPointerUp={stopNavGesture}
              onPointerCancel={stopNavGesture}
              onClick={(e) => e.stopPropagation()}
              className="absolute left-2 top-1/2 -translate-y-1/2 z-30 p-1"
            >
              <button
                type="button"
                aria-label="前の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  goToIndex(safeIdx - 1);
                }}
                className="w-10 h-10 rounded-full bg-black/65 hover:bg-black/80 ring-1 ring-white/15 text-white flex items-center justify-center smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-5 h-5 pointer-events-none" />
              </button>
            </div>
          )}
          {hasNextArrow && (
            <div
              onTouchStart={stopNavGesture}
              onTouchMove={stopNavGesture}
              onTouchEnd={stopNavGesture}
              onTouchCancel={stopNavGesture}
              onPointerDown={stopNavGesture}
              onPointerMove={stopNavGesture}
              onPointerUp={stopNavGesture}
              onPointerCancel={stopNavGesture}
              onClick={(e) => e.stopPropagation()}
              className="absolute right-2 top-1/2 -translate-y-1/2 z-30 p-1"
            >
              <button
                type="button"
                aria-label="次の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  goToIndex(safeIdx + 1);
                }}
                className="w-10 h-10 rounded-full bg-black/65 hover:bg-black/80 ring-1 ring-white/15 text-white flex items-center justify-center smooth-tap"
              >
                <AppIcon name="chevronRight" className="w-5 h-5 pointer-events-none" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );

  const savePill = (saveState === 'saved' || saveState === 'error') && (
    <div className="flex justify-center">
      <div
        role="status"
        aria-live="polite"
        className="px-4 py-2 rounded-full bg-[#191F28]/95 border border-white/15 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.4)] anim-fade"
      >
        {saveState === 'saved' && <AppIcon name="check" className="w-4 h-4 text-[#4ADE80] shrink-0" />}
        <span>{saveState === 'saved' ? '画像を保存しました' : '画像を保存できませんでした'}</span>
      </div>
    </div>
  );

  const lightboxTree = isFloating ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      data-testid="photo-lightbox"
      className="fixed inset-0 z-[80] text-white select-none overflow-hidden flex flex-col kn-lightbox-enter"
      style={{ backgroundColor: `rgba(0, 0, 0, ${bgOpacity})` }}
    >
      {stageNode}

      {/* Floating Top Bar */}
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
            {closeButtonStyle === 'back-arrow' ? (
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5" />
                <path d="M12 19l-7-7 7-7" />
              </svg>
            ) : (
              <AppIcon name="close" className="w-5 h-5" />
            )}
          </button>
          <div className="min-w-0 flex-1">
            {resolvedTitle && (
              <div className="text-[15px] font-bold text-white leading-tight truncate">
                {resolvedTitle}
              </div>
            )}
            {resolvedSubtitle && (
              <div className="text-[12px] text-white/75 leading-tight mt-0.5 truncate font-num">
                {resolvedSubtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {zoom.isZoomed && (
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

      {/* Floating Bottom Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/40 to-transparent pt-8 pb-[max(14px,env(safe-area-inset-bottom,14px))] px-4 flex flex-col items-center gap-3 transition-opacity duration-200 ${
          chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {indicatorMode === 'thumbnails' && items.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5 no-scrollbar">
            {items.map((item, i) => {
              const thumbSrc = item.url || item.fallbackUrl;
              return (
                <button
                  key={`${thumbSrc ?? 'scene'}-${i}`}
                  type="button"
                  aria-label={`${i + 1}枚目の写真`}
                  onClick={() => goToIndex(i)}
                  className={`w-11 h-11 rounded-lg overflow-hidden shrink-0 border-2 transition-[border-color,opacity,transform] duration-150 smooth-tap ${
                    i === safeIdx ? 'border-white scale-105 opacity-100' : 'border-transparent opacity-55 hover:opacity-85'
                  }`}
                >
                  {thumbSrc ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={thumbSrc} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-white/20" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {savePill}

        <div className="w-full max-w-[360px] flex items-center justify-around">
          {allowSave && activeImageSrc && (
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

          {allowShare && activeImageSrc && (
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

          {showZoomControl && (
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
          )}
        </div>
      </div>
    </div>
  ) : (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      data-testid="photo-lightbox"
      onClick={onClose}
      className="absolute inset-0 z-[80] text-white flex flex-col justify-between anim-fade"
      style={{ backgroundColor: `rgba(0, 0, 0, ${bgOpacity})` }}
    >
      {/* Solid Top Header Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between gap-2 shrink-0"
      >
        <div className="min-w-0 flex items-center gap-2">
          <div className="min-w-0">
            {resolvedTitle && (
              <div className="text-sm font-bold truncate">{resolvedTitle}</div>
            )}
            {(resolvedSubtitle || current.badge) && (
              <div className="flex items-center gap-2 min-w-0">
                {resolvedSubtitle && (
                  <span className="text-[11px] text-white/70 truncate font-num">{resolvedSubtitle}</span>
                )}
                {current.badge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-white/15 text-white text-[11px] font-bold shrink-0">
                    {current.badge}
                  </span>
                )}
              </div>
            )}
          </div>
          {zoom.isZoomed && (
            <button
              type="button"
              onClick={() => resetZoom(true)}
              aria-label="拡大率をリセット"
              className="px-2 py-0.5 rounded-full bg-white/15 text-[11px] font-num font-bold text-white/90 shrink-0 smooth-tap"
            >
              {Math.round(scale * 100)}%
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {allowSave && activeImageSrc && (
            <button
              type="button"
              onClick={() => void handleSaveCurrent()}
              disabled={saveState === 'saving'}
              aria-label="画像を保存"
              className="h-8 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 smooth-tap"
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
            aria-label="閉じる"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center smooth-tap"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>

      {stageNode}

      {/* Bottom Metadata / Indicator Strip */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom,0px))] shrink-0 space-y-2 bg-gradient-to-t from-black/75 to-transparent"
      >
        {savePill}
        {indicatorMode === 'dots' && items.length > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            {items.map((_, dotIdx) => (
              <button
                key={dotIdx}
                type="button"
                aria-label={`${dotIdx + 1}枚目の画像`}
                onClick={() => goToIndex(dotIdx)}
                className={`h-1.5 rounded-full transition-[width,background-color] ${
                  dotIdx === safeIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'
                }`}
              />
            ))}
          </div>
        )}
        {current.caption && (
          <div className="text-xs text-white/90 text-center line-clamp-2 leading-relaxed">
            {current.caption}
          </div>
        )}
        {current.metaText && (
          <div className="text-[11px] text-white/60 text-center">
            {current.metaText}
          </div>
        )}
      </div>
    </div>
  );

  return portal ? <ModalPortal>{lightboxTree}</ModalPortal> : lightboxTree;
}
