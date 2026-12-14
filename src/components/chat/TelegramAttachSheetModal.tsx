'use client';

import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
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
    cameraError,
    deviceGalleryPhotos,
    loadingGallery,
    permissionRequired: galleryPermissionRequired,
    requestGalleryAccess,
  } = useGalleryPreview(openTab === 'gallery', userId);
  const recentImageRefs = useMemo(() => recentImages.slice(0, 9).map((img) => img.url), [recentImages]);
  const resolvedRecentUrls = useResolvedChatMediaUrls(recentImageRefs);

  if (!openTab) return null;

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
          data-attach-tab={openTab}
          data-attach-selected={stagedPhotos.length > 0}
          {...sheet.bodyHandlers}
          data-no-chapter-swipe="strict"
          className={`${getExpandableSheetFrameClass(
            sheet.isFullscreen,
            sheet.hasSheetInteracted,
            'kn-attach-size'
          )} shadow-2xl`}
        >
          <input ref={galleryInputRef} type="file" accept={CHAT_VISUAL_MEDIA_ACCEPT} multiple className="hidden" onChange={(e) => void handleStageGalleryFiles(e)} />
          <input ref={nativeCamInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleStageGalleryFiles(e)} />
          <input ref={fileInputRef} type="file" accept={CHAT_ATTACHMENT_ACCEPT} className="hidden" onChange={(e) => void handlePickFile(e)} />

          <div
            data-attach-header ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-2 border-b border-black/[0.06] bg-[#FFFFFF] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="w-7" />
              <h4 className="text-[14.5px] font-bold text-ink-primary tracking-tight">
                {openTab === 'gallery' ? 'ギャラリー' : openTab === 'file' ? 'ファイル' : '位置情報'}
              </h4>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => onChangeTab(null)}
                className="w-7 h-7 rounded-full bg-surface-subtle text-ink-secondary text-[12px] flex items-center justify-center shrink-0"
              >
                ✕
              </button>
            </div>
          </div>

          <div data-attach-body ref={sheet.scrollRef} className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[#FFFFFF]">
            {openTab === 'gallery' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className={`flex-1 overflow-y-auto no-scrollbar p-1 ${stagedPhotos.length > 0 ? 'pb-[126px]' : 'pb-[62px]'}`}>
                  <div data-gallery-grid className="grid grid-cols-3 gap-0.5 auto-rows-fr">
                    <button
                      type="button"
                      onClick={captureCameraFrame}
                      aria-label="カメラで撮影" className="row-span-2 relative rounded-[10px] overflow-hidden bg-[#191F28] min-h-[210px] smooth-tap"
                    >
                      <video
                        ref={bindVideo}
                        autoPlay
                        playsInline
                        muted
                        className={`absolute inset-0 w-full h-full object-cover transition-opacity ${
                          cameraReady ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                      <span className="absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full bg-[#191F28]/45 text-[#FFFFFF] flex items-center justify-center">
                        <AppIcon name="camera" className="w-4 h-4" />
                      </span>
                      {!cameraReady && (
                        <span className="absolute inset-x-2 bottom-3 z-10 text-[10px] font-semibold text-[#FFFFFF]/85 text-center leading-tight">
                          {cameraError ? 'カメラを開く' : 'カメラ起動中'}
                        </span>
                      )}
                    </button>
                    {!loadingGallery && deviceGalleryPhotos.length === 0 && (
                      galleryPermissionRequired ? (
                        <button type="button" aria-label="写真へのアクセスを許可" className="kn-gallery-pick col-span-2" onClick={() => void requestGalleryAccess()}>
                          <AppIcon name="image" className="h-6 w-6" />
                          写真へのアクセスを許可
                          <span>端末のギャラリーを表示</span>
                        </button>
                      ) : (
                        <button type="button" aria-label="端末のアルバムを開く" className="kn-gallery-pick col-span-2" onClick={() => galleryInputRef.current?.click()}>
                          <AppIcon name="image" className="h-6 w-6" />
                          写真を選ぶ
                          <span>端末のアルバムを開く</span>
                        </button>
                      )
                    )}

                    {stagedPhotos
                      .filter((item) => !item.id.startsWith('dev_'))
                      .map((item, idx) => (
                        <div key={item.id} className="relative aspect-square rounded-[4px] overflow-hidden bg-surface-subtle">
                          <Image src={item.previewUrl} alt={item.file.name} fill unoptimized sizes="150px" className="object-cover" />
                          <button
                            type="button"
                            aria-label="選択を解除"
                            onClick={() => setStagedPhotos((prev) => prev.filter((p) => p.id !== item.id))}
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[var(--kn-brand)] text-[#FFFFFF] font-num text-[11px] font-bold border-2 border-[#FFFFFF] flex items-center justify-center shadow"
                          >
                            {idx + 1}
                          </button>
                        </div>
                      ))}

                    {deviceGalleryPhotos.map((photo) => {
                      const stagedIdx = stagedPhotos.findIndex((p) => p.id === `dev_${photo.id}`);
                      return (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={async () => {
                            if (stagedIdx >= 0) {
                              setStagedPhotos((prev) => prev.filter((p) => p.id !== `dev_${photo.id}`));
                              return;
                            }
                            const file = await resolveDeviceGalleryFile(photo);
                            if (!file) {
                              onToast?.('画像の読み込みに失敗しました');
                              return;
                            }
                            void cacheDeviceGalleryFile(file, userId || 'local');
                            setStagedPhotos((prev) =>
                              [
                                ...prev,
                                {
                                  id: `dev_${photo.id}`,
                                  file,
                                  previewUrl: URL.createObjectURL(file),
                                },
                              ].slice(0, 8)
                            );
                          }}
                          className="relative aspect-square rounded-[4px] overflow-hidden bg-surface-subtle smooth-tap"
                        >
                          <Image
                            src={photo.previewUrl}
                            alt={photo.fileName}
                            fill
                            unoptimized
                            sizes="150px"
                            className={`object-cover transition-transform duration-150 ${
                              stagedIdx >= 0 ? 'scale-[0.94] rounded-[6px]' : ''
                            }`}
                          />
                          <span
                            className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full font-num text-[11px] font-bold flex items-center justify-center shadow ${
                              stagedIdx >= 0
                                ? 'bg-[var(--kn-brand)] text-[#FFFFFF] border-2 border-[#FFFFFF]'
                                : 'bg-[#191F28]/20 border-[1.75px] border-[#FFFFFF]'
                            }`}
                          >
                            {stagedIdx >= 0 ? stagedIdx + 1 : null}
                          </span>
                        </button>
                      );
                    })}

                    {deviceGalleryPhotos.length > 0 && (
                      <button
                        type="button"
                        aria-label="端末のアルバムを開く"
                        className="kn-gallery-pick aspect-square"
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        <AppIcon name="image" className="h-5 w-5" />
                        アルバム
                      </button>
                    )}

                    {recentImages.slice(0, 9).map((img) => {
                      const displayUrl = resolveChatMediaDisplayUrl(img.url, resolvedRecentUrls);
                      return (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => {
                            onSendAttachment({
                              text: `[写真] ${img.fileName || '写真'}`,
                              mediaType: 'image',
                              mediaUrl: img.url,
                              fileName: img.fileName || 'image.jpg',
                            });
                            onChangeTab(null);
                          }}
                          className="relative aspect-square rounded-[4px] overflow-hidden bg-surface-subtle"
                        >
                          {displayUrl ? (
                            <Image src={displayUrl} alt={img.fileName || '写真'} fill unoptimized sizes="150px" className="object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-[var(--kn-text-muted)]">読込中</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {stagedPhotos.length > 0 && (
                  <div className="absolute inset-x-3 max-w-[420px] mx-auto bottom-[56px] z-20 p-2 rounded-[18px] bg-[#FFFFFF] border border-line-subtle shadow-[0_6px_20px_rgba(25,31,40,0.14)] space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-[var(--kn-text-muted)] px-1">
                      <span>画質</span>
                      <div className="flex items-center gap-0.5 bg-surface-subtle p-0.5 rounded-[var(--kn-radius-sm)]">
                        {(['standard', 'hd'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setPendingQualityMode(mode)}
                            className={`px-2 py-0.5 kn-tag text-[10.5px] transition ${
                              pendingQualityMode === mode ? 'bg-[#191F28] text-[#FFFFFF]' : 'text-[var(--kn-text-muted)]'
                            }`}
                          >
                            {mode === 'standard' ? '標準' : '高画質'}
                          </button>
                        ))}
                      </div>
                    </div>
                    {stagedUploadError && (
                      <div role="alert" className="px-1 text-[11px] font-semibold text-[#BC1B2A] flex items-center justify-between gap-2">
                        <span className="truncate">{stagedUploadError}</span>
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => void handleSendStagedPhotos()}
                          className="shrink-0 px-2.5 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold text-[10.5px]"
                        >
                          再試行
                        </button>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={caption}
                        onChange={(e) => setCaption(e.target.value)}
                        placeholder="キャプションを追加..."
                        className="flex-1 kn-control bg-[var(--kn-surface-subtle)] px-3 py-1 text-[12px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => void handleSendStagedPhotos()}
                        aria-label="写真を送信"
                        className="w-7 h-7 rounded-full bg-[#191F28] text-[#FFFFFF] flex items-center justify-center shrink-0 disabled:opacity-45 smooth-tap"
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="12" y1="19" x2="12" y2="5" />
                          <polyline points="5 12 12 5 19 12" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {openTab === 'file' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-3 pb-[64px] gap-3">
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

            <div data-attach-dock className="absolute left-1/2 -translate-x-1/2 w-[min(calc(100%-32px),312px)] bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] z-[430] p-[3px] rounded-full bg-[#FFFFFF] border border-line-subtle shadow-[0_3px_14px_rgba(25,31,40,0.12)] grid grid-cols-3 gap-0.5">
              {(
                [
                  { id: 'gallery', label: 'ギャラリー', icon: 'image' },
                  { id: 'file', label: 'ファイル', icon: 'clipboard' },
                  { id: 'location', label: '位置', icon: 'pin' },
                ] as const
              ).map((tab) => {
                const active = openTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (active && tab.id === 'gallery') galleryInputRef.current?.click();
                      else onChangeTab(tab.id);
                    }}
                    className={`py-1.5 px-2 rounded-full flex items-center justify-center gap-1 transition smooth-tap ${
                      active ? 'bg-[#191F28] text-[#FFFFFF]' : 'text-ink-secondary hover:bg-surface-subtle'
                    }`}
                  >
                    <AppIcon name={tab.icon as AppIconName} className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[11px] font-bold">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
