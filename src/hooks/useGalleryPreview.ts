'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { loadDeviceGalleryPhotos, type DeviceGalleryPhotoItem } from '@/lib/deviceGallery';
import { openNativeAppSettings, requestRealOsPermission } from '@/lib/nativePermissions';

function releasePhotos(items: DeviceGalleryPhotoItem[]) {
  for (const item of items) {
    if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
  }
}

const INITIAL_GALLERY_PAGE_SIZE = 24;
const NEXT_GALLERY_PAGE_SIZE = 36;

async function openPreferredCameraStream(): Promise<MediaStream | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return null;
  }
  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 480 },
        height: { ideal: 640 },
        frameRate: { ideal: 24, max: 30 },
      },
      audio: false,
    },
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ];
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'NotFoundError' ||
        name === 'DevicesNotFoundError' ||
        name === 'SecurityError'
      ) {
        return null;
      }
    }
  }
  return null;
}

export function useGalleryPreview(open: boolean, userId?: string | null) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const bindVideo = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    setVideo(element);
  }, []);
  const [cameraReady, setReady] = useState(false);
  const [cameraError, setError] = useState<string | null>(null);
  const [deviceGalleryPhotos, setPhotos] = useState<DeviceGalleryPhotoItem[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [loadingMoreGallery, setLoadingMoreGallery] = useState(false);
  const [hasMoreGallery, setHasMoreGallery] = useState(false);
  const [totalGalleryCount, setTotalGalleryCount] = useState(0);
  const [partialGalleryAccess, setPartialGalleryAccess] = useState(false);
  const [permissionRequired, setPermissionRequired] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [previewPaused, setPreviewPaused] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [nativeGallerySettled, setNativeGallerySettled] = useState(() => !Capacitor.isNativePlatform());
  const autoPromptedRef = useRef(false);
  const [visible, setVisible] = useState(true);
  const gallerySessionIdRef = useRef(0);
  const nextOffsetRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const hasMoreRef = useRef(false);
  const trackedPhotosRef = useRef<DeviceGalleryPhotoItem[]>([]);

  const stopActiveCameraTracks = useCallback(() => {
    const active = streamRef.current;
    if (active) {
      active.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setReady(false);
  }, []);

  /** Releases WebView's Camera2 MediaStream before native Camera.getPhoto opens. */
  const pauseCameraPreview = useCallback(async () => {
    const hadStream = Boolean(streamRef.current || videoRef.current?.srcObject);
    setPreviewPaused(true);
    stopActiveCameraTracks();
    if (hadStream && Capacitor.isNativePlatform()) {
      await new Promise<void>((resolve) => setTimeout(resolve, 60));
    }
  }, [stopActiveCameraTracks]);

  const resumeCameraPreview = useCallback(() => {
    setPreviewPaused(false);
    setPreviewNonce((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!open) {
      setPreviewPaused(false);
      setNativeGallerySettled(!Capacitor.isNativePlatform());
      return;
    }
    const update = () => setVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [open]);

  useEffect(() => {
    if (!open || !visible || !video || previewPaused) return;
    if (Capacitor.isNativePlatform() && !nativeGallerySettled) return;
    let disposed = false;
    let stream: MediaStream | undefined;
    const ready = () => { if (!disposed) setReady(true); };
    const failed = () => { if (!disposed) { setReady(false); setError('カメラを開く'); } };
    video.addEventListener('playing', ready);
    video.addEventListener('canplay', ready);
    video.addEventListener('loadeddata', ready);
    setError(null);
    setReady(false);
    const startTimer = window.setTimeout(() => {
      if (disposed) return;
      void (async () => {
        try {
          if (Capacitor.isNativePlatform()) {
            try {
              const camPerm = await Camera.checkPermissions();
              if (camPerm.camera !== 'granted') {
                if (!disposed) setReady(false);
                return;
              }
            } catch {
              // Fall through to stream attempt if permission state is unavailable.
            }
          }
          const media = await openPreferredCameraStream();
          if (!media) {
            failed();
            return;
          }
          if (disposed) {
            media.getTracks().forEach((track) => track.stop());
            return;
          }
          stream = media;
          streamRef.current = media;
          video.muted = true;
          video.playsInline = true;
          video.srcObject = media;
          await video.play();
          if (!disposed && (video.readyState >= 2 || video.videoWidth > 0)) {
            ready();
          }
        } catch {
          failed();
        }
      })();
    }, 120);
    return () => {
      disposed = true;
      window.clearTimeout(startTimer);
      video.removeEventListener('playing', ready);
      video.removeEventListener('canplay', ready);
      video.removeEventListener('loadeddata', ready);
      if (streamRef.current === stream) {
        streamRef.current = null;
      }
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
  }, [open, visible, video, previewPaused, previewNonce, nativeGallerySettled]);

  const requestGalleryAccess = useCallback(async () => {
    const res = await requestRealOsPermission('storage');
    if (res.granted) {
      setPermissionRequired(false);
      setReloadNonce((v) => v + 1);
      return true;
    }
    if (res.state === 'denied' && Capacitor.isNativePlatform()) {
      await openNativeAppSettings();
    }
    return false;
  }, []);

  useEffect(() => {
    if (!open || !permissionRequired) return;
    const retryOnReturn = () => {
      if (!document.hidden) setReloadNonce((v) => v + 1);
    };
    window.addEventListener('focus', retryOnReturn);
    document.addEventListener('visibilitychange', retryOnReturn);
    return () => {
      window.removeEventListener('focus', retryOnReturn);
      document.removeEventListener('visibilitychange', retryOnReturn);
    };
  }, [open, permissionRequired]);

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const sessionId = gallerySessionIdRef.current + 1;
    gallerySessionIdRef.current = sessionId;
    nextOffsetRef.current = 0;
    loadingMoreRef.current = false;
    hasMoreRef.current = false;
    releasePhotos(trackedPhotosRef.current);
    trackedPhotosRef.current = [];
    setLoadingGallery(true);
    setLoadingMoreGallery(false);
    setHasMoreGallery(false);
    setTotalGalleryCount(0);
    setPartialGalleryAccess(false);
    setPhotos([]);
    void (async () => {
      try {
        let result = await loadDeviceGalleryPhotos(INITIAL_GALLERY_PAGE_SIZE, userId || 'local', 0);
        if (disposed || gallerySessionIdRef.current !== sessionId) {
          releasePhotos(result.photos);
          return;
        }
        if (result.permissionRequired && !autoPromptedRef.current && Capacitor.isNativePlatform()) {
          autoPromptedRef.current = true;
          const perm = await requestRealOsPermission('storage');
          if (disposed || gallerySessionIdRef.current !== sessionId) {
            releasePhotos(result.photos);
            return;
          }
          if (perm.granted) {
            releasePhotos(result.photos);
            result = await loadDeviceGalleryPhotos(INITIAL_GALLERY_PAGE_SIZE, userId || 'local', 0);
          }
        }
        if (disposed || gallerySessionIdRef.current !== sessionId) {
          releasePhotos(result.photos);
          return;
        }
        trackedPhotosRef.current = result.photos;
        nextOffsetRef.current = result.nextOffset;
        hasMoreRef.current = result.hasMore;
        setPermissionRequired(Boolean(result.permissionRequired && result.photos.length === 0));
        setPartialGalleryAccess(Boolean(result.partialAccess));
        setHasMoreGallery(result.hasMore);
        setTotalGalleryCount(result.totalCount);
        setPhotos(result.photos);
      } catch {
        // System picker remains available.
      } finally {
        if (!disposed && gallerySessionIdRef.current === sessionId) {
          setLoadingGallery(false);
          setNativeGallerySettled(true);
        }
      }
    })();
    return () => {
      disposed = true;
      loadingMoreRef.current = false;
      releasePhotos(trackedPhotosRef.current);
      trackedPhotosRef.current = [];
    };
  }, [open, userId, reloadNonce]);

  const loadMoreGalleryPhotos = useCallback(async () => {
    if (!open || loadingMoreRef.current || !hasMoreRef.current) return;
    const sessionId = gallerySessionIdRef.current;
    loadingMoreRef.current = true;
    setLoadingMoreGallery(true);
    try {
      const result = await loadDeviceGalleryPhotos(
        NEXT_GALLERY_PAGE_SIZE,
        userId || 'local',
        nextOffsetRef.current
      );
      if (gallerySessionIdRef.current !== sessionId) {
        releasePhotos(result.photos);
        return;
      }
      nextOffsetRef.current = result.nextOffset;
      hasMoreRef.current = result.hasMore;
      setHasMoreGallery(result.hasMore);
      setTotalGalleryCount(result.totalCount);
      if (result.photos.length > 0) {
        setPhotos((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          const uniqueAdded: DeviceGalleryPhotoItem[] = [];
          for (const item of result.photos) {
            if (seen.has(item.id)) {
              if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
            } else {
              seen.add(item.id);
              uniqueAdded.push(item);
            }
          }
          if (uniqueAdded.length === 0) return prev;
          const nextList = [...prev, ...uniqueAdded];
          trackedPhotosRef.current = nextList;
          return nextList;
        });
      }
    } catch {
      // Keep current photos cleanly when a page read fails.
    } finally {
      if (gallerySessionIdRef.current === sessionId) {
        loadingMoreRef.current = false;
        setLoadingMoreGallery(false);
      }
    }
  }, [open, userId]);

  return {
    videoRef,
    bindVideo,
    cameraReady,
    cameraError,
    deviceGalleryPhotos,
    loadingGallery,
    loadingMoreGallery,
    hasMoreGallery,
    totalGalleryCount,
    partialGalleryAccess,
    loadMoreGalleryPhotos,
    permissionRequired,
    requestGalleryAccess,
    pauseCameraPreview,
    resumeCameraPreview,
  };
}
