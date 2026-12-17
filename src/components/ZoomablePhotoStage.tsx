'use client';

import React from 'react';
import { usePhotoZoom } from '@/hooks/usePhotoZoom';

export type PhotoZoomController = ReturnType<typeof usePhotoZoom>;

interface PhotoStageSurfaceProps {
  zoom: PhotoZoomController;
  className?: string;
  contentClassName?: string;
  extraTranslateY?: number;
  showZoomBadge?: boolean;
  onStageClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onStageDoubleClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onStageTouchStart?: (e: React.TouchEvent<HTMLDivElement>) => void;
  onStageTouchMove?: (e: React.TouchEvent<HTMLDivElement>) => void;
  onStageTouchEnd?: (e: React.TouchEvent<HTMLDivElement>) => void;
  onStageTouchCancel?: (e: React.TouchEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}

/**
 * Shared zoom stage layout surface: stretches across both horizontal and vertical flex containers
 * and anchors its inner transform layer with `absolute inset-0` so children never collapse to 0px.
 */
export function PhotoStageSurface({
  zoom,
  className = '',
  contentClassName = '',
  extraTranslateY = 0,
  showZoomBadge = true,
  onStageClick,
  onStageDoubleClick,
  onStageTouchStart,
  onStageTouchMove,
  onStageTouchEnd,
  onStageTouchCancel,
  children,
}: PhotoStageSurfaceProps) {
  return (
    <div
      ref={zoom.stageRef}
      data-testid="photo-lightbox-stage"
      onMouseDown={zoom.handlers.onMouseDown}
      onMouseMove={zoom.handlers.onMouseMove}
      onMouseUp={zoom.handlers.onMouseUp}
      onMouseLeave={zoom.handlers.onMouseLeave}
      onTouchStart={(e) => {
        zoom.handlers.onTouchStart(e);
        onStageTouchStart?.(e);
      }}
      onTouchMove={(e) => {
        zoom.handlers.onTouchMove(e);
        onStageTouchMove?.(e);
      }}
      onTouchEnd={(e) => {
        if (onStageTouchEnd) onStageTouchEnd(e);
        else zoom.handlers.onTouchEnd(e);
      }}
      onTouchCancel={(e) => {
        zoom.handlers.onTouchCancel();
        onStageTouchCancel?.(e);
      }}
      onDoubleClick={(e) => {
        if (onStageDoubleClick) onStageDoubleClick(e);
        else zoom.handlers.onDoubleClick(e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (zoom.consumeSuppressedClick()) return;
        onStageClick?.(e);
      }}
      style={{ touchAction: 'none' }}
      className={`relative flex-1 self-stretch h-full min-h-0 w-full flex flex-col items-center justify-center overflow-hidden select-none ${
        zoom.isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
      } ${className}`}
    >
      <div
        style={{
          transform: `translate3d(${zoom.offset.x}px, ${zoom.offset.y + extraTranslateY}px, 0) scale(${zoom.scale})`,
          transition: zoom.isAnimating
            ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
            : 'none',
          willChange: 'transform',
        }}
        className={`absolute inset-0 flex items-center justify-center ${contentClassName}`}
      >
        {children}
      </div>

      {showZoomBadge && zoom.isZoomed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            zoom.resetZoom(true);
          }}
          aria-label="拡大率をリセット"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-full bg-black/65 text-white text-[11px] font-num font-bold smooth-tap"
        >
          {Math.round(zoom.scale * 100)}%
        </button>
      )}
    </div>
  );
}

interface ZoomablePhotoStageProps {
  resetKey?: string | number;
  className?: string;
  contentClassName?: string;
  extraTranslateY?: number;
  showZoomBadge?: boolean;
  onHorizontalSwipe?: (direction: 'next' | 'prev') => void;
  onVerticalDismissMove?: (offsetY: number) => void;
  onVerticalDismissEnd?: (offsetY: number) => void;
  children: React.ReactNode;
}

/**
 * Isolated zoomable stage (`touch-action: none`) for fullscreen photo lightboxes.
 * Supports double-click / double-tap toggle (1x <-> 2.5x), pinch, mouse wheel, and drag pan.
 */
export function ZoomablePhotoStage({
  resetKey,
  className = '',
  contentClassName = '',
  extraTranslateY = 0,
  showZoomBadge = true,
  onHorizontalSwipe,
  onVerticalDismissMove,
  onVerticalDismissEnd,
  children,
}: ZoomablePhotoStageProps) {
  const [localDismissY, setLocalDismissY] = React.useState(0);
  const handleVerticalDismissMove = React.useCallback(
    (offsetY: number) => {
      if (onVerticalDismissMove) {
        onVerticalDismissMove(offsetY);
      } else if (onVerticalDismissEnd) {
        setLocalDismissY(offsetY);
      }
    },
    [onVerticalDismissMove, onVerticalDismissEnd]
  );
  const handleVerticalDismissEnd = React.useCallback(
    (offsetY: number) => {
      setLocalDismissY(0);
      onVerticalDismissEnd?.(offsetY);
    },
    [onVerticalDismissEnd]
  );
  React.useEffect(() => {
    setLocalDismissY(0);
  }, [resetKey]);

  const zoom = usePhotoZoom({
    resetKey,
    onHorizontalSwipe,
    onVerticalDismissMove: onVerticalDismissMove || onVerticalDismissEnd ? handleVerticalDismissMove : undefined,
    onVerticalDismissEnd: onVerticalDismissEnd ? handleVerticalDismissEnd : undefined,
  });

  const combinedTranslateY = extraTranslateY + (onVerticalDismissMove ? 0 : localDismissY);

  return (
    <PhotoStageSurface
      zoom={zoom}
      className={className}
      contentClassName={contentClassName}
      extraTranslateY={combinedTranslateY}
      showZoomBadge={showZoomBadge}
    >
      {children}
    </PhotoStageSurface>
  );
}
