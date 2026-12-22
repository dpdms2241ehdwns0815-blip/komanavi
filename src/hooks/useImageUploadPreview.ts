'use client';

import { useCallback, useState } from 'react';
import type { ImagePreviewPresetOptions } from '@/components/ImageUploadPreviewModal';
import { verifyAndResolveImageBlob } from '@/lib/media/imageFileSupport';

export interface PendingImagePreviewTask {
  files: File[];
  options?: ImagePreviewPresetOptions;
  onConfirm: (editedFiles: File[]) => void | Promise<void>;
}

/**
 * Reusable controller hook that intercepts picked File(s), validates image readability,
 * opens `<ImageUploadPreviewModal />` for size/crop/quality preview & adjustment,
 * and hands the finalized File(s) to the target upload handler.
 */
export function useImageUploadPreview(onError?: (msg: string) => void) {
  const [task, setTask] = useState<PendingImagePreviewTask | null>(null);

  const openImagePreview = useCallback(
    async (
      rawFiles: File | File[] | FileList | null | undefined,
      onConfirm: (editedFiles: File[]) => void | Promise<void>,
      options?: ImagePreviewPresetOptions
    ) => {
      const list: File[] = !rawFiles
        ? []
        : rawFiles instanceof File
          ? [rawFiles]
          : Array.from(rawFiles);
      if (list.length === 0) return;

      const valid: File[] = [];
      let firstError: string | null = null;
      for (const file of list) {
        const res = await verifyAndResolveImageBlob(file, file.name);
        if (res.ok) {
          valid.push(file);
        } else if (!firstError) {
          firstError = res.error;
        }
      }
      if (valid.length === 0) {
        onError?.(firstError ?? '画像ファイルを選択してください。');
        return;
      }
      if (firstError) {
        onError?.(firstError);
      }
      setTask({ files: valid, options, onConfirm });
    },
    [onError]
  );

  const closeImagePreview = useCallback(() => {
    setTask(null);
  }, []);

  const confirmImagePreview = useCallback(
    async (editedFiles: File[]) => {
      const current = task;
      setTask(null);
      if (!current || editedFiles.length === 0) return;
      try {
        await current.onConfirm(editedFiles);
      } catch (err) {
        onError?.(
          err instanceof Error && err.message
            ? err.message
            : '画像の適用に失敗しました。もう一度お試しください。'
        );
      }
    },
    [task, onError]
  );

  return {
    imagePreviewTask: task,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  };
}
