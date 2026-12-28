'use client';

import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
  TelegramAttachBottomDock,
  TelegramAttachSheetHeader,
  TelegramGalleryPanel,
} from '@/components/chat/TelegramGalleryPanel';
import {
  resolveChatMediaDisplayUrl,
  useResolvedChatMediaUrls,
} from '@/hooks/useResolvedChatMediaUrls';
import {
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_VISUAL_MEDIA_ACCEPT,
  finalizeChatPhotoUploadProgress,
  formatFileSizeLabel,
  inferChatMediaTypeFromFile,
  scaleChatUploadProgress,
  uploadChatMediaFile,
} from '@/lib/chatMediaService';
import {
  prepareStagedChatPhoto,
  triggerGalleryCameraCapture,
} from '@/lib/media/chatCameraHelper';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { MAX_CHAT_MULTI_PHOTOS } from '@/lib/chatMessageEnvelope';
import { ChatLocationPicker } from '@/components/chat/ChatLocationPicker';
import { resolveConfiguredMapProvider, type MapProvider } from '@/components/map/CampusMapAdapter';
import { buildMeetupText } from '@/lib/meetupMessage';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getFileExtensionBadge,
  recordRecentChatFile,
} from '@/lib/recentChatFiles';
import {
  cacheDeviceGalleryFile,
  resolveDeviceGalleryFile,
  type DeviceGalleryPhotoItem,
} from '@/lib/deviceGallery';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { ChatMediaType } from '@/types/komanavi';

export interface TelegramChatAttachmentPayload {
  clientMessageId?: string;
  text: string;
  mediaType: ChatMediaType;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaWidth?: number;
  mediaHeight?: number;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  voiceDurationSec?: number;
}

interface TelegramAttachSheetModalProps {
  openTab: 'gallery' | 'file' | 'location' | null;
  threadId: string;
  userId?: string | null;
  mapCenter?: [number, number];
  recentImages?: Array<{ id: string; url: string; fileName?: string }>;
  recentFiles?: Array<{ id: string; name: string; size: number; mimeType: string; mediaType: ChatMediaType; mediaUrl?: string }>;
  onChangeTab: (tab: 'gallery' | 'file' | 'location' | null) => void;
  onSendAttachment: (payload: TelegramChatAttachmentPayload) => void | Promise<boolean>;
  onBeginPhotoUploads?: (items: Array<{ id: string; previewUrl: string; previewUrls?: string[]; width?: number; height?: number; caption?: string }>) => void;
  onPhotoUploadProgress?: (id: string, progress: number) => void;
  onPhotoSending?: (ids: string[], clientMessageId: string) => void;
  onEndPhotoUpload?: (id: string) => void;
  onStartVoiceRecording: () => void;
  onToast?: (msg: string) => void;
}

