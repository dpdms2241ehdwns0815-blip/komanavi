const HEIC_MIME_RE = /^image\/(heic|heif|heic-sequence|heif-sequence|heix|hevc|hevx)$/i;
const HEIC_EXT_RE = /\.(heic|heif|hif)$/i;
const HEIC_FTYP_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heif', 'heis']);

function readAsciiRange(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Checks ISO-BMFF `ftyp` header signatures for HEIC/HEIF containers.
 */
export function hasHeicMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || readAsciiRange(bytes, 4, 8) !== 'ftyp') {
    return false;
  }
  const majorBrand = readAsciiRange(bytes, 8, 12).toLowerCase();
  if (HEIC_FTYP_BRANDS.has(majorBrand)) return true;
  const maxInspect = Math.min(bytes.length, 64);
  for (let offset = 16; offset + 4 <= maxInspect; offset += 4) {
    if (HEIC_FTYP_BRANDS.has(readAsciiRange(bytes, offset, offset + 4).toLowerCase())) {
      return true;
    }
  }
  return false;
}

const KNOWN_NON_HEIC_MIME_RE = /^image\/(jpeg|jpg|jpe|png|webp|gif|bmp|avif|x-icon|tiff|svg\+xml)$/i;

/**
 * Returns true if the blob or file is HEIC/HEIF by MIME type, filename, or magic header.
 */
export async function isHeicBlobOrFile(blob: Blob, fileName?: string): Promise<boolean> {
  const mime = (blob.type || '').split(';', 1)[0].trim().toLowerCase();
  if (HEIC_MIME_RE.test(mime)) return true;
  const candidateName = fileName ?? (typeof File !== 'undefined' && blob instanceof File ? blob.name : '');
  if (candidateName && HEIC_EXT_RE.test(candidateName)) return true;
  if (KNOWN_NON_HEIC_MIME_RE.test(mime)) return false;
  if (typeof blob.slice === 'function' && blob.size >= 16) {
    try {
      const buf = await blob.slice(0, 64).arrayBuffer();
      return hasHeicMagicBytes(new Uint8Array(buf));
    } catch {
      return false;
    }
  }
  return false;
}

async function canDecodeBlobNatively(blob: Blob): Promise<boolean> {
  if (typeof createImageBitmap !== 'function') return false;
  try {
    const bmp = await createImageBitmap(blob);
    const valid = bmp.width > 0 && bmp.height > 0;
    bmp.close();
    return valid;
  } catch {
    return false;
  }
}

export async function convertHeicBlobToJpeg(blob: Blob, quality = 0.92): Promise<Blob> {
  const mod = await import('heic2any');
  const heic2anyFn = (mod.default ?? mod) as unknown as (opts: {
    blob: Blob;
    toType?: string;
    quality?: number;
  }) => Promise<Blob | Blob[]>;
  const result = await heic2anyFn({
    blob,
    toType: 'image/jpeg',
    quality,
  });
  const converted = Array.isArray(result) ? result[0] : result;
  if (!(converted instanceof Blob) || converted.size <= 0) {
    throw new Error('HEIC_CONVERSION_FAILED');
  }
  return converted.type ? converted : new Blob([converted], { type: 'image/jpeg' });
}

/**
 * Ensures HEIC/HEIF blobs are converted to browser-renderable JPEG when the host
 * runtime (e.g. Android WebView, Chrome, Firefox) cannot natively decode HEIC.
 */
export async function normalizeImageBlobForBrowser(
  blob: Blob,
  fileName?: string
): Promise<{ blob: Blob; converted: boolean }> {
  if (typeof window === 'undefined') {
    return { blob, converted: false };
  }
  const heic = await isHeicBlobOrFile(blob, fileName);
  if (!heic) {
    return { blob, converted: false };
  }
  if (await canDecodeBlobNatively(blob)) {
    return { blob, converted: false };
  }
  const jpegBlob = await convertHeicBlobToJpeg(blob, 0.92);
  return { blob: jpegBlob, converted: true };
}

/**
 * Normalizes a picked File so Android WebView / browsers always receive a renderable JPEG
 * when the camera or photo library provides a `.heic` / `.heif` file.
 */
export async function normalizeImageFileForBrowser(file: File): Promise<File> {
  const { blob, converted } = await normalizeImageBlobForBrowser(file, file.name);
  if (!converted) return file;
  const nextName = /\.[a-z0-9]+$/i.test(file.name)
    ? file.name.replace(/\.[^.]+$/, '.jpg')
    : `${file.name || 'photo'}.jpg`;
  return new File([blob], nextName, {
    type: 'image/jpeg',
    lastModified: file.lastModified || Date.now(),
  });
}
