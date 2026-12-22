'use client';

import React from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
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
  activeTab: 'gallery' | 'file' | 'location' | 'article';
  selectedCount: number;
  isFullscreen: boolean;
  grabberProps: React.ButtonHTMLAttributes<HTMLButtonElement> & { 'data-sheet-grabber'?: string };
  headerDragZoneRef: React.RefObject<HTMLDivElement | null>;
  headerHandlers: React.HTMLAttributes<HTMLDivElement>;
  onOpenAlbum: () => void;
  onClose: () => void;
  articleTitle?: string;
}

/**
 * KomaNavi-style sheet header:
 * - Gallery: clean white header bar with drag grabber, count/title, album button, and close button
 * - File: clean white header bar ("ファイルを選択" / "ファイル")
 * - Location: drag grabber on half-sheet, back + title bar when expanded
 */
export function TelegramAttachSheetHeader({
  activeTab,
  selectedCount,
  isFullscreen,
  grabberProps,
  headerDragZoneRef,
  headerHandlers,
  onOpenAlbum,
  onClose,
  articleTitle = 'メモ・URLを添付',
}: TelegramAttachSheetHeaderProps) {
  if (activeTab === 'gallery') {
    return (
      <div
        ref={headerDragZoneRef}
        {...headerHandlers}
        className="px-4 pt-2 pb-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] rounded-t-[24px] shrink-0 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex justify-center mb-1.5">
          <button
            {...grabberProps}
            type="button"
            aria-label="シートサイズ切替"
            className="min-w-[84px] min-h-[36px] -my-2.5 flex items-center justify-center"
          >
            <span className="w-9 h-1 rounded-full bg-[var(--kn-border-strong)] block" />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h4 className="font-num text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate min-w-0">
            {selectedCount > 0 ? `写真 ${selectedCount}枚選択済` : 'ギャラリー'}
          </h4>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAlbum}
              className="h-8 px-2.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 shrink-0 transition-colors kn-press smooth-tap"
            >
              <AppIcon name="image" className="w-3.5 h-3.5 shrink-0" />
              <span>アルバム</span>
            </button>
            <button
              type="button"
              aria-label="閉じる"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors kn-press smooth-tap"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'file' || activeTab === 'article') {
    const titleText = activeTab === 'article' ? articleTitle : 'ファイルを選択';
    return (
      <div
        ref={headerDragZoneRef}
        {...headerHandlers}
        className="px-4 pt-2 pb-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] rounded-t-[24px] shrink-0 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex justify-center mb-1.5">
          <button
            {...grabberProps}
            type="button"
            aria-label="シートサイズ切替"
            className="min-w-[84px] min-h-[36px] -my-2.5 flex items-center justify-center"
          >
            <span className="w-9 h-1 rounded-full bg-[var(--kn-border-strong)] block" />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {isFullscreen && (
              <button
                type="button"
                aria-label="戻る"
                onClick={onClose}
                className="w-9 h-9 -ml-1 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            )}
            <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate min-w-0">
              {titleText}
            </h4>
          </div>
          <button
            type="button"
            aria-label="閉じる"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors kn-press smooth-tap"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (isFullscreen) {
    return (
      <div
        ref={headerDragZoneRef}
        {...headerHandlers}
        className="px-4 pt-[max(10px,var(--sat))] pb-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 flex items-center justify-between gap-2 select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="閉じる"
            onClick={onClose}
            className="w-9 h-9 -ml-1 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-5 h-5" />
          </button>
          <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">位置を共有</h4>
        </div>
        <button
          type="button"
          aria-label="閉じる"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
        >
          <AppIcon name="close" className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={headerDragZoneRef}
      {...headerHandlers}
      className="px-4 pt-2 pb-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] rounded-t-[24px] shrink-0 cursor-grab active:cursor-grabbing select-none"
    >
      <div className="flex justify-center mb-1">
        <button
          {...grabberProps}
          type="button"
          aria-label="シートサイズ切替"
          className="min-w-[84px] min-h-[36px] -my-2.5 flex items-center justify-center"
        >
          <span className="w-9 h-1 rounded-full bg-[var(--kn-border-strong)] block" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">
          位置を共有
        </h4>
        <button
          type="button"
          aria-label="閉じる"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
        >
          <AppIcon name="close" className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export interface TelegramAttachDockTab<T extends string = string> {
  id: T;
  label: string;
  icon: 'image' | 'folder' | 'pinOutline' | 'note';
}

interface TelegramAttachBottomDockProps<T extends string = 'gallery' | 'file' | 'location'> {
  activeTab: T;
  onSelectTab: (tab: T) => void;
  onOpenAlbum: () => void;
  tabs?: ReadonlyArray<TelegramAttachDockTab<T>>;
}

const DEFAULT_DOCK_TABS: ReadonlyArray<TelegramAttachDockTab<'gallery' | 'file' | 'location'>> = [
  { id: 'gallery', label: 'ギャラリー', icon: 'image' },
  { id: 'file', label: 'ファイル', icon: 'folder' },
  { id: 'location', label: '位置', icon: 'pinOutline' },
];

/**
 * Floating white capsule 3-tab dock across Gallery / File / Location (or Article) tabs.
 */
export function TelegramAttachBottomDock<T extends string = 'gallery' | 'file' | 'location'>({
  activeTab,
  onSelectTab,
  onOpenAlbum,
  tabs,
}: TelegramAttachBottomDockProps<T>) {
  const resolvedTabs = (tabs ?? DEFAULT_DOCK_TABS) as ReadonlyArray<TelegramAttachDockTab<T>>;

  return (
    <div
      data-attach-dock
      className="absolute left-1/2 -translate-x-1/2 bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] z-[430] w-[min(calc(100%-24px),320px)] px-1.5 py-1 rounded-full bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[0_4px_18px_rgba(25,31,40,0.12)] grid grid-cols-3 gap-1"
    >
      {resolvedTabs.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (active && tab.id === 'gallery') {
                onOpenAlbum();
              } else {
                onSelectTab(tab.id);
              }
            }}
            className={`py-1 px-2 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors kn-press smooth-tap ${
              active
                ? 'bg-[var(--brand-soft)] text-[var(--kn-brand)] font-bold'
                : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] font-semibold'
            }`}
          >
            <AppIcon name={tab.icon} className="w-[18px] h-[18px] shrink-0" />
            <span className="text-[11px] leading-tight whitespace-nowrap">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface TelegramGalleryPanelProps {
  stagedPhotos: StagedGalleryPhoto[];
  deviceGalleryPhotos: DeviceGalleryPhotoItem[];
  loadingGallery: boolean;
  loadingMoreGallery?: boolean;
  hasMoreGallery?: boolean;
  totalGalleryCount?: number;
  partialGalleryAccess?: boolean;
  onLoadMoreGallery?: () => void;
  permissionRequired: boolean;
  cameraReady: boolean;
  bindVideo: (el: HTMLVideoElement | null) => void;
  onCaptureCamera: () => void;
  onRequestGalleryAccess: () => void;
  onOpenAlbum: () => void;
  onRemoveStagedPhoto: (id: string) => void;
  onToggleDevicePhoto: (photo: DeviceGalleryPhotoItem) => void;
  recentImages?: RecentGalleryThumb[];
  qualityMode?: MediaQualityMode;
  onChangeQualityMode?: (mode: MediaQualityMode) => void;
  groupPhotos?: boolean;
  onChangeGroupPhotos?: (next: boolean) => void;
  caption?: string;
  onChangeCaption?: (val: string) => void;
  uploading: boolean;
  uploadError: string | null;
  onSend: () => void;
  showChatControls?: boolean;
  sendSummaryLabel?: string;
}

/**
 * Telegram-style 3-column square gallery grid with numbered blue selection badges
 * (tokenized from legacy bg-[#3182F6] to --kn-brand) and a single bottom caption +
 * send bar shown when photos are selected.
 */
export function TelegramGalleryPanel({
  stagedPhotos,
  deviceGalleryPhotos,
  loadingGallery,
  loadingMoreGallery = false,
  hasMoreGallery = false,
  partialGalleryAccess = false,
  onLoadMoreGallery,
  permissionRequired,
  cameraReady,
  bindVideo,
  onCaptureCamera,
  onRequestGalleryAccess,
  onOpenAlbum,
  onRemoveStagedPhoto,
  onToggleDevicePhoto,
  recentImages = [],
  qualityMode = 'standard',
  onChangeQualityMode,
  groupPhotos = true,
  onChangeGroupPhotos,
  caption = '',
  onChangeCaption,
  uploading,
  uploadError,
  onSend,
  showChatControls = true,
  sendSummaryLabel,
}: TelegramGalleryPanelProps) {
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = React.useRef<HTMLDivElement | null>(null);
  const customStaged = React.useMemo(
    () => stagedPhotos.filter((item) => !item.id.startsWith('dev_')),
    [stagedPhotos]
  );
  const stagedIndexMap = React.useMemo(() => {
    const map = new Map<string, number>();
    stagedPhotos.forEach((p, idx) => map.set(p.id, idx));
    return map;
  }, [stagedPhotos]);
  const showEmptyHint =
    !loadingGallery &&
    !permissionRequired &&
    deviceGalleryPhotos.length === 0 &&
    customStaged.length === 0 &&
    recentImages.length === 0;

  React.useEffect(() => {
    if (!hasMoreGallery || loadingMoreGallery || !onLoadMoreGallery) return;
    const root = scrollContainerRef.current;
    const sentinel = loadMoreSentinelRef.current;
    if (!root || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMoreGallery();
        }
      },
      { root, rootMargin: '480px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreGallery, loadingMoreGallery, onLoadMoreGallery, deviceGalleryPhotos.length]);

  const handleGalleryScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (!hasMoreGallery || loadingMoreGallery || !onLoadMoreGallery) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 520) {
      onLoadMoreGallery();
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--kn-surface)]">
      {!loadingGallery && deviceGalleryPhotos.length === 0 && permissionRequired && (
        <div className="px-3.5 py-2 pt-4 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[12px] text-[var(--kn-text-secondary)] truncate">
            端末の写真を表示するには許可が必要です
          </span>
          <button
            type="button"
            onClick={onRequestGalleryAccess}
            className="shrink-0 px-3 py-1.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap kn-press smooth-tap"
          >
            許可する
          </button>
        </div>
      )}

      {!loadingGallery && partialGalleryAccess && (
        <div className="px-3.5 py-2 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[12px] text-[var(--kn-text-secondary)] truncate">
            選択された写真のみ表示中
          </span>
          <button
            type="button"
            onClick={onRequestGalleryAccess}
            className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold whitespace-nowrap kn-press smooth-tap"
          >
            すべての写真を表示
          </button>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleGalleryScroll}
        style={{ containerType: 'inline-size' }}
        className={`flex-1 min-h-0 overflow-y-auto no-scrollbar ${
          stagedPhotos.length > 0 ? 'pb-2' : 'pb-[calc(76px+var(--sab))]'
        }`}
      >
        <div
          className="grid grid-cols-3 gap-[2px]"
          style={{ gridAutoRows: 'calc((100cqw - 4px) / 3)' }}
        >
          <button
            type="button"
            onClick={onCaptureCamera}
            aria-label="カメラで撮影"
            className="row-span-2 relative w-full h-full overflow-hidden bg-[var(--kn-text-primary)] text-[var(--kn-brand-ink)] block p-0 kn-press smooth-tap"
          >
            <video
              ref={bindVideo}
              autoPlay
              playsInline
              muted
              className={`block w-full h-full object-cover transition-opacity duration-150 ${
                cameraReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {cameraReady ? (
              <span className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-black/40 flex items-center justify-center">
                <AppIcon name="camera" className="w-[18px] h-[18px] text-[var(--kn-brand-ink)]" />
              </span>
            ) : (
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-white/90">
                <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
                  <AppIcon name="camera" className="w-5 h-5 text-[var(--kn-brand-ink)]" />
                </span>
                <span className="text-[11px] font-semibold">カメラ</span>
              </span>
            )}
          </button>

          {customStaged.map((item) => {
            const orderIdx = stagedIndexMap.get(item.id) ?? -1;
            return (
              <button
                key={item.id}
                type="button"
                aria-label="選択を解除"
                onClick={() => onRemoveStagedPhoto(item.id)}
                className="aspect-square w-full relative overflow-hidden bg-[var(--kn-surface-subtle)] kn-press smooth-tap"
              >
                <Image
                  src={item.previewUrl}
                  alt={item.file.name}
                  fill
                  unoptimized
                  sizes="(max-width: 640px) 34vw, 220px"
                  className="object-cover scale-[0.94] rounded-[4px] transition-transform duration-150"
                />
                <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-num tabular-nums text-[12px] font-bold border-[1.5px] border-[var(--kn-surface)] flex items-center justify-center shadow">
                  {orderIdx >= 0 ? orderIdx + 1 : 1}
                </span>
              </button>
            );
          })}

          {deviceGalleryPhotos.map((photo) => {
            const stagedIdx = stagedIndexMap.get(`dev_${photo.id}`) ?? -1;
            const isSelected = stagedIdx >= 0;
            const isVideo = photo.mimeType.startsWith('video/');
            return (
              <button
                key={photo.id}
                type="button"
                onClick={() => onToggleDevicePhoto(photo)}
                style={{ contentVisibility: 'auto', containIntrinsicSize: '120px 120px' }}
                className="aspect-square w-full relative overflow-hidden bg-[var(--kn-surface-subtle)] kn-press smooth-tap"
              >
                <Image
                  src={photo.previewUrl}
                  alt={photo.fileName}
                  fill
                  unoptimized
                  sizes="(max-width: 640px) 34vw, 220px"
                  className={`object-cover transition-transform duration-150 ${
                    isSelected ? 'scale-[0.94] rounded-[4px]' : ''
                  }`}
                />
                <span
                  className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full font-num tabular-nums text-[12px] font-bold flex items-center justify-center shadow ${
                    isSelected
                      ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] border-[1.5px] border-[var(--kn-surface)]'
                      : 'border-[1.5px] border-white/90 bg-black/25'
                  }`}
                >
                  {isSelected ? stagedIdx + 1 : null}
                </span>
                {isVideo && (
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white font-num text-[11px] font-semibold">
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
                  className="aspect-square w-full relative overflow-hidden bg-[var(--kn-surface-subtle)] kn-press smooth-tap"
                >
                  <Image
                    src={img.previewUrl}
                    alt={img.label}
                    fill
                    unoptimized
                    sizes="(max-width: 640px) 34vw, 220px"
                    className="object-cover"
                  />
                </button>
              ) : null
            )}
        </div>

        {(hasMoreGallery || loadingMoreGallery) && (
          <div ref={loadMoreSentinelRef} className="py-3 flex items-center justify-center">
            {loadingMoreGallery ? (
              <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                写真を読み込み中...
              </span>
            ) : (
              <button
                type="button"
                onClick={onLoadMoreGallery}
                className="px-3.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[11px] font-semibold kn-press smooth-tap"
              >
                さらに読み込む
              </button>
            )}
          </div>
        )}

        {showEmptyHint && (
          <div className="px-4 py-4">
            <EmptyStateCard
              icon="image"
              title="端末の写真またはアルバムから選択できます"
              borderless
              className="!py-6"
              action={
                <button
                  type="button"
                  onClick={onOpenAlbum}
                  className="kn-btn-secondary kn-press px-3.5 py-1.5 rounded-[var(--kn-radius-sm)] text-[12px] font-semibold inline-flex items-center gap-1.5 smooth-tap"
                >
                  <AppIcon name="image" className="w-3.5 h-3.5" />
                  <span>アルバムを開く</span>
                </button>
              }
            />
          </div>
        )}
      </div>

      {stagedPhotos.length > 0 && (
        <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">
          {uploadError && (
            <div
              role="alert"
              className="px-3 pt-2 pb-1 text-[11px] font-semibold text-[var(--kn-status-danger)] flex items-center justify-between gap-2"
            >
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] leading-snug">{uploadError}</span>
              <button
                type="button"
                disabled={uploading}
                onClick={onSend}
                className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold text-[11px] kn-press smooth-tap"
              >
                再試行
              </button>
            </div>
          )}
          <div className="px-3 py-2 flex items-center gap-1.5">
            {showChatControls && onChangeQualityMode && (
              <button
                type="button"
                onClick={() => onChangeQualityMode(qualityMode === 'standard' ? 'hd' : 'standard')}
                className={`shrink-0 h-9 px-2.5 rounded-full text-[12px] font-semibold transition-colors kn-press smooth-tap ${
                  qualityMode === 'hd'
                    ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                }`}
              >
                {qualityMode === 'hd' ? '高画質' : '標準'}
              </button>
            )}
            {showChatControls && stagedPhotos.length >= 2 && onChangeGroupPhotos && (
              <button
                type="button"
                aria-pressed={groupPhotos}
                onClick={() => onChangeGroupPhotos(!groupPhotos)}
                className={`shrink-0 h-9 px-2.5 rounded-full text-[12px] font-semibold transition-colors kn-press smooth-tap ${
                  groupPhotos
                    ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                }`}
              >
                まとめて
              </button>
            )}
            {showChatControls && onChangeCaption ? (
              <input
                type="text"
                value={caption}
                onChange={(e) => onChangeCaption(e.target.value)}
                placeholder="キャプションを追加..."
                className="kn-input flex-1 min-w-0 h-9 !rounded-full px-3 text-[13px]"
              />
            ) : (
              <div className="flex-1 min-w-0 px-1 font-num text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                {sendSummaryLabel ?? `${stagedPhotos.length}枚を選択中`}
              </div>
            )}
            <button
              type="button"
              disabled={uploading}
              onClick={onSend}
              aria-label="写真を送信"
              className="w-9 h-9 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center shrink-0 relative disabled:opacity-40 kn-press smooth-tap"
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
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] border-[1.5px] border-[var(--kn-surface)] font-num tabular-nums text-[11px] font-bold flex items-center justify-center">
                {stagedPhotos.length}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
