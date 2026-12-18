import { processImageForUpload, type ProcessedImageResult } from '@/lib/media/imageProcessor';
import { GUEST_BOARD_MAIN_CAP_BYTES, GUEST_BOARD_THUMB_CAP_BYTES } from '@/lib/media/mediaUploadTypes';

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
