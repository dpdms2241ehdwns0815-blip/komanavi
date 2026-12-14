'use client';

import React from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { SheetGrabberBar } from '@/components/ModalPortal';
import type { DeviceGalleryPhotoItem } from '@/lib/deviceGallery';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';

export interface StagedGalleryPhoto {
  id: string;
  file: File;
  previewUrl: string;
}

export interface RecentGalleryThumb {
  id: string;
  previewUrl?: string | null;
  label: string;
  onSelect: () => void;
}

interface TelegramAttachSheetHeaderProps {
  activeTab: 'gallery' | 'file' | 'location';
  selectedCount: number;
  isFullscreen: boolean;
  grabberProps: React.ButtonHTMLAttributes<HTMLButtonElement> & { 'data-sheet-grabber'?: string };
  headerDragZoneRef: React.RefObject<HTMLDivElement | null>;
  headerHandlers: React.HTMLAttributes<HTMLDivElement>;
  onChangeTab: (tab: 'gallery' | 'file' | 'location') => void;
  onOpenAlbum: () => void;
  onClose: () => void;
}

/**
 * Simplified Telegram-style sheet header shared across DM and group attachment sheets.
 */
export function TelegramAttachSheetHeader({
  activeTab,
  selectedCount,
  isFullscreen,
  grabberProps,
  headerDragZoneRef,
  headerHandlers,
  onChangeTab,
  onOpenAlbum,
  onClose,
}: TelegramAttachSheetHeaderProps) {
  const title =
    activeTab === 'gallery'
      ? selectedCount > 0
        ? `写真 ${selectedCount}枚選択済`
        : 'ギャラリー'
      : activeTab === 'file'
        ? 'ファイル'
        : '位置情報';

  return (
    <div
      ref={headerDragZoneRef}
      {...headerHandlers}
      className="px-4 pt-2 pb-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] rounded-t-[20px] shrink-0 cursor-grab active:cursor-grabbing select-none"
    >
      <div className="flex justify-center mb-1.5">
        <SheetGrabberBar grabberProps={grabberProps} isFullscreen={isFullscreen} />
      </div>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate min-w-0">
          {title}
        </h4>
        <div className="flex items-center gap-1.5 shrink-0">
          {activeTab === 'gallery' ? (
            <button
              type="button"
              onClick={onOpenAlbum}
              className="h-8 px-2.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 shrink-0 transition-colors smooth-tap"
            >
              <AppIcon name="image" className="w-3.5 h-3.5 shrink-0" />
              <span>アルバム</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onChangeTab('gallery')}
              aria-label="ギャラリー"
              className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
            >
              <AppIcon name="image" className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeTab('file')}
            aria-label="ファイル"
            aria-pressed={activeTab === 'file'}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors smooth-tap ${
              activeTab === 'file'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)]'
            }`}
          >
            <AppIcon name="folder" className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('location')}
            aria-label="位置情報"
            aria-pressed={activeTab === 'location'}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors smooth-tap ${
              activeTab === 'location'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)]'
            }`}
          >
            <AppIcon name="pinOutline" className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="閉じる"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface TelegramGalleryPanelProps {
  stagedPhotos: StagedGalleryPhoto[];
  deviceGalleryPhotos: DeviceGalleryPhotoItem[];
  loadingGallery: boolean;
  permissionRequired: boolean;
  cameraReady: boolean;
  bindVideo: (el: HTMLVideoElement | null) => void;
  onCaptureCamera: () => void;
  onRequestGalleryAccess: () => void;
  onRemoveStagedPhoto: (id: string) => void;
  onToggleDevicePhoto: (photo: DeviceGalleryPhotoItem) => void;
  recentImages?: RecentGalleryThumb[];
  qualityMode: MediaQualityMode;
  onChangeQualityMode: (mode: MediaQualityMode) => void;
  caption: string;
  onChangeCaption: (val: string) => void;
  uploading: boolean;
  uploadError: string | null;
  onSend: () => void;
}

/**
 * Telegram-style 3-column square gallery grid with numbered blue selection badges
 * and a single bottom caption + send bar.
 */
