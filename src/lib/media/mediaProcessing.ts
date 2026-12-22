import { processImageForUpload, type MediaPurpose, type ProcessedImageResult } from '@/lib/media/imageProcessor';
import { GUEST_BOARD_MAIN_CAP_BYTES, GUEST_BOARD_THUMB_CAP_BYTES } from '@/lib/media/mediaUploadTypes';

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('BLOB_READ_FAILED'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Single shared entry point for converting a picked or editor-rendered image File
 * into a lightweight Data URL (used by MyPage avatar, Onboarding avatar/certificate,
 * KomaTomo profile photos, and per-room chat wallpapers).
 *
 * - Fast-paths already-encoded WebP/JPEG files within `maxDirectBytes` (no redundant re-encode).
 * - Otherwise compresses via `processImageForUpload`, with an optional canvas fallback.
 */
export async function prepareEditedImageDataUrl(
  file: Blob,
  options?: {
    purpose?: MediaPurpose;
    maxDirectBytes?: number;
    fallback?: (file: Blob) => Promise<string>;
  }
): Promise<string> {
  const maxDirectBytes = options?.maxDirectBytes ?? 122_880;
  const mime = (file.type || '').split(';', 1)[0].trim().toLowerCase();
  if ((mime === 'image/webp' || mime === 'image/jpeg') && file.size > 0 && file.size <= maxDirectBytes) {
    try {
      const direct = await readBlobAsDataUrl(file);
      if (direct.startsWith('data:image/')) {
        return direct;
      }
    } catch {
      // Fall through to processor below
    }
  }

  const purpose = options?.purpose ?? 'avatar';
  try {
    const processed = await processImageForUpload(file, purpose, 'standard');
    const url = await readBlobAsDataUrl(processed.blob);
    if (url.startsWith('data:image/')) {
      return url;
    }
  } catch {
    // Fall through to caller-provided fallback (if any)
  }

  if (options?.fallback) {
    try {
      const fallbackUrl = await options.fallback(file);
      if (fallbackUrl.startsWith('data:image/')) {
        return fallbackUrl;
      }
    } catch {
      // Ignore fallback error and return empty string
    }
  }
  return '';
}

export async function processGuestBoardImage(file: Blob): Promise<ProcessedImageResult> {
  let processed = await processImageForUpload(file, 'board', 'standard');
  if (processed.bytes > GUEST_BOARD_MAIN_CAP_BYTES || processed.thumbBytes > GUEST_BOARD_THUMB_CAP_BYTES) {
    // Re-converge with stricter 120KB / 25KB cap profile to guarantee guest cap compliance
    processed = await processImageForUpload(file, 'avatar', 'standard');
  }
  return processed;
}

export async function createChatThumbBlob(sourceBlob: Blob): Promise<Blob | null> {
  const processed = await processImageForUpload(sourceBlob, 'chat', 'standard').catch(() => null);
  return processed?.thumbBlob && processed.thumbBlob.size > 0 ? processed.thumbBlob : null;
}
