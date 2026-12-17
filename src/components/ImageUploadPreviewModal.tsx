'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
  computeCropAndOutputMetrics,
  formatImageByteSize,
  prepareBrowserRenderableImageFile,
  renderEditedImageFile,
  type ImageAspectPreset,
  type ImageEditTransform,
} from '@/lib/media/imageFileSupport';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';

export interface ImagePreviewPresetOptions {
  title?: string;
  confirmLabel?: string;
  defaultAspect?: ImageAspectPreset;
  allowAspectPresets?: ImageAspectPreset[];
  defaultMaxSide?: number;
  maxSideCap?: number;
  defaultQuality?: number;
  circleMask?: boolean;
  preferredFormat?: 'auto' | 'image/webp' | 'image/jpeg' | 'image/png';
}

interface ImageUploadPreviewModalProps {
  files: File[];
  options?: ImagePreviewPresetOptions;
  onConfirm: (editedFiles: File[]) => void | Promise<void>;
  onCancel: () => void;
}

const ASPECT_LABELS: Record<ImageAspectPreset, string> = {
  original: 'オリジナル',
  '1:1': '1:1',
  '4:5': '4:5',
  '4:3': '4:3',
  '16:9': '16:9',
};

const MAX_SIDE_PRESETS: Array<{ value: number; label: string; sub: string }> = [
  { value: 800, label: '小', sub: '800px' },
  { value: 1280, label: '標準', sub: '1280px' },
  { value: 1920, label: '大', sub: '1920px' },
  { value: 0, label: '原寸', sub: 'そのまま' },
];

const QUALITY_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.68, label: '軽量' },
  { value: 0.84, label: '標準' },
  { value: 0.94, label: '高画質' },
];

async function createOrientedPreviewUrl(
  file: File,
  rotationDeg: 0 | 90 | 180 | 270
): Promise<{ url: string; width: number; height: number; isObjectUrl: boolean }> {
  const ready = await prepareBrowserRenderableImageFile(file);
  if (rotationDeg === 0) {
    const url = URL.createObjectURL(ready);
    try {
      const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
        img.onerror = () => reject(new Error('PREVIEW_DECODE_FAILED'));
        img.src = url;
      });
      return { url, width: dims.width, height: dims.height, isObjectUrl: true };
    } catch {
      URL.revokeObjectURL(url);
    }
  }
  const rendered = await renderEditedImageFile({
    sourceFile: ready,
    transform: {
      aspect: 'original',
      maxSide: 1600,
      quality: 0.9,
      zoom: 1,
      panX: 0,
      panY: 0,
      rotationDeg,
      format: 'auto',
    },
    includeDataUrl: false,
  });
  const url = URL.createObjectURL(rendered.blob);
  return { url, width: rendered.width, height: rendered.height, isObjectUrl: true };
}