export function TelegramGalleryPanel({
  stagedPhotos,
  deviceGalleryPhotos,
  loadingGallery,
  permissionRequired,
  cameraReady,
  bindVideo,
  onCaptureCamera,
  onRequestGalleryAccess,
  onRemoveStagedPhoto,
  onToggleDevicePhoto,
  recentImages = [],
  qualityMode,
  onChangeQualityMode,
  caption,
  onChangeCaption,
  uploading,
  uploadError,
  onSend,
}: TelegramGalleryPanelProps) {
  const customStaged = stagedPhotos.filter((item) => !item.id.startsWith('dev_'));
  const showEmptyHint =
    !loadingGallery &&
    !permissionRequired &&
    deviceGalleryPhotos.length === 0 &&
    customStaged.length === 0 &&
    recentImages.length === 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--kn-surface)]">
      {!loadingGallery && deviceGalleryPhotos.length === 0 && permissionRequired && (
        <div className="px-3.5 py-2 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[12px] text-[var(--kn-text-secondary)] truncate">
            端末の写真を表示するにはアクセス許可が必要です
          </span>
          <button
            type="button"
            onClick={onRequestGalleryAccess}
            className="shrink-0 px-3 py-1.5 rounded-full bg-[#2563EB] text-white text-[11.5px] font-bold smooth-tap"
          >
            許可する
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-[2px]">
        <div className="grid grid-cols-3 gap-[2px]">
          <button
            type="button"
            onClick={onCaptureCamera}
            aria-label="カメラで撮影"
            className="aspect-square w-full relative overflow-hidden bg-[#18181B] text-white flex items-center justify-center smooth-tap"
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
            <span className="relative z-10 w-10 h-10 rounded-full bg-black/40 flex items-center justify-center">
              <AppIcon name="camera" className="w-6 h-6 text-white" />
            </span>
          </button>

          {customStaged.map((item) => {
            const orderIdx = stagedPhotos.findIndex((p) => p.id === item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-label="選択を解除"
                onClick={() => onRemoveStagedPhoto(item.id)}
                className="aspect-square w-full relative overflow-hidden bg-[var(--kn-surface-subtle)] smooth-tap"
              >
                <Image
                  src={item.previewUrl}
                  alt={item.file.name}
                  fill
                  unoptimized
                  sizes="150px"
                  className="object-cover scale-[0.94] rounded-[4px] transition-transform duration-150"
                />
                <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#2563EB] text-white font-num text-[12px] font-bold border-[1.5px] border-white flex items-center justify-center shadow">
                  {orderIdx >= 0 ? orderIdx + 1 : 1}
                </span>
              </button>
            );
          })}

          {deviceGalleryPhotos.map((photo) => {
            const stagedIdx = stagedPhotos.findIndex((p) => p.id === `dev_${photo.id}`);
            const isSelected = stagedIdx >= 0;
            const isVideo = photo.mimeType.startsWith('video/');
            return (
              <button
                key={photo.id}
                type="button"
                onClick={() => onToggleDevicePhoto(photo)}
                className="aspect-square w-full relative overflow-hidden bg-[var(--kn-surface-subtle)] smooth-tap"
              >
                <Image
                  src={photo.previewUrl}
                  alt={photo.fileName}
                  fill
                  unoptimized
                  sizes="150px"
                  className={`object-cover transition-transform duration-150 ${
                    isSelected ? 'scale-[0.94] rounded-[4px]' : ''
                  }`}
                />
                <span
                  className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full font-num text-[12px] font-bold flex items-center justify-center shadow ${
                    isSelected
                      ? 'bg-[#2563EB] text-white border-[1.5px] border-white'
                      : 'border-[1.5px] border-white/90 bg-black/25'
                  }`}
                >
                  {isSelected ? stagedIdx + 1 : null}
                </span>
                {isVideo && (
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white font-num text-[10px] font-semibold">
                    ▶ 動画
                  </span>
                )}
              </button>
            );
          })}

          {deviceGalleryPhotos.length === 0 &&
            recentImages.map((img) =>
              img.previewUrl ? (
                <button
                  key={img.id}
                  type="button"
                  onClick={img.onSelect}
                  className="aspect-square w-full relative overflow-hidden bg-[var(--kn-surface-subtle)] smooth-tap"
                >
                  <Image
                    src={img.previewUrl}
                    alt={img.label}
                    fill
                    unoptimized
                    sizes="150px"
                    className="object-cover"
                  />
                </button>
              ) : null
            )}
        </div>

        {showEmptyHint && (
          <p className="px-4 py-6 text-center text-[12px] text-[var(--kn-text-muted)]">
            右上の「アルバム」から写真を選択できます
          </p>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
        {uploadError && (
          <div
            role="alert"
            className="px-3 pt-2 pb-1 text-[11px] font-semibold text-[#BC1B2A] flex items-center justify-between gap-2"
          >
            <span className="truncate">{uploadError}</span>
            <button
              type="button"
              disabled={uploading}
              onClick={onSend}
              className="shrink-0 px-2.5 py-1 rounded-full bg-[#2563EB] text-white font-bold text-[10.5px]"
            >
              再試行
            </button>
          </div>
        )}
        <div className="px-3 py-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeQualityMode(qualityMode === 'standard' ? 'hd' : 'standard')}
            className={`shrink-0 h-9 px-2.5 rounded-full text-[12px] font-semibold transition-colors smooth-tap ${
              qualityMode === 'hd'
                ? 'bg-[#2563EB] text-white font-bold'
                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
            }`}
          >
            {qualityMode === 'hd' ? '高画質' : '標準'}
          </button>
          <input
            type="text"
            value={caption}
            onChange={(e) => onChangeCaption(e.target.value)}
            placeholder="キャプションを追加..."
            className="flex-1 min-w-0 h-9 rounded-full bg-[var(--kn-surface-subtle)] px-3.5 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
          />
          <button
            type="button"
            disabled={stagedPhotos.length === 0 || uploading}
            onClick={onSend}
            aria-label="写真を送信"
            className="w-9 h-9 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0 relative disabled:opacity-40 smooth-tap"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
            {stagedPhotos.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#2563EB] text-white border-[1.5px] border-white font-num text-[10px] font-bold flex items-center justify-center">
                {stagedPhotos.length}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
