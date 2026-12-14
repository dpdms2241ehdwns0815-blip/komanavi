'use client';

import React from 'react';
import { usePhotoZoom } from '@/hooks/usePhotoZoom';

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
  const zoom = usePhotoZoom({
    resetKey,
    onHorizontalSwipe,
    onVerticalDismissMove,
    onVerticalDismissEnd,
  });

  return (
    <div
      ref={zoom.stageRef}
      {...zoom.handlers}
      onClick={(e) => {
        e.stopPropagation();
        if (zoom.consumeSuppressedClick()) return;
      }}
      style={{ touchAction: 'none' }}
      className={`relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden select-none ${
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
        className={`w-full h-full flex items-center justify-center ${contentClassName}`}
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
