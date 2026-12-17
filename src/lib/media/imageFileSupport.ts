/**
 * Universal Image File Detection, Normalization, and Client-Side Resize/Crop Utilities.
 *
 * Ensures every image upload flow across KomaNavi accepts all standard & mobile
 * image formats (JPEG/JFIF/PNG/WebP/GIF/HEIC/HEIF/HIF/AVIF/BMP/ICO/TIFF), handles
 * missing or generic `application/octet-stream` MIME types returned by Android/iOS
 * pickers, blocks unsafe SVG/video files, and renders edited (cropped/scaled/rotated)
 * browser-safe WebP/JPEG/PNG output before upload.
 */

const HEIC_FTYP_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heif', 'heis']);

function hasHeicContainerBrands(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || readAscii(bytes, 4, 8) !== 'ftyp') {
    return false;
  }
  const major = readAscii(bytes, 8, 12).toLowerCase();
  if (HEIC_FTYP_BRANDS.has(major)) return true;
  const maxInspect = Math.min(bytes.length, 64);
  for (let offset = 16; offset + 4 <= maxInspect; offset += 4) {
    if (HEIC_FTYP_BRANDS.has(readAscii(bytes, offset, offset + 4).toLowerCase())) {
      return true;
    }
  }
  return false;
}

export const UNIVERSAL_IMAGE_EXTENSIONS = [
  'jpg',
  'jpeg',
  'jpe',
  'jfif',
  'pjpeg',
  'pjp',
  'png',
  'webp',
  'gif',
  'heic',
  'heif',
  'hif',
  'avif',
  'bmp',
  'ico',
  'tif',
  'tiff',
] as const;

export const UNIVERSAL_IMAGE_ACCEPT =
  'image/*,.jpg,.jpeg,.jpe,.jfif,.pjpeg,.pjp,.png,.webp,.gif,.heic,.heif,.hif,.avif,.bmp,.ico,.tif,.tiff';

export const CHAT_VISUAL_MEDIA_ACCEPT_ALL = `${UNIVERSAL_IMAGE_ACCEPT},video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v`;

export const UNIVERSAL_IMAGE_EXT_RE = /\.(jpe?g|jpe|jfif|pjpeg|pjp|png|webp|gif|heic|heif|hif|avif|bmp|ico|tiff?)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv|avi|wmv|flv|3gp|ogv)$/i;
const SVG_EXT_RE = /\.svgz?$/i;

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  pjpeg: 'image/jpeg',
  pjp: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  hif: 'image/heif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

export interface ImageFileLike {
  name?: string;
  type?: string;
  size?: number;
}

export function isSvgImageLikeFile(file: ImageFileLike): boolean {
  const mime = (file.type ?? '').split(';', 1)[0].trim().toLowerCase();
  const name = (file.name ?? '').trim();
  return mime === 'image/svg+xml' || SVG_EXT_RE.test(name);
}

export function isVideoLikeMediaFile(file: ImageFileLike): boolean {
  const mime = (file.type ?? '').split(';', 1)[0].trim().toLowerCase();
  const name = (file.name ?? '').trim();
  return mime.startsWith('video/') || VIDEO_EXT_RE.test(name);
}

/**
 * Checks whether a file descriptor looks like a supported raster photo/image.
 * Handles Android/iOS pickers that report `""` or `application/octet-stream` MIME types.
 */
export function isSupportedImageLikeFile(file: ImageFileLike): boolean {
  if (isVideoLikeMediaFile(file) || isSvgImageLikeFile(file)) return false;
  const mime = (file.type ?? '').split(';', 1)[0].trim().toLowerCase();
  const name = (file.name ?? '').trim();

  if (mime.startsWith('image/')) {
    return true;
  }
  if (
    (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream' || mime === 'application/image') &&
    UNIVERSAL_IMAGE_EXT_RE.test(name)
  ) {
    return true;
  }
  return false;
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Sniffs binary header signatures for raster image formats when MIME/extension metadata is missing.
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF87a / GIF89a
  if (bytes.length >= 6) {
    const gifSig = readAscii(bytes, 0, 6);
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
  }
  // WebP
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  // BMP
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  // ICO
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return 'image/x-icon';
  }
  // TIFF
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return 'image/tiff';
  }
  // ISO-BMFF AVIF / HEIC / HEIF
  if (bytes.length >= 12 && readAscii(bytes, 4, 8) === 'ftyp') {
    const brand = readAscii(bytes, 8, 12).toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return 'image/avif';
    }
    if (hasHeicContainerBrands(bytes)) {
      return 'image/heic';
    }
  }
  return null;
}

