'use client';

import { useGalleryPreview } from '@/hooks/useGalleryPreview';
import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import type { ByokMediaAttachment } from '@/lib/aiClient';
import {
  formatFileSizeLabel,
  inferChatMediaTypeFromFile,
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_VISUAL_MEDIA_ACCEPT,
} from '@/lib/chatMediaService';
import {
  getFileExtensionBadge,
  loadRecentChatFiles,
  recordRecentChatFile,
  type RecentChatFileRecord,
} from '@/lib/recentChatFiles';
import {
  cacheDeviceGalleryFile,
  resolveDeviceGalleryFile,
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
  open, userId,
  maxCount,
  currentCount,
  courseContext,
  onAddAttachments,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AttachmentSheetTab>('gallery');
  const [galleryPool, setGalleryPool] = useState<TutorAttachmentItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [articleTitle, setArticleTitle] = useState('');
  const [articleUrl, setArticleUrl] = useState('');
  const [articleBody, setArticleBody] = useState('');

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const sheet = useExpandableSheet({ onClose });
  useOverlayLock(open, onClose);

  const {
    videoRef,
    bindVideo,
    cameraReady,
    cameraError,
    deviceGalleryPhotos,
    loadingGallery,
    permissionRequired: galleryPermissionRequired,
    requestGalleryAccess,
  } = useGalleryPreview(open && activeTab === 'gallery', userId);

  useEffect(() => {
    if (!open) { setSheetError(null); return; }
    setActiveTab('gallery');
    setSelectedIds([]);
  }, [open]);

  if (!open) return null;

  const remainingSlots = Math.max(0, maxCount - currentCount);

  const processFiles = async (files: File[], autoCommit = true) => {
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
      const mediaType = inferChatMediaTypeFromFile(file);
      try {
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
          name: file.name || `media_${items.length + 1}`,
          size: file.size,
          mimeType: resolvedMime,
          mediaType,
          mediaUrl: dataUrl,
        });
        items.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `media_${items.length + 1}`,
          mimeType: resolvedMime,
          dataUrl,
          mediaType,
          sizeLabel: formatFileSizeLabel(file.size),
        });
      } catch {
        setSheetError(`「${file.name}」を読み込めませんでした。`);
      }
    }
    if (items.length === 0) return;
    if (autoCommit) {
      onAddAttachments(items);
      onClose();
    } else {
      setGalleryPool((prev) => [...items, ...prev].slice(0, 12));
      setSelectedIds((prev) => [...prev, ...items.map((i) => i.id)].slice(0, remainingSlots));
    }
  };

  const handleCaptureCameraFrame = () => {
    if (remainingSlots === 0) {
      setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
      return;
    }
    const video = videoRef.current;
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
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    const captured: TutorAttachmentItem = {
      id: `cam_${Date.now()}`,
      name: `camera_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.jpg`,
      mimeType: 'image/jpeg',
      dataUrl,
      mediaType: 'image',
      sizeLabel: formatFileSizeLabel(approxBytes),
    };
    setGalleryPool((prev) => [captured, ...prev].slice(0, 12));
    onAddAttachments([captured]);
    onClose();
  };

  const togglePoolSelect = (id: string) => {
    setSheetError(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= remainingSlots) {
        setSheetError(`あと${remainingSlots}件まで選択できます。`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleCommitSelectedGallery = () => {
    const picked = galleryPool.filter((item) => selectedIds.includes(item.id));
    if (picked.length === 0) return;
    onAddAttachments(picked);
    onClose();
  };

  const handleAttachArticle = () => {
    const bodyClean = articleBody.trim();
    const urlClean = articleUrl.trim();
    if (!bodyClean && !urlClean) {
      setSheetError('記事本文または参照URLを入力してください。');
      return;
    }
    if (remainingSlots === 0) {
      setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
      return;
    }
    const title = articleTitle.trim() || '参照アーティクル';
    const compiled = [
      `タイトル: ${title}`,
      ...(urlClean ? [`URL: ${urlClean}`] : []),
      ...(bodyClean ? ['', bodyClean] : []),
    ].join('\n');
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
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
        <div
          ref={sheet.sheetRef}
          data-attach-tab={activeTab}
          data-attach-selected={selectedIds.length > 0}
          {...sheet.bodyHandlers}
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'kn-attach-size')}
        >
          {/* Sheet Header */}
          <div
            data-attach-header ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-2.5 border-b border-[#F2F4F6] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[14.5px] font-bold text-ink-primary">
                  {activeTab === 'gallery'
                    ? 'ギャラリー · カメラ'
                    : activeTab === 'file'
                      ? 'ファイルを添付'
                      : 'アーティクルを添付'}
                </h3>
                <p className="text-[10.5px] text-[var(--kn-text-muted)] truncate">
                  {remainingSlots > 0
                    ? `あと${remainingSlots}件添付できます（最大12MB）`
                    : `最大${maxCount}件まで添付済みです`}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeTab === 'gallery' && selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCommitSelectedGallery}
                    className="px-3 py-1 kn-control bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                  >
                    {selectedIds.length}件を添付
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="閉じる"
                  className="w-7 h-7 rounded-full bg-surface-subtle text-ink-secondary text-[12px] font-bold flex items-center justify-center smooth-tap"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>

          <input
            ref={galleryInputRef}
            type="file"
            accept={CHAT_VISUAL_MEDIA_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void processFiles(files, false);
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
              void processFiles(files, true);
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
              void processFiles(files, true);
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void processFiles(files, true);
            }}
          />

          {/* Scrollable Tab Content */}
          <div data-attach-body ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-3 space-y-3">
            {sheetError && (
              <p role="alert" className="px-1 text-[11.5px] font-semibold text-[#BC1B2A]">
                {sheetError}
              </p>
            )}

            {activeTab === 'gallery' && (
              <div className="space-y-2">
                <div data-gallery-grid className="grid grid-cols-3 gap-0.5 auto-rows-fr">
                  {/* Live Auto-Started 2-Row Tall Camera Tile (Telegram Reference) */}
                  <button
                    type="button"
                    onClick={handleCaptureCameraFrame}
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
                        {cameraError ? '撮影する' : 'カメラ起動中'}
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

                  {/* Device / PC Downloads Gallery Thumbnails */}
                  {deviceGalleryPhotos.map((photo) => {
                    const poolId = `dev_${photo.id}`;
                    const inPool = galleryPool.some((g) => g.id === poolId);
                    const selected = selectedIds.includes(poolId);
                    return (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={async () => {
                          if (inPool) {
                            togglePoolSelect(poolId);
                            return;
                          }
                          if (remainingSlots === 0) {
                            setSheetError(`メディアは最大${maxCount}件まで添付できます。`);
                            return;
                          }
                          const file = await resolveDeviceGalleryFile(photo);
                          if (!file) {
                            setSheetError('画像の読み込みに失敗しました。');
                            return;
                          }
                          void cacheDeviceGalleryFile(file, userId || 'local');
                          const dataUrl = await compressImageFileToDataUrl(file, 1600);
                          const added: TutorAttachmentItem = {
                            id: poolId,
                            name: photo.fileName || 'photo.jpg',
                            mimeType: photo.mimeType || 'image/jpeg',
                            dataUrl,
                            mediaType: 'image',
                            sizeLabel: formatFileSizeLabel(file.size),
                          };
                          setGalleryPool((prev) => [added, ...prev].slice(0, 12));
                          setSelectedIds((prev) =>
                            prev.length < remainingSlots ? [...prev, poolId] : prev
                          );
                        }}
                        className="aspect-square relative rounded-[4px] overflow-hidden bg-surface-subtle transition smooth-tap"
                      >
                        <Image
                          src={photo.previewUrl}
                          alt={photo.fileName}
                          fill
                          unoptimized
                          sizes="140px"
                          className={`object-cover transition-transform duration-150 ${
                            selected ? 'scale-[0.94] rounded-[6px]' : ''
                          }`}
                        />
                        <span
                          className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shadow ${
                            selected
                              ? 'bg-[var(--kn-brand)] text-[#FFFFFF] border-2 border-[#FFFFFF]'
                              : 'bg-[#191F28]/20 border-[1.75px] border-[#FFFFFF]'
                          }`}
                        >
                          {selected ? '✓' : null}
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

                  {/* Side-by-side Staged & Captured Gallery Thumbnails */}
                  {galleryPool
                    .filter((item) => !item.id.startsWith('dev_'))
                    .map((item) => {
                    const selected = selectedIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => togglePoolSelect(item.id)}
                        className={`aspect-square relative rounded-[4px] overflow-hidden transition smooth-tap ${
                          selected ? 'ring-2 ring-[#191F28]' : 'bg-surface-subtle'
                        }`}
                      >
                        {item.mediaType === 'image' ? (
                          <Image
                            src={item.dataUrl}
                            alt={item.name}
                            fill
                            unoptimized
                            sizes="140px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-[#F9FAFB] flex flex-col items-center justify-center p-2 text-center">
                            <AppIcon name="camera" className="w-5 h-5 text-ink-primary" />
                            <span className="text-[9.5px] font-semibold text-ink-secondary truncate w-full mt-1">
                              {item.name}
                            </span>
                          </div>
                        )}
                        <span
                          className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                            selected
                              ? 'bg-[#191F28] text-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                              : 'bg-[#191F28]/30 ring-1 ring-[#FFFFFF]/80 text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'file' && (
              <div className="flex flex-col gap-3 min-h-full">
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
                      <div className="text-[13px] font-bold text-ink-primary">内部ストレージ・ファイル</div>
                      <div className="text-[10.5px] text-[var(--kn-text-muted)] truncate">PDF・資料・TXT・CSV (12MBまで)</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#FE9800] text-[#FFFFFF] flex items-center justify-center shrink-0">
                      <AppIcon name="image" className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-ink-primary">ギャラリー</div>
                      <div className="text-[10.5px] text-[var(--kn-text-muted)] truncate">写真・ノート画像を選ぶ</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="w-full px-4 py-3 hover:bg-surface-subtle flex items-center gap-3 text-left transition smooth-tap"
                  >
                    <div className="w-9 h-9 rounded-full bg-brand text-[#FFFFFF] flex items-center justify-center shrink-0">
                      <AppIcon name="mic" className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-bold text-ink-primary">録音・音声ファイル</div>
                      <div className="text-[10.5px] text-[var(--kn-text-muted)] truncate">MP3 / M4A / WAV / WebM</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                  </button>
                </div>

                {/* Telegram-style Recent Files Section filling remaining sheet space */}
                <div className="flex-1 flex flex-col rounded-[20px] bg-[#F9FAFB] border border-line-subtle p-3 space-y-2">
                  <div className="text-[11.5px] font-bold text-brand px-1">最近のファイル</div>
                  {(() => {
                    const recentList: RecentChatFileRecord[] = loadRecentChatFiles();
                    if (recentList.length === 0) {
                      return (
                        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                          <div className="w-10 h-10 rounded-2xl bg-[#FFFFFF] border border-line-subtle flex items-center justify-center text-[#8B95A1] mb-2">
                            <AppIcon name="folder" className="w-5 h-5" />
                          </div>
                          <div className="text-[12px] font-semibold text-ink-secondary">最近のファイルはありません</div>
                          <div className="text-[10.5px] text-[#8B95A1] mt-0.5">選択したファイルがここに表示されます</div>
                        </div>
                      );
                    }
                    return (
                      <div className="divide-y divide-[#F2F4F6]">
                        {recentList.map((rf) => {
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
                              className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[#FFFFFF]/80 rounded-xl transition smooth-tap"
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
                                  {formatFileSizeLabel(rf.size)}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {activeTab === 'article' && (
              <div className="space-y-2.5 pt-1">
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
                    className="w-full px-3 py-2 rounded-xl bg-surface-subtle hover:bg-[#E5E8EB] text-[11px] font-bold text-ink-primary flex items-center justify-between smooth-tap"
                  >
                    <span>開いている講義のシラバス情報を本文に挿入</span>
                    <span>＋ 挿入</span>
                  </button>
                )}

                <input
                  type="text"
                  value={articleTitle}
                  onChange={(e) => setArticleTitle(e.target.value)}
                  placeholder="記事・資料タイトル（例: 第6回 講義レジュメ）"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F9FAFB] border border-line-subtle focus:bg-[#FFFFFF] focus:border-[#191F28] text-[12px] text-ink-primary outline-none"
                />
                <input
                  type="url"
                  value={articleUrl}
                  onChange={(e) => setArticleUrl(e.target.value)}
                  placeholder="参考記事 URL（任意）"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F9FAFB] border border-line-subtle focus:bg-[#FFFFFF] focus:border-[#191F28] text-[12px] text-ink-primary outline-none"
                />
                <textarea
                  rows={5}
                  value={articleBody}
                  onChange={(e) => setArticleBody(e.target.value)}
                  placeholder="講義ノート・論文抜粋・アーティクル本文を貼り付け..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F9FAFB] border border-line-subtle focus:bg-[#FFFFFF] focus:border-[#191F28] text-[12px] text-ink-primary outline-none resize-none"
                />
                <button
                  type="button"
                  onClick={handleAttachArticle}
                  className="w-full py-2.5 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                >
                  アーティクルを添付
                </button>
              </div>
            )}
          </div>

          {/* Telegram-Style Bottom 3-Tab Pill Bar: ギャラリー · ファイル · アーティクル */}
          <div data-attach-dock className="px-4 pt-2 pb-[calc(0.65rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-2.5 border-t border-[#F2F4F6] bg-[#FFFFFF] shrink-0">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {
                    id: 'gallery' as const,
                    label: 'ギャラリー',
                    icon: (
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="3" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <path d="m21 15-5-5L5 21" />
                      </svg>
                    ),
                  },
                  {
                    id: 'file' as const,
                    label: 'ファイル',
                    icon: (
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                      </svg>
                    ),
                  },
                  {
                    id: 'article' as const,
                    label: 'アーティクル',
                    icon: (
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                        <line x1="8" y1="7" x2="16" y2="7" />
                        <line x1="8" y1="11" x2="14" y2="11" />
                      </svg>
                    ),
                  },
                ]
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (active && tab.id === 'gallery') galleryInputRef.current?.click();
                      else setActiveTab(tab.id);
                    }}
                    className={`py-1.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-colors smooth-tap ${
                      active
                        ? 'bg-[#191F28]/[0.08] text-ink-primary font-bold'
                        : 'text-[var(--kn-text-muted)] hover:text-ink-primary font-medium'
                    }`}
                  >
                    {tab.icon}
                    <span className="text-[10.5px] leading-tight">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
