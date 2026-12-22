'use client';

import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import {
  TelegramAttachBottomDock,
  TelegramAttachSheetHeader,
  TelegramGalleryPanel,
  type TelegramAttachDockTab,
} from '@/components/chat/TelegramGalleryPanel';
import {
  resolveChatMediaDisplayUrl,
  useResolvedChatMediaUrls,
} from '@/hooks/useResolvedChatMediaUrls';
import type { ByokMediaAttachment } from '@/lib/aiClient';
import {
  formatFileSizeLabel,
  inferChatMediaTypeFromFile,
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_VISUAL_MEDIA_ACCEPT,
} from '@/lib/chatMediaService';
import {
  prepareStagedChatPhoto,
  triggerGalleryCameraCapture,
  type StagedChatPhotoItem,
} from '@/lib/media/chatCameraHelper';
import {
  getFileExtensionBadge,
  loadRecentChatFiles,
  recordRecentChatFile,
  type RecentChatFileRecord,
} from '@/lib/recentChatFiles';
import {
  cacheDeviceGalleryFile,
  resolveDeviceGalleryFile,
  type DeviceGalleryPhotoItem,
} from '@/lib/deviceGallery';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

export interface TutorAttachmentItem extends ByokMediaAttachment {
  id: string;
  sizeLabel?: string;
}

export type AttachmentSheetTab = 'gallery' | 'file' | 'article';

interface TutorAttachmentSheetProps {
  userId?: string | null;
  open: boolean;
  maxCount: number;
  currentCount: number;
  courseContext?: {
    courseTitle: string;
    professor: string;
    evalBreakdown: string;
    examInfo: string;
  };
  onAddAttachments: (items: TutorAttachmentItem[]) => void;
  onClose: () => void;
}

const MAX_TUTOR_MEDIA_BYTES = 12 * 1024 * 1024;

const TUTOR_DOCK_TABS: ReadonlyArray<TelegramAttachDockTab<AttachmentSheetTab>> = [
  { id: 'gallery', label: 'ギャラリー', icon: 'image' },
  { id: 'file', label: 'ファイル', icon: 'folder' },
  { id: 'article', label: 'メモ・URL', icon: 'note' },
];

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('ファイルの読み込みに失敗しました'));
      }
    };
    reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
    reader.readAsDataURL(blob);
  });
}

function utf8ToDataUrl(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `data:text/plain;base64,${btoa(bin)}`;
}