export function ImageUploadPreviewModal({
  files,
  options,
  onConfirm,
  onCancel,
}: ImageUploadPreviewModalProps) {
  const active = files.length > 0;
  useOverlayLock(active, onCancel);
  useSystemBarOverride(active, { topColor: '#FFFFFF', bottomColor: '#FFFFFF', dark: false });

  const defaultTransform = useCallback((): ImageEditTransform => {
    const cap = options?.maxSideCap;
    const rawDefaultMax = options?.defaultMaxSide ?? 1280;
    const maxSide = cap && cap > 0 ? Math.min(cap, rawDefaultMax || cap) : rawDefaultMax;
    return {
      aspect: options?.defaultAspect ?? 'original',
      maxSide,
      quality: options?.defaultQuality ?? 0.84,
      zoom: 1,
      panX: 0,
      panY: 0,
      rotationDeg: 0,
      format: options?.preferredFormat ?? 'auto',
    };
  }, [options]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedFiles, setCompletedFiles] = useState<File[]>([]);
  const [transform, setTransform] = useState<ImageEditTransform>(() => defaultTransform());
  const [showAdvancedSize, setShowAdvancedSize] = useState(false);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const [previewState, setPreviewState] = useState<{
    url: string;
    naturalWidth: number;
    naturalHeight: number;
    loading: boolean;
    error: string | null;
  }>({
    url: '',
    naturalWidth: 0,
    naturalHeight: 0,
    loading: true,
    error: null,
  });
  const [estimatedOutput, setEstimatedOutput] = useState<{
    width: number;
    height: number;
    bytes: number;
  } | null>(null);
  const [applying, setApplying] = useState(false);

  const previewUrlRef = useRef<string>('');
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    frameW: number;
    frameH: number;
  } | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 300, h: 320 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageBox({
          w: Math.max(120, Math.floor(rect.width - 32)),
          h: Math.max(140, Math.floor(rect.height - 32)),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active, showAdvancedSize]);

  const currentFile = files[currentIndex] ?? null;

  useEffect(() => {
    setCurrentIndex(0);
    setCompletedFiles([]);
    setTransform(defaultTransform());
    setEstimatedOutput(null);
    setShowAdvancedSize(false);
  }, [files, defaultTransform]);

  useEffect(() => {
    if (!currentFile) return;
    let cancelled = false;
    setPreviewState((prev) => ({ ...prev, loading: true, error: null }));

    void (async () => {
      try {
        const res = await createOrientedPreviewUrl(currentFile, transform.rotationDeg);
        if (cancelled) {
          if (res.isObjectUrl) URL.revokeObjectURL(res.url);
          return;
        }
        if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(previewUrlRef.current);
          } catch {
            // ignore
          }
        }
        previewUrlRef.current = res.url;
        setPreviewState({
          url: res.url,
          naturalWidth: res.width,
          naturalHeight: res.height,
          loading: false,
          error: null,
        });
      } catch (err) {
        if (cancelled) return;
        setPreviewState({
          url: '',
          naturalWidth: 0,
          naturalHeight: 0,
          loading: false,
          error:
            err instanceof Error && err.message
              ? err.message
              : '画像を読み込めませんでした',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentFile, transform.rotationDeg]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(previewUrlRef.current);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const previewMetrics = useMemo(() => {
    if (!previewState.naturalWidth || !previewState.naturalHeight) return null;
    return computeCropAndOutputMetrics({
      srcWidth: previewState.naturalWidth,
      srcHeight: previewState.naturalHeight,
      transform: { ...transform, rotationDeg: 0 },
    });
  }, [previewState.naturalWidth, previewState.naturalHeight, transform]);

  // Only compute output byte size estimate when the user opens the size/quality tray
  useEffect(() => {
    if (!showAdvancedSize || !currentFile || previewState.loading || previewState.error || !previewMetrics) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void renderEditedImageFile({
        sourceFile: currentFile,
        transform,
        includeDataUrl: false,
      })
        .then((res) => {
          if (cancelled) return;
          setEstimatedOutput({
            width: res.width,
            height: res.height,
            bytes: res.bytes,
          });
        })
        .catch(() => {
          if (!cancelled) setEstimatedOutput(null);
        });
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showAdvancedSize, currentFile, previewState.loading, previewState.error, previewMetrics, transform]);

  const allowedAspects: ImageAspectPreset[] = options?.allowAspectPresets ?? [
    'original',
    '1:1',
    '4:5',
    '4:3',
    '16:9',
  ];
  const visibleMaxSides = useMemo(() => {
    const cap = options?.maxSideCap;
    if (!cap || cap <= 0) return MAX_SIDE_PRESETS;
    return MAX_SIDE_PRESETS.filter((p) => p.value > 0 && p.value <= cap);
  }, [options?.maxSideCap]);

  const baseDef = useMemo(() => defaultTransform(), [defaultTransform]);
  const isEdited =
    transform.aspect !== baseDef.aspect ||
    transform.rotationDeg !== 0 ||
    Math.abs(transform.zoom - 1) > 0.01 ||
    Math.abs(transform.panX) > 0.01 ||
    Math.abs(transform.panY) > 0.01 ||
    transform.maxSide !== baseDef.maxSide ||
    Math.abs(transform.quality - baseDef.quality) > 0.01;

  const handleReset = () => {
    setTransform(defaultTransform());
  };

  const handleRotate = () => {
    setTransform((prev) => ({
      ...prev,
      rotationDeg: (((prev.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270),
      panX: 0,
      panY: 0,
    }));
  };

  const handleConfirmCurrent = async (applyToRemaining = false) => {
    if (!currentFile || applying || previewState.error) return;
    setApplying(true);
    try {
      const rendered = await renderEditedImageFile({
        sourceFile: currentFile,
        transform,
        includeDataUrl: false,
      });
      const nextBatch = [...completedFiles, rendered.file];

      if (applyToRemaining && currentIndex + 1 < files.length) {
        for (let i = currentIndex + 1; i < files.length; i += 1) {
          const restRes = await renderEditedImageFile({
            sourceFile: files[i],
            transform: {
              ...defaultTransform(),
              maxSide: transform.maxSide,
              quality: transform.quality,
            },
            includeDataUrl: false,
          });
          nextBatch.push(restRes.file);
        }
        await onConfirm(nextBatch);
        return;
      }

      if (currentIndex + 1 < files.length) {
        setCompletedFiles(nextBatch);
        setCurrentIndex((prev) => prev + 1);
        setTransform(defaultTransform());
      } else {
        await onConfirm(nextBatch);
      }
    } catch (err) {
      setPreviewState((prev) => ({
        ...prev,
        error:
          err instanceof Error && err.message
            ? err.message
            : '画像の処理に失敗しました',
      }));
    } finally {
      setApplying(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!frameRef.current || !previewMetrics) return;
    const rect = frameRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingCrop(true);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: transform.panX,
      startPanY: transform.panY,
      frameW: rect.width,
      frameH: rect.height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId || !previewMetrics) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    const headroomX = Math.max(0, previewMetrics.rotatedWidth - previewMetrics.cropWidth);
    const headroomY = Math.max(0, previewMetrics.rotatedHeight - previewMetrics.cropHeight);
    const scaleX = previewMetrics.cropWidth / ds.frameW;
    const scaleY = previewMetrics.cropHeight / ds.frameH;

    const deltaPanX = headroomX > 1 ? (2 * dx * scaleX) / headroomX : 0;
    const deltaPanY = headroomY > 1 ? (2 * dy * scaleY) / headroomY : 0;

    setTransform((prev) => ({
      ...prev,
      panX: Math.max(-1, Math.min(1, ds.startPanX + deltaPanX)),
      panY: Math.max(-1, Math.min(1, ds.startPanY + deltaPanY)),
    }));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      setIsDraggingCrop(false);
    }
  };

  if (!active || !currentFile) return null;

  const isMulti = files.length > 1;
  const remainingCount = files.length - currentIndex - 1;
  const sizeLabel =
    visibleMaxSides.find((p) => p.value === transform.maxSide)?.label ?? '標準';
  const qualityLabel =
    QUALITY_PRESETS.find((q) => Math.abs(q.value - transform.quality) < 0.03)?.label ?? '標準';

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={options?.title ?? '写真の調整'}
        className="fixed inset-0 z-[130] bg-[#FFFFFF] text-[var(--kn-text-primary)] flex flex-col overflow-hidden anim-slide"
      >
        {/* Minimal Native Header */}
        <header className="px-4 pt-[max(0.65rem,var(--sat))] pb-2.5 bg-[#FFFFFF] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={applying}
            aria-label="閉じる"
            className="w-9 h-9 -ml-1.5 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center transition-colors smooth-tap shrink-0"
          >
            <AppIcon name="close" className="w-5 h-5" />
          </button>

          <div className="min-w-0 flex items-center justify-center gap-1.5">
            <span className="text-[15px] font-bold tracking-[-0.01em] truncate">
              {options?.title ?? '写真の調整'}
            </span>
            {isMulti && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-secondary)] font-num shrink-0">
                {currentIndex + 1}/{files.length}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleReset}
            disabled={applying || !isEdited}
            className="px-2 py-1 text-[13px] font-semibold text-[var(--kn-brand)] disabled:text-[var(--kn-text-muted)] disabled:opacity-45 transition-colors smooth-tap shrink-0"
          >
            リセット
          </button>
        </header>

        {/* Hero Crop Stage */}
        <div
          ref={stageRef}
          className="flex-1 min-h-[240px] bg-[#111318] px-4 py-4 flex items-center justify-center relative overflow-hidden"
        >
          {previewState.loading ? (
            <div className="text-[13px] font-medium text-[#9CA3AF]">
              読み込み中...
            </div>
          ) : previewState.error ? (
            <div role="alert" className="px-4 text-center space-y-1.5 max-w-[280px]">
              <div className="text-[13px] font-bold text-[#F87171]">画像を読み込めませんでした</div>
              <p className="text-[12px] text-[#D1D5DB] leading-relaxed">{previewState.error}</p>
            </div>
          ) : previewMetrics && previewState.url ? (() => {
            const cropAspect = Math.max(0.1, previewMetrics.cropWidth / previewMetrics.cropHeight);
            const frameW = Math.max(80, Math.floor(Math.min(stageBox.w, stageBox.h * cropAspect)));
            const frameH = Math.max(80, Math.floor(frameW / cropAspect));
            return (
              <div
                ref={frameRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                style={{
                  width: `${frameW}px`,
                  height: `${frameH}px`,
                }}
                className="relative overflow-hidden rounded-[8px] bg-[#1D2028] touch-none select-none cursor-grab active:cursor-grabbing ring-1 ring-[#FFFFFF]/80"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewState.url}
                  alt="プレビュー"
                  draggable={false}
                  style={{
                    position: 'absolute',
                    left: `${(-previewMetrics.cropX / previewMetrics.cropWidth) * 100}%`,
                    top: `${(-previewMetrics.cropY / previewMetrics.cropHeight) * 100}%`,
                    width: `${(previewMetrics.rotatedWidth / previewMetrics.cropWidth) * 100}%`,
                    height: `${(previewMetrics.rotatedHeight / previewMetrics.cropHeight) * 100}%`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                  }}
                  className="pointer-events-none select-none"
                />

                {options?.circleMask && transform.aspect === '1:1' ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#FFFFFF] shadow-[0_0_0_9999px_rgba(0,0,0,0.48)]"
                  />
                ) : isDraggingCrop ? (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    <span className="border-r border-b border-[#FFFFFF]/35" />
                    <span className="border-r border-b border-[#FFFFFF]/35" />
                    <span className="border-b border-[#FFFFFF]/35" />
                    <span className="border-r border-b border-[#FFFFFF]/35" />
                    <span className="border-r border-b border-[#FFFFFF]/35" />
                    <span className="border-b border-[#FFFFFF]/35" />
                    <span className="border-r border-[#FFFFFF]/35" />
                    <span className="border-r border-[#FFFFFF]/35" />
                    <span />
                  </div>
                ) : null}
              </div>
            );
          })() : null}

          {/* Floating Rotate Button on Stage Corner */}
          {!previewState.loading && !previewState.error && (
            <button
              type="button"
              onClick={handleRotate}
              aria-label="90度回転"
              className="absolute right-3.5 bottom-3.5 h-8 px-2.5 rounded-full bg-[#1F242D] border border-[#FFFFFF]/20 text-[12px] font-semibold text-[#FFFFFF] inline-flex items-center gap-1 smooth-tap"
            >
              <span>↻</span>
              <span>回転</span>
            </button>
          )}
        </div>

        {/* Clean Single-Surface Editor Controls */}
        <div className="bg-[#FFFFFF] border-t border-[var(--kn-border-subtle)] px-4 pt-3 pb-2 space-y-3 shrink-0">
          {/* Aspect Ratio Row + Quality Toggle */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {allowedAspects.map((aspect) => {
                const selected = transform.aspect === aspect;
                return (
                  <button
                    key={aspect}
                    type="button"
                    onClick={() =>
                      setTransform((prev) => ({
                        ...prev,
                        aspect,
                        panX: 0,
                        panY: 0,
                      }))
                    }
                    className={`h-8 px-3 rounded-full text-[12px] font-semibold whitespace-nowrap transition-colors smooth-tap ${
                      selected
                        ? 'bg-[#191F28] text-[#FFFFFF]'
                        : 'bg-[#F3F5F8] text-[#4E5968] hover:bg-[#EAECEF]'
                    }`}
                  >
                    {ASPECT_LABELS[aspect]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedSize((v) => !v)}
              aria-expanded={showAdvancedSize}
              className={`h-8 px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors smooth-tap ${
                showAdvancedSize
                  ? 'bg-[#EEF4FF] text-[var(--kn-brand)]'
                  : 'bg-[#F3F5F8] text-[#4E5968]'
              }`}
            >
              <span>{sizeLabel} · {qualityLabel}</span>
              <AppIcon name="chevronDown" className={`w-3.5 h-3.5 transition-transform ${showAdvancedSize ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Minimal Zoom Slider */}
          <div className="flex items-center gap-3">
            <span className="text-[11.5px] font-semibold text-[#6B7684] shrink-0">ズーム</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={transform.zoom}
              disabled={previewState.loading || Boolean(previewState.error)}
              aria-label="拡大率"
              onChange={(e) => {
                const nextZoom = Number.parseFloat(e.target.value);
                setTransform((prev) => ({
                  ...prev,
                  zoom: Number.isFinite(nextZoom) ? nextZoom : 1,
                }));
              }}
              className="flex-1 h-1.5 rounded-full accent-[var(--kn-brand)] cursor-pointer"
            />
            <span className="w-10 text-right font-num text-[12px] font-semibold text-[#4E5968]">
              {transform.zoom.toFixed(1)}x
            </span>
          </div>

          {/* Expandable Size & Quality Options (Hidden by default for clean UI) */}
          {showAdvancedSize && (
            <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2.5 anim-fade">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#4E5968] shrink-0">サイズ</span>
                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  {visibleMaxSides.map((preset) => {
                    const selected = transform.maxSide === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setTransform((prev) => ({ ...prev, maxSide: preset.value }))}
                        className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-colors smooth-tap ${
                          selected
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                            : 'bg-[#F3F5F8] text-[#4E5968]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#4E5968] shrink-0">画質</span>
                <div className="flex items-center gap-1.5">
                  {QUALITY_PRESETS.map((q) => {
                    const selected = Math.abs(transform.quality - q.value) < 0.03;
                    return (
                      <button
                        key={q.value}
                        type="button"
                        onClick={() => setTransform((prev) => ({ ...prev, quality: q.value }))}
                        className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-colors smooth-tap ${
                          selected
                            ? 'bg-[#191F28] text-[#FFFFFF]'
                            : 'bg-[#F3F5F8] text-[#4E5968]'
                        }`}
                      >
                        {q.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {estimatedOutput && (
                <div className="text-right text-[11px] text-[#8B95A1] font-num">
                  出力目安 {estimatedOutput.width} × {estimatedOutput.height} · 約 {formatImageByteSize(estimatedOutput.bytes)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clean Bottom Action Footer */}
        <footer className="px-4 pt-2 pb-[max(0.85rem,var(--sab))] bg-[#FFFFFF] space-y-2 shrink-0">
          {isMulti && remainingCount > 0 && (
            <button
              type="button"
              disabled={applying || previewState.loading || Boolean(previewState.error)}
              onClick={() => void handleConfirmCurrent(true)}
              className="w-full h-10 rounded-xl bg-[#F3F5F8] hover:bg-[#EAECEF] text-[12.5px] font-semibold text-[#191F28] disabled:opacity-45 transition-colors smooth-tap"
            >
              残り{remainingCount + 1}枚をすべて適用
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={onCancel}
              className="h-12 px-5 rounded-[14px] bg-[#F3F5F8] text-[14px] font-semibold text-[#4E5968] disabled:opacity-45 smooth-tap shrink-0"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={applying || previewState.loading || Boolean(previewState.error)}
              onClick={() => void handleConfirmCurrent(false)}
              className="flex-1 h-12 rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-45 transition-colors smooth-tap"
            >
              {applying
                ? '処理中...'
                : isMulti && remainingCount > 0
                  ? `次へ (${currentIndex + 1}/${files.length})`
                  : options?.confirmLabel ?? '完了'}
            </button>
          </div>
        </footer>
      </div>
    </ModalPortal>
  );
}
