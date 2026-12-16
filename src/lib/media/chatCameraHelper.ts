'use client';

import { Capacitor } from '@capacitor/core';
import { readLocalImageDimensions } from '@/lib/chatMediaService';
import { normalizeImageFileForBrowser } from '@/lib/media/heicConverter';
import { requestRealOsPermission } from '@/lib/nativePermissions';

export interface StagedChatPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  width?: number;
  height?: number;
}

export type NativeCameraCaptureResult =
  | { status: 'captured'; item: StagedChatPhotoItem }
  | { status: 'cancelled' }
  | { status: 'denied'; message: string }
  | { status: 'fallback' };

/**
 * Normalizes a visual image File (converting HEIC/HEIF to JPEG if unsupported by the
 * current WebView/browser) and reads its natural dimensions before creating a preview URL.
 */
export async function prepareStagedChatPhoto(
  rawFile: File,
  idPrefix = 'photo'
): Promise<StagedChatPhotoItem> {
  const normalizedFile = await normalizeImageFileForBrowser(rawFile);
  const dims = await readLocalImageDimensions(normalizedFile);
  return {
    id: `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    file: normalizedFile,
    previewUrl: URL.createObjectURL(normalizedFile),
    width: dims?.width,
    height: dims?.height,
  };
}

export interface ChatCameraCaptureOptions {
  onBeforeNativeCapture?: () => Promise<void> | void;
  onAfterNativeCapture?: () => void;
}

/**
 * Captures a chat camera photo across Capacitor native (Camera.getPhoto) and Web
 * live `<video>` stream, falling back cleanly when unavailable.
 */
export async function captureChatCameraPhoto(
  video: HTMLVideoElement | null,
  cameraReady: boolean,
  options?: ChatCameraCaptureOptions
): Promise<NativeCameraCaptureResult> {
  if (Capacitor.isNativePlatform()) {
    let previewStopped = false;
    try {
      const perm = await requestRealOsPermission('camera');
      if (!perm.granted) {
        return {
          status: 'denied',
          message: perm.message || 'カメラの許可が必要です',
        };
      }
      await options?.onBeforeNativeCapture?.();
      previewStopped = true;
      const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
      const shot = await Camera.getPhoto({
        source: CameraSource.Camera,
        resultType: CameraResultType.Uri,
        quality: 90,
        width: 1920,
        correctOrientation: true,
        allowEditing: false,
      });
      if (!shot.webPath) {
        return { status: 'fallback' };
      }
      const resp = await fetch(shot.webPath);
      if (!resp.ok) {
        return { status: 'fallback' };
      }
      const blob = await resp.blob();
      if (blob.size <= 0) {
        return { status: 'fallback' };
      }
      const ext = (shot.format || 'jpeg').toLowerCase() === 'png' ? 'png' : 'jpg';
      const rawMime = blob.type || (ext === 'png' ? 'image/png' : 'image/jpeg');
      const rawFile = new File([blob], `camera_${Date.now()}.${ext}`, {
        type: rawMime,
        lastModified: Date.now(),
      });
      const item = await prepareStagedChatPhoto(rawFile, 'cam');
      return { status: 'captured', item };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      if (msg.includes('cancel') || msg.includes('no image picked')) {
        return { status: 'cancelled' };
      }
      if (msg.includes('denied') || msg.includes('permission')) {
        return {
          status: 'denied',
          message: 'カメラの許可が必要です',
        };
      }
      return { status: 'fallback' };
    } finally {
      if (previewStopped) {
        options?.onAfterNativeCapture?.();
      }
    }
  }

  if (video && cameraReady && video.videoWidth > 0 && video.videoHeight > 0) {
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { status: 'fallback' };
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88);
      } catch {
        resolve(null);
      }
    });
    if (!blob) return { status: 'fallback' };
    const file = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
    return {
      status: 'captured',
      item: {
        id: `cam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        width: w,
        height: h,
      },
    };
  }

  return { status: 'fallback' };
}

/**
 * Handles tapping the gallery camera tile while preserving synchronous user activation
 * for Web `<input type="file" capture>` fallback and releasing Android Camera2 before native launch.
 */
export function triggerGalleryCameraCapture(params: {
  video: HTMLVideoElement | null;
  cameraReady: boolean;
  nativeInput: HTMLInputElement | null;
  pauseCameraPreview?: () => Promise<void> | void;
  resumeCameraPreview?: () => void;
  onCaptured: (item: StagedChatPhotoItem) => void;
  onDeniedOrError: (message: string) => void;
}): void {
  const hasLiveWebFrame =
    Boolean(params.video) &&
    params.cameraReady &&
    (params.video?.videoWidth ?? 0) > 0 &&
    (params.video?.videoHeight ?? 0) > 0;

  if (!Capacitor.isNativePlatform() && !hasLiveWebFrame) {
    if (params.nativeInput) {
      params.nativeInput.click();
    } else {
      params.onDeniedOrError('カメラを利用できません');
    }
    return;
  }

  void (async () => {
    const res = await captureChatCameraPhoto(params.video, params.cameraReady, {
      onBeforeNativeCapture: params.pauseCameraPreview,
      onAfterNativeCapture: params.resumeCameraPreview,
    });
    if (res.status === 'captured') {
      params.onCaptured(res.item);
      return;
    }
    if (res.status === 'denied') {
      params.onDeniedOrError(res.message);
      return;
    }
    if (res.status === 'fallback') {
      if (!Capacitor.isNativePlatform() && params.nativeInput) {
        params.nativeInput.click();
        return;
      }
      params.onDeniedOrError('カメラを起動できませんでした');
    }
  })();
}
