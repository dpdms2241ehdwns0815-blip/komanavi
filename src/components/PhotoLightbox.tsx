'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { CachedNativeImg } from '@/components/CachedImage';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { ModalPortal } from '@/components/ModalPortal';
import { PhotoStageSurface } from '@/components/ZoomablePhotoStage';
import { clampZoomValue, usePhotoZoom } from '@/hooks/usePhotoZoom';
import { showAppToast } from '@/lib/appToast';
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

function renderLightboxMedia(item: PhotoLightboxItem, active: boolean, imageClassName: string) {
  const src = item.url || item.fallbackUrl;
  return src ? (
    <div className="w-full h-full flex items-center justify-center pointer-events-none">
      <CachedNativeImg
        data-testid={active ? 'photo-lightbox-image' : undefined}
        src={src}
        alt={active ? item.alt || item.fileName || '拡大画像' : ''}
        width={item.width}
        height={item.height}
        draggable={false}
        className={`max-w-full max-h-full w-auto h-auto object-contain pointer-events-none select-none ${imageClassName} ${item.filterClassName ?? ''}`}
      />
    </div>
  ) : item.doodleSrc ? (
    <div className="flex flex-col items-center gap-3 pointer-events-none">
      <div className="w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] rounded-full bg-[#FFFFFF] border-4 border-white/20 shadow-2xl flex items-center justify-center overflow-hidden p-5">
        <Image
          data-testid={active ? 'photo-lightbox-image' : undefined}
          src={item.doodleSrc}
          alt={item.doodleAlt || item.alt || 'キャラクターアイコン'}
          width={260}
          height={260}
          className="w-full h-full object-contain select-none"
        />
      </div>
      {item.doodleBadge && (
        <span className="px-3 py-1 kn-tag bg-white/15 text-white/90 text-[12px]">
          {item.doodleBadge}
        </span>
      )}
    </div>
  ) : (
    <div
      data-testid={active ? 'photo-lightbox-image' : undefined}
      className="relative aspect-[4/5] w-full max-w-[min(100%,440px)] rounded-3xl overflow-hidden border border-white/15 shadow-2xl pointer-events-none"
    >
      <EditorialPhoto scene={item.scene ?? 'vinyl_corner'} caption={typeof item.caption === 'string' ? item.caption : ''} />
    </div>
  );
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
    { topColor: '#0D0E11', bottomColor: '#0D0E11', dark: true },
    { topColor: '#0D0E11', bottomColor: '#0D0E11', dark: true }
  );

  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const dragOffsetRef = useRef(0);
  const [snappingBack, setSnappingBack] = useState(false);
  const [settleAnim, setSettleAnim] = useState<{ targetIdx: number; direction: 1 | -1 } | null>(null);
  const settleAnimRef = useRef<{ targetIdx: number; direction: 1 | -1 } | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const snapBackTimerRef = useRef<number | null>(null);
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

  const clearSettleTimers = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (snapBackTimerRef.current !== null) {
      window.clearTimeout(snapBackTimerRef.current);
      snapBackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearSingleTapTimer();
      clearSettleTimers();
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [clearSettleTimers, clearSingleTapTimer]);

  const finishSettle = useCallback(
    (pending: { targetIdx: number; direction: 1 | -1 } | null) => {
      if (!pending) return;
      clearSettleTimers();
      settleAnimRef.current = null;
      dragOffsetRef.current = 0;
      setSettleAnim(null);
      setDragOffset(null);
      setSnappingBack(false);
      if (!isControlled) setUncontrolledIndex(pending.targetIdx);
      onChangeIndex?.(pending.targetIdx);
    },
    [clearSettleTimers, isControlled, onChangeIndex]
  );

  const triggerSnapBack = useCallback(() => {
    clearSettleTimers();
    dragOffsetRef.current = 0;
    setDragOffset(null);
    setSnappingBack(true);
    snapBackTimerRef.current = window.setTimeout(() => {
      snapBackTimerRef.current = null;
      setSnappingBack(false);
    }, 280);
  }, [clearSettleTimers]);

  const goToIndex = useCallback(
    (nextIdx: number, forcedDirection?: 1 | -1) => {
      if (items.length <= 1) {
        if (dragOffsetRef.current !== 0) triggerSnapBack();
        return;
      }
      // If a previous slide animation is still in progress, finish it cleanly before starting a new jump.
      const activePending = settleAnimRef.current;
      const baseIdx = activePending ? activePending.targetIdx : safeIdx;
      const resolved = loopNavigation
        ? ((nextIdx % items.length) + items.length) % items.length
        : clampZoomValue(nextIdx, 0, items.length - 1);
      if (resolved === baseIdx) {
        if (dragOffsetRef.current !== 0) triggerSnapBack();
        return;
      }
      if (activePending) {
        finishSettle({ targetIdx: resolved, direction: activePending.direction });
        return;
      }
      const direction: 1 | -1 = forcedDirection ?? (nextIdx > safeIdx ? 1 : -1);
      clearSingleTapTimer();
      clearSettleTimers();
      setDismissOffsetY(0);
      setSnappingBack(false);
      const nextSettle = { targetIdx: resolved, direction };
      settleAnimRef.current = nextSettle;
      setSettleAnim(nextSettle);
      setDragOffset(null);
      dragOffsetRef.current = 0;
      settleTimerRef.current = window.setTimeout(() => {
        if (settleAnimRef.current === nextSettle) {
          finishSettle(nextSettle);
        }
      }, 330);
    },
    [clearSettleTimers, clearSingleTapTimer, finishSettle, items.length, loopNavigation, safeIdx, triggerSnapBack]
  );

  const activeMediaKey =
    current?.id ??
    `${safeIdx}:${current?.url || current?.fallbackUrl || current?.doodleSrc || current?.scene || ''}`;

  const getAdjacentIndex = (direction: number) => {
    const next = safeIdx + direction;
    if (items.length < 2) return -1;
    if (loopNavigation) return (next + items.length) % items.length;
    return next >= 0 && next < items.length ? next : -1;
  };

  const handleHorizontalSwipeMove = useCallback((offset: number | null) => {
    if (offset === null) {
      if (settleAnimRef.current) return;
      if (dragOffsetRef.current !== 0) {
        triggerSnapBack();
      } else {
        setDragOffset(null);
      }
      return;
    }
    clearSingleTapTimer();
    if (settleAnimRef.current) {
      finishSettle(settleAnimRef.current);
    }
    if (items.length < 2) return;
    const next = offset < 0 ? safeIdx + 1 : safeIdx - 1;
    const hasNeighbor = loopNavigation || (next >= 0 && next < items.length);
    const drag = hasNeighbor ? offset : offset * 0.24;
    dragOffsetRef.current = drag;
    setSnappingBack(false);
    setDragOffset(drag);
  }, [clearSingleTapTimer, finishSettle, items.length, loopNavigation, safeIdx, triggerSnapBack]);

  const zoom = usePhotoZoom({
    resetKey: `${open ? '1' : '0'}:${activeMediaKey}`,
    disabled: !open,
    onHorizontalSwipeMove: handleHorizontalSwipeMove,
    onHorizontalSwipe: useCallback(
      (dir: 'next' | 'prev') => {
        const direction: 1 | -1 = dir === 'next' ? 1 : -1;
        goToIndex(safeIdx + direction, direction);
      },
      [goToIndex, safeIdx]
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
      clearSettleTimers();
      setDismissOffsetY(0);
      setChromeVisible(true);
      dragOffsetRef.current = 0;
      settleAnimRef.current = null;
      setDragOffset(null);
      setSnappingBack(false);
      setSettleAnim(null);
      setSaveState('idle');
      return;
    }
    if (Math.abs(scale - prevScaleRef.current) > 0.01) {
      clearSingleTapTimer();
      prevScaleRef.current = scale;
    }
  }, [clearSettleTimers, clearSingleTapTimer, open, scale]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        goToIndex(safeIdx + 1, 1);
      } else if (e.key === 'ArrowLeft') {
        goToIndex(safeIdx - 1, -1);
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
      feedback: 'image',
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
        showAppToast('画像リンクをコピーしました');
        setShareDone(true);
        window.setTimeout(() => setShareDone(false), 1800);
        return;
      }
      showAppToast('画像を共有できませんでした', 'error');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        showAppToast('画像を共有できませんでした', 'error');
      }
    }
  }, [activeImageSrc, current, defaultTitle]);

  const handleStageClick = useCallback(() => {
    if (settleAnimRef.current) return;
    if (singleTapTimerRef.current !== null) {
      clearSingleTapTimer();
      return;
    }
    const scaleAtTap = scale;
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      if (Math.abs(prevScaleRef.current - scaleAtTap) > 0.01) return;
      setChromeVisible((v) => !v);
    }, 220);
  }, [clearSingleTapTimer, scale]);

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
      if (dragOffsetRef.current !== 0 || now - lastStageTouchEndAtRef.current < 320) {
        clearSingleTapTimer();
      }
      lastStageTouchEndAtRef.current = now;
      handlers.onTouchEnd(e);
    },
    [clearSingleTapTimer, handlers]
  );

  if (!open || items.length === 0 || !current) return null;

  const isFloating = chromeMode === 'floating';
  const baseAlpha = backdropTone === 'translucent' ? 0.985 : 1;
  const bgOpacity = clampZoomValue(baseAlpha - dismissOffsetY / 280, 0.45, baseAlpha);
  const displayIdx = settleAnim ? settleAnim.targetIdx : safeIdx;
  const displayItem = items[displayIdx] ?? current;
  const resolvedTitle = displayItem.title ?? defaultTitle;
  const resolvedSubtitle = displayItem.subtitle ?? defaultSubtitle;
  const hasPrevArrow = items.length > 1 && (loopNavigation || displayIdx > 0) && !zoom.isZoomed;
  const hasNextArrow = items.length > 1 && (loopNavigation || displayIdx < items.length - 1) && !zoom.isZoomed;
  const showArrows = hasPrevArrow || hasNextArrow;

  const prevSlotIdx =
    !zoom.isZoomed && items.length > 1
      ? settleAnim?.direction === -1
        ? settleAnim.targetIdx
        : getAdjacentIndex(-1)
      : -1;
  const nextSlotIdx =
    !zoom.isZoomed && items.length > 1
      ? settleAnim?.direction === 1
        ? settleAnim.targetIdx
        : getAdjacentIndex(1)
      : -1;

  const trackTransform = settleAnim
    ? `translate3d(calc(${settleAnim.direction === 1 ? '-100% - 16px' : '100% + 16px'}), 0, 0)`
    : dragOffset !== null
      ? `translate3d(${dragOffset}px, 0, 0)`
      : 'translate3d(0px, 0, 0)';
  const trackTransition = settleAnim
    ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)'
    : snappingBack
      ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none';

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
        className={zoom.isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
      >
        <div
          className="absolute inset-0 will-change-transform"
          style={{
            transform: trackTransform,
            transition: trackTransition,
          }}
          onTransitionEnd={(event) => {
            if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
            if (settleAnimRef.current) {
              finishSettle(settleAnimRef.current);
            } else if (snappingBack) {
              setSnappingBack(false);
            }
          }}
        >
          {prevSlotIdx >= 0 && items[prevSlotIdx] && (
            <div
              aria-hidden="true"
              className="kn-photo-slide"
              style={{ transform: 'translate3d(calc(-100% - 16px), 0, 0)' }}
            >
              {renderLightboxMedia(items[prevSlotIdx], false, imageClassName)}
            </div>
          )}
          <div className="kn-photo-slide">
            {renderLightboxMedia(current, true, imageClassName)}
          </div>
          {nextSlotIdx >= 0 && items[nextSlotIdx] && (
            <div
              aria-hidden="true"
              className="kn-photo-slide"
              style={{ transform: 'translate3d(calc(100% + 16px), 0, 0)' }}
            >
              {renderLightboxMedia(items[nextSlotIdx], false, imageClassName)}
            </div>
          )}
        </div>
      </PhotoStageSurface>

      {showArrows && (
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
              className={`absolute left-2 top-1/2 -translate-y-1/2 z-30 p-1 transition-opacity duration-200 ${
                chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                aria-label="前の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  goToIndex(displayIdx - 1, -1);
                }}
                className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 ring-1 ring-white/15 text-white flex items-center justify-center transition-colors smooth-tap"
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
              className={`absolute right-2 top-1/2 -translate-y-1/2 z-30 p-1 transition-opacity duration-200 ${
                chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                aria-label="次の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  goToIndex(displayIdx + 1, 1);
                }}
                className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 ring-1 ring-white/15 text-white flex items-center justify-center transition-colors smooth-tap"
              >
                <AppIcon name="chevronRight" className="w-5 h-5 pointer-events-none" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );

  const lightboxTree = isFloating ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      data-testid="photo-lightbox"
      className="fixed inset-0 z-[80] text-white select-none overflow-hidden flex flex-col kn-lightbox-enter"
      style={{ backgroundColor: `rgba(13, 14, 17, ${bgOpacity})` }}
    >
      {stageNode}

      {/* Floating Top Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/75 via-black/35 to-transparent pt-[max(12px,env(safe-area-inset-top,12px))] pb-6 px-3 flex items-center justify-between gap-2 transition-[opacity,transform] duration-200 ease-out ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2 pointer-events-none'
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
              <div className="text-[15px] font-semibold text-white leading-snug break-words">
                {resolvedTitle}
              </div>
            )}
            {resolvedSubtitle && (
              <div className="text-[12px] text-white/75 leading-snug mt-1 break-words font-num">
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
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/40 to-transparent pt-8 pb-[max(14px,env(safe-area-inset-bottom,14px))] px-4 flex flex-col items-center gap-3 transition-[opacity,transform] duration-200 ease-out ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'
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
                    i === displayIdx ? 'border-white scale-105 opacity-100' : 'border-transparent opacity-55 hover:opacity-85'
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
                <AppIcon name="share" className="w-5 h-5" />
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
      className="absolute inset-0 z-[80] text-white select-none overflow-hidden flex flex-col kn-lightbox-enter"
      style={{ backgroundColor: `rgba(13, 14, 17, ${bgOpacity})` }}
    >
      {stageNode}

      {/* Top Header Overlay (Tap photo to hide/show) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`kn-photo-viewer-header absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-start justify-between gap-3 transition-[opacity,transform] duration-200 ease-out ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <div className="min-w-0 flex items-center gap-2">
          <div className="min-w-0">
            {resolvedTitle && (
              <div className="text-[15px] font-semibold break-words leading-snug">{resolvedTitle}</div>
            )}
            {(resolvedSubtitle || displayItem.badge) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 mt-1">
                {resolvedSubtitle && (
                  <span className="text-[12px] text-white/75 break-words leading-relaxed font-num">{resolvedSubtitle}</span>
                )}
                {displayItem.badge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-white/15 text-white text-[11px] font-bold shrink-0">
                    {displayItem.badge}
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
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center smooth-tap"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Metadata / Indicator Overlay (Tap photo to hide/show) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`kn-photo-viewer-footer absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent space-y-2 transition-[opacity,transform] duration-200 ease-out ${
          chromeVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'
        }`}
      >
        {indicatorMode === 'dots' && items.length > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            {items.map((_, dotIdx) => (
              <button
                key={dotIdx}
                type="button"
                aria-label={`${dotIdx + 1}枚目の画像`}
                aria-current={dotIdx === displayIdx ? 'true' : undefined}
                onClick={() => goToIndex(dotIdx)}
                className="kn-photo-viewer-dot"
              >
                <span aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        {displayItem.caption && (
          <div className="max-h-[24dvh] overflow-y-auto text-xs text-white/90 text-center whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
            {displayItem.caption}
          </div>
        )}
        {displayItem.metaText && (
          <div className="text-[11px] text-white/60 text-center">
            {displayItem.metaText}
          </div>
        )}
      </div>
    </div>
  );

  return portal ? <ModalPortal>{lightboxTree}</ModalPortal> : lightboxTree;
}