export function inferImageMimeFromName(fileName?: string): string | null {
  if (!fileName) return null;
  const match = fileName.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  if (!match) return null;
  return EXT_TO_MIME[match[1]] ?? null;
}

/**
 * Verifies a Blob/File is an accepted raster image using MIME, extension, or magic bytes,
 * and returns a normalized MIME type if detected.
 */
export async function verifyAndResolveImageBlob(
  blob: Blob,
  fileName?: string
): Promise<{ ok: true; mime: string } | { ok: false; error: string }> {
  const effectiveName = fileName ?? (typeof File !== 'undefined' && blob instanceof File ? blob.name : '');
  const rawMime = (blob.type || '').split(';', 1)[0].trim().toLowerCase();

  if (isVideoLikeMediaFile({ name: effectiveName, type: rawMime })) {
    return { ok: false, error: '動画ファイルではなく画像ファイルを選択してください。' };
  }
  if (isSvgImageLikeFile({ name: effectiveName, type: rawMime })) {
    return { ok: false, error: 'SVG形式はセキュリティ上アップロードできません。JPG・PNG・WebP等をお試しください。' };
  }
  if (rawMime.startsWith('image/')) {
    return { ok: true, mime: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime };
  }
  if (
    !rawMime ||
    rawMime === 'application/octet-stream' ||
    rawMime === 'binary/octet-stream' ||
    rawMime === 'application/image'
  ) {
    const byExt = inferImageMimeFromName(effectiveName);
    if (byExt) {
      return { ok: true, mime: byExt };
    }
    if (typeof blob.slice === 'function' && blob.size >= 4) {
      try {
        const header = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
        const sniffed = detectImageMimeFromBytes(header);
        if (sniffed) {
          return { ok: true, mime: sniffed };
        }
      } catch {
        // Fall through to rejection below
      }
    }
  }
  return {
    ok: false,
    error: '画像ファイル（JPG・PNG・WebP・HEIC・GIF・AVIF等）を選択してください。',
  };
}

/**
 * Ensures any picked image File/Blob has a clean raster MIME type and is browser-renderable
 * (converting HEIC/HEIF/HIF on Android/Chrome/Firefox when needed).
 */
export async function prepareBrowserRenderableImageFile(file: File): Promise<File> {
  const check = await verifyAndResolveImageBlob(file, file.name);
  if (!check.ok) {
    throw new Error(check.error);
  }
  let workingFile = file;
  if (!workingFile.type || workingFile.type === 'application/octet-stream' || workingFile.type === 'image/jpg') {
    const ext = check.mime === 'image/png' ? 'png' : check.mime === 'image/webp' ? 'webp' : 'jpg';
    const nextName = workingFile.name || `photo_${Date.now()}.${ext}`;
    workingFile = new File([workingFile], nextName, {
      type: check.mime,
      lastModified: workingFile.lastModified || Date.now(),
    });
  }
  const { normalizeImageBlobForBrowser } = await import('./heicConverter');
  const normalized = await normalizeImageBlobForBrowser(workingFile, workingFile.name);
  if (!normalized.converted) {
    return workingFile;
  }
  const nextName = /\.[a-z0-9]+$/i.test(workingFile.name)
    ? workingFile.name.replace(/\.[^.]+$/, '.jpg')
    : `${workingFile.name || 'photo'}.jpg`;
  return new File([normalized.blob], nextName, {
    type: normalized.blob.type || 'image/jpeg',
    lastModified: workingFile.lastModified || Date.now(),
  });
}

export type ImageAspectPreset = 'original' | '1:1' | '4:3' | '4:5' | '16:9';
export type ImageOutputFormat = 'auto' | 'image/webp' | 'image/jpeg' | 'image/png';

export interface ImageEditTransform {
  aspect: ImageAspectPreset;
  maxSide: number; // e.g. 600, 800, 1280, 1600, 2400 (0 = original size)
  quality: number; // 0.65 .. 0.95
  zoom: number; // 1 .. 3
  panX: number; // -1 .. 1 normalized offset inside pan headroom
  panY: number; // -1 .. 1 normalized offset inside pan headroom
  rotationDeg: 0 | 90 | 180 | 270;
  format?: ImageOutputFormat;
}

