'use client';

import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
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
  formatFileSizeLabel,
  inferChatMediaTypeFromFile,
  uploadChatMediaFile,
} from '@/lib/chatMediaService';
import { ChatLocationPicker } from '@/components/chat/ChatLocationPicker';
import { buildMeetupText } from '@/lib/meetupMessage';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getFileExtensionBadge,
  loadRecentChatFiles,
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
  text: string;
  mediaType: ChatMediaType;
  mediaUrl?: string;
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
  onSendAttachment: (payload: TelegramChatAttachmentPayload) => void;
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
  onStartVoiceRecording,
  onToast,
}: TelegramAttachSheetModalProps) {
  const [stagedPhotos, setStagedPhotos] = useState<Array<{ id: string; file: File; previewUrl: string }>>([]);
  const [pendingQualityMode, setPendingQualityMode] = useState<MediaQualityMode>('standard');
  const [caption, setCaption] = useState('');
  const [stagedUploadError, setStagedUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pickedPin, setPickedPin] = useState<[number, number]>(mapCenter);
  const [pickedPinLabel, setPickedPinLabel] = useState('');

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
    permissionRequired: galleryPermissionRequired,
    requestGalleryAccess,
  } = useGalleryPreview(openTab === 'gallery', userId);
  const recentImageRefs = useMemo(() => recentImages.slice(0, 9).map((img) => img.url), [recentImages]);
  const resolvedRecentUrls = useResolvedChatMediaUrls(recentImageRefs);

  if (!openTab) return null;

  const handleToggleDevicePhoto = async (photo: DeviceGalleryPhotoItem) => {
    const targetId = `dev_${photo.id}`;
    if (stagedPhotos.some((p) => p.id === targetId)) {
      setStagedPhotos((prev) => prev.filter((p) => p.id !== targetId));
      return;
    }
    const file = await resolveDeviceGalleryFile(photo);
    if (!file) {
      onToast?.('画像の読み込みに失敗しました');
      return;
    }
    void cacheDeviceGalleryFile(file, userId || 'local');
    setStagedPhotos((prev) =>
      [...prev, { id: targetId, file, previewUrl: URL.createObjectURL(file) }].slice(0, 8)
    );
  };

  const captureCameraFrame = () => {
    const video = cameraVideoRef.current;
    if (!video || !cameraReady || video.videoWidth === 0 || video.videoHeight === 0) {
      nativeCamInputRef.current?.click();
      return;
    }
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(file);
        setStagedPhotos((prev) => [...prev, { id: `cam_${Date.now()}`, file, previewUrl }].slice(0, 8));
      },
      'image/jpeg',
      0.88
    );
  };

  const handleStageGalleryFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 6);
    e.target.value = '';
    if (files.length === 0) return;
    setStagedUploadError(null);
    const nextPhotos: Array<{ id: string; file: File; previewUrl: string }> = [];
    for (const rawFile of files) {
      if (rawFile.size > 25 * 1024 * 1024) {
        onToast?.('メディアは25MB以下を選択してください');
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
          onToast?.(up.error ?? '動画アップロードに失敗しました');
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
      void cacheDeviceGalleryFile(rawFile, userId || 'local');
      nextPhotos.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file: rawFile,
        previewUrl: URL.createObjectURL(rawFile),
      });
    }
    if (nextPhotos.length > 0) {
      setStagedPhotos((prev) => [...prev, ...nextPhotos].slice(0, 8));
    }
  };

  const handleSendStagedPhotos = async () => {
    if (stagedPhotos.length === 0 || uploading) return;
    setUploading(true);
    setStagedUploadError(null);
    const captionTrim = caption.trim();
    const batch = [...stagedPhotos];
    const qMode = pendingQualityMode;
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
      for (const { item, i, up } of results) {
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
        onSendAttachment({
          text: i === 0 && captionTrim ? captionTrim : `[写真] ${item.file.name || '写真'}`,
          mediaType: 'image',
          mediaUrl: up.path,
          fileName: item.file.name,
          fileSize: up.size,
          mimeType: up.mimeType || item.file.type || 'image/webp',
        });
      }
      if (firstErr) {
        setStagedPhotos((current) => current.filter((photo) => failedIds.has(photo.id)));
        setStagedUploadError(firstErr);
        onToast?.(firstErr);
        return;
      }
      setStagedPhotos([]);
      setCaption('');
      setStagedUploadError(null);
      onChangeTab(null);
    } catch {
      const errMsg = '写真を送れませんでした。もう一度試してください';
      setStagedUploadError(errMsg);
      onToast?.(errMsg);
    } finally {
      setUploading(false);
    }
  };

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
      onToast?.(up.error ?? 'ファイルのアップロードに失敗しました');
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
      fileName: file.name,
      fileSize: up.size,
      mimeType: file.type || 'application/octet-stream',
    });
    onChangeTab(null);
  };

  const globalRecent = loadRecentChatFiles();
  const mergedRecent = [...globalRecent];
  for (const rf of recentFiles) {
    if (!mergedRecent.some((g) => g.name === rf.name && g.size === rf.size)) {
      mergedRecent.push({ ...rf, addedAtIso: new Date().toISOString() });
    }
  }

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[70]')}>
        <div onClick={() => onChangeTab(null)} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          data-no-chapter-swipe="strict"
          className={`${getExpandableSheetFrameClass(
            sheet.isFullscreen,
            sheet.hasSheetInteracted,
            'kn-attach-size rounded-t-[20px] bg-[var(--kn-surface)]'
          )} shadow-2xl`}
        >
          <input ref={galleryInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={(e) => void handleStageGalleryFiles(e)} />
          <input ref={nativeCamInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleStageGalleryFiles(e)} />
          <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={(e) => void handlePickFile(e)} />

          <TelegramAttachSheetHeader
            activeTab={openTab}
            selectedCount={stagedPhotos.length}
            isFullscreen={sheet.isFullscreen}
            grabberProps={sheet.grabberProps}
            headerDragZoneRef={sheet.headerDragZoneRef}
            headerHandlers={sheet.headerHandlers}
            onChangeTab={onChangeTab}
            onOpenAlbum={() => galleryInputRef.current?.click()}
            onClose={() => onChangeTab(null)}
          />

          <div ref={sheet.scrollRef} className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)]">
            {openTab === 'gallery' && (
              <TelegramGalleryPanel
                stagedPhotos={stagedPhotos}
                deviceGalleryPhotos={deviceGalleryPhotos}
                loadingGallery={loadingGallery}
                permissionRequired={galleryPermissionRequired}
                cameraReady={cameraReady}
                bindVideo={bindVideo}
                onCaptureCamera={captureCameraFrame}
                onRequestGalleryAccess={() => void requestGalleryAccess()}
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
                caption={caption}
                onChangeCaption={setCaption}
                uploading={uploading}
                uploadError={stagedUploadError}
                onSend={() => void handleSendStagedPhotos()}
              />
            )}

            {openTab === 'file' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-3 pb-[max(1rem,var(--sab))] gap-3">
                <div className="rounded-[20px] bg-[#F9FAFB] border border-line-subtle divide-y divide-[#F2F4F6] overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#191F28] text-[#FFFFFF] flex items-center justify-center shrink-0">
                      <AppIcon name="folder" className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-bold text-ink-primary">端末のファイル</div>
                      <div className="text-[11px] text-[var(--kn-text-muted)]">PDF · Office資料 · ZIP（最大25MB）</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPendingQualityMode('hd');
                      galleryInputRef.current?.click();
                    }}
                    className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#FE9800] text-[#FFFFFF] flex items-center justify-center shrink-0">
                      <AppIcon name="image" className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-bold text-ink-primary">ギャラリー（無圧縮・高画質）</div>
                      <div className="text-[11px] text-[var(--kn-text-muted)]">写真・動画を高画質で送信</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                  </button>

                  {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangeTab(null);
                        onStartVoiceRecording();
                      }}
                      className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                    >
                      <div className="w-9 h-9 rounded-full bg-brand text-[#FFFFFF] flex items-center justify-center shrink-0">
                        <AppIcon name="mic" className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] font-bold text-ink-primary">ボイスメッセージを録音</div>
                        <div className="text-[11px] text-[var(--kn-text-muted)]">その場で録音してトークへ送信</div>
                      </div>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                    </button>
                  )}
                </div>

                <div className="flex-1 flex flex-col rounded-[20px] bg-[#F9FAFB] border border-line-subtle p-3.5 space-y-2">
                  <div className="text-[11.5px] font-bold text-brand px-0.5">最近のファイル</div>
                  {mergedRecent.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                      <div className="w-10 h-10 rounded-2xl bg-[#FFFFFF] border border-line-subtle flex items-center justify-center text-[#8B95A1] mb-2">
                        <AppIcon name="folder" className="w-5 h-5" />
                      </div>
                      <div className="text-[12px] font-semibold text-ink-secondary">最近のファイルはありません</div>
                      <div className="text-[10.5px] text-[#8B95A1] mt-0.5">送信した資料や画像がここに表示されます</div>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F2F4F6]">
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
                            className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[#FFFFFF] rounded-xl transition smooth-tap"
                          >
                            <div
                              className="w-10 h-10 rounded-xl flex items-center justify-center text-[10.5px] font-extrabold shrink-0"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              {badge.label}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[12.5px] font-bold text-ink-primary truncate">{rf.name}</div>
                              <div className="font-num text-[10.5px] text-[var(--kn-text-muted)]">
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
              <ChatLocationPicker center={mapCenter} pin={pickedPin} label={pickedPinLabel}
              setPin={setPickedPin} setLabel={setPickedPinLabel}
              send={() => {
                const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                onSendAttachment({ text, mediaType: 'text' });
                setPickedPinLabel('');
                onChangeTab(null);
              }}
            />
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
