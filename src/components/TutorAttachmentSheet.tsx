'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import type { ByokMediaAttachment } from '@/lib/aiClient';
import {
  CHAT_ATTACHMENT_ACCEPT,
  CHAT_VISUAL_MEDIA_ACCEPT,
  formatFileSizeLabel,
  inferChatMediaTypeFromFile,
} from '@/lib/chatMediaService';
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
  open,
  maxCount,
  currentCount,
  courseContext,
  onAddAttachments,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AttachmentSheetTab>('gallery');
  const [galleryPool, setGalleryPool] = useState<TutorAttachmentItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [articleTitle, setArticleTitle] = useState('');
  const [articleUrl, setArticleUrl] = useState('');
  const [articleBody, setArticleBody] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const sheet = useExpandableSheet({ onClose });
  useOverlayLock(open, onClose);

  const stopCamera = useCallback(() => {
    camStreamRef.current?.getTracks().forEach((t) => t.stop());
    camStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('ライブカメラ表示に未対応の環境です');
      return;
    }
    stopCamera();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      camStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraReady(true);
    } catch {
      setCameraError('カメラ権限が未許可、またはカメラが見つかりません');
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setSheetError(null);
      return;
    }
    setActiveTab('gallery');
    setSelectedIds([]);
  }, [open, stopCamera]);

  useEffect(() => {
    if (open && activeTab === 'gallery') {
      void startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [open, activeTab, startCamera, stopCamera]);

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
        items.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `media_${items.length + 1}`,
          mimeType: mimeMatch?.[1] || file.type || 'application/octet-stream',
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
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[72dvh] sm:h-[620px]')}
        >
          {/* Sheet Header */}
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-2.5 border-b border-[#EFEFEF] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[14.5px] font-bold text-[#111111]">
                  {activeTab === 'gallery'
                    ? 'ギャラリー · カメラ'
                    : activeTab === 'file'
                      ? 'ファイルを添付'
                      : 'アーティクルを添付'}
                </h3>
                <p className="text-[10.5px] text-[#71717A] truncate">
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
                    className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                  >
                    {selectedIds.length}件を添付
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="閉じる"
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] text-[12px] font-bold flex items-center justify-center smooth-tap"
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
          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-3 space-y-3">
            {sheetError && (
              <div role="alert" className="px-3 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-semibold text-[#B91C1C]">
                {sheetError}
              </div>
            )}

            {activeTab === 'gallery' && (
              <div className="space-y-2.5">
                {/* Compact Balanced Media Capture & Picker Deck */}
                <div className="grid grid-cols-3 gap-2">
                  {/* Live Auto-Started Camera Preview Tile */}
                  <button
                    type="button"
                    onClick={handleCaptureCameraFrame}
                    className="aspect-[4/5] relative rounded-[18px] overflow-hidden bg-[#18181B] flex flex-col items-center justify-center text-left group smooth-tap"
                  >
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`absolute inset-0 w-full h-full object-cover transition-opacity ${
                        cameraReady ? 'opacity-100' : 'opacity-0'
                      }`}
                    />
                    {!cameraReady && (
                      <div className="relative z-10 px-2 text-center space-y-1.5">
                        <div className="w-9 h-9 rounded-full bg-[#FFFFFF]/12 ring-1 ring-[#FFFFFF]/20 text-[#FFFFFF] mx-auto flex items-center justify-center">
                          <AppIcon name="camera" className="w-4 h-4" />
                        </div>
                        <div className="text-[10px] font-semibold text-[#FFFFFF]/85 leading-tight">
                          {cameraError ? 'タップして撮影' : 'カメラ起動中'}
                        </div>
                      </div>
                    )}
                    {cameraReady && (
                      <>
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#FFFFFF] text-[#111111] shadow-sm flex items-center justify-center">
                          <AppIcon name="camera" className="w-3.5 h-3.5" />
                        </span>
                        <span className="absolute bottom-1.5 inset-x-1.5 py-1 rounded-full bg-[#111111]/70 text-[#FFFFFF] text-[9.5px] font-semibold text-center">
                          タップして撮影
                        </span>
                      </>
                    )}
                  </button>

                  {/* Photo / Video Library Picker */}
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="aspect-[4/5] rounded-[18px] bg-[#FAF9F6] hover:bg-[#F4F4F5] flex flex-col items-center justify-center p-2.5 text-center gap-2 transition smooth-tap"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#FFFFFF] shadow-xs flex items-center justify-center text-[#111111]">
                      <AppIcon name="image" className="w-4 h-4" />
                    </div>
                    <span className="text-[11px] font-semibold text-[#111111] leading-snug">写真・動画を<br />選択</span>
                  </button>

                  {/* Native Camera Launcher */}
                  <button
                    type="button"
                    onClick={() => nativeCamInputRef.current?.click()}
                    className="aspect-[4/5] rounded-[18px] bg-[#FAF9F6] hover:bg-[#F4F4F5] flex flex-col items-center justify-center p-2.5 text-center gap-2 transition smooth-tap"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#FFFFFF] shadow-xs flex items-center justify-center text-[#52525B]">
                      <AppIcon name="camera" className="w-4 h-4" />
                    </div>
                    <span className="text-[11px] font-semibold text-[#52525B] leading-snug">端末カメラ<br />起動</span>
                  </button>
                </div>

                {/* Staged Gallery Thumbnails */}
                {galleryPool.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {galleryPool.map((item) => {
                      const selected = selectedIds.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => togglePoolSelect(item.id)}
                          className={`aspect-square relative rounded-[16px] overflow-hidden transition smooth-tap ${
                            selected ? 'ring-2 ring-[#111111]' : 'ring-1 ring-black/[0.06]'
                          }`}
                        >
                          {item.mediaType === 'image' ? (
                            <Image
                              src={item.dataUrl}
                              alt={item.name}
                              fill
                              unoptimized
                              sizes="120px"
                              className="object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-[#FAF9F6] flex flex-col items-center justify-center p-2 text-center">
                              <AppIcon name="camera" className="w-5 h-5 text-[#111111]" />
                              <span className="text-[9.5px] font-semibold text-[#52525B] truncate w-full mt-1">
                                {item.name}
                              </span>
                            </div>
                          )}
                          <span
                            className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                              selected
                                ? 'bg-[#111111] text-[#FFFFFF] ring-1 ring-[#FFFFFF]'
                                : 'bg-[#111111]/30 ring-1 ring-[#FFFFFF]/80 text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'file' && (
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] hover:bg-[#F4F4F5] border border-[#E4E4E7] flex items-center justify-between gap-3 text-left transition smooth-tap"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0">
                      <AppIcon name="folder" className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[#111111]">端末からファイルを選ぶ</div>
                      <div className="text-[10.5px] text-[#71717A] truncate">
                        PDF・レジュメ・TXT・CSV・画像・動画 (12MBまで)
                      </div>
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#71717A] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] hover:bg-[#F4F4F5] border border-[#E4E4E7] flex items-center justify-between gap-3 text-left transition smooth-tap"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0">
                      <AppIcon name="mic" className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[#111111]">録音・音声ファイルを添付</div>
                      <div className="text-[10.5px] text-[#71717A] truncate">
                        講義録音 (MP3 / M4A / WAV / WebM)
                      </div>
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#71717A] shrink-0" />
                </button>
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
                    className="w-full px-3 py-2 rounded-xl bg-[#F4F4F5] hover:bg-[#EAEAEF] text-[11px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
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
                  className="w-full px-3.5 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] text-[12px] text-[#111111] outline-none"
                />
                <input
                  type="url"
                  value={articleUrl}
                  onChange={(e) => setArticleUrl(e.target.value)}
                  placeholder="参考記事 URL（任意）"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] text-[12px] text-[#111111] outline-none"
                />
                <textarea
                  rows={5}
                  value={articleBody}
                  onChange={(e) => setArticleBody(e.target.value)}
                  placeholder="講義ノート・論文抜粋・アーティクル本文を貼り付け..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] text-[12px] text-[#111111] outline-none resize-none"
                />
                <button
                  type="button"
                  onClick={handleAttachArticle}
                  className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                >
                  アーティクルを添付
                </button>
              </div>
            )}
          </div>

          {/* Telegram-Style Bottom 3-Tab Pill Bar: ギャラリー · ファイル · アーティクル */}
          <div className="px-4 pt-2 pb-[calc(0.65rem+env(safe-area-inset-bottom,0px))] sm:pb-2.5 border-t border-[#EFEFEF] bg-[#FFFFFF] shrink-0">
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
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-1.5 px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-colors smooth-tap ${
                      active
                        ? 'bg-[#111111]/[0.08] text-[#111111] font-bold'
                        : 'text-[#71717A] hover:text-[#111111] font-medium'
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
