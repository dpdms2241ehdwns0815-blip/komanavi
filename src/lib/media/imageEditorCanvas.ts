import {
  getTargetAspectRatio,
  prepareBrowserRenderableImageFile,
  type ImageAspectPreset,
  type ImageOutputFormat,
} from '@/lib/media/imageFileSupport';
import { markCanvasNormalizedBlob } from '@/lib/media/imageProcessor';

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface NormalizedCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrawStroke {
  id: string;
  color: string;
  width: number; // normalized relative to min(cropW, cropH)
  points: NormalizedPoint[];
}

export interface MosaicStroke {
  id: string;
  brush: number; // normalized relative to min(cropW, cropH)
  points: NormalizedPoint[];
}

export interface TextOverlay {
  id: string;
  text: string;
  color: string;
  x: number;
  y: number;
  scale: number;
}

export interface StickerOverlay {
  id: string;
  emoji: string;
  x: number;
  y: number;
  scale: number;
}

export interface ImageEditorState {
  rotationDeg: 0 | 90 | 180 | 270;
  aspect: ImageAspectPreset;
  crop: NormalizedCropRect;
  maxSide: number;
  quality: number;
  format: ImageOutputFormat;
  strokes: DrawStroke[];
  mosaics: MosaicStroke[];
  texts: TextOverlay[];
  stickers: StickerOverlay[];
}

export const FULL_CROP_RECT: NormalizedCropRect = { x: 0, y: 0, w: 1, h: 1 };

export const EDITOR_DRAW_COLORS = [
  '#FFFFFF',
  '#111111',
  '#EF4444',
  '#FACC15',
  '#3182F6',
  '#22C55E',
] as const;

export const EDITOR_STICKER_EMOJIS = [
  '✨',
  '❤️',
  '😂',
  '👍',
  '🎉',
  '🔥',
  '📚',
  '✅',
  '⭐',
  '👀',
  '🙏',
  '💯',
] as const;

export function createInitialCropRect(
  aspect: ImageAspectPreset,
  rotatedWidth: number,
  rotatedHeight: number
): NormalizedCropRect {
  if (aspect === 'original' || rotatedWidth <= 0 || rotatedHeight <= 0) {
    return { ...FULL_CROP_RECT };
  }
  const targetRatio = getTargetAspectRatio(aspect, rotatedWidth, rotatedHeight);
  const srcRatio = rotatedWidth / rotatedHeight;
  if (Math.abs(srcRatio - targetRatio) < 0.005) {
    return { ...FULL_CROP_RECT };
  }
  if (srcRatio > targetRatio) {
    const w = Math.max(0.1, Math.min(1, targetRatio / srcRatio));
    return { x: (1 - w) * 0.5, y: 0, w, h: 1 };
  }
  const h = Math.max(0.1, Math.min(1, srcRatio / targetRatio));
  return { x: 0, y: (1 - h) * 0.5, w: 1, h };
}

export function createDefaultEditorState(params: {
  aspect?: ImageAspectPreset;
  maxSide?: number;
  maxSideCap?: number;
  quality?: number;
  format?: ImageOutputFormat;
}): ImageEditorState {
  const cap = params.maxSideCap;
  const rawMax = params.maxSide ?? 1280;
  const maxSide = cap && cap > 0 ? Math.min(cap, rawMax || cap) : rawMax;
  return {
    rotationDeg: 0,
    aspect: params.aspect ?? 'original',
    crop: { ...FULL_CROP_RECT },
    maxSide,
    quality: params.quality ?? 0.84,
    format: params.format ?? 'auto',
    strokes: [],
    mosaics: [],
    texts: [],
    stickers: [],
  };
}

export function cloneEditorState(state: ImageEditorState): ImageEditorState {
  return {
    rotationDeg: state.rotationDeg,
    aspect: state.aspect,
    crop: { ...state.crop },
    maxSide: state.maxSide,
    quality: state.quality,
    format: state.format,
    strokes: state.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
    mosaics: state.mosaics.map((m) => ({ ...m, points: m.points.map((p) => ({ ...p })) })),
    texts: state.texts.map((t) => ({ ...t })),
    stickers: state.stickers.map((st) => ({ ...st })),
  };
}

