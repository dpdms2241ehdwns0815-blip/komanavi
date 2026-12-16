'use client';

import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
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
        <div onClick={sheet.animateClose} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
        <div
          ref={sheet.sheetRef}
          data-attach-tab={activeTab}
          data-attach-selected={stagedPhotos.length > 0}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(
            sheet.isFullscreen,
            sheet.hasSheetInteracted,
            `kn-attach-size rounded-t-[24px] ${
              activeTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
            }`
          )} shadow-2xl`}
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
                className="mx-3 mt-2 px-3 py-2 rounded-xl bg-[#FEE2E2] text-[12px] font-semibold text-[#DC2626] shrink-0"
              >
                {sheetError}
              </div>
            )}

            {activeTab === 'gallery' && (
              <TelegramGalleryPanel
                stagedPhotos={stagedPhotos}
                deviceGalleryPhotos={deviceGalleryPhotos}
                loadingGallery={loadingGallery}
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
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">PDF · Office資料 · ZIP（最大12MB）</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-10 h-10 rounded-[12px] bg-[#FFF2E2] text-[#D97706] flex items-center justify-center shrink-0">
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
                    className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-10 h-10 rounded-[12px] bg-[#E8F3FF] text-[#3182F6] flex items-center justify-center shrink-0">
                      <AppIcon name="mic" className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">録音・音声ファイル</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] truncate">MP3 / M4A / WAV / WebM</div>
                    </div>
                  </button>
                </div>

                <div className="flex-1 flex flex-col rounded-[18px] bg-[var(--kn-surface)] p-3.5 space-y-2">
                  <div className="text-[13px] font-bold text-[#3182F6] px-1">最近のファイル</div>
                  {recentList.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                      <div className="w-10 h-10 rounded-2xl bg-[var(--kn-bg)] flex items-center justify-center text-[var(--kn-text-muted)] mb-2">
                        <AppIcon name="folder" className="w-5 h-5" />
                      </div>
                      <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">最近のファイルはありません</div>
                    </div>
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
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-3.5 pb-[calc(76px+var(--sab))] space-y-2.5">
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
                    className="w-full px-3 py-2 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] flex items-center justify-between smooth-tap"
                  >
                    <span>開いている講義のシラバス情報を本文に挿入</span>
                    <span>＋ 挿入</span>
                  </button>
                )}

                <input
                  type="text"
                  value={articleTitle}
                  onChange={(e) => setArticleTitle(e.target.value)}
                  placeholder="タイトル"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] text-[12px] text-[var(--kn-text-primary)] outline-none"
                />
                <input
                  type="url"
                  value={articleUrl}
                  onChange={(e) => setArticleUrl(e.target.value)}
                  placeholder="参考URL"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] text-[12px] text-[var(--kn-text-primary)] outline-none"
                />
                <textarea
                  rows={5}
                  value={articleBody}
                  onChange={(e) => setArticleBody(e.target.value)}
                  placeholder="本文を貼り付け"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] text-[12px] text-[var(--kn-text-primary)] outline-none resize-none"
                />
                <button
                  type="button"
                  onClick={handleAttachArticle}
                  className="w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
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
