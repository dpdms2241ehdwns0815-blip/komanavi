'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useExpandableSheet } from '@/lib/useSwipeToClose';
import { readCachedString, removeCachedStorageKey, writeCachedString } from '@/lib/localJsonCache';
import { triggerLightHaptic } from '@/lib/native';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { triggerGalleryCameraCapture, prepareStagedChatPhoto } from '@/lib/media/chatCameraHelper';
import { cacheDeviceGalleryFile, resolveDeviceGalleryFile } from '@/lib/deviceGallery';
import { CHAT_DISPATCH_PHASE_PCT, finalizeChatPhotoUploadProgress, inferChatMediaTypeFromFile, scaleChatUploadProgress, uploadChatMediaFile } from '@/lib/chatMediaService';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { recordRecentChatFile } from '@/lib/recentChatFiles';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import type { DeviceGalleryPhotoItem } from '@/lib/deviceGallery';
import type { RichChatThreadViewProps, UnifiedChatMessage } from '@/components/RichChatThreadView';

export function useChatDraftComposer({
  props,
  draftStorageKey,
  replyTarget,
  setReplyTarget,
  scrollThreadToBottomRef,
}: {
  props: RichChatThreadViewProps;
  draftStorageKey: string;
  replyTarget: UnifiedChatMessage | null;
  setReplyTarget: React.Dispatch<React.SetStateAction<UnifiedChatMessage | null>>;
  scrollThreadToBottomRef: React.MutableRefObject<(behavior?: ScrollBehavior) => void>;
}) {
  const scrollThreadToBottom = (behavior: ScrollBehavior = 'auto') => scrollThreadToBottomRef.current(behavior);
  const [draftText, setDraftText] = useState(() => readCachedString(draftStorageKey, ''));
  const loadedDraftKeyRef = useRef(draftStorageKey);

  useEffect(() => {
    loadedDraftKeyRef.current = draftStorageKey;
    setDraftText(readCachedString(draftStorageKey, ''));
  }, [draftStorageKey]);

  useEffect(() => {
    // Guard against writing previous thread's stale text into a newly switched draftStorageKey
    if (loadedDraftKeyRef.current !== draftStorageKey) return;
    if (draftText) {
      writeCachedString(draftStorageKey, draftText, { debounceMs: 350 });
    } else {
      removeCachedStorageKey(draftStorageKey);
    }
  }, [draftText, draftStorageKey]);

  // Photo pre-send preview
  const [pendingPhoto, setPendingPhoto] = useState<{ file: File; previewUrl: string; width?: number; height?: number } | null>(null);
  const [pendingQualityMode, setPendingQualityMode] = useState<MediaQualityMode>('standard');
  const [groupStagedPhotos, setGroupStagedPhotos] = useState(true);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [tgStagedUploadError, setTgStagedUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => props.onToast?.(msg));

  // Voice recording
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);


  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [tgAttachTab, setTgAttachTab] = useState<'gallery' | 'file' | 'location' | null>(null);
  const [tgStagedPhotos, setTgStagedPhotos] = useState<Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }>>([]);
  const [localUploadingPhotos, setLocalUploadingPhotos] = useState<Array<{ id: string; previewUrl: string; previewUrls?: string[]; progress: number; width?: number; height?: number; caption?: string; pendingMessageId?: string }>>([]);
  const mountedRef = useRef(true);
  const activeTgBlobUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const nextUrls = new Set([
      ...(pendingPhoto?.previewUrl ? [pendingPhoto.previewUrl] : []),
      ...tgStagedPhotos.map((p) => p.previewUrl),
      ...localUploadingPhotos.flatMap((p) => [p.previewUrl, ...(p.previewUrls ?? [])]),
    ]);
    activeTgBlobUrlsRef.current.forEach((prevUrl) => {
      if (!nextUrls.has(prevUrl) && prevUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // Ignore already-revoked object URLs
        }
      }
    });
    activeTgBlobUrlsRef.current = nextUrls;
  }, [pendingPhoto?.previewUrl, tgStagedPhotos, localUploadingPhotos]);

  const tgStagedPhotosRef = useRef(tgStagedPhotos);
  tgStagedPhotosRef.current = tgStagedPhotos;
  const onToastProp = props.onToast;
  const [inlineToast, setInlineToast] = useState<string | null>(null);
  const inlineToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyChatToast = useCallback(
    (msg: string) => {
      if (onToastProp) {
        onToastProp(msg);
        return;
      }
      setInlineToast(msg);
      if (inlineToastTimerRef.current) clearTimeout(inlineToastTimerRef.current);
      inlineToastTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setInlineToast(null);
      }, 3600);
    },
    [onToastProp]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (inlineToastTimerRef.current) clearTimeout(inlineToastTimerRef.current);
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      const activeRec = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (activeRec) {
        try {
          if (activeRec.state !== 'inactive') activeRec.stop();
        } catch {
          // Ignore recorder stop errors on unmount
        }
        try {
          activeRec.stream.getTracks().forEach((t) => t.stop());
        } catch {
          // Ignore mic track teardown errors
        }
      }
      if (audioElRef.current) {
        try {
          audioElRef.current.pause();
          audioElRef.current.src = '';
        } catch {
          // Ignore audio cleanup errors
        }
        audioElRef.current = null;
      }
      activeTgBlobUrlsRef.current.forEach((url) => {
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // Ignore cleanup errors
          }
        }
      });
      activeTgBlobUrlsRef.current.clear();
    };
  }, []);
  const [tgCaption, setTgCaption] = useState('');
  const tgNativeCamInputRef = useRef<HTMLInputElement | null>(null);

  const onSendMessageRef = useRef(props.onSendMessage);
  onSendMessageRef.current = props.onSendMessage;

  const {
    videoRef: tgCameraVideoRef,
    bindVideo,
    cameraReady: tgCameraReady,
    deviceGalleryPhotos,
    loadingGallery,
    permissionRequired: galleryPermissionRequired,
    requestGalleryAccess,
    pauseCameraPreview,
    resumeCameraPreview,
  } = useGalleryPreview(tgAttachTab === 'gallery', props.userId);

  const handleToggleTgDevicePhoto = async (photo: DeviceGalleryPhotoItem) => {
    const targetId = `dev_${photo.id}`;
    if (tgStagedPhotos.some((p) => p.id === targetId)) {
      setTgStagedPhotos((prev) => prev.filter((p) => p.id !== targetId));
      return;
    }
    const file = await resolveDeviceGalleryFile(photo);
    if (!file) {
      props.onToast?.('画像の読み込みに失敗しました');
      return;
    }
    try {
      const staged = await prepareStagedChatPhoto(file, 'dev');
      void cacheDeviceGalleryFile(staged.file, props.userId || 'local');
      setTgStagedPhotos((prev) =>
        [...prev, { ...staged, id: targetId }].slice(0, 6)
      );
    } catch {
      props.onToast?.('画像の形式変換に失敗しました（別の写真をお試しください）');
    }
  };

  const handleCaptureTgCameraFrame = () => {
    triggerGalleryCameraCapture({
      video: tgCameraVideoRef.current,
      cameraReady: tgCameraReady,
      nativeInput: tgNativeCamInputRef.current,
      pauseCameraPreview,
      resumeCameraPreview,
      onCaptured: (item) => {
        void cacheDeviceGalleryFile(item.file, props.userId || 'local');
        if (tgStagedPhotosRef.current.length === 0) {
          void sendTgPhotoBatch([item]);
          return;
        }
        setTgStagedPhotos((prev) => [...prev, item].slice(0, 6));
      },
      onDeniedOrError: (message) => {
        notifyChatToast(message);
      },
    });
  };

  const tgAttachSheet = useExpandableSheet({
    onClose: () => {
      setTgAttachTab(null);
    },
  });

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    if (rawFile.size > 25 * 1024 * 1024) {
      props.onToast?.('25MB以下のファイルを選んでください');
      return;
    }
    const kind = inferChatMediaTypeFromFile(rawFile);
    if (kind === 'video') {
      setUploading(true);
      const targetThreadId = await resolveUploadThreadId();
      const up = await uploadChatMediaFile({
        threadId: targetThreadId,
        userId: props.userId,
        file: rawFile,
        fileName: rawFile.name,
        mimeType: rawFile.type || 'video/mp4',
      });
      setUploading(false);
      if (!up.ok || !up.path) {
        props.onToast?.(up.error ?? '動画を送れませんでした');
        return;
      }
      props.onSendMessage({
        from: 'me',
        text: `[動画] ${rawFile.name}`,
        mediaType: 'video',
        mediaUrl: up.path,
        fileName: rawFile.name,
        fileSize: up.size,
        mimeType: rawFile.type || 'video/mp4',
        viewMode: 'keep',
        maxViews: null,
      });
      return;
    }
    setPendingQualityMode('standard');
    setPhotoUploadError(null);
    try {
      const staged = await prepareStagedChatPhoto(rawFile, 'photo');
      setPendingPhoto({ file: staged.file, previewUrl: staged.previewUrl, width: staged.width, height: staged.height });
    } catch {
      props.onToast?.('この写真は読み込めませんでした。別の写真を選んでください');
    }
  };

  const resolveUploadThreadId = async (): Promise<string> => {
    if (!props.onEnsureThreadId) return props.threadId;
    try {
      const ensured = await props.onEnsureThreadId();
      return ensured || props.threadId;
    } catch {
      return props.threadId;
    }
  };

  const handleSendPendingPhoto = async () => {
    if (!pendingPhoto) return;
    const item = pendingPhoto;
    const qMode = pendingQualityMode;
    const replySnapshot = replyTarget;
    const uploadId = `opt_p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setPhotoUploadError(null);
    setPendingPhoto(null);
    setReplyTarget(null);
    setLocalUploadingPhotos((prev) => [
      ...prev,
      { id: uploadId, previewUrl: item.previewUrl, progress: 0, width: item.width, height: item.height },
    ]);
    requestAnimationFrame(() => scrollThreadToBottom('smooth'));
    let handedOff = false;
    try {
      const targetThreadId = await resolveUploadThreadId();
      const up = await uploadChatMediaFile({
        threadId: targetThreadId,
        userId: props.userId,
        file: item.file,
        fileName: item.file.name,
        mimeType: item.file.type || 'image/jpeg',
        qualityMode: qMode,
        onProgress: (pct) => {
          if (!mountedRef.current) return;
          const scaled = scaleChatUploadProgress(pct);
          setLocalUploadingPhotos((prev) =>
            prev.map((p) => (p.id === uploadId ? { ...p, progress: Math.max(p.progress, scaled) } : p))
          );
        },
      });
      if (!up.ok || !up.path) {
        const msg = up.error ?? '送信できませんでした。もう一度試してください';
        if (mountedRef.current) {
          setPendingPhoto(item);
          setPhotoUploadError(msg);
          setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== uploadId));
        }
        notifyChatToast(msg);
        return;
      }
      const clientMsgId = generateClientMessageUuid();
      handedOff = true;
      await finalizeChatPhotoUploadProgress({
        sendPromise: onSendMessageRef.current({
          id: clientMsgId,
          from: 'me',
          text: `[写真] ${item.file.name || '写真'}`,
          mediaType: 'image',
          mediaUrl: up.path,
          mediaWidth: up.width ?? item.width,
          mediaHeight: up.height ?? item.height,
          fileName: item.file.name,
          fileSize: up.size,
          mimeType: up.mimeType || item.file.type || 'image/webp',
          viewMode: 'keep',
          maxViews: null,
          viewCount: 0,
          replyToId: replySnapshot?.id,
          replyPreview: replySnapshot?.text,
        }),
        onDispatching: () => {
          if (!mountedRef.current) return;
          setLocalUploadingPhotos((prev) =>
            prev.map((p) =>
              p.id === uploadId
                ? { ...p, pendingMessageId: clientMsgId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                : p
            )
          );
        },
        onCompleted: () => {
          if (!mountedRef.current) return;
          setLocalUploadingPhotos((prev) =>
            prev.map((p) => (p.id === uploadId ? { ...p, progress: 100 } : p))
          );
        },
        onCleanup: () => {
          if (!mountedRef.current) return;
          setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== uploadId));
        },
      });
    } finally {
      if (!handedOff && mountedRef.current) {
        setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== uploadId));
      }
    }
  };

  const handlePickTgPhotos = async (e: React.ChangeEvent<HTMLInputElement>, fromCamera = false) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setTgStagedUploadError(null);
    const valid: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }> = [];
    for (const rawFile of files.slice(0, 6)) {
      if (rawFile.size > 25 * 1024 * 1024) {
        notifyChatToast('メディアは25MB以下を選択してください');
        continue;
      }
      if (inferChatMediaTypeFromFile(rawFile) === 'video') {
        setUploading(true);
        const targetThreadId = await resolveUploadThreadId();
        const up = await uploadChatMediaFile({
          threadId: targetThreadId,
          userId: props.userId,
          file: rawFile,
          fileName: rawFile.name,
          mimeType: rawFile.type || 'video/mp4',
        });
        setUploading(false);
        if (!up.ok || !up.path) {
          notifyChatToast(up.error ?? '動画アップロードに失敗しました');
          continue;
        }
        props.onSendMessage({
          from: 'me',
          text: `[動画] ${rawFile.name}`,
          mediaType: 'video',
          mediaUrl: up.path,
          fileName: rawFile.name,
          fileSize: up.size,
          mimeType: rawFile.type || 'video/mp4',
          viewMode: 'keep',
          maxViews: null,
        });
        continue;
      }
      try {
        const staged = await prepareStagedChatPhoto(rawFile, fromCamera ? 'cam' : 'pick');
        void cacheDeviceGalleryFile(staged.file, props.userId || 'local');
        valid.push(staged);
      } catch {
        notifyChatToast('画像の形式変換に失敗しました（別の写真でお試しください）');
      }
    }
    if (valid.length > 0) {
      if (fromCamera && tgStagedPhotosRef.current.length === 0) {
        await sendTgPhotoBatch(valid);
        return;
      }
      setTgStagedPhotos((prev) => [...prev, ...valid].slice(0, 6));
      setTgAttachTab('gallery');
    }
  };

  const sendTgPhotoBatch = async (
    rawBatch: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }>
  ) => {
    if (rawBatch.length === 0 || uploading) return;
    const batch = [...rawBatch];
    const captionTrim = tgCaption.trim();
    const qMode = pendingQualityMode;
    const replySnapshot = replyTarget;
    const bundlePhotos = groupStagedPhotos && batch.length >= 2;
    const bundleUploadId = `opt_album_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setTgStagedUploadError(null);
    setTgStagedPhotos([]);
    setTgCaption('');
    setReplyTarget(null);
    setTgAttachTab(null);
    if (bundlePhotos) {
      setLocalUploadingPhotos((prev) => [
        ...prev,
        {
          id: bundleUploadId,
          previewUrl: batch[0].previewUrl,
          previewUrls: batch.map((b) => b.previewUrl),
          progress: 0,
          caption: captionTrim || undefined,
        },
      ]);
    } else {
      setLocalUploadingPhotos((prev) => [
        ...prev,
        ...batch.map((item, i) => ({
          id: item.id,
          previewUrl: item.previewUrl,
          progress: 0,
          width: item.width,
          height: item.height,
          ...(i === 0 && captionTrim ? { caption: captionTrim } : {}),
        })),
      ]);
    }
    requestAnimationFrame(() => scrollThreadToBottom('smooth'));

    const cleanupIds = new Set(bundlePhotos ? [bundleUploadId] : batch.map((item) => item.id));
    const itemPcts = new Array<number>(batch.length).fill(0);
    const failedItems: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }> = [];
    let firstUploadErr: string | null = null;
    try {
      const targetThreadId = await resolveUploadThreadId();
      const uploadedSlots: Array<{
        uploadId: string;
        path: string;
        fileName: string;
        size: number;
        width?: number;
        height?: number;
        mimeType: string;
      } | null> = new Array(batch.length).fill(null);

      await Promise.all(
        batch.map(async (item, i) => {
          try {
            const up = await uploadChatMediaFile({
              threadId: targetThreadId,
              userId: props.userId,
              file: item.file,
              fileName: item.file.name,
              mimeType: item.file.type || 'image/jpeg',
              qualityMode: qMode,
              onProgress: (pct) => {
                if (!mountedRef.current) return;
                if (bundlePhotos) {
                  itemPcts[i] = Math.max(itemPcts[i], pct);
                  const avg = itemPcts.reduce((sum, v) => sum + v, 0) / batch.length;
                  const scaled = scaleChatUploadProgress(avg);
                  setLocalUploadingPhotos((prev) =>
                    prev.map((p) => (p.id === bundleUploadId ? { ...p, progress: Math.max(p.progress, scaled) } : p))
                  );
                } else {
                  const scaled = scaleChatUploadProgress(pct);
                  setLocalUploadingPhotos((prev) =>
                    prev.map((p) => (p.id === item.id ? { ...p, progress: Math.max(p.progress, scaled) } : p))
                  );
                }
              },
            });
            if (!up.ok || !up.path) {
              const errMsg = up.error ?? '送信できませんでした。もう一度試してください';
              if (!firstUploadErr) firstUploadErr = errMsg;
              failedItems.push(item);
              return;
            }
            recordRecentChatFile({
              name: item.file.name || '写真.jpg',
              size: up.size ?? item.file.size,
              mimeType: up.mimeType || item.file.type || 'image/webp',
              mediaType: 'image',
              mediaUrl: up.path,
            });
            uploadedSlots[i] = {
              uploadId: bundlePhotos ? bundleUploadId : item.id,
              path: up.path,
              fileName: item.file.name || '写真',
              size: up.size ?? item.file.size,
              width: up.width ?? item.width,
              height: up.height ?? item.height,
              mimeType: up.mimeType || item.file.type || 'image/webp',
            };
          } catch {
            if (!firstUploadErr) firstUploadErr = '送信できませんでした。もう一度試してください';
            failedItems.push(item);
          }
        })
      );

      if (failedItems.length > 0 && mountedRef.current) {
        const errMsg = firstUploadErr ?? '送信できませんでした。もう一度試してください';
        // Restore failed items to tgStagedPhotos in the SAME synchronous tick as removing them from
        // localUploadingPhotos so activeTgBlobUrlsRef never prematurely revokes retry preview ObjectURLs.
        setTgStagedPhotos(failedItems);
        if (!bundlePhotos) {
          const failedIdSet = new Set(failedItems.map((fi) => fi.id));
          setLocalUploadingPhotos((prev) => prev.filter((p) => !failedIdSet.has(p.id)));
        }
        if (captionTrim) setTgCaption(captionTrim);
        setTgStagedUploadError(errMsg);
        setTgAttachTab('gallery');
        notifyChatToast(errMsg);
      }

      const uploaded = uploadedSlots.filter((u): u is NonNullable<typeof u> => Boolean(u));
      if (uploaded.length === 0) {
        if (bundlePhotos && mountedRef.current) {
          setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== bundleUploadId));
        }
        return;
      }

      if (bundlePhotos && uploaded.length >= 2) {
        const clientMsgId = generateClientMessageUuid();
        await finalizeChatPhotoUploadProgress({
          sendPromise: onSendMessageRef.current({
            id: clientMsgId,
            from: 'me',
            text: captionTrim || `[写真 ${uploaded.length}枚]`,
            mediaType: 'image',
            mediaUrl: uploaded[0].path,
            mediaUrls: uploaded.map((u) => u.path),
            mediaWidth: uploaded[0].width,
            mediaHeight: uploaded[0].height,
            fileName: uploaded[0].fileName,
            fileSize: uploaded.reduce((sum, u) => sum + u.size, 0),
            mimeType: uploaded[0].mimeType,
            viewMode: 'keep',
            maxViews: null,
            viewCount: 0,
            replyToId: replySnapshot?.id,
            replyPreview: replySnapshot?.text,
          }),
          onDispatching: () => {
            if (!mountedRef.current) return;
            setLocalUploadingPhotos((prev) =>
              prev.map((p) =>
                p.id === bundleUploadId
                  ? { ...p, pendingMessageId: clientMsgId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                  : p
              )
            );
          },
          onCompleted: () => {
            if (!mountedRef.current) return;
            setLocalUploadingPhotos((prev) =>
              prev.map((p) => (p.id === bundleUploadId ? { ...p, progress: 100 } : p))
            );
          },
          onCleanup: () => {
            if (!mountedRef.current) return;
            setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== bundleUploadId));
          },
        });
      } else {
        await Promise.all(
          uploaded.map((u, idx) => {
            const clientMsgId = generateClientMessageUuid();
            const targetUploadId = bundlePhotos ? bundleUploadId : u.uploadId;
            return finalizeChatPhotoUploadProgress({
              sendPromise: onSendMessageRef.current({
                id: clientMsgId,
                from: 'me',
                text: idx === 0 && captionTrim ? captionTrim : `[写真] ${u.fileName}`,
                mediaType: 'image',
                mediaUrl: u.path,
                mediaWidth: u.width,
                mediaHeight: u.height,
                fileName: u.fileName,
                fileSize: u.size,
                mimeType: u.mimeType,
                viewMode: 'keep',
                maxViews: null,
                viewCount: 0,
                replyToId: idx === 0 ? replySnapshot?.id : undefined,
                replyPreview: idx === 0 ? replySnapshot?.text : undefined,
              }),
              onDispatching: () => {
                if (!mountedRef.current) return;
                setLocalUploadingPhotos((prev) =>
                  prev.map((p) =>
                    p.id === targetUploadId
                      ? { ...p, pendingMessageId: clientMsgId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                      : p
                  )
                );
              },
              onCompleted: () => {
                if (!mountedRef.current) return;
                setLocalUploadingPhotos((prev) =>
                  prev.map((p) => (p.id === targetUploadId ? { ...p, progress: 100 } : p))
                );
              },
              onCleanup: () => {
                if (!mountedRef.current) return;
                setLocalUploadingPhotos((prev) => prev.filter((p) => p.id !== targetUploadId));
              },
            });
          })
        );
      }
    } catch {
      const errMsg = '写真を送れませんでした。もう一度試してください';
      if (mountedRef.current) {
        setTgStagedPhotos(batch);
        if (captionTrim) setTgCaption(captionTrim);
        setTgStagedUploadError(errMsg);
        setTgAttachTab('gallery');
        setLocalUploadingPhotos((prev) => prev.filter((p) => !cleanupIds.has(p.id)));
      }
      notifyChatToast(errMsg);
    }
  };

  const handleSendTgPhotos = () => sendTgPhotoBatch(tgStagedPhotos);

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const detectedType = inferChatMediaTypeFromFile(file);
    setUploading(true);
    const targetThreadId = await resolveUploadThreadId();
    const up = await uploadChatMediaFile({
      threadId: targetThreadId,
      userId: props.userId,
      file,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
    });
    setUploading(false);
    if (!up.ok || !up.path) {
      props.onToast?.(up.error ?? 'ファイルのアップロードに失敗しました');
      return;
    }
    recordRecentChatFile({
      name: file.name,
      size: up.size ?? file.size,
      mimeType: file.type || 'application/octet-stream',
      mediaType: detectedType,
      mediaUrl: up.path,
    });
    props.onSendMessage({
      from: 'me',
      text:
        detectedType === 'image'
          ? `[写真] ${file.name}`
          : detectedType === 'video'
            ? `[動画] ${file.name}`
            : detectedType === 'audio'
              ? `[音声] ${file.name}`
              : `[ファイル] ${file.name}`,
      mediaType: detectedType,
      mediaUrl: up.path,
      ...(detectedType === 'image' ? { mediaWidth: up.width, mediaHeight: up.height } : {}),
      fileName: file.name,
      fileSize: up.size,
      mimeType: file.type || 'application/octet-stream',
      viewMode: 'keep',
      maxViews: null,
    });
  };

  const startVoiceRecording = async () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) return;
    void triggerLightHaptic();
    setRecording(true);
    setRecordSec(0);
    audioChunksRef.current = [];
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordTimerRef.current = setInterval(() => {
      setRecordSec((s) => s + 1);
    }, 1000);

    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const rec = new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        rec.start();
        mediaRecorderRef.current = rec;
      }
    } catch {
      // Safe timer-only fallback if browser mic permission is unavailable
    }
  };

  const stopVoiceRecording = async (send: boolean) => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const dur = Math.max(1, recordSec);
    setRecording(false);
    setRecordSec(0);

    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
        rec.stream.getTracks().forEach((t) => t.stop());
      });
    }

    if (!send) return;
    const blob = audioChunksRef.current.length > 0 ? new Blob(audioChunksRef.current, { type: 'audio/webm' }) : null;
    let mediaUrl: string | undefined;
    if (blob) {
      const targetThreadId = await resolveUploadThreadId();
      const up = await uploadChatMediaFile({
        threadId: targetThreadId,
        userId: props.userId,
        file: blob,
        fileName: `voice_${Date.now()}.webm`,
        mimeType: 'audio/webm',
      });
      if (!up.ok || !up.path) {
        props.onToast?.(up.error ?? '音声アップロードに失敗しました');
        return;
      }
      mediaUrl = up.path;
    }
    props.onSendMessage({
      from: 'me',
      text: `ボイスメッセージ (${dur}秒)`,
      mediaType: 'voice',
      mediaUrl,
      voiceDurationSec: dur,
      viewMode: 'keep',
      maxViews: null,
    });
  };



  return {
    draftText, setDraftText, pendingPhoto, setPendingPhoto, pendingQualityMode, setPendingQualityMode,
    groupStagedPhotos, setGroupStagedPhotos, photoUploadError, setPhotoUploadError, tgStagedUploadError,
    setTgStagedUploadError, uploading, setUploading, recording, recordSec, audioElRef, tgAttachTab,
    setTgAttachTab, tgStagedPhotos, setTgStagedPhotos, localUploadingPhotos, tgCaption, setTgCaption,
    tgNativeCamInputRef, inlineToast, tgCameraVideoRef, bindVideo, tgCameraReady, deviceGalleryPhotos,
    loadingGallery, galleryPermissionRequired, requestGalleryAccess, tgAttachSheet, handleToggleTgDevicePhoto,
    handleCaptureTgCameraFrame, handlePickPhoto, handleSendPendingPhoto, handlePickTgPhotos,
    handleSendTgPhotos, handlePickFile, startVoiceRecording, stopVoiceRecording,
    closeImagePreview, confirmImagePreview, imagePreviewTask, openImagePreview,
  };
}
