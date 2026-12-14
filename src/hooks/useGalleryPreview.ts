'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { loadDeviceGalleryPhotos, type DeviceGalleryPhotoItem } from '@/lib/deviceGallery';
import { openNativeAppSettings, requestRealOsPermission } from '@/lib/nativePermissions';

function releasePhotos(items: DeviceGalleryPhotoItem[]) {
  for (const item of items) {
    if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
  }
}

export function useGalleryPreview(open: boolean, userId?: string | null) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const bindVideo = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    setVideo(element);
  }, []);
  const [cameraReady, setReady] = useState(false);
  const [cameraError, setError] = useState<string | null>(null);
  const [deviceGalleryPhotos, setPhotos] = useState<DeviceGalleryPhotoItem[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [permissionRequired, setPermissionRequired] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const autoPromptedRef = useRef(false);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!open) return;
    const update = () => setVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [open]);

  useEffect(() => {
    if (!open || !visible || !video) return;
    let disposed = false;
    let stream: MediaStream | undefined;
    const ready = () => { if (!disposed) setReady(true); };
    const failed = () => { if (!disposed) { setReady(false); setError('カメラを開く'); } };
    video.addEventListener('playing', ready);
    setError(null);
    setReady(false);
    void (async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1080 },
            height: { ideal: 1440 },
          },
          audio: false,
        });
        if (disposed) { media.getTracks().forEach(track => track.stop()); return; }
        stream = media;
        video.muted = true;
        video.playsInline = true;
        video.srcObject = media;
        await video.play();
      } catch { failed(); }
    })();
    return () => {
      disposed = true;
      video.removeEventListener('playing', ready);
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    };
  }, [open, visible, video]);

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
    let photos: DeviceGalleryPhotoItem[] = [];
    setLoadingGallery(true);
    setPhotos([]);
    void (async () => {
      try {
        let result = await loadDeviceGalleryPhotos(45, userId || 'local');
        if (disposed) {
          releasePhotos(result.photos);
          return;
        }
        if (result.permissionRequired && !autoPromptedRef.current && Capacitor.isNativePlatform()) {
          autoPromptedRef.current = true;
          const perm = await requestRealOsPermission('storage');
          if (disposed) {
            releasePhotos(result.photos);
            return;
          }
          if (perm.granted) {
            releasePhotos(result.photos);
            result = await loadDeviceGalleryPhotos(45, userId || 'local');
          }
        }
        photos = result.photos;
        if (disposed) {
          releasePhotos(photos);
          return;
        }
        setPermissionRequired(Boolean(result.permissionRequired && photos.length === 0));
        setPhotos(photos);
      } catch {
        // System picker remains available.
      } finally {
        if (!disposed) setLoadingGallery(false);
      }
    })();
    return () => { disposed = true; releasePhotos(photos); };
  }, [open, userId, reloadNonce]);

  return {
    videoRef,
    bindVideo,
    cameraReady,
    cameraError,
    deviceGalleryPhotos,
    loadingGallery,
    permissionRequired,
    requestGalleryAccess,
  };
}