export function TelegramAttachSheetModal({
  openTab,
  threadId,
  userId,
  mapCenter = [35.0324, 135.7243],
  recentImages = [],
  recentFiles = [],
  onChangeTab,
  onSendAttachment,
  onBeginPhotoUploads,
  onPhotoUploadProgress,
  onPhotoSending,
  onEndPhotoUpload,
  onStartVoiceRecording,
  onToast,
}: TelegramAttachSheetModalProps) {
  const [stagedPhotos, setStagedPhotos] = useState<Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }>>([]);
  const stagedPhotosRef = useRef(stagedPhotos);
  stagedPhotosRef.current = stagedPhotos;
  const [pendingQualityMode, setPendingQualityMode] = useState<MediaQualityMode>('standard');
  const [groupStagedPhotos, setGroupStagedPhotos] = useState(true);
  const [caption, setCaption] = useState('');
  const [stagedUploadError, setStagedUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pickedPin, setPickedPin] = useState<[number, number]>(mapCenter);
  const [pickedPinLabel, setPickedPinLabel] = useState('');
  const [locationMapEngine, setLocationMapEngine] = useState<MapProvider>(() => resolveConfiguredMapProvider());
  const isNativeLocationAttach = openTab === 'location' && locationMapEngine === 'google-native';

  const activeBlobUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const nextUrls = new Set(stagedPhotos.map((p) => p.previewUrl));
    activeBlobUrlsRef.current.forEach((prevUrl) => {
      if (!nextUrls.has(prevUrl) && prevUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // ignore
        }
      }
    });
    activeBlobUrlsRef.current = nextUrls;
  }, [stagedPhotos]);

  useEffect(() => {
    return () => {
      activeBlobUrlsRef.current.forEach((url) => {
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
      });
      activeBlobUrlsRef.current.clear();
    };
  }, []);

  const sheet = useExpandableSheet({ onClose: () => onChangeTab(null) });
  useOverlayLock(Boolean(openTab), () => onChangeTab(null));

  const {
    videoRef: cameraVideoRef,
    bindVideo,
    cameraReady,
    deviceGalleryPhotos,
    loadingGallery,
    loadingMoreGallery,
    hasMoreGallery,
    totalGalleryCount,
    partialGalleryAccess,
    loadMoreGalleryPhotos,
    permissionRequired: galleryPermissionRequired,
    requestGalleryAccess,
    pauseCameraPreview,
    resumeCameraPreview,
  } = useGalleryPreview(openTab === 'gallery', userId);
  const recentImageRefs = useMemo(() => recentImages.slice(0, 9).map((img) => img.url), [recentImages]);
  const resolvedRecentUrls = useResolvedChatMediaUrls(recentImageRefs);
  const mergedRecent = useMemo(() => {
    const list: Array<(typeof recentFiles)[number]> = [];
    for (const rf of [...recentFiles].reverse()) {
      if (!list.some((g) => g.name === rf.name && g.size === rf.size)) {
        list.push(rf);
      }
    }
    return list;
  }, [recentFiles]);

  if (!openTab) return null;

  const handleToggleDevicePhoto = async (photo: DeviceGalleryPhotoItem) => {
    const targetId = `dev_${photo.id}`;
    if (stagedPhotos.some((p) => p.id === targetId)) {
      setStagedPhotos((prev) => prev.filter((p) => p.id !== targetId));
      return;
    }
    const file = await resolveDeviceGalleryFile(photo);
    if (!file) {
      onToast?.('画像を読み込めませんでした');
      return;
    }
    try {
      const staged = await prepareStagedChatPhoto(file, 'dev');
      void cacheDeviceGalleryFile(staged.file, userId || 'local');
      setStagedPhotos((prev) =>
        [...prev, { ...staged, id: targetId }].slice(0, MAX_CHAT_MULTI_PHOTOS)
      );
    } catch {
      onToast?.('この写真は読み込めませんでした。別の写真を選んでください');
    }
  };

  const captureCameraFrame = () => {
    triggerGalleryCameraCapture({
      video: cameraVideoRef.current,
      cameraReady,
      nativeInput: nativeCamInputRef.current,
      pauseCameraPreview,
      resumeCameraPreview,
      onCaptured: (item) => {
        void cacheDeviceGalleryFile(item.file, userId || 'local');
        if (stagedPhotosRef.current.length === 0) {
          void sendPhotoBatch([item]);
          return;
        }
        setStagedPhotos((prev) => [...prev, item].slice(0, MAX_CHAT_MULTI_PHOTOS));
      },
      onDeniedOrError: (message) => {
        onToast?.(message);
      },
    });
  };

  const handleStageGalleryFiles = async (e: React.ChangeEvent<HTMLInputElement>, fromCamera = false) => {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_CHAT_MULTI_PHOTOS);
    e.target.value = '';
    if (files.length === 0) return;
    setStagedUploadError(null);
    const nextPhotos: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }> = [];
    for (const rawFile of files) {
      if (rawFile.size > 25 * 1024 * 1024) {
        onToast?.('25MB以下のファイルを選んでください');
        continue;
      }
      if (inferChatMediaTypeFromFile(rawFile) === 'video') {
        setUploading(true);
        const up = await uploadChatMediaFile({
          threadId,
          userId,
          file: rawFile,
          fileName: rawFile.name,
          mimeType: rawFile.type || 'video/mp4',
        });
        setUploading(false);
        if (!up.ok || !up.path) {
          onToast?.(up.error ?? '動画を送れませんでした');
          continue;
        }
        onSendAttachment({
          text: `[動画] ${rawFile.name}`,
          mediaType: 'video',
          mediaUrl: up.path,
          fileName: rawFile.name,
          fileSize: up.size,
          mimeType: rawFile.type || 'video/mp4',
        });
        onChangeTab(null);
        return;
      }
      try {
        const staged = await prepareStagedChatPhoto(rawFile, fromCamera ? 'cam' : 'pick');
        void cacheDeviceGalleryFile(staged.file, userId || 'local');
        nextPhotos.push(staged);
      } catch {
        onToast?.('この写真は読み込めませんでした。別の写真を選んでください');
      }
    }
    if (nextPhotos.length > 0) {
      if (fromCamera && stagedPhotosRef.current.length === 0) {
        await sendPhotoBatch(nextPhotos);
        return;
      }
      setStagedPhotos((prev) => [...prev, ...nextPhotos].slice(0, MAX_CHAT_MULTI_PHOTOS));
    }
  };

  const sendPhotoBatch = async (
    rawBatch: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }>
  ) => {
    if (rawBatch.length === 0 || uploading) return;
    const captionTrim = caption.trim();
    const batch = rawBatch.slice(0, MAX_CHAT_MULTI_PHOTOS);
    const qMode = pendingQualityMode;
    const bundlePhotos = groupStagedPhotos && batch.length >= 2;
    if (onBeginPhotoUploads) {
      const bundleUploadId = `opt_album_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (bundlePhotos) {
        const previewUrls = batch.map((item) => URL.createObjectURL(item.file));
        onBeginPhotoUploads([
          {
            id: bundleUploadId,
            previewUrl: previewUrls[0],
            previewUrls,
            ...(captionTrim ? { caption: captionTrim } : {}),
          },
        ]);
      } else {
        const optimisticItems = batch.map((item, i) => ({
          id: item.id,
          previewUrl: URL.createObjectURL(item.file),
          width: item.width,
          height: item.height,
          ...(i === 0 && captionTrim ? { caption: captionTrim } : {}),
        }));
        onBeginPhotoUploads(optimisticItems);
      }
      setStagedPhotos([]);
      setCaption('');
      setStagedUploadError(null);
      onChangeTab(null);
      const itemPcts = new Array<number>(batch.length).fill(0);
      const failedItems: Array<{ id: string; file: File; previewUrl: string; width?: number; height?: number }> = [];
      let firstErr: string | null = null;
      try {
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
            let succeeded = false;
            try {
              const up = await uploadChatMediaFile({
                threadId,
                userId,
                file: item.file,
                fileName: item.file.name,
                mimeType: item.file.type || 'image/jpeg',
                qualityMode: qMode,
                onProgress: (pct) => {
                  if (bundlePhotos) {
                    itemPcts[i] = Math.max(itemPcts[i], pct);
                    const avg = itemPcts.reduce((sum, v) => sum + v, 0) / batch.length;
                    onPhotoUploadProgress?.(bundleUploadId, scaleChatUploadProgress(avg));
                  } else {
                    onPhotoUploadProgress?.(item.id, scaleChatUploadProgress(pct));
                  }
                },
              });
              if (!up.ok || !up.path) {
                const errMsg = up.error ?? '送信できませんでした。もう一度試してください';
                if (!firstErr) firstErr = errMsg;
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
              const slot = {
                uploadId: bundlePhotos ? bundleUploadId : item.id,
                path: up.path,
                fileName: item.file.name || '写真',
                size: up.size ?? item.file.size,
                width: up.width ?? item.width,
                height: up.height ?? item.height,
                mimeType: up.mimeType || item.file.type || 'image/webp',
              };
              uploadedSlots[i] = slot;
              succeeded = true;
              if (!bundlePhotos) {
                const clientMessageId = generateClientMessageUuid();
                await finalizeChatPhotoUploadProgress({
                  sendPromise: onSendAttachment({
                    clientMessageId,
                    text: i === 0 && captionTrim ? captionTrim : `[写真] ${slot.fileName}`,
                    mediaType: 'image',
                    mediaUrl: slot.path,
                    mediaWidth: slot.width,
                    mediaHeight: slot.height,
                    fileName: slot.fileName,
                    fileSize: slot.size,
                    mimeType: slot.mimeType,
                  }),
                  onDispatching: () => onPhotoSending?.([item.id], clientMessageId),
                  onCompleted: () => onPhotoUploadProgress?.(item.id, 100),
                  onCleanup: () => onEndPhotoUpload?.(item.id),
                });
              }
            } finally {
              if (!succeeded && !bundlePhotos) {
                onEndPhotoUpload?.(item.id);
              }
            }
          })
        );

        if (failedItems.length > 0) {
          const errMsg = firstErr ?? '送信できませんでした。もう一度試してください';
          setStagedPhotos(failedItems.map((it) => ({ ...it, previewUrl: URL.createObjectURL(it.file) })));
          if (captionTrim) setCaption(captionTrim);
          setStagedUploadError(errMsg);
          onChangeTab('gallery');
          onToast?.(errMsg);
        }

        if (bundlePhotos) {
          const uploaded = uploadedSlots.filter((u): u is NonNullable<typeof u> => Boolean(u));
          if (uploaded.length >= 2) {
            const clientMessageId = generateClientMessageUuid();
            await finalizeChatPhotoUploadProgress({
              sendPromise: onSendAttachment({
                clientMessageId,
                text: captionTrim || `[写真 ${uploaded.length}枚]`,
                mediaType: 'image',
                mediaUrl: uploaded[0].path,
                mediaUrls: uploaded.map((u) => u.path),
                mediaWidth: uploaded[0].width,
                mediaHeight: uploaded[0].height,
                fileName: uploaded[0].fileName,
                fileSize: uploaded.reduce((sum, u) => sum + u.size, 0),
                mimeType: uploaded[0].mimeType,
              }),
              onDispatching: () => onPhotoSending?.([bundleUploadId], clientMessageId),
              onCompleted: () => onPhotoUploadProgress?.(bundleUploadId, 100),
              onCleanup: () => onEndPhotoUpload?.(bundleUploadId),
            });
          } else if (uploaded.length === 1) {
            const single = uploaded[0];
            const clientMessageId = generateClientMessageUuid();
            await finalizeChatPhotoUploadProgress({
              sendPromise: onSendAttachment({
                clientMessageId,
                text: captionTrim || `[写真] ${single.fileName}`,
                mediaType: 'image',
                mediaUrl: single.path,
                mediaWidth: single.width,
                mediaHeight: single.height,
                fileName: single.fileName,
                fileSize: single.size,
                mimeType: single.mimeType,
              }),
              onDispatching: () => onPhotoSending?.([bundleUploadId], clientMessageId),
              onCompleted: () => onPhotoUploadProgress?.(bundleUploadId, 100),
              onCleanup: () => onEndPhotoUpload?.(bundleUploadId),
            });
          } else {
            onEndPhotoUpload?.(bundleUploadId);
          }
        }
      } catch {
        if (bundlePhotos) {
          onEndPhotoUpload?.(bundleUploadId);
        } else {
          batch.forEach((item) => onEndPhotoUpload?.(item.id));
        }
        const errMsg = '写真を送れませんでした。もう一度試してください';
        setStagedPhotos(batch.map((it) => ({ ...it, previewUrl: URL.createObjectURL(it.file) })));
        if (captionTrim) setCaption(captionTrim);
        setStagedUploadError(errMsg);
        onChangeTab('gallery');
        onToast?.(errMsg);
      }
      return;
    }

    setUploading(true);
    setStagedUploadError(null);
    try {
      const results = await Promise.all(
        batch.map(async (item, i) => {
          const up = await uploadChatMediaFile({
            threadId,
            userId,
            file: item.file,
            fileName: item.file.name,
            mimeType: item.file.type || 'image/jpeg',
            qualityMode: qMode,
          });
          return { item, i, up };
        })
      );
      let firstErr: string | null = null;
      const failedIds = new Set<string>();
      const okSlots: Array<{
        path: string;
        fileName: string;
        size: number;
        width?: number;
        height?: number;
        mimeType: string;
      }> = [];
      for (const { item, up } of results) {
        if (!up.ok || !up.path) {
          failedIds.add(item.id);
          if (!firstErr) firstErr = up.error ?? '送信できませんでした。もう一度試してください';
          continue;
        }
        recordRecentChatFile({
          name: item.file.name || '写真.jpg',
          size: up.size ?? item.file.size,
          mimeType: up.mimeType || item.file.type || 'image/webp',
          mediaType: 'image',
          mediaUrl: up.path,
        });
        okSlots.push({
          path: up.path,
          fileName: item.file.name || '写真',
          size: up.size ?? item.file.size,
          width: up.width ?? item.width,
          height: up.height ?? item.height,
          mimeType: up.mimeType || item.file.type || 'image/webp',
        });
      }
      if (bundlePhotos && okSlots.length >= 2) {
        onSendAttachment({
          text: captionTrim || `[写真 ${okSlots.length}枚]`,
          mediaType: 'image',
          mediaUrl: okSlots[0].path,
          mediaUrls: okSlots.map((u) => u.path),
          mediaWidth: okSlots[0].width,
          mediaHeight: okSlots[0].height,
          fileName: okSlots[0].fileName,
          fileSize: okSlots.reduce((sum, u) => sum + u.size, 0),
          mimeType: okSlots[0].mimeType,
        });
      } else {
        okSlots.forEach((u, i) => {
          onSendAttachment({
            text: i === 0 && captionTrim ? captionTrim : `[写真] ${u.fileName}`,
            mediaType: 'image',
            mediaUrl: u.path,
            mediaWidth: u.width,
            mediaHeight: u.height,
            fileName: u.fileName,
            fileSize: u.size,
            mimeType: u.mimeType,
          });
        });
      }
      if (firstErr) {
        setStagedPhotos(batch.filter((photo) => failedIds.has(photo.id)));
        if (captionTrim) setCaption(captionTrim);
        setStagedUploadError(firstErr);
        onChangeTab('gallery');
        onToast?.(firstErr);
        return;
      }
      setStagedPhotos([]);
      setCaption('');
      setStagedUploadError(null);
      onChangeTab(null);
    } catch {
      const errMsg = '写真を送れませんでした。もう一度試してください';
      setStagedPhotos(batch);
      if (captionTrim) setCaption(captionTrim);
      setStagedUploadError(errMsg);
      onChangeTab('gallery');
      onToast?.(errMsg);
    } finally {
      setUploading(false);
    }
  };

  const handleSendStagedPhotos = () => sendPhotoBatch(stagedPhotos);

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const detectedType = inferChatMediaTypeFromFile(file);
    setUploading(true);
    const up = await uploadChatMediaFile({
      threadId,
      userId,
      file,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
    });
    setUploading(false);
    if (!up.ok || !up.path) {
      onToast?.(up.error ?? 'ファイルを送れませんでした');
      return;
    }
    recordRecentChatFile({
      name: file.name,
      size: up.size ?? file.size,
      mimeType: file.type || 'application/octet-stream',
      mediaType: detectedType,
      mediaUrl: up.path,
    });
    onSendAttachment({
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
    });
    onChangeTab(null);
  };

  return (
    <ModalPortal>
      <div
        ref={sheet.overlayRef}
        className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[70]')}
      >
        <div
          onClick={sheet.animateClose}
          data-native-map-scrim={isNativeLocationAttach ? 'true' : undefined}
          className="absolute inset-0 bg-[#191F28]/40 anim-fade"
        />
        <div
          ref={sheet.sheetRef}
          {...(isNativeLocationAttach ? {} : sheet.bodyHandlers)}
          data-native-map-scope={isNativeLocationAttach ? 'true' : undefined}
          data-no-chapter-swipe="strict"
          className={`${getExpandableSheetFrameClass(
            sheet.isFullscreen,
            sheet.hasSheetInteracted,
            'kn-attach-size rounded-t-[24px]'
          )}${isNativeLocationAttach ? ' !bg-transparent' : ''} shadow-2xl`}
        >
          <input ref={galleryInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={(e) => void handleStageGalleryFiles(e)} />
          <input ref={nativeCamInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleStageGalleryFiles(e, true)} />
          <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={(e) => void handlePickFile(e)} />

          <TelegramAttachSheetHeader
            activeTab={openTab}
            selectedCount={stagedPhotos.length}
            isFullscreen={sheet.isFullscreen}
            grabberProps={sheet.grabberProps}
            headerDragZoneRef={sheet.headerDragZoneRef}
            headerHandlers={sheet.headerHandlers}
            onOpenAlbum={() => galleryInputRef.current?.click()}
            onClose={sheet.animateClose}
          />

          <div
            ref={sheet.scrollRef}
            className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${
              isNativeLocationAttach
                ? 'bg-transparent'
                : openTab === 'file'
                  ? 'bg-[var(--kn-bg)]'
                  : 'bg-[var(--kn-surface)]'
            }`}
          >
            {openTab === 'gallery' && (
              <TelegramGalleryPanel
                stagedPhotos={stagedPhotos}
                deviceGalleryPhotos={deviceGalleryPhotos}
                loadingGallery={loadingGallery}
                loadingMoreGallery={loadingMoreGallery}
                hasMoreGallery={hasMoreGallery}
                totalGalleryCount={totalGalleryCount}
                partialGalleryAccess={partialGalleryAccess}
                onLoadMoreGallery={() => void loadMoreGalleryPhotos()}
                permissionRequired={galleryPermissionRequired}
                cameraReady={cameraReady}
                bindVideo={bindVideo}
                onCaptureCamera={captureCameraFrame}
                onRequestGalleryAccess={() => void requestGalleryAccess()}
                onOpenAlbum={() => galleryInputRef.current?.click()}
                onRemoveStagedPhoto={(id) =>
                  setStagedPhotos((prev) => prev.filter((p) => p.id !== id))
                }
                onToggleDevicePhoto={(photo) => void handleToggleDevicePhoto(photo)}
                recentImages={recentImages.slice(0, 9).map((img) => ({
                  id: img.id,
                  previewUrl: resolveChatMediaDisplayUrl(img.url, resolvedRecentUrls) ?? null,
                  label: img.fileName || '写真',
                  onSelect: () => {
                    onSendAttachment({
                      text: `[写真] ${img.fileName || '写真'}`,
                      mediaType: 'image',
                      mediaUrl: img.url,
                      fileName: img.fileName || 'image.jpg',
                    });
                    onChangeTab(null);
                  },
                }))}
                qualityMode={pendingQualityMode}
                onChangeQualityMode={setPendingQualityMode}
                groupPhotos={groupStagedPhotos}
                onChangeGroupPhotos={setGroupStagedPhotos}
                caption={caption}
                onChangeCaption={setCaption}
                uploading={uploading}
                uploadError={stagedUploadError}
                onSend={() => void handleSendStagedPhotos()}
              />
            )}

            {openTab === 'file' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-3 pb-[calc(76px+var(--sab))] gap-3">
                <div className="rounded-[18px] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-10 h-10 rounded-[12px] bg-[#E5F7F0] text-[#0F9D58] flex items-center justify-center shrink-0">
                      <AppIcon name="folder" className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">端末のファイル</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">PDF · Office資料 · ZIP（最大25MB）</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPendingQualityMode('hd');
                      galleryInputRef.current?.click();
                    }}
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-10 h-10 rounded-[12px] bg-[#FFF2E2] text-[#D97706] flex items-center justify-center shrink-0">
                      <AppIcon name="image" className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">写真・動画（高画質）</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">写真・動画を高画質で送信</div>
                    </div>
                  </button>

                  {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangeTab(null);
                        onStartVoiceRecording();
                      }}
                      className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                    >
                      <div className="w-10 h-10 rounded-[12px] bg-[#E8F3FF] text-[#3182F6] flex items-center justify-center shrink-0">
                        <AppIcon name="mic" className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">ボイスメッセージを録音</div>
                        <div className="text-[12px] text-[var(--kn-text-muted)] truncate">その場で録音してトークへ送信</div>
                      </div>
                    </button>
                  )}
                </div>

                <div className="flex-1 flex flex-col rounded-[18px] bg-[var(--kn-surface)] p-3.5 space-y-2">
                  <div className="text-[13px] font-bold text-[#3182F6] px-1">最近のファイル</div>
                  {mergedRecent.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                      <div className="w-10 h-10 rounded-2xl bg-[var(--kn-bg)] flex items-center justify-center text-[var(--kn-text-muted)] mb-2">
                        <AppIcon name="folder" className="w-5 h-5" />
                      </div>
                      <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">最近のファイルはありません</div>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--kn-border-subtle)]">
                      {mergedRecent.slice(0, 12).map((rf) => {
                        const badge = getFileExtensionBadge(rf.name);
                        return (
                          <button
                            key={rf.id}
                            type="button"
                            onClick={() => {
                              if (!rf.mediaUrl) {
                                fileInputRef.current?.click();
                                return;
                              }
                              onSendAttachment({
                                text: `[ファイル] ${rf.name}`,
                                mediaType: rf.mediaType,
                                mediaUrl: rf.mediaUrl,
                                fileName: rf.name,
                                fileSize: rf.size,
                                mimeType: rf.mimeType,
                              });
                              onChangeTab(null);
                            }}
                            className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[var(--kn-surface-subtle)] rounded-xl transition smooth-tap"
                          >
                            <div
                              className="w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-extrabold shrink-0"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              {badge.label}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{rf.name}</div>
                              <div className="font-num text-[11px] text-[var(--kn-text-muted)]">
                                {rf.size > 0 ? formatFileSizeLabel(rf.size) : '履歴ファイル'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {openTab === 'location' && (
              <ChatLocationPicker
                center={mapCenter}
                pin={pickedPin}
                label={pickedPinLabel}
                setPin={setPickedPin}
                setLabel={setPickedPinLabel}
                isFullscreen={sheet.isFullscreen}
                hasBottomDock
                onEngineChange={setLocationMapEngine}
                send={() => {
                  const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                  onSendAttachment({ text, mediaType: 'text' });
                  setPickedPinLabel('');
                  onChangeTab(null);
                }}
              />
            )}

            {!(openTab === 'gallery' && stagedPhotos.length > 0) && (
              <TelegramAttachBottomDock
                activeTab={openTab}
                onSelectTab={onChangeTab}
                onOpenAlbum={() => galleryInputRef.current?.click()}
              />
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
