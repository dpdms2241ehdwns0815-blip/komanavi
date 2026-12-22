'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModalPortal } from '@/components/ModalPortal';
import { ImageEditorCropStage } from '@/components/ImageEditorCropStage';
import {
  cloneEditorState,
  createDefaultEditorState,
  createInitialCropRect,
  EDITOR_DRAW_COLORS,
  EDITOR_STICKER_EMOJIS,
  FULL_CROP_RECT,
  hasEditorChanges,
  mapCropPointToImage,
  mapImagePointToCropPixel,
  paintAnnotationsOnCanvas,
  renderFinalEditedImageFile,
  renderRotatedBaseUrl,
  rotateEditorStateCw90,
  type DrawStroke,
  type ImageEditorState,
  type MosaicStroke,
  type NormalizedPoint,
  type StickerOverlay,
  type TextOverlay,
} from '@/lib/media/imageEditorCanvas';
import type { ImageAspectPreset } from '@/lib/media/imageFileSupport';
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

type EditorMode = 'preview' | 'edit' | 'crop';
type EditTool = 'none' | 'draw' | 'text' | 'mosaic' | 'sticker';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function ImageUploadPreviewModal({
  files,
  options,
  onConfirm,
  onCancel,
}: ImageUploadPreviewModalProps) {
  const active = files.length > 0;
  const [mode, setMode] = useState<EditorMode>('preview');

  const handleHardwareBack = useCallback(() => {
    if (mode === 'crop') {
      setMode('edit');
      return;
    }
    if (mode === 'edit') {
      setMode('preview');
      return;
    }
    onCancel();
  }, [mode, onCancel]);

  useOverlayLock(active, handleHardwareBack);
  useSystemBarOverride(active, {
    topColor: mode === 'crop' ? '#121212' : '#000000',
    bottomColor: mode === 'crop' ? '#121212' : '#000000',
    dark: true,
  });

  const makeDefaultState = useCallback(
    () =>
      createDefaultEditorState({
        aspect: options?.defaultAspect ?? 'original',
        maxSide: options?.defaultMaxSide ?? 1280,
        maxSideCap: options?.maxSideCap,
        quality: options?.defaultQuality ?? 0.84,
        format: options?.preferredFormat ?? 'auto',
      }),
    [options]
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedFiles, setCompletedFiles] = useState<File[]>([]);
  const [includedFlags, setIncludedFlags] = useState<boolean[]>([]);
  const [savedState, setSavedState] = useState<ImageEditorState>(() => makeDefaultState());
  const [draftState, setDraftState] = useState<ImageEditorState>(() => makeDefaultState());
  const [initialCrop, setInitialCrop] = useState(() => ({ ...FULL_CROP_RECT }));
  const [cropDraft, setCropDraft] = useState<ImageEditorState | null>(null);
  const [editTool, setEditTool] = useState<EditTool>('none');
  const [drawColor, setDrawColor] = useState<string>('#EF4444');
  const [mosaicBrush, setMosaicBrush] = useState<number>(0.075);
  const [textInput, setTextInput] = useState('');
  const [textColor, setTextColor] = useState<string>('#FFFFFF');
  const [activeOverlay, setActiveOverlay] = useState<{ kind: 'text' | 'sticker'; id: string } | null>(null);
  const [applying, setApplying] = useState(false);

  const [baseImage, setBaseImage] = useState<{
    url: string;
    width: number;
    height: number;
    rotationDeg: 0 | 90 | 180 | 270;
    loading: boolean;
    error: string | null;
  }>({
    url: '',
    width: 0,
    height: 0,
    rotationDeg: 0,
    loading: true,
    error: null,
  });

  const baseUrlRef = useRef<string>('');
  const normalizedFileRef = useRef<{ source: File; normalized: File } | null>(null);
  const decodedImgCacheRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawStrokeRef = useRef<{ kind: 'draw' | 'mosaic'; id: string } | null>(null);
  const overlayDragRef = useRef<{
    pointerId: number;
    kind: 'text' | 'sticker';
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 360, h: 480 });
  const initialCropAppliedRef = useRef<string>('');

  const currentFile = files[currentIndex] ?? null;
  const activeState = mode === 'crop' && cropDraft ? cropDraft : mode === 'edit' ? draftState : savedState;

  // Reset batch when files change
  useEffect(() => {
    setCurrentIndex(0);
    setCompletedFiles([]);
    setIncludedFlags(files.map(() => true));
    const fresh = makeDefaultState();
    setSavedState(fresh);
    setDraftState(cloneEditorState(fresh));
    setInitialCrop({ ...FULL_CROP_RECT });
    setCropDraft(null);
    setMode('preview');
    setEditTool('none');
    setActiveOverlay(null);
    setApplying(false);
    initialCropAppliedRef.current = '';
  }, [files, makeDefaultState]);

  // Load oriented base preview URL for the active rotation
  useEffect(() => {
    if (!currentFile) return;
    let cancelled = false;
    setBaseImage((prev) => ({ ...prev, loading: true, error: null }));

    void (async () => {
      try {
        const cachedNormalized =
          normalizedFileRef.current?.source === currentFile
            ? normalizedFileRef.current.normalized
            : null;
        const res = await renderRotatedBaseUrl(currentFile, activeState.rotationDeg, cachedNormalized);
        if (cancelled) {
          URL.revokeObjectURL(res.url);
          return;
        }
        normalizedFileRef.current = { source: currentFile, normalized: res.normalizedFile };
        if (baseUrlRef.current) {
          URL.revokeObjectURL(baseUrlRef.current);
        }
        baseUrlRef.current = res.url;
        decodedImgCacheRef.current = null;
        setBaseImage({
          url: res.url,
          width: res.width,
          height: res.height,
          rotationDeg: activeState.rotationDeg,
          loading: false,
          error: null,
        });

        // Apply preset initial crop once per picked file (e.g. 1:1 for avatar/group cover)
        const key = `${currentIndex}_${currentFile.name}_${currentFile.size}`;
        if (initialCropAppliedRef.current !== key && activeState.rotationDeg === 0) {
          initialCropAppliedRef.current = key;
          const presetAspect = options?.defaultAspect ?? 'original';
          if (presetAspect !== 'original') {
            const initCrop = createInitialCropRect(presetAspect, res.width, res.height);
            setInitialCrop(initCrop);
            setSavedState((prev) => ({ ...prev, aspect: presetAspect, crop: initCrop }));
            setDraftState((prev) => ({ ...prev, aspect: presetAspect, crop: initCrop }));
          } else {
            setInitialCrop({ ...FULL_CROP_RECT });
          }
        }
      } catch (err) {
        if (cancelled) return;
        setBaseImage({
          url: '',
          width: 0,
          height: 0,
          rotationDeg: activeState.rotationDeg,
          loading: false,
          error: err instanceof Error && err.message ? err.message : '画像を読み込めませんでした',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentFile, currentIndex, activeState.rotationDeg, options?.defaultAspect]);

  useEffect(() => {
    return () => {
      if (baseUrlRef.current) {
        URL.revokeObjectURL(baseUrlRef.current);
        baseUrlRef.current = '';
      }
    };
  }, []);

  // Measure available stage size (edge-to-edge width on 360px phones)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageBox({
          w: Math.max(120, Math.floor(rect.width)),
          h: Math.max(120, Math.floor(rect.height)),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active, mode, editTool]);

  const croppedPixelAspect = useMemo(() => {
    if (!baseImage.width || !baseImage.height) return 1;
    const cw = Math.max(1, activeState.crop.w * baseImage.width);
    const ch = Math.max(1, activeState.crop.h * baseImage.height);
    return cw / ch;
  }, [baseImage.width, baseImage.height, activeState.crop.w, activeState.crop.h]);

  const displaySize = useMemo(() => {
    const w = Math.max(80, Math.floor(Math.min(stageBox.w, stageBox.h * croppedPixelAspect)));
    const h = Math.max(80, Math.floor(w / Math.max(0.05, croppedPixelAspect)));
    return { w, h };
  }, [stageBox.w, stageBox.h, croppedPixelAspect]);

  // Paint live composited preview onto canvas in 'preview' and 'edit' modes
  useEffect(() => {
    if (mode === 'crop') return;
    const canvas = canvasRef.current;
    if (!canvas || !baseImage.url || baseImage.loading || baseImage.error) return;
    let cancelled = false;

    const paint = (img: HTMLImageElement) => {
      if (cancelled || !canvasRef.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.round(displaySize.w * dpr));
      const ch = Math.max(1, Math.round(displaySize.h * dpr));
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const srcX = activeState.crop.x * img.naturalWidth;
      const srcY = activeState.crop.y * img.naturalHeight;
      const srcW = Math.max(1, activeState.crop.w * img.naturalWidth);
      const srcH = Math.max(1, activeState.crop.h * img.naturalHeight);

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, cw, ch);

      const textsToPaint = mode === 'edit' ? [] : activeState.texts;
      const stickersToPaint = mode === 'edit' ? [] : activeState.stickers;
      const hasAnyAnnotations =
        activeState.strokes.length > 0 ||
        activeState.mosaics.length > 0 ||
        textsToPaint.length > 0 ||
        stickersToPaint.length > 0;
      if (!hasAnyAnnotations) return;

      let mosaicSource: HTMLCanvasElement = canvas;
      if (activeState.mosaics.length > 0) {
        mosaicSource = document.createElement('canvas');
        mosaicSource.width = cw;
        mosaicSource.height = ch;
        const sCtx = mosaicSource.getContext('2d');
        sCtx?.drawImage(canvas, 0, 0);
      }

      // In edit mode, render texts/stickers interactively via DOM when dragging is enabled,
      // and bake strokes + mosaics directly onto canvas for 60fps smoothness.
      paintAnnotationsOnCanvas({
        ctx,
        sourceCanvas: mosaicSource,
        crop: activeState.crop,
        outW: cw,
        outH: ch,
        strokes: activeState.strokes,
        mosaics: activeState.mosaics,
        texts: textsToPaint,
        stickers: stickersToPaint,
      });
      if (mosaicSource !== canvas) {
        mosaicSource.width = 0;
        mosaicSource.height = 0;
      }
    };

    const cached = decodedImgCacheRef.current;
    if (cached && cached.url === baseImage.url && cached.img.complete && cached.img.naturalWidth > 0) {
      paint(cached.img);
    } else {
      const img = new Image();
      img.onload = () => {
        decodedImgCacheRef.current = { url: baseImage.url, img };
        paint(img);
      };
      img.src = baseImage.url;
    }
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    baseImage.url,
    baseImage.loading,
    baseImage.error,
    displaySize.w,
    displaySize.h,
    activeState.crop,
    activeState.strokes,
    activeState.mosaics,
    activeState.texts,
    activeState.stickers,
  ]);

  const allowedAspects: ImageAspectPreset[] = options?.allowAspectPresets ?? [
    'original',
    '1:1',
    '4:5',
    '4:3',
    '16:9',
  ];

  const isMulti = files.length > 1;
  const remainingCount = files.length - currentIndex - 1;
  const isCurrentIncluded = includedFlags[currentIndex] ?? true;
  const previewUnavailable = baseImage.loading || Boolean(baseImage.error);
  const controlsDisabled = applying || previewUnavailable;

  // Enter edit mode (Image 2)
  const enterEditMode = () => {
    setDraftState(cloneEditorState(savedState));
    setEditTool('none');
    setActiveOverlay(null);
    setMode('edit');
  };

  // Discard edit draft (× in Image 2)
  const cancelEditMode = () => {
    setDraftState(cloneEditorState(savedState));
    setEditTool('none');
    setActiveOverlay(null);
    setMode('preview');
  };

  // Commit edit draft (完了 in Image 2)
  const commitEditMode = () => {
    setSavedState(cloneEditorState(draftState));
    setEditTool('none');
    setActiveOverlay(null);
    setMode('preview');
  };

  // Enter crop mode (Image 3)
  const enterCropMode = () => {
    setCropDraft(cloneEditorState(draftState));
    setEditTool('none');
    setActiveOverlay(null);
    setMode('crop');
  };

  const handleConfirmBatch = async () => {
    if (!currentFile || applying || baseImage.error) return;
    setApplying(true);
    try {
      const nextBatch = [...completedFiles];
      if (isCurrentIncluded) {
        const cachedNormalized =
          normalizedFileRef.current?.source === currentFile
            ? normalizedFileRef.current.normalized
            : null;
        const rendered = await renderFinalEditedImageFile({
          sourceFile: currentFile,
          normalizedFile: cachedNormalized,
          state: savedState,
        });
        nextBatch.push(rendered.file);
      }

      if (currentIndex + 1 < files.length) {
        setCompletedFiles(nextBatch);
        setCurrentIndex((prev) => prev + 1);
        const fresh = makeDefaultState();
        setSavedState(fresh);
        setDraftState(cloneEditorState(fresh));
        setInitialCrop({ ...FULL_CROP_RECT });
        setCropDraft(null);
        setMode('preview');
        setEditTool('none');
        setActiveOverlay(null);
      } else {
        if (nextBatch.length === 0) {
          onCancel();
          return;
        }
        await onConfirm(nextBatch);
      }
    } catch (err) {
      setBaseImage((prev) => ({
        ...prev,
        error: err instanceof Error && err.message ? err.message : '画像の処理に失敗しました',
      }));
    } finally {
      setApplying(false);
    }
  };

  const handleCenterCheckPress = () => {
    if (controlsDisabled) return;
    if (isMulti) {
      setIncludedFlags((prev) => {
        const copy = prev.length === files.length ? [...prev] : files.map(() => true);
        copy[currentIndex] = !(copy[currentIndex] ?? true);
        return copy;
      });
      return;
    }
    void handleConfirmBatch();
  };

  // Pointer helpers for drawing & mosaic inside Image 2
  const getCropNormPoint = (clientX: number, clientY: number): NormalizedPoint | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const cropPt = {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
    return mapCropPointToImage(cropPt, draftState.crop);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'edit') return;
    if (editTool !== 'draw' && editTool !== 'mosaic') {
      setActiveOverlay(null);
      return;
    }
    const imgPt = getCropNormPoint(e.clientX, e.clientY);
    if (!imgPt) return;
    setActiveOverlay(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (editTool === 'draw') {
      const id = makeId('stroke');
      const stroke: DrawStroke = {
        id,
        color: drawColor,
        width: 0.014,
        points: [imgPt],
      };
      drawStrokeRef.current = { kind: 'draw', id };
      setDraftState((prev) => ({ ...prev, strokes: [...prev.strokes, stroke] }));
    } else {
      const id = makeId('mosaic');
      const mosaic: MosaicStroke = {
        id,
        brush: mosaicBrush,
        points: [imgPt],
      };
      drawStrokeRef.current = { kind: 'mosaic', id };
      setDraftState((prev) => ({ ...prev, mosaics: [...prev.mosaics, mosaic] }));
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const active = drawStrokeRef.current;
    if (!active) return;
    const imgPt = getCropNormPoint(e.clientX, e.clientY);
    if (!imgPt) return;
    if (active.kind === 'draw') {
      setDraftState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((s) =>
          s.id === active.id ? { ...s, points: [...s.points, imgPt] } : s
        ),
      }));
    } else {
      setDraftState((prev) => ({
        ...prev,
        mosaics: prev.mosaics.map((m) =>
          m.id === active.id ? { ...m, points: [...m.points, imgPt] } : m
        ),
      }));
    }
  };

  const handleCanvasPointerUp = () => {
    drawStrokeRef.current = null;
  };

  const handleUndo = () => {
    if (editTool === 'draw' && draftState.strokes.length > 0) {
      setDraftState((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }));
      return;
    }
    if (editTool === 'mosaic' && draftState.mosaics.length > 0) {
      setDraftState((prev) => ({ ...prev, mosaics: prev.mosaics.slice(0, -1) }));
      return;
    }
    if (draftState.strokes.length > 0) {
      setDraftState((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }));
    } else if (draftState.mosaics.length > 0) {
      setDraftState((prev) => ({ ...prev, mosaics: prev.mosaics.slice(0, -1) }));
    }
  };

  const handleAddText = () => {
    const trimmed = textInput.trim();
    if (!trimmed) return;
    const center = mapCropPointToImage({ x: 0.5, y: 0.5 }, draftState.crop);
    const next: TextOverlay = {
      id: makeId('txt'),
      text: trimmed,
      color: textColor,
      x: center.x,
      y: center.y,
      scale: 1,
    };
    setDraftState((prev) => ({ ...prev, texts: [...prev.texts, next] }));
    setActiveOverlay({ kind: 'text', id: next.id });
    setTextInput('');
  };

  const handleAddSticker = (emoji: string) => {
    const center = mapCropPointToImage({ x: 0.5, y: 0.5 }, draftState.crop);
    const next: StickerOverlay = {
      id: makeId('stk'),
      emoji,
      x: center.x,
      y: center.y,
      scale: 1,
    };
    setDraftState((prev) => ({ ...prev, stickers: [...prev.stickers, next] }));
    setActiveOverlay({ kind: 'sticker', id: next.id });
  };

  const handleOverlayPointerDown = (
    kind: 'text' | 'sticker',
    id: string,
    x: number,
    y: number,
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    const imgPt = getCropNormPoint(e.clientX, e.clientY);
    if (!imgPt) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setActiveOverlay({ kind, id });
    overlayDragRef.current = {
      pointerId: e.pointerId,
      kind,
      id,
      offsetX: x - imgPt.x,
      offsetY: y - imgPt.y,
    };
  };

  const handleOverlayPointerMove = (e: React.PointerEvent) => {
    const ds = overlayDragRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    const imgPt = getCropNormPoint(e.clientX, e.clientY);
    if (!imgPt) return;
    const nextX = Math.max(0, Math.min(1, imgPt.x + ds.offsetX));
    const nextY = Math.max(0, Math.min(1, imgPt.y + ds.offsetY));
    if (ds.kind === 'text') {
      setDraftState((prev) => ({
        ...prev,
        texts: prev.texts.map((t) => (t.id === ds.id ? { ...t, x: nextX, y: nextY } : t)),
      }));
    } else {
      setDraftState((prev) => ({
        ...prev,
        stickers: prev.stickers.map((s) => (s.id === ds.id ? { ...s, x: nextX, y: nextY } : s)),
      }));
    }
  };

  const handleOverlayPointerUp = (e: React.PointerEvent) => {
    if (overlayDragRef.current?.pointerId === e.pointerId) {
      overlayDragRef.current = null;
    }
  };

  if (!active || !currentFile) return null;

  const canUndo = draftState.strokes.length > 0 || draftState.mosaics.length > 0;
  const confirmButtonLabel = applying
    ? '処理中…'
    : remainingCount > 0
      ? '次へ'
      : options?.confirmLabel ?? '選択';
  const showCirclePreviewMask =
    Boolean(options?.circleMask) && activeState.aspect === '1:1' && mode === 'preview';

  return (
    <ModalPortal>
      {mode === 'crop' && cropDraft && baseImage.url ? (
        <ImageEditorCropStage
          imageUrl={baseImage.url}
          naturalWidth={baseImage.width}
          naturalHeight={baseImage.height}
          rotationDeg={cropDraft.rotationDeg}
          rotationPending={baseImage.loading || baseImage.rotationDeg !== cropDraft.rotationDeg}
          crop={cropDraft.crop}
          aspect={cropDraft.aspect}
          allowAspectPresets={allowedAspects}
          circleMask={options?.circleMask}
          strokes={cropDraft.strokes}
          mosaics={cropDraft.mosaics}
          texts={cropDraft.texts}
          stickers={cropDraft.stickers}
          onChangeCrop={(nextCrop) =>
            setCropDraft((prev) => (prev ? { ...prev, crop: nextCrop } : prev))
          }
          onChangeAspect={(nextAspect, nextCrop) =>
            setCropDraft((prev) =>
              prev ? { ...prev, aspect: nextAspect, crop: nextCrop } : prev
            )
          }
          onRotate={() =>
            setCropDraft((prev) => (prev ? rotateEditorStateCw90(prev) : prev))
          }
          onResetCrop={() =>
            setCropDraft((prev) => {
              if (!prev) return prev;
              // Rotate annotations back to 0 deg so they stay aligned with the unrotated image
              let restored = prev;
              const stepsToZero = ((360 - prev.rotationDeg) % 360) / 90;
              for (let i = 0; i < stepsToZero; i += 1) {
                restored = rotateEditorStateCw90(restored);
              }
              const isBaseQuarter = baseImage.rotationDeg === 90 || baseImage.rotationDeg === 270;
              const origW = isBaseQuarter ? baseImage.height : baseImage.width;
              const origH = isBaseQuarter ? baseImage.width : baseImage.height;
              const initAspect = options?.defaultAspect ?? 'original';
              return {
                ...restored,
                rotationDeg: 0,
                aspect: initAspect,
                crop:
                  initAspect === 'original'
                    ? { ...FULL_CROP_RECT }
                    : createInitialCropRect(initAspect, origW, origH),
              };
            })
          }
          onCancel={() => {
            setCropDraft(null);
            setMode('edit');
          }}
          onApply={() => {
            if (cropDraft) {
              setDraftState(cloneEditorState(cropDraft));
            }
            setCropDraft(null);
            setMode('edit');
          }}
        />
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={options?.title ?? '写真の確認'}
          className="fixed inset-0 z-[130] flex flex-col overflow-hidden bg-[#000000] text-white anim-fade"
        >
          {/* Minimal Top Bar — Image 1: `<` | Image 2: `×` */}
          <header
            data-app-header
            className="relative shrink-0 flex items-center justify-between px-3 pb-2 pt-[calc(var(--sat)+6px)] bg-[#000000]"
          >
            <button
              type="button"
              disabled={applying}
              onClick={mode === 'edit' ? cancelEditMode : onCancel}
              aria-label={mode === 'edit' ? '編集を閉じる' : '戻る'}
              className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 disabled:opacity-40 transition-colors smooth-tap shrink-0"
            >
              {mode === 'edit' ? (
                <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="w-7 h-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              )}
            </button>

            {mode === 'preview' && isMulti ? (
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-[12px] font-bold font-num text-white shrink-0">
                {currentIndex + 1} / {files.length}
              </span>
            ) : (
              <span aria-hidden="true" className="w-4" />
            )}

            {mode === 'edit' && canUndo ? (
              <button
                type="button"
                onClick={handleUndo}
                className="px-3 py-1.5 rounded-full bg-white/15 text-[12px] font-semibold text-white whitespace-nowrap shrink-0 hover:bg-white/25 transition-colors smooth-tap"
              >
                元に戻す
              </button>
            ) : (
              <span aria-hidden="true" className="w-11 shrink-0" />
            )}
          </header>

          {applying && (
            <div
              role="progressbar"
              aria-label="画像を処理中"
              className="shrink-0 h-[3px] w-full bg-white/15 overflow-hidden"
            >
              <div className="h-full w-1/2 rounded-full bg-[#3182F6] animate-pulse" />
            </div>
          )}

          {/* Edge-to-Edge Fullscreen Image Stage */}
          <div
            ref={stageRef}
            className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-[#000000]"
          >
            {baseImage.loading ? (
              <div className="text-[13px] font-medium text-white/60">読み込み中...</div>
            ) : baseImage.error ? (
              <div role="alert" className="px-5 text-center space-y-2 max-w-[300px]">
                <div className="text-[14px] font-bold text-[#F87171]">画像を読み込めませんでした</div>
                <p className="text-[12px] text-white/80 leading-relaxed">{baseImage.error}</p>
              </div>
            ) : (
              <div
                className="relative select-none"
                style={{ width: `${displaySize.w}px`, height: `${displaySize.h}px` }}
              >
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  className={`block w-full h-full ${
                    mode === 'edit' && (editTool === 'draw' || editTool === 'mosaic')
                      ? 'touch-none cursor-crosshair'
                      : 'touch-manipulation'
                  }`}
                />

                {showCirclePreviewMask && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.62)]"
                  />
                )}

                {/* Draggable DOM overlays in Edit mode for silky 60fps positioning */}
                {mode === 'edit' &&
                  draftState.stickers.map((st) => {
                    const px = mapImagePointToCropPixel(
                      { x: st.x, y: st.y },
                      draftState.crop,
                      displaySize.w,
                      displaySize.h
                    );
                    const isSelected = activeOverlay?.kind === 'sticker' && activeOverlay.id === st.id;
                    const sizePx = Math.max(24, Math.round(Math.min(displaySize.w, displaySize.h) * 0.14 * st.scale));
                    return (
                      <div
                        key={st.id}
                        onPointerDown={(e) => handleOverlayPointerDown('sticker', st.id, st.x, st.y, e)}
                        onPointerMove={handleOverlayPointerMove}
                        onPointerUp={handleOverlayPointerUp}
                        onPointerCancel={handleOverlayPointerUp}
                        style={{
                          left: `${px.x}px`,
                          top: `${px.y}px`,
                          transform: 'translate(-50%, -50%)',
                          fontSize: `${sizePx}px`,
                        }}
                        className={`absolute leading-none touch-none cursor-grab active:cursor-grabbing ${
                          isSelected ? 'ring-1 ring-white/80 rounded-lg p-0.5' : ''
                        }`}
                      >
                        <span className="native-emoji">{st.emoji}</span>
                        {isSelected && (
                          <button
                            type="button"
                            aria-label="削除"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDraftState((prev) => ({
                                ...prev,
                                stickers: prev.stickers.filter((item) => item.id !== st.id),
                              }));
                              setActiveOverlay(null);
                            }}
                            className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-[#EF4444] text-white text-[11px] font-bold flex items-center justify-center"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}

                {mode === 'edit' &&
                  draftState.texts.map((t) => {
                    const px = mapImagePointToCropPixel(
                      { x: t.x, y: t.y },
                      draftState.crop,
                      displaySize.w,
                      displaySize.h
                    );
                    const isSelected = activeOverlay?.kind === 'text' && activeOverlay.id === t.id;
                    const fontSize = Math.max(14, Math.round(Math.min(displaySize.w, displaySize.h) * 0.068 * t.scale));
                    return (
                      <div
                        key={t.id}
                        onPointerDown={(e) => handleOverlayPointerDown('text', t.id, t.x, t.y, e)}
                        onPointerMove={handleOverlayPointerMove}
                        onPointerUp={handleOverlayPointerUp}
                        onPointerCancel={handleOverlayPointerUp}
                        style={{
                          left: `${px.x}px`,
                          top: `${px.y}px`,
                          transform: 'translate(-50%, -50%)',
                          fontSize: `${fontSize}px`,
                          color: t.color,
                          textShadow:
                            t.color.toUpperCase() === '#FFFFFF'
                              ? '0 1px 4px rgba(0,0,0,0.85)'
                              : '0 1px 3px rgba(255,255,255,0.9)',
                        }}
                        className={`absolute font-bold whitespace-nowrap touch-none cursor-grab active:cursor-grabbing ${
                          isSelected ? 'ring-1 ring-white/80 rounded-md px-1' : ''
                        }`}
                      >
                        {t.text}
                        {isSelected && (
                          <button
                            type="button"
                            aria-label="テキストを削除"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDraftState((prev) => ({
                                ...prev,
                                texts: prev.texts.filter((item) => item.id !== t.id),
                              }));
                              setActiveOverlay(null);
                            }}
                            className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-[#EF4444] text-white text-[11px] font-bold flex items-center justify-center"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Sub-tool tray (only visible in edit mode when a tool is selected) */}
          {mode === 'edit' && editTool !== 'none' && (
            <div className="shrink-0 px-4 py-2 bg-[#0D0D0F] border-t border-white/10">
              {editTool === 'draw' && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {EDITOR_DRAW_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`色 ${hex}`}
                        onClick={() => setDrawColor(hex)}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-full border-2 shrink-0 smooth-tap ${
                          drawColor === hex ? 'border-[#3182F6] scale-110' : 'border-white/40'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-white/60 whitespace-nowrap shrink-0">なぞって描画</span>
                </div>
              )}

              {editTool === 'mosaic' && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { label: '細', value: 0.045 },
                        { label: '中', value: 0.075 },
                        { label: '太', value: 0.12 },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.label}
                        type="button"
                        onClick={() => setMosaicBrush(b.value)}
                        className={`h-8 px-3 rounded-full text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                          Math.abs(mosaicBrush - b.value) < 0.005
                            ? 'bg-[#3182F6] text-white'
                            : 'bg-white/15 text-white/80'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-white/60 whitespace-nowrap shrink-0">なぞってモザイク</span>
                </div>
              )}

              {editTool === 'text' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={40}
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddText();
                      }}
                      placeholder="テキストを入力"
                      style={{ backgroundColor: '#262629', color: '#FFFFFF', caretColor: '#FFFFFF' }}
                      className="flex-1 min-w-0 h-9 px-3 rounded-full bg-[#262629] border border-white/20 text-[13px] font-medium text-white placeholder:text-white/50 outline-none focus:border-[#3182F6]"
                    />
                    <button
                      type="button"
                      disabled={!textInput.trim()}
                      onClick={handleAddText}
                      className="h-9 px-3.5 rounded-full bg-[#3182F6] text-white text-[12px] font-bold whitespace-nowrap shrink-0 disabled:opacity-40 smooth-tap"
                    >
                      追加
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    {EDITOR_DRAW_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`文字色 ${hex}`}
                        onClick={() => setTextColor(hex)}
                        style={{ backgroundColor: hex }}
                        className={`w-6 h-6 rounded-full border-2 shrink-0 smooth-tap ${
                          textColor === hex ? 'border-[#3182F6] scale-110' : 'border-white/40'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {editTool === 'sticker' && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                  {EDITOR_STICKER_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleAddSticker(em)}
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-[22px] shrink-0 native-emoji smooth-tap"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Bottom Action Bar */}
          {mode === 'preview' ? (
            /* Image 1 Bottom Bar: Left `編集` | Center circular check | Right pill `選択` */
            <footer className="shrink-0 bg-[#000000] px-5 pt-3 pb-[max(1rem,var(--sab))] flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={enterEditMode}
                className="min-h-[44px] px-1 text-[15px] font-medium text-white disabled:opacity-40 whitespace-nowrap shrink-0 hover:opacity-80 transition-opacity smooth-tap"
              >
                {hasEditorChanges(savedState, options?.defaultAspect ?? 'original', initialCrop) ? '編集済み' : '編集'}
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={handleCenterCheckPress}
                aria-label={isMulti ? (isCurrentIncluded ? '選択を解除' : 'この写真を含める') : '決定'}
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-colors smooth-tap disabled:opacity-40 ${
                  !isMulti || isCurrentIncluded
                    ? 'bg-[#3182F6] text-white'
                    : 'bg-transparent border-2 border-white/50 text-white/50'
                }`}
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => void handleConfirmBatch()}
                className="h-10 px-5 rounded-full bg-[#3182F6] hover:bg-[#2272EB] text-white text-[14px] font-bold whitespace-nowrap shrink-0 disabled:opacity-40 transition-colors smooth-tap"
              >
                {applying ? '処理中...' : confirmButtonLabel}
              </button>
            </footer>
          ) : (
            /* Image 2 Bottom Bar: Crop | Draw | Text | Mosaic | Sticker | Pill `完了` */
            <footer className="shrink-0 bg-[#000000] px-3 pt-2.5 pb-[max(0.9rem,var(--sab))] flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-0.5 min-w-0">
                <button
                  type="button"
                  onClick={enterCropMode}
                  aria-label="切り抜き・回転"
                  className="w-10 h-10 rounded-full flex items-center justify-center text-white hover:bg-white/15 transition-colors smooth-tap shrink-0"
                >
                  <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 2v14a2 2 0 0 0 2 2h14" />
                    <path d="M18 22V8a2 2 0 0 0-2-2H2" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-pressed={editTool === 'draw'}
                  onClick={() => setEditTool((prev) => (prev === 'draw' ? 'none' : 'draw'))}
                  aria-label="ペン"
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors smooth-tap shrink-0 ${
                    editTool === 'draw' ? 'bg-white/20 text-[#3182F6]' : 'text-white hover:bg-white/15'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-[21px] h-[21px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-pressed={editTool === 'text'}
                  onClick={() => setEditTool((prev) => (prev === 'text' ? 'none' : 'text'))}
                  aria-label="テキスト"
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors smooth-tap shrink-0 ${
                    editTool === 'text' ? 'bg-white/20 text-[#3182F6]' : 'text-white hover:bg-white/15'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="4" y="4" width="16" height="16" rx="2.5" />
                    <path d="M8.5 9h7M12 9v7" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-pressed={editTool === 'mosaic'}
                  onClick={() => setEditTool((prev) => (prev === 'mosaic' ? 'none' : 'mosaic'))}
                  aria-label="モザイク"
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors smooth-tap shrink-0 ${
                    editTool === 'mosaic' ? 'bg-white/20 text-[#3182F6]' : 'text-white hover:bg-white/15'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-[21px] h-[21px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="4" y="4" width="16" height="16" rx="2.5" />
                    <rect x="4" y="4" width="8" height="8" fill="currentColor" stroke="none" />
                    <rect x="12" y="12" width="8" height="8" fill="currentColor" stroke="none" />
                  </svg>
                </button>

                <button
                  type="button"
                  aria-pressed={editTool === 'sticker'}
                  onClick={() => setEditTool((prev) => (prev === 'sticker' ? 'none' : 'sticker'))}
                  aria-label="スタンプ"
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors smooth-tap shrink-0 ${
                    editTool === 'sticker' ? 'bg-white/20 text-[#3182F6]' : 'text-white hover:bg-white/15'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-[21px] h-[21px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M8.5 14s1.3 2 3.5 2 3.5-2 3.5-2" />
                    <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
                    <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </button>
              </div>

              <button
                type="button"
                onClick={commitEditMode}
                className="h-9 px-4 rounded-full bg-[#3182F6] hover:bg-[#2272EB] text-white text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors smooth-tap"
              >
                完了
              </button>
            </footer>
          )}
        </div>
      )}
    </ModalPortal>
  );
}
