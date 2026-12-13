'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadDeviceGalleryPhotos, type DeviceGalleryPhotoItem } from '@/lib/deviceGallery';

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
          video: { facingMode: { ideal: 'environment' } }, audio: false,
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

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    let photos: DeviceGalleryPhotoItem[] = [];
    setPhotos([]);
    void loadDeviceGalleryPhotos(60, userId || 'local').then(result => {
      photos = result.photos;
      if (disposed) releasePhotos(photos);
      else setPhotos(photos);
    }).catch(() => { /* System picker remains available. */ });
    return () => { disposed = true; releasePhotos(photos); };
  }, [open, userId]);
  return { videoRef, bindVideo, cameraReady, cameraError, deviceGalleryPhotos };
}