export const TutorAttachmentSheet: React.FC<TutorAttachmentSheetProps> = ({
  open,
  userId,
  maxCount,
  currentCount,
  courseContext,
  onAddAttachments,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AttachmentSheetTab>('gallery');
  const [stagedPhotos, setStagedPhotos] = useState<StagedChatPhotoItem[]>([]);
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [articleTitle, setArticleTitle] = useState('');
  const [articleUrl, setArticleUrl] = useState('');
  const [articleBody, setArticleBody] = useState('');

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const activeBlobUrlsRef = useRef<Set<string>>(new Set());

  const sheet = useExpandableSheet({ onClose });
  useOverlayLock(open, onClose);

  const {
    videoRef,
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
  } = useGalleryPreview(open && activeTab === 'gallery', userId);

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

  useEffect(() => {
    if (!open) {
      setSheetError(null);
      setStagedPhotos([]);
      setProcessingPhotos(false);
      return;
    }
    setActiveTab('gallery');
    setStagedPhotos([]);
    setSheetError(null);
  }, [open]);

  const recentList: RecentChatFileRecord[] = useMemo(() => {
    if (!open) return [];
    return loadRecentChatFiles();
  }, [open]);

  const recentImages = useMemo(
    () =>
      recentList
        .filter((rf) => rf.mediaType === 'image' && Boolean(rf.mediaUrl))
        .slice(0, 9),
    [recentList]
  );
  const recentImageRefs = useMemo(() => recentImages.map((img) => img.mediaUrl!), [recentImages]);
  const resolvedRecentUrls = useResolvedChatMediaUrls(recentImageRefs);

  if (!open) return null;

  const remainingSlots = Math.max(0, maxCount - currentCount);

  const fileToTutorItem = async (file: File): Promise<TutorAttachmentItem> => {
    const mediaType = inferChatMediaTypeFromFile(file);
    const dataUrl =
      mediaType === 'image'
        ? await compressImageFileToDataUrl(file, 1600)
        : await readBlobAsDataUrl(file);
    const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/);
    const resolvedMime = mimeMatch?.[1] || file.type || 'application/octet-stream';
    if (mediaType === 'image') {
      void cacheDeviceGalleryFile(file, userId || 'local');
    }
    recordRecentChatFile({
      name: file.name || 'media',
      size: file.size,
      mimeType: resolvedMime,
      mediaType,
      mediaUrl: dataUrl,
    });
    return {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || 'media',
      mimeType: resolvedMime,
      dataUrl,
      mediaType,
      sizeLabel: formatFileSizeLabel(file.size),
    };
  };

  const commitNonImageFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setSheetError(null);
    if (remainingSlots === 0) {
      setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
      return;
    }
    const items: TutorAttachmentItem[] = [];
    for (const file of files.slice(0, remainingSlots)) {
      if (file.size > MAX_TUTOR_MEDIA_BYTES) {
        setSheetError(`「${file.name}」は12MBを超えているため添付できません。`);
        continue;
      }
      try {
        items.push(await fileToTutorItem(file));
      } catch {
        setSheetError(`「${file.name}」を読み込めませんでした。`);
      }
    }
    if (items.length === 0) return;
    onAddAttachments(items);
    onClose();
  };

  const handleStageVisualFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setSheetError(null);
    const available = Math.max(0, remainingSlots - stagedPhotos.length);
    if (available === 0) {
      setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
      return;
    }
    const nextPhotos: StagedChatPhotoItem[] = [];
    const nonImages: File[] = [];
    for (const rawFile of files.slice(0, available)) {
      if (rawFile.size > MAX_TUTOR_MEDIA_BYTES) {
        setSheetError(`「${rawFile.name}」は12MBを超えているため添付できません。`);
        continue;
      }
      if (inferChatMediaTypeFromFile(rawFile) !== 'image') {
        nonImages.push(rawFile);
        continue;
      }
      try {
        const staged = await prepareStagedChatPhoto(rawFile, 'tutor');
        void cacheDeviceGalleryFile(staged.file, userId || 'local');
        nextPhotos.push(staged);
      } catch {
        setSheetError('画像の形式変換に失敗しました（別の写真でお試しください）');
      }
    }
    if (nonImages.length > 0 && nextPhotos.length === 0) {
      await commitNonImageFiles(nonImages);
      return;
    }
    if (nextPhotos.length > 0) {
      setStagedPhotos((prev) => [...prev, ...nextPhotos].slice(0, remainingSlots));
    }
  };

  const handleToggleDevicePhoto = async (photo: DeviceGalleryPhotoItem) => {
    const targetId = `dev_${photo.id}`;
    if (stagedPhotos.some((p) => p.id === targetId)) {
      setStagedPhotos((prev) => prev.filter((p) => p.id !== targetId));
      setSheetError(null);
      return;
    }
    if (stagedPhotos.length >= remainingSlots) {
      setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
      return;
    }
    const file = await resolveDeviceGalleryFile(photo);
    if (!file) {
      setSheetError('画像の読み込みに失敗しました。');
      return;
    }
    if (file.size > MAX_TUTOR_MEDIA_BYTES) {
      setSheetError(`「${file.name}」は12MBを超えているため添付できません。`);
      return;
    }
    try {
      const staged = await prepareStagedChatPhoto(file, 'dev');
      void cacheDeviceGalleryFile(staged.file, userId || 'local');
      setSheetError(null);
      setStagedPhotos((prev) => [...prev, { ...staged, id: targetId }].slice(0, remainingSlots));
    } catch {
      setSheetError('画像の形式変換に失敗しました（別の写真でお試しください）');
    }
  };

  const handleCaptureCameraFrame = () => {
    if (stagedPhotos.length >= remainingSlots) {
      setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
      return;
    }
    triggerGalleryCameraCapture({
      video: videoRef.current,
      cameraReady,
      nativeInput: nativeCamInputRef.current,
      pauseCameraPreview,
      resumeCameraPreview,
      onCaptured: (item) => {
        if (item.file.size > MAX_TUTOR_MEDIA_BYTES) {
          if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
          setSheetError('カメラ画像は12MBを超えているため添付できません。');
          return;
        }
        void cacheDeviceGalleryFile(item.file, userId || 'local');
        setSheetError(null);
        setStagedPhotos((prev) => [...prev, item].slice(0, remainingSlots));
      },
      onDeniedOrError: (message) => {
        setSheetError(message);
      },
    });
  };

  const handleCommitStagedPhotos = async () => {
    if (stagedPhotos.length === 0 || processingPhotos) return;
    setProcessingPhotos(true);
    setSheetError(null);
    const items: TutorAttachmentItem[] = [];
    try {
      for (const staged of stagedPhotos.slice(0, remainingSlots)) {
        try {
          items.push(await fileToTutorItem(staged.file));
        } catch {
          setSheetError(`「${staged.file.name}」を読み込めませんでした。`);
        }
      }
      if (items.length > 0) {
        onAddAttachments(items);
        setStagedPhotos([]);
        onClose();
      }
    } finally {
      setProcessingPhotos(false);
    }
  };

  const handleAttachArticle = () => {
    if (remainingSlots === 0) {
      setSheetError(`メディア・記事は最大${maxCount}件まで添付できます。`);
      return;
    }
    const title = articleTitle.trim() || '参照アーティクル';
    const url = articleUrl.trim();
    const body = articleBody.trim();
    if (!url && !body) {
      setSheetError('URLまたは本文を入力してください。');
      return;
    }
    const compiled = [
      `タイトル: ${title}`,
      url ? `URL: ${url}` : '',
      body ? `\n${body}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const item: TutorAttachmentItem = {
      id: `art_${Date.now()}`,
      name: `${title.slice(0, 20)}.txt`,
      mimeType: 'text/plain',
      dataUrl: utf8ToDataUrl(compiled),
      mediaType: 'file',
      sizeLabel: formatFileSizeLabel(compiled.length),
    };
    onAddAttachments([item]);
    setArticleTitle('');
    setArticleUrl('');
    setArticleBody('');
    onClose();
  };

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[130]')}>
        <div onClick={sheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={sheet.sheetRef}
          data-attach-tab={activeTab}
          data-attach-selected={stagedPhotos.length > 0}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(
            sheet.isFullscreen,
            sheet.hasSheetInteracted,
            `kn-attach-size rounded-t-[var(--kn-radius-sheet)] ${
              activeTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
            }`
          )} shadow-[var(--kn-shadow-sheet)]`}
        >
          <TelegramAttachSheetHeader
            activeTab={activeTab}
            selectedCount={stagedPhotos.length}
            isFullscreen={sheet.isFullscreen}
            grabberProps={sheet.grabberProps}
            headerDragZoneRef={sheet.headerDragZoneRef}
            headerHandlers={sheet.headerHandlers}
            onOpenAlbum={() => galleryInputRef.current?.click()}
            onClose={sheet.animateClose}
          />

          <input
            ref={galleryInputRef}
            type="file"
            accept={CHAT_VISUAL_MEDIA_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void handleStageVisualFiles(files);
            }}
          />
          <input
            ref={nativeCamInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void handleStageVisualFiles(files);
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept={CHAT_ATTACHMENT_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void commitNonImageFiles(files);
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void commitNonImageFiles(files);
            }}
          />

          <div
            data-attach-body
            ref={sheet.scrollRef}
            className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${
              activeTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
            }`}
          >
            {sheetError && (
              <div
                role="alert"
                className="mx-4 mt-2 px-3.5 py-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-badge-pink-bg)] text-[12px] font-semibold text-[var(--kn-status-danger)] shrink-0"
              >
                {sheetError}
              </div>
            )}

            {activeTab === 'gallery' && (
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
                onCaptureCamera={() => void handleCaptureCameraFrame()}
                onRequestGalleryAccess={() => void requestGalleryAccess()}
                onOpenAlbum={() => galleryInputRef.current?.click()}
                onRemoveStagedPhoto={(id) =>
                  setStagedPhotos((prev) => prev.filter((p) => p.id !== id))
                }
                onToggleDevicePhoto={(photo) => void handleToggleDevicePhoto(photo)}
                recentImages={recentImages.map((img) => ({
                  id: img.id,
                  previewUrl: img.mediaUrl
                    ? resolveChatMediaDisplayUrl(img.mediaUrl, resolvedRecentUrls) ?? img.mediaUrl
                    : null,
                  label: img.name || '写真',
                  onSelect: () => {
                    if (!img.mediaUrl || remainingSlots === 0) return;
                    onAddAttachments([
                      {
                        id: `rec_img_${Date.now()}`,
                        name: img.name || 'photo.jpg',
                        mimeType: img.mimeType || 'image/jpeg',
                        dataUrl: img.mediaUrl,
                        mediaType: 'image',
                        sizeLabel: formatFileSizeLabel(img.size),
                      },
                    ]);
                    onClose();
                  },
                }))}
                uploading={processingPhotos}
                uploadError={sheetError}
                showChatControls={false}
                onSend={() => void handleCommitStagedPhotos()}
              />
            )}

            {activeTab === 'file' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar px-4 py-3 pb-[calc(76px+var(--sab))] gap-3">
                <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition kn-press"
                  >
                    <div className="w-10 h-10 rounded-[var(--kn-radius-xs)] bg-[var(--kn-badge-green-bg)] text-[var(--kn-badge-green-ink)] flex items-center justify-center shrink-0">
                      <AppIcon name="folder" className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">端末のファイル</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">PDF · Office資料 · ZIP（最大12MB）</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition kn-press"
                  >
                    <div className="w-10 h-10 rounded-[var(--kn-radius-xs)] bg-[var(--kn-badge-amber-bg)] text-[var(--kn-badge-amber-ink)] flex items-center justify-center shrink-0">
                      <AppIcon name="image" className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">アルバムから写真を選択</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">写真・ノート画像を選ぶ</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition kn-press"
                  >
                    <div className="w-10 h-10 rounded-[var(--kn-radius-xs)] bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] flex items-center justify-center shrink-0">
                      <AppIcon name="mic" className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">録音・音声ファイル</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">MP3 / M4A / WAV / WebM</div>
                    </div>
                  </button>
                </div>

                <div className="flex-1 flex flex-col kn-section-card p-4 space-y-2">
                  <div className="text-[13px] font-bold text-[var(--kn-brand)]">最近のファイル</div>
                  {recentList.length === 0 ? (
                    <EmptyStateCard
                      icon="folder"
                      title="最近のファイルはありません"
                      borderless
                      className="flex-1 flex flex-col items-center justify-center py-8"
                    />
                  ) : (
                    <div className="divide-y divide-[var(--kn-border-subtle)]">
                      {recentList.slice(0, 12).map((rf) => {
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
                              onAddAttachments([
                                {
                                  id: `rec_${Date.now()}`,
                                  name: rf.name,
                                  mimeType: rf.mimeType,
                                  dataUrl: rf.mediaUrl,
                                  mediaType:
                                    rf.mediaType === 'text' || rf.mediaType === 'voice' ? 'file' : rf.mediaType,
                                  sizeLabel: formatFileSizeLabel(rf.size),
                                },
                              ]);
                              onClose();
                            }}
                            className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[var(--kn-surface-subtle)] rounded-xl transition kn-press"
                          >
                            <div
                              className="w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-extrabold shrink-0"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              {badge.label}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{rf.name}</div>
                              <div className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                                {formatFileSizeLabel(rf.size)}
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

            {activeTab === 'article' && (
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 pb-[calc(76px+var(--sab))] space-y-3">
                {courseContext && (
                  <button
                    type="button"
                    onClick={() => {
                      const summary = [
                        `講義: ${courseContext.courseTitle} (${courseContext.professor})`,
                        `評価基準: ${courseContext.evalBreakdown}`,
                        `試験形式: ${courseContext.examInfo}`,
                      ].join('\n');
                      setArticleTitle(`${courseContext.courseTitle} メモ`);
                      setArticleBody((prev) => (prev.trim() ? `${prev}\n\n${summary}` : summary));
                    }}
                    className="w-full min-h-[40px] px-3.5 py-2 kn-btn-secondary !rounded-[var(--kn-radius-sm)] !text-[12px] font-bold flex items-center justify-between gap-2 kn-press"
                  >
                    <span className="truncate">開いている講義のシラバス情報を本文に挿入</span>
                    <span className="whitespace-nowrap shrink-0 text-[var(--kn-brand)]">＋ 挿入</span>
                  </button>
                )}

                <input
                  type="text"
                  value={articleTitle}
                  onChange={(e) => setArticleTitle(e.target.value)}
                  placeholder="タイトル"
                  className="kn-input w-full min-h-[44px] px-3.5 py-2.5"
                />
                <input
                  type="url"
                  value={articleUrl}
                  onChange={(e) => setArticleUrl(e.target.value)}
                  placeholder="参考URL"
                  className="kn-input w-full min-h-[44px] px-3.5 py-2.5"
                />
                <textarea
                  rows={5}
                  value={articleBody}
                  onChange={(e) => setArticleBody(e.target.value)}
                  placeholder="本文を貼り付け"
                  className="kn-input w-full px-3.5 py-2.5 resize-none"
                />
                <button
                  type="button"
                  onClick={handleAttachArticle}
                  className="w-full min-h-[44px] py-2.5 kn-btn-primary kn-press"
                >
                  アーティクルを添付
                </button>
              </div>
            )}

            {!(activeTab === 'gallery' && stagedPhotos.length > 0) && (
              <TelegramAttachBottomDock
                activeTab={activeTab}
                tabs={TUTOR_DOCK_TABS}
                onSelectTab={setActiveTab}
                onOpenAlbum={() => galleryInputRef.current?.click()}
              />
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
