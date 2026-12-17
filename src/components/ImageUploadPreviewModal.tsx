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
      // Fallback via canvas render for exotic formats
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
  const [baseDims, setBaseDims] = useState<{ width: number; height: number } | null>(null);
  const [estimatedOutput, setEstimatedOutput] = useState<{
    width: number;
    height: number;
    bytes: number;
    contentType: string;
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
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 300, h: 260 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageBox({
          w: Math.max(120, Math.floor(rect.width - 24)),
          h: Math.max(120, Math.floor(rect.height - 44)),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]);

  const currentFile = files[currentIndex] ?? null;

  // Reset queue whenever a brand new file list opens
  useEffect(() => {
    setCurrentIndex(0);
    setCompletedFiles([]);
    setTransform(defaultTransform());
    setBaseDims(null);
    setEstimatedOutput(null);
  }, [files, defaultTransform]);

  // Decode + orient current image whenever file or rotation changes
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
        if (transform.rotationDeg === 0) {
          setBaseDims({ width: res.width, height: res.height });
        } else {
          setBaseDims((prev) => prev ?? { width: res.width, height: res.height });
        }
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
              : 'この画像形式を読み込めませんでした。別の画像をお試しください。',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentFile, transform.rotationDeg]);

  // Revoke last preview object URL on unmount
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

  // Because previewUrl already has rotationDeg baked into pixels, crop metrics for the preview stage
  // use rotationDeg = 0 against previewState dimensions, while final render uses baseDims + full transform.
  const previewMetrics = useMemo(() => {
    if (!previewState.naturalWidth || !previewState.naturalHeight) return null;
    return computeCropAndOutputMetrics({
      srcWidth: previewState.naturalWidth,
      srcHeight: previewState.naturalHeight,
      transform: { ...transform, rotationDeg: 0 },
    });
  }, [previewState.naturalWidth, previewState.naturalHeight, transform]);

  // Debounced live output file size & pixel estimate
  useEffect(() => {
    if (!currentFile || previewState.loading || previewState.error || !previewMetrics) {
      setEstimatedOutput(null);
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
            contentType: res.contentType,
          });
        })
        .catch(() => {
          if (!cancelled) setEstimatedOutput(null);
        });
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentFile, previewState.loading, previewState.error, previewMetrics, transform]);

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
            : '画像の処理に失敗しました。別の画像をお試しください。',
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
    }
  };

  if (!active || !currentFile) return null;

  const isMulti = files.length > 1;
  const remainingCount = files.length - currentIndex - 1;
  const formatBadge = estimatedOutput?.contentType
    ? estimatedOutput.contentType.replace('image/', '').toUpperCase()
    : 'WEBP';

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={options?.title ?? '画像のプレビュー・サイズ設定'}
        className="fixed inset-0 z-[130] bg-[var(--kn-bg)] text-[var(--kn-text-primary)] flex flex-col overflow-hidden anim-slide"
      >
        {/* Top Bar */}
        <header className="px-4 pt-[max(0.75rem,var(--sat))] pb-3 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={applying}
            aria-label="閉じる"
            className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] flex items-center justify-center transition-colors smooth-tap shrink-0"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>

          <div className="min-w-0 text-center">
            <div className="text-[15px] font-bold tracking-[-0.015em] truncate">
              {options?.title ?? '画像のプレビュー・サイズ設定'}
            </div>
            {isMulti && (
              <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] font-num">
                {currentIndex + 1} / {files.length} 枚目
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleReset}
            disabled={applying}
            className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11.5px] font-bold text-[var(--kn-text-secondary)] transition-colors smooth-tap shrink-0"
          >
            リセット
          </button>
        </header>

        {/* Scrollable Body (Stage + Controls) */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 space-y-3">
          {/* Crop & Preview Frame Stage */}
          <div
            ref={stageRef}
            className="rounded-[22px] bg-[#12161E] p-3 flex flex-col items-center justify-center h-[38dvh] min-h-[220px] max-h-[340px] relative overflow-hidden"
          >
            {previewState.loading ? (
              <div className="py-12 text-[13px] font-semibold text-[#D1D6DB]">
                画像を読み込み中...
              </div>
            ) : previewState.error ? (
              <div role="alert" className="py-8 px-4 text-center space-y-2 max-w-[280px]">
                <div className="text-[13px] font-bold text-[#FF8A93]">画像を読み込めませんでした</div>
                <p className="text-[12px] text-[#D1D6DB] leading-relaxed">{previewState.error}</p>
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
                className="relative overflow-hidden rounded-[14px] bg-[#1F2530] touch-none select-none cursor-grab active:cursor-grabbing ring-1 ring-[#FFFFFF]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewState.url}
                  alt="登録画像のプレビュー"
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

                {/* Rule-of-thirds / Circle avatar framing guide */}
                {options?.circleMask && transform.aspect === '1:1' ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#FFFFFF] shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 border border-[#FFFFFF]"
                  />
                )}
              </div>
              );
            })() : null}

            {!previewState.loading && !previewState.error && (
              <div className="mt-2 text-[11px] font-medium text-[#B0B8C1]">
                ドラッグで位置調整 · スライダーで拡大縮小
              </div>
            )}
          </div>

          {/* Live Size Readout Pill */}
          <div className="kn-section-card p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">元画像</div>
              <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)] font-num truncate">
                {baseDims ? `${baseDims.width} × ${baseDims.height} px` : '計測中...'} ·{' '}
                {formatImageByteSize(currentFile.size)}
              </div>
            </div>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            <div className="min-w-0 text-right">
              <div className="text-[11px] font-semibold text-[var(--kn-brand)]">
                登録サイズ ({formatBadge})
              </div>
              <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)] font-num truncate">
                {estimatedOutput
                  ? `${estimatedOutput.width} × ${estimatedOutput.height} px · 約 ${formatImageByteSize(estimatedOutput.bytes)}`
                  : previewMetrics
                    ? `${previewMetrics.outWidth} × ${previewMetrics.outHeight} px · 計算中...`
                    : '—'}
              </div>
            </div>
          </div>

          {/* Framing & Rotation Controls */}
          <div className="kn-section-card p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">比率・回転</span>
              <button
                type="button"
                onClick={handleRotate}
                disabled={previewState.loading || Boolean(previewState.error)}
                className="px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11.5px] font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1.5 transition-colors smooth-tap disabled:opacity-45"
              >
                <span>↻ 90°回転</span>
                {transform.rotationDeg > 0 && (
                  <span className="font-num text-[var(--kn-brand)]">{transform.rotationDeg}°</span>
                )}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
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
                    className={`px-3 py-1.5 rounded-full text-[12px] font-bold transition-colors smooth-tap ${
                      selected
                        ? 'bg-[#191F28] text-[#FFFFFF]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {ASPECT_LABELS[aspect]}
                  </button>
                );
              })}
            </div>

            {/* Zoom Slider */}
            <div className="pt-1 flex items-center gap-3">
              <span className="text-[12px] font-bold text-[var(--kn-text-secondary)] shrink-0">拡大</span>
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
                className="flex-1 accent-[var(--kn-brand)] cursor-pointer"
              />
              <span className="w-11 text-right font-num text-[12px] font-bold text-[var(--kn-text-primary)]">
                {transform.zoom.toFixed(1)}x
              </span>
            </div>
          </div>

          {/* Resolution & Compression Controls */}
          <div className="kn-section-card p-3.5 space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">画像サイズ</span>
                {options?.maxSideCap ? (
                  <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
                    最大 {options.maxSideCap}px 最適化
                  </span>
                ) : null}
              </div>
              <div className={`grid gap-1.5 ${visibleMaxSides.length <= 2 ? 'grid-cols-2' : 'grid-cols-4'}`}>
                {visibleMaxSides.map((preset) => {
                  const selected = transform.maxSide === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setTransform((prev) => ({ ...prev, maxSide: preset.value }))}
                      className={`py-2 px-2 rounded-xl text-center transition-colors smooth-tap ${
                        selected
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-xs'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      <div className="text-[12px] font-bold leading-tight">{preset.label}</div>
                      <div className="text-[10.5px] font-num opacity-85 mt-0.5">{preset.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)] shrink-0">画質</span>
              <div className="flex items-center gap-1.5">
                {QUALITY_PRESETS.map((q) => {
                  const selected = Math.abs(transform.quality - q.value) < 0.03;
                  return (
                    <button
                      key={q.value}
                      type="button"
                      onClick={() => setTransform((prev) => ({ ...prev, quality: q.value }))}
                      className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold transition-colors smooth-tap ${
                        selected
                          ? 'bg-[#191F28] text-[#FFFFFF]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Action Bar */}
        <footer className="px-4 pt-2.5 pb-[max(0.85rem,var(--sab))] bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)] space-y-2 shrink-0">
          {isMulti && remainingCount > 0 && (
            <button
              type="button"
              disabled={applying || previewState.loading || Boolean(previewState.error)}
              onClick={() => void handleConfirmCurrent(true)}
              className="w-full h-10 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12.5px] font-bold text-[var(--kn-text-primary)] disabled:opacity-45 transition-colors smooth-tap"
            >
              現在のサイズ設定で残り{remainingCount + 1}枚を一括登録
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={onCancel}
              className="h-12 px-5 rounded-[16px] bg-[var(--kn-surface-subtle)] text-[14px] font-bold text-[var(--kn-text-secondary)] disabled:opacity-45 smooth-tap shrink-0"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={applying || previewState.loading || Boolean(previewState.error)}
              onClick={() => void handleConfirmCurrent(false)}
              className="flex-1 h-12 rounded-[16px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-45 transition-colors smooth-tap"
            >
              {applying
                ? '処理中...'
                : isMulti && remainingCount > 0
                  ? `決定して次へ（残り${remainingCount}枚）`
                  : options?.confirmLabel ?? 'この設定で登録する'}
            </button>
          </div>
        </footer>
      </div>
    </ModalPortal>
  );
}
