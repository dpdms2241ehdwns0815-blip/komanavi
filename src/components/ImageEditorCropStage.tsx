'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  clamp01,
  createInitialCropRect,
  FULL_CROP_RECT,
  type DrawStroke,
  type MosaicStroke,
  type NormalizedCropRect,
  type StickerOverlay,
  type TextOverlay,
  paintAnnotationsOnCanvas,
} from '@/lib/media/imageEditorCanvas';
import {
  getTargetAspectRatio,
  type ImageAspectPreset,
} from '@/lib/media/imageFileSupport';

type CropHandle = 'tl' | 'tr' | 'bl' | 'br' | 'move';

interface ImageEditorCropStageProps {
  imageUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  rotationDeg: 0 | 90 | 180 | 270;
  rotationPending?: boolean;
  crop: NormalizedCropRect;
  aspect: ImageAspectPreset;
  allowAspectPresets: ImageAspectPreset[];
  circleMask?: boolean;
  strokes: DrawStroke[];
  mosaics: MosaicStroke[];
  texts: TextOverlay[];
  stickers: StickerOverlay[];
  onChangeCrop: (next: NormalizedCropRect) => void;
  onChangeAspect: (nextAspect: ImageAspectPreset, nextCrop: NormalizedCropRect) => void;
  onRotate: () => void;
  onResetCrop: () => void;
  onCancel: () => void;
  onApply: () => void;
}

const ASPECT_LABELS: Record<ImageAspectPreset, string> = {
  original: '自由',
  '1:1': '1:1',
  '4:5': '4:5',
  '4:3': '4:3',
  '16:9': '16:9',
};

const MIN_CROP_SIDE = 0.14;