export interface RenderedImageResult {
  file: File;
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
  contentType: string;
}

export function getTargetAspectRatio(
  preset: ImageAspectPreset,
  srcWidth: number,
  srcHeight: number
): number {
  switch (preset) {
    case '1:1':
      return 1;
    case '4:3':
      return 4 / 3;
    case '4:5':
      return 4 / 5;
    case '16:9':
      return 16 / 9;
    case 'original':
    default:
      return srcWidth > 0 && srcHeight > 0 ? srcWidth / srcHeight : 1;
  }
}

export function computeCropAndOutputMetrics(params: {
  srcWidth: number;
  srcHeight: number;
  transform: ImageEditTransform;
}): {
  rotatedWidth: number;
  rotatedHeight: number;
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  outWidth: number;
  outHeight: number;
} {
  const safeW = Math.max(1, Math.round(params.srcWidth));
  const safeH = Math.max(1, Math.round(params.srcHeight));
  const quarterTurn = params.transform.rotationDeg === 90 || params.transform.rotationDeg === 270;
  const rotatedWidth = quarterTurn ? safeH : safeW;
  const rotatedHeight = quarterTurn ? safeW : safeH;

  const targetAspect = getTargetAspectRatio(params.transform.aspect, rotatedWidth, rotatedHeight);
  const rotatedAspect = rotatedWidth / rotatedHeight;

  let baseCropW: number;
  let baseCropH: number;
  if (rotatedAspect > targetAspect) {
    baseCropH = rotatedHeight;
    baseCropW = Math.min(rotatedWidth, baseCropH * targetAspect);
  } else {
    baseCropW = rotatedWidth;
    baseCropH = Math.min(rotatedHeight, baseCropW / targetAspect);
  }

  const zoom = Math.max(1, Math.min(4, Number.isFinite(params.transform.zoom) ? params.transform.zoom : 1));
  const cropWidth = Math.max(1, baseCropW / zoom);
  const cropHeight = Math.max(1, baseCropH / zoom);

  const headroomX = Math.max(0, rotatedWidth - cropWidth);
  const headroomY = Math.max(0, rotatedHeight - cropHeight);
  const clampedPanX = Math.max(-1, Math.min(1, params.transform.panX || 0));
  const clampedPanY = Math.max(-1, Math.min(1, params.transform.panY || 0));

  const cropX = headroomX * 0.5 * (1 - clampedPanX);
  const cropY = headroomY * 0.5 * (1 - clampedPanY);

  const maxSide = params.transform.maxSide > 0 ? params.transform.maxSide : Math.max(cropWidth, cropHeight);
  const longest = Math.max(cropWidth, cropHeight);
  const scale = longest > maxSide ? maxSide / longest : 1;

  return {
    rotatedWidth,
    rotatedHeight,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    outWidth: Math.max(1, Math.round(cropWidth * scale)),
    outHeight: Math.max(1, Math.round(cropHeight * scale)),
  };
}

async function decodeImageForCanvas(fileOrBlob: Blob): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(fileOrBlob, { imageOrientation: 'from-image' });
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
        const bitmap = await createImageBitmap(fileOrBlob);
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
        // Fallback to HTMLImageElement below
      }
    }
  }

  const objUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(fileOrBlob) : '';
  if (objUrl) {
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
    } catch {
      URL.revokeObjectURL(objUrl);
    }
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('FILE_READ_FAILED'));
    reader.readAsDataURL(fileOrBlob);
  });
  if (!dataUrl) throw new Error('DECODE_FAILED');
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('DECODE_FAILED'));
    el.src = dataUrl;
  });
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(img, dx, dy, dw, dh),
    cleanup: () => {},
  };
}