export function rotatePointCw90(p: NormalizedPoint): NormalizedPoint {
  return { x: 1 - p.y, y: p.x };
}

export function rotateCropCw90(c: NormalizedCropRect): NormalizedCropRect {
  return {
    x: clamp01(1 - (c.y + c.h)),
    y: clamp01(c.x),
    w: Math.max(0.05, Math.min(1, c.h)),
    h: Math.max(0.05, Math.min(1, c.w)),
  };
}

export function rotateEditorStateCw90(state: ImageEditorState): ImageEditorState {
  const nextRot = (((state.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270);
  return {
    ...state,
    rotationDeg: nextRot,
    crop: rotateCropCw90(state.crop),
    strokes: state.strokes.map((s) => ({ ...s, points: s.points.map(rotatePointCw90) })),
    mosaics: state.mosaics.map((m) => ({ ...m, points: m.points.map(rotatePointCw90) })),
    texts: state.texts.map((t) => {
      const rp = rotatePointCw90({ x: t.x, y: t.y });
      return { ...t, x: rp.x, y: rp.y };
    }),
    stickers: state.stickers.map((st) => {
      const rp = rotatePointCw90({ x: st.x, y: st.y });
      return { ...st, x: rp.x, y: rp.y };
    }),
  };
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function isCropModified(
  crop: NormalizedCropRect,
  baseline: NormalizedCropRect = FULL_CROP_RECT
): boolean {
  return (
    Math.abs(crop.x - baseline.x) > 0.004 ||
    Math.abs(crop.y - baseline.y) > 0.004 ||
    Math.abs(crop.w - baseline.w) > 0.004 ||
    Math.abs(crop.h - baseline.h) > 0.004
  );
}

export function hasEditorChanges(
  state: ImageEditorState,
  initialAspect: ImageAspectPreset = 'original',
  initialCrop: NormalizedCropRect = FULL_CROP_RECT
): boolean {
  return (
    state.rotationDeg !== 0 ||
    state.aspect !== initialAspect ||
    isCropModified(state.crop, initialCrop) ||
    state.strokes.length > 0 ||
    state.mosaics.length > 0 ||
    state.texts.length > 0 ||
    state.stickers.length > 0
  );
}

export function getRotatedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: 0 | 90 | 180 | 270
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(naturalWidth));
  const safeH = Math.max(1, Math.round(naturalHeight));
  const swap = rotationDeg === 90 || rotationDeg === 270;
  return swap ? { width: safeH, height: safeW } : { width: safeW, height: safeH };
}

export function mapCropPointToImage(
  cropPt: NormalizedPoint,
  crop: NormalizedCropRect
): NormalizedPoint {
  return {
    x: clamp01(crop.x + cropPt.x * crop.w),
    y: clamp01(crop.y + cropPt.y * crop.h),
  };
}

export function mapImagePointToCropPixel(
  imgPt: NormalizedPoint,
  crop: NormalizedCropRect,
  outW: number,
  outH: number
): { x: number; y: number } {
  return {
    x: ((imgPt.x - crop.x) / Math.max(0.001, crop.w)) * outW,
    y: ((imgPt.y - crop.y) / Math.max(0.001, crop.h)) * outH,
  };
}

function drawStrokePath(
  ctx: CanvasRenderingContext2D,
  points: NormalizedPoint[],
  crop: NormalizedCropRect,
  outW: number,
  outH: number
) {
  if (points.length === 0) return;
  const first = mapImagePointToCropPixel(points[0], crop, outW, outH);
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  if (points.length === 1) {
    ctx.lineTo(first.x + 0.01, first.y + 0.01);
  } else {
    for (let i = 1; i < points.length - 1; i += 1) {
      const curr = mapImagePointToCropPixel(points[i], crop, outW, outH);
      const next = mapImagePointToCropPixel(points[i + 1], crop, outW, outH);
      ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
    }
    const last = mapImagePointToCropPixel(points[points.length - 1], crop, outW, outH);
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
}

export function paintAnnotationsOnCanvas(params: {
  ctx: CanvasRenderingContext2D;
  sourceCanvas: HTMLCanvasElement;
  crop: NormalizedCropRect;
  outW: number;
  outH: number;
  strokes: DrawStroke[];
  mosaics: MosaicStroke[];
  texts: TextOverlay[];
  stickers: StickerOverlay[];
}) {
  const { ctx, sourceCanvas, crop, outW, outH, strokes, mosaics, texts, stickers } = params;
  const refSide = Math.max(60, Math.min(outW, outH));

  // 1. Mosaic / Pixelate strokes
  if (mosaics.length > 0) {
    const blockPx = Math.max(8, Math.round(refSide / 24));
    const tinyW = Math.max(4, Math.round(outW / blockPx));
    const tinyH = Math.max(4, Math.round(outH / blockPx));
    const mosaicCanvas = document.createElement('canvas');
    mosaicCanvas.width = tinyW;
    mosaicCanvas.height = tinyH;
    const mCtx = mosaicCanvas.getContext('2d');

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = outW;
    maskCanvas.height = outH;
    const kCtx = maskCanvas.getContext('2d');

    if (mCtx && kCtx) {
      mCtx.imageSmoothingEnabled = true;
      mCtx.drawImage(sourceCanvas, 0, 0, tinyW, tinyH);

      const pixelated = document.createElement('canvas');
      pixelated.width = outW;
      pixelated.height = outH;
      const pCtx = pixelated.getContext('2d');
      if (pCtx) {
        pCtx.imageSmoothingEnabled = false;
        pCtx.drawImage(mosaicCanvas, 0, 0, tinyW, tinyH, 0, 0, outW, outH);

        kCtx.lineCap = 'round';
        kCtx.lineJoin = 'round';
        kCtx.strokeStyle = '#FFFFFF';
        for (const m of mosaics) {
          if (m.points.length === 0) continue;
          kCtx.lineWidth = Math.max(12, m.brush * refSide);
          drawStrokePath(kCtx, m.points, crop, outW, outH);
        }
        pCtx.globalCompositeOperation = 'destination-in';
        pCtx.drawImage(maskCanvas, 0, 0);
        pCtx.globalCompositeOperation = 'source-over';
        ctx.drawImage(pixelated, 0, 0);
      }
      pixelated.width = 0;
      pixelated.height = 0;
    }
    mosaicCanvas.width = 0;
    mosaicCanvas.height = 0;
    maskCanvas.width = 0;
    maskCanvas.height = 0;
  }

  // 2. Freehand draw strokes
  if (strokes.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes) {
      if (s.points.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(2, s.width * refSide);
      drawStrokePath(ctx, s.points, crop, outW, outH);
    }
    ctx.restore();
  }

  // 3. Sticker overlays
  if (stickers.length > 0) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const st of stickers) {
      const pos = mapImagePointToCropPixel({ x: st.x, y: st.y }, crop, outW, outH);
      const fontSize = Math.max(20, Math.round(refSide * 0.14 * st.scale));
      ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(st.emoji, pos.x, pos.y);
    }
    ctx.restore();
  }

  // 4. Text overlays
  if (texts.length > 0) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of texts) {
      const clean = t.text.trim();
      if (!clean) continue;
      const pos = mapImagePointToCropPixel({ x: t.x, y: t.y }, crop, outW, outH);
      const fontSize = Math.max(14, Math.round(refSide * 0.068 * t.scale));
      ctx.font = `700 ${fontSize}px "Noto Sans JP Variable", "Hiragino Sans", system-ui, sans-serif`;
      ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.16));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = t.color.toUpperCase() === '#FFFFFF' ? 'rgba(0,0,0,0.68)' : 'rgba(255,255,255,0.85)';
      const lines = clean.split('\n');
      const lineHeight = fontSize * 1.24;
      const startY = pos.y - ((lines.length - 1) * lineHeight) * 0.5;
      lines.forEach((line, idx) => {
        const y = startY + idx * lineHeight;
        ctx.strokeText(line, pos.x, y);
        ctx.fillStyle = t.color;
        ctx.fillText(line, pos.x, y);
      });
    }
    ctx.restore();
  }
}