export function ImageEditorCropStage({
  imageUrl,
  naturalWidth,
  naturalHeight,
  rotationPending = false,
  crop,
  aspect,
  allowAspectPresets,
  circleMask = false,
  strokes,
  mosaics,
  texts,
  stickers,
  onChangeCrop,
  onChangeAspect,
  onRotate,
  onResetCrop,
  onCancel,
  onApply,
}: Omit<ImageEditorCropStageProps, 'rotationDeg'> & { rotationDeg?: 0 | 90 | 180 | 270 }) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decodedImgCacheRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 312, h: 400 });
  const dragRef = useRef<{
    pointerId: number;
    handle: CropHandle;
    startX: number;
    startY: number;
    startCrop: NormalizedCropRect;
    imgW: number;
    imgH: number;
  } | null>(null);

  const imgAspect =
    naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setStageBox({
          w: Math.max(120, Math.floor(r.width - 36)),
          h: Math.max(120, Math.floor(r.height - 36)),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const displayW = Math.max(
    80,
    Math.floor(Math.min(stageBox.w, stageBox.h * imgAspect))
  );
  const displayH = Math.max(80, Math.floor(displayW / imgAspect));

  // Paint full rotated image + existing annotations onto preview canvas so crop matches final output
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageUrl || rotationPending) return;
    let cancelled = false;

    const paint = (img: HTMLImageElement) => {
      if (cancelled || !canvasRef.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.round(displayW * dpr));
      const ch = Math.max(1, Math.round(displayH * dpr));
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);

      const hasAnyAnnotations =
        strokes.length > 0 || mosaics.length > 0 || texts.length > 0 || stickers.length > 0;
      if (!hasAnyAnnotations) return;

      let mosaicSource: HTMLCanvasElement = canvas;
      if (mosaics.length > 0) {
        mosaicSource = document.createElement('canvas');
        mosaicSource.width = cw;
        mosaicSource.height = ch;
        const sCtx = mosaicSource.getContext('2d');
        sCtx?.drawImage(canvas, 0, 0);
      }
      paintAnnotationsOnCanvas({
        ctx,
        sourceCanvas: mosaicSource,
        crop: FULL_CROP_RECT,
        outW: cw,
        outH: ch,
        strokes,
        mosaics,
        texts,
        stickers,
      });
      if (mosaicSource !== canvas) {
        mosaicSource.width = 0;
        mosaicSource.height = 0;
      }
    };

    const cached = decodedImgCacheRef.current;
    if (cached && cached.url === imageUrl && cached.img.complete && cached.img.naturalWidth > 0) {
      paint(cached.img);
    } else {
      const img = new Image();
      img.onload = () => {
        decodedImgCacheRef.current = { url: imageUrl, img };
        paint(img);
      };
      img.src = imageUrl;
    }
    return () => {
      cancelled = true;
    };
  }, [imageUrl, rotationPending, displayW, displayH, strokes, mosaics, texts, stickers]);

  const startDrag = (handle: CropHandle, e: React.PointerEvent) => {
    if (rotationPending) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
      imgW: displayW,
      imgH: displayH,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const ds = dragRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dx = (e.clientX - ds.startX) / Math.max(1, ds.imgW);
    const dy = (e.clientY - ds.startY) / Math.max(1, ds.imgH);
    const sc = ds.startCrop;

    if (ds.handle === 'move') {
      const nextX = Math.max(0, Math.min(1 - sc.w, sc.x + dx));
      const nextY = Math.max(0, Math.min(1 - sc.h, sc.y + dy));
      onChangeCrop({ ...sc, x: nextX, y: nextY });
      return;
    }

    const lockedRatio =
      aspect !== 'original'
        ? getTargetAspectRatio(aspect, naturalWidth, naturalHeight)
        : null;
    // ratio in normalized image coords: (w * imgW) / (h * imgH) = lockedRatio => w/h = lockedRatio / imgAspect
    const normRatio = lockedRatio ? lockedRatio / Math.max(0.05, imgAspect) : null;

    let left = sc.x;
    let right = sc.x + sc.w;
    let top = sc.y;
    let bottom = sc.y + sc.h;

    if (ds.handle === 'tl' || ds.handle === 'bl') {
      left = Math.max(0, Math.min(right - MIN_CROP_SIDE, sc.x + dx));
    }
    if (ds.handle === 'tr' || ds.handle === 'br') {
      right = Math.min(1, Math.max(left + MIN_CROP_SIDE, sc.x + sc.w + dx));
    }
    if (ds.handle === 'tl' || ds.handle === 'tr') {
      top = Math.max(0, Math.min(bottom - MIN_CROP_SIDE, sc.y + dy));
    }
    if (ds.handle === 'bl' || ds.handle === 'br') {
      bottom = Math.min(1, Math.max(top + MIN_CROP_SIDE, sc.y + sc.h + dy));
    }

    if (normRatio) {
      let w = right - left;
      let h = bottom - top;
      const desiredH = w / normRatio;
      if (desiredH <= h) {
        h = desiredH;
      } else {
        w = h * normRatio;
      }
      const maxW = ds.handle === 'tl' || ds.handle === 'bl' ? right : 1 - left;
      const maxH = ds.handle === 'tl' || ds.handle === 'tr' ? bottom : 1 - top;
      if (w > maxW) {
        w = maxW;
        h = w / normRatio;
      }
      if (h > maxH) {
        h = maxH;
        w = h * normRatio;
      }
      if (w < MIN_CROP_SIDE) {
        w = MIN_CROP_SIDE;
        h = w / normRatio;
      }
      if (h < MIN_CROP_SIDE) {
        h = MIN_CROP_SIDE;
        w = h * normRatio;
      }
      if (w > maxW) {
        w = maxW;
        h = w / normRatio;
      }
      if (h > maxH) {
        h = maxH;
        w = h * normRatio;
      }
      if (ds.handle === 'tl' || ds.handle === 'bl') left = right - w;
      else right = left + w;
      if (ds.handle === 'tl' || ds.handle === 'tr') top = bottom - h;
      else bottom = top + h;
    }

    onChangeCrop({
      x: clamp01(left),
      y: clamp01(top),
      w: Math.max(0.05, Math.min(1, right - left)),
      h: Math.max(0.05, Math.min(1, bottom - top)),
    });
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const cropLeftPx = crop.x * displayW;
  const cropTopPx = crop.y * displayH;
  const cropWPx = crop.w * displayW;
  const cropHPx = crop.h * displayH;

  return (
    <div className="fixed inset-0 z-[131] flex flex-col overflow-hidden bg-[#121212] text-white select-none">
      {/* Top Safe Area Spacer */}
      <div className="shrink-0 h-[max(1rem,var(--sat))]" />

      {/* Center Crop Stage (Image 3 style) */}
      <div
        ref={stageRef}
        className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden px-4 py-4"
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          className="relative touch-none"
          style={{ width: `${displayW}px`, height: `${displayH}px` }}
        >
          <canvas
            ref={canvasRef}
            className="block w-full h-full pointer-events-none"
          />

          {/* Dimmed Scrim Outside Crop Frame */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 right-0 top-0 bg-black/60"
            style={{ height: `${cropTopPx}px` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 right-0 bottom-0 bg-black/60"
            style={{ height: `${Math.max(0, displayH - (cropTopPx + cropHPx))}px` }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 bg-black/60"
            style={{
              top: `${cropTopPx}px`,
              height: `${cropHPx}px`,
              width: `${cropLeftPx}px`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bg-black/60"
            style={{
              top: `${cropTopPx}px`,
              height: `${cropHPx}px`,
              width: `${Math.max(0, displayW - (cropLeftPx + cropWPx))}px`,
            }}
          />

          {/* Active Crop Box with 3x3 Grid & L-shaped White Corner Handles */}
          <div
            onPointerDown={(e) => startDrag('move', e)}
            style={{
              left: `${cropLeftPx}px`,
              top: `${cropTopPx}px`,
              width: `${cropWPx}px`,
              height: `${cropHPx}px`,
            }}
            className="absolute border border-white/80 cursor-move touch-none"
          >
            {/* 3x3 Rule-of-Thirds Grid */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              <span className="border-r border-b border-white/40" />
              <span className="border-r border-b border-white/40" />
              <span className="border-b border-white/40" />
              <span className="border-r border-b border-white/40" />
              <span className="border-r border-b border-white/40" />
              <span className="border-b border-white/40" />
              <span className="border-r border-white/40" />
              <span className="border-r border-white/40" />
              <span />
            </div>

            {circleMask && aspect === '1:1' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/90"
              />
            )}

            {/* 4 Corner L-Handles */}
            <button
              type="button"
              aria-label="左上を調整"
              onPointerDown={(e) => startDrag('tl', e)}
              className="absolute -top-2 -left-2 w-8 h-8 flex items-start justify-start p-1 cursor-nwse-resize touch-none"
            >
              <span className="block w-5 h-5 border-t-[4px] border-l-[4px] border-white" />
            </button>
            <button
              type="button"
              aria-label="右上を調整"
              onPointerDown={(e) => startDrag('tr', e)}
              className="absolute -top-2 -right-2 w-8 h-8 flex items-start justify-end p-1 cursor-nesw-resize touch-none"
            >
              <span className="block w-5 h-5 border-t-[4px] border-r-[4px] border-white" />
            </button>
            <button
              type="button"
              aria-label="左下を調整"
              onPointerDown={(e) => startDrag('bl', e)}
              className="absolute -bottom-2 -left-2 w-8 h-8 flex items-end justify-start p-1 cursor-nesw-resize touch-none"
            >
              <span className="block w-5 h-5 border-b-[4px] border-l-[4px] border-white" />
            </button>
            <button
              type="button"
              aria-label="右下を調整"
              onPointerDown={(e) => startDrag('br', e)}
              className="absolute -bottom-2 -right-2 w-8 h-8 flex items-end justify-end p-1 cursor-nwse-resize touch-none"
            >
              <span className="block w-5 h-5 border-b-[4px] border-r-[4px] border-white" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Controls (Image 3 two-row layout) */}
      <div className="shrink-0 bg-[#121212] pb-[max(0.85rem,var(--sab))]">
        {allowAspectPresets.length > 1 && (
          <div className="px-4 pb-2 flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar">
            {allowAspectPresets.map((preset) => {
              const selected = aspect === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    const nextCrop = createInitialCropRect(preset, naturalWidth, naturalHeight);
                    onChangeAspect(preset, nextCrop);
                  }}
                  className={`h-7 px-3 rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                    selected
                      ? 'bg-white text-[#121212]'
                      : 'bg-white/10 text-white/80 hover:bg-white/20'
                  }`}
                >
                  {ASPECT_LABELS[preset]}
                </button>
              );
            })}
          </div>
        )}

        {/* Row 1: Rotate (left) & Reset/Restore (right) */}
        <div className="px-5 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onRotate}
            aria-label="90度回転"
            className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors smooth-tap shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 11h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" />
              <path d="M7 9a5 5 0 0 1 5-5h1" />
              <path d="M11 2l2.5 2L11 6" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onResetCrop}
            className="min-h-[44px] px-2 text-[14px] font-medium text-white hover:opacity-80 whitespace-nowrap shrink-0 transition-opacity smooth-tap"
          >
            元に戻す
          </button>
        </div>

        {/* Row 2: Cancel (×) left & Apply (✓) right */}
        <div className="px-5 pt-0.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCancel}
            aria-label="キャンセル"
            className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors smooth-tap shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>

          <button
            type="button"
            disabled={rotationPending}
            onClick={onApply}
            aria-label="適用"
            className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 disabled:opacity-40 transition-colors smooth-tap shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