function canvasToBlobWithType(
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

function blobToDataUrlSyncWrap(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

/**
 * Applies rotation, crop framing, resolution scaling, and compression to produce a
 * clean File + Data URL ready for any KomaNavi upload endpoint.
 */
export async function renderEditedImageFile(params: {
  sourceFile: File;
  transform: ImageEditTransform;
  includeDataUrl?: boolean;
}): Promise<RenderedImageResult> {
  const readyFile = await prepareBrowserRenderableImageFile(params.sourceFile);
  const decoded = await decodeImageForCanvas(readyFile);
  try {
    const metrics = computeCropAndOutputMetrics({
      srcWidth: decoded.width,
      srcHeight: decoded.height,
      transform: params.transform,
    });

    // Step 1: Rotate full image onto intermediate canvas only if rotated
    let sourceForCropWidth = decoded.width;
    let sourceForCropHeight = decoded.height;
    let rotatedCanvas: HTMLCanvasElement | null = null;

    if (params.transform.rotationDeg !== 0) {
      rotatedCanvas = document.createElement('canvas');
      rotatedCanvas.width = metrics.rotatedWidth;
      rotatedCanvas.height = metrics.rotatedHeight;
      const rCtx = rotatedCanvas.getContext('2d');
      if (!rCtx) throw new Error('Canvas 2D context unavailable');
      rCtx.translate(metrics.rotatedWidth / 2, metrics.rotatedHeight / 2);
      rCtx.rotate((params.transform.rotationDeg * Math.PI) / 180);
      decoded.draw(rCtx, -decoded.width / 2, -decoded.height / 2, decoded.width, decoded.height);
      sourceForCropWidth = metrics.rotatedWidth;
      sourceForCropHeight = metrics.rotatedHeight;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = metrics.outWidth;
    outCanvas.height = metrics.outHeight;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      if (rotatedCanvas) {
        rotatedCanvas.width = 0;
        rotatedCanvas.height = 0;
      }
      throw new Error('Canvas 2D context unavailable');
    }

    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    const wantPng = params.transform.format === 'image/png';
    if (!wantPng) {
      outCtx.fillStyle = '#FFFFFF';
      outCtx.fillRect(0, 0, metrics.outWidth, metrics.outHeight);
    }

    const scaleX = metrics.outWidth / metrics.cropWidth;
    const scaleY = metrics.outHeight / metrics.cropHeight;
    const drawX = -metrics.cropX * scaleX;
    const drawY = -metrics.cropY * scaleY;
    const drawW = sourceForCropWidth * scaleX;
    const drawH = sourceForCropHeight * scaleY;

    if (rotatedCanvas) {
      outCtx.drawImage(rotatedCanvas, drawX, drawY, drawW, drawH);
      rotatedCanvas.width = 0;
      rotatedCanvas.height = 0;
    } else {
      decoded.draw(outCtx, drawX, drawY, drawW, drawH);
    }

    const requested = params.transform.format ?? 'auto';
    const candidates: string[] =
      requested === 'image/png'
        ? ['image/png', 'image/webp', 'image/jpeg']
        : requested === 'image/jpeg'
          ? ['image/jpeg', 'image/webp']
          : ['image/webp', 'image/jpeg', 'image/png'];

    let encodedBlob: Blob | null = null;
    for (const candidateMime of candidates) {
      const candidate = await canvasToBlobWithType(outCanvas, candidateMime, params.transform.quality);
      if (candidate && candidate.size > 0 && candidate.type === candidateMime) {
        encodedBlob = candidate;
        break;
      }
    }
    if (!encodedBlob) {
      encodedBlob = await canvasToBlobWithType(outCanvas, 'image/jpeg', params.transform.quality);
    }
    outCanvas.width = 0;
    outCanvas.height = 0;
    if (!encodedBlob || encodedBlob.size <= 0) {
      throw new Error('画像のエンコードに失敗しました。');
    }

    const finalMime = encodedBlob.type || 'image/jpeg';
    const ext = finalMime === 'image/png' ? 'png' : finalMime === 'image/webp' ? 'webp' : 'jpg';
    const baseName = (params.sourceFile.name || 'image').replace(/\.[^.]+$/, '');
    const outFile = new File([encodedBlob], `${baseName}.${ext}`, {
      type: finalMime,
      lastModified: Date.now(),
    });
    const dataUrl = params.includeDataUrl ? await blobToDataUrlSyncWrap(encodedBlob) : '';

    return {
      file: outFile,
      blob: encodedBlob,
      dataUrl,
      width: metrics.outWidth,
      height: metrics.outHeight,
      bytes: encodedBlob.size,
      contentType: finalMime,
    };
  } finally {
    decoded.cleanup();
  }
}

export function formatImageByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