let editorSupportsWebp: boolean | null = null;

async function decodeImageSource(
  blob: Blob,
  hintMaxDecodeSide?: number
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const preferPreResize = Boolean(hintMaxDecodeSide && hintMaxDecodeSide > 0 && blob.size >= 1_500_000);
    if (preferPreResize && hintMaxDecodeSide) {
      try {
        const bitmap = await createImageBitmap(blob, {
          imageOrientation: 'from-image',
          resizeWidth: hintMaxDecodeSide,
          resizeQuality: 'high',
        });
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bitmap, dx, dy, dw, dh),
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      } catch {
        // Fall through to standard createImageBitmap
      }
    }
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bitmap, dx, dy, dw, dh),
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(blob);
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bitmap, dx, dy, dw, dh),
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      } catch {
        // Fallback to HTMLImageElement
      }
    }
  }

  const objUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('DECODE_FAILED'));
      el.src = objUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(img, dx, dy, dw, dh),
      cleanup: () => URL.revokeObjectURL(objUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objUrl);
    throw err;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

export async function renderRotatedBaseUrl(
  file: File,
  rotationDeg: 0 | 90 | 180 | 270,
  cachedReadyFile?: File | null
): Promise<{ url: string; width: number; height: number; normalizedFile: File }> {
  const ready = cachedReadyFile ?? (await prepareBrowserRenderableImageFile(file));
  if (rotationDeg === 0) {
    const url = URL.createObjectURL(ready);
    try {
      const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
        img.onerror = () => reject(new Error('PREVIEW_DECODE_FAILED'));
        img.src = url;
      });
      return { url, width: dims.width, height: dims.height, normalizedFile: ready };
    } catch {
      URL.revokeObjectURL(url);
    }
  }

  const decoded = await decodeImageSource(ready, 1600);
  try {
    const rot = getRotatedDimensions(decoded.width, decoded.height, rotationDeg);
    const maxPreview = 1600;
    const scale = Math.max(rot.width, rot.height) > maxPreview ? maxPreview / Math.max(rot.width, rot.height) : 1;
    const outW = Math.max(1, Math.round(rot.width * scale));
    const outH = Math.max(1, Math.round(rot.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    const drawW = rotationDeg === 90 || rotationDeg === 270 ? outH : outW;
    const drawH = rotationDeg === 90 || rotationDeg === 270 ? outW : outH;
    decoded.draw(ctx, -drawW / 2, -drawH / 2, drawW, drawH);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error('プレビューの生成に失敗しました');
    return { url: URL.createObjectURL(blob), width: outW, height: outH, normalizedFile: ready };
  } finally {
    decoded.cleanup();
  }
}

export async function renderFinalEditedImageFile(params: {
  sourceFile: File;
  normalizedFile?: File | null;
  state: ImageEditorState;
}): Promise<{ file: File; blob: Blob; width: number; height: number; bytes: number }> {
  const { sourceFile, normalizedFile, state } = params;
  const ready = normalizedFile ?? (await prepareBrowserRenderableImageFile(sourceFile));
  const minCropFraction = Math.max(0.1, Math.min(state.crop.w, state.crop.h));
  const targetMaxSide = state.maxSide > 0 ? state.maxSide : 1600;
  // Pre-resize huge (48MP) source images safely while keeping headroom for the active crop
  const decodeHintSide = Math.min(
    3200,
    Math.max(targetMaxSide, Math.ceil((targetMaxSide / minCropFraction) * 1.15))
  );
  const decoded = await decodeImageSource(ready, decodeHintSide);
  try {
    const rot = getRotatedDimensions(decoded.width, decoded.height, state.rotationDeg);
    const cropX = clamp01(state.crop.x) * rot.width;
    const cropY = clamp01(state.crop.y) * rot.height;
    const cropW = Math.max(1, Math.min(rot.width - cropX, state.crop.w * rot.width));
    const cropH = Math.max(1, Math.min(rot.height - cropY, state.crop.h * rot.height));

    const maxSide = state.maxSide > 0 ? state.maxSide : Math.max(cropW, cropH);
    const longest = Math.max(cropW, cropH);
    const scale = longest > maxSide ? maxSide / longest : 1;
    const outW = Math.max(1, Math.round(cropW * scale));
    const outH = Math.max(1, Math.round(cropH * scale));

    let rotatedCanvas: HTMLCanvasElement | null = null;
    if (state.rotationDeg !== 0) {
      rotatedCanvas = document.createElement('canvas');
      rotatedCanvas.width = rot.width;
      rotatedCanvas.height = rot.height;
      const rCtx = rotatedCanvas.getContext('2d');
      if (!rCtx) throw new Error('Canvas 2D context unavailable');
      rCtx.translate(rot.width / 2, rot.height / 2);
      rCtx.rotate((state.rotationDeg * Math.PI) / 180);
      decoded.draw(rCtx, -decoded.width / 2, -decoded.height / 2, decoded.width, decoded.height);
    }

    const hasAnnotations =
      state.strokes.length > 0 ||
      state.mosaics.length > 0 ||
      state.texts.length > 0 ||
      state.stickers.length > 0;
    const needsMosaicSourceCopy = state.mosaics.length > 0;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) {
      if (rotatedCanvas) {
        rotatedCanvas.width = 0;
        rotatedCanvas.height = 0;
      }
      throw new Error('Canvas 2D context unavailable');
    }
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    const wantPng = state.format === 'image/png';
    if (!wantPng) {
      oCtx.fillStyle = '#FFFFFF';
      oCtx.fillRect(0, 0, outW, outH);
    }

    if (rotatedCanvas) {
      oCtx.drawImage(rotatedCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      rotatedCanvas.width = 0;
      rotatedCanvas.height = 0;
    } else {
      const sx = outW / cropW;
      const sy = outH / cropH;
      decoded.draw(oCtx, -cropX * sx, -cropY * sy, decoded.width * sx, decoded.height * sy);
    }

    if (hasAnnotations) {
      let mosaicSource: HTMLCanvasElement = outCanvas;
      if (needsMosaicSourceCopy) {
        mosaicSource = document.createElement('canvas');
        mosaicSource.width = outW;
        mosaicSource.height = outH;
        const mCtx = mosaicSource.getContext('2d');
        mCtx?.drawImage(outCanvas, 0, 0);
      }
      paintAnnotationsOnCanvas({
        ctx: oCtx,
        sourceCanvas: mosaicSource,
        crop: state.crop,
        outW,
        outH,
        strokes: state.strokes,
        mosaics: state.mosaics,
        texts: state.texts,
        stickers: state.stickers,
      });
      if (mosaicSource !== outCanvas) {
        mosaicSource.width = 0;
        mosaicSource.height = 0;
      }
    }

    const rawCandidates: string[] =
      state.format === 'image/png'
        ? ['image/png', 'image/webp', 'image/jpeg']
        : state.format === 'image/jpeg'
          ? ['image/jpeg', 'image/webp']
          : ['image/webp', 'image/jpeg', 'image/png'];
    const candidates =
      editorSupportsWebp === false
        ? rawCandidates.filter((m) => m !== 'image/webp')
        : rawCandidates;

    let encoded: Blob | null = null;
    for (const mime of candidates) {
      const c = await canvasToBlob(outCanvas, mime, state.quality);
      if (c && c.size > 0 && c.type === mime) {
        if (mime === 'image/webp') editorSupportsWebp = true;
        encoded = c;
        break;
      }
      if (mime === 'image/webp') {
        editorSupportsWebp = false;
      }
    }
    if (!encoded) {
      encoded = await canvasToBlob(outCanvas, 'image/jpeg', state.quality);
    }
    outCanvas.width = 0;
    outCanvas.height = 0;
    if (!encoded || encoded.size <= 0) {
      throw new Error('画像のエンコードに失敗しました。');
    }

    const finalMime = encoded.type || 'image/jpeg';
    const ext = finalMime === 'image/png' ? 'png' : finalMime === 'image/webp' ? 'webp' : 'jpg';
    const baseName = (sourceFile.name || 'image').replace(/\.[^.]+$/, '');
    const outFile = new File([encoded], `${baseName}.${ext}`, {
      type: finalMime,
      lastModified: Date.now(),
    });
    markCanvasNormalizedBlob(outFile);
    markCanvasNormalizedBlob(encoded);
    return {
      file: outFile,
      blob: encoded,
      width: outW,
      height: outH,
      bytes: encoded.size,
    };
  } finally {
    decoded.cleanup();
  }
}
