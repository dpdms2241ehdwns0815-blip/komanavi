'use client';

import { useState } from 'react';
import { ChatPhotoLightbox } from '@/components/chat/ChatPhotoLightbox';
import { TelegramAttachBottomDock, TelegramAttachSheetHeader, TelegramGalleryPanel } from '@/components/chat/TelegramGalleryPanel';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import {
  CampusMapAdapter,
  resolveConfiguredMapProvider,
  type MapProvider,
} from '@/components/map/CampusMapAdapter';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { ChatMessageContextMenu, type ChatContextMenuAction } from '@/components/chat/ChatMessageContextMenu';
import { ChatLocationPicker } from '@/components/chat/ChatLocationPicker';
import { ChatInviteModal } from '@/components/chat/ChatInviteModal';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { resolveChatMediaDisplayUrl } from '@/hooks/useResolvedChatMediaUrls';
import { formatFileSizeLabel } from '@/lib/chatMediaService';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { prepareStagedChatPhoto } from '@/lib/media/chatCameraHelper';
import { buildGoogleMapsDirectionsUrl, openExternalMapUrl } from '@/lib/externalMapLinks';
import { getFileExtensionBadge } from '@/lib/recentChatFiles';
import { buildMeetupText } from '@/lib/meetupMessage';
import { blockAuthorRemote } from '@/lib/liveSocialService';
import { submitChatSafetyReport } from '@/lib/komanaviService';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import type { ChatMediaType } from '@/types/komanavi';
import Image from 'next/image';
import type { RichChatThreadViewProps } from '@/components/RichChatThreadView';
import { ChatThreadDetailOverlay, type ChatThreadOverlayState } from '@/components/chat/ChatThreadDetailOverlay';

export function ChatThreadOverlays({
  props,
  state,
}: { props: RichChatThreadViewProps; state: ChatThreadOverlayState }) {
  const { bindVideo, canManagePinnedAnnouncement, closeImagePreview, composerFocusRef, confirmImagePreview, contextMenuMsgId, defaultMapCenter, deviceGalleryPhotos, drawerFiles, drawerInviteOpen, drawerVoices, fileInputRef, galleryPermissionRequired, groupStagedPhotos, getReplyPreviewText, handleCaptureTgCameraFrame, handleSendPendingPhoto, handleSendTgPhotos, handleToggleTgDevicePhoto, hasMoreGallery, imagePreviewTask, loadingGallery, loadingMoreGallery, loadMoreGalleryPhotos, localMessages, mapPickerOpen, mapPickerSheet, meetupViewerMapRef, meetupViewerSheet, myReactions, normalizeReactionEmoji, openImagePreview, openMediaBubble, partialGalleryAccess, pendingPhoto, pendingQualityMode, photoUploadError, pickedPin, pickedPinLabel, QUICK_REACTIONS, requestGalleryAccess, resolvedMediaMap, setContextMenuMsgId, setCustomSpotDraft, setDrawerInviteOpen, setDrawerOpen, setGroupStagedPhotos, setLocallyBlockedIds, setMapPickerOpen, setPendingPhoto, setPendingQualityMode, setPickedPin, setPickedPinLabel, setPinnedAnnouncementMessage, setReplyTarget, setSpotDrawerOpen, setTgAttachTab, setTgCaption, setTgStagedPhotos, setViewer, setViewingMeetupPin, startVoiceRecording, tgAttachSheet, tgAttachTab, tgCameraReady, tgCaption, tgPhotoInputRef, tgStagedPhotos, tgStagedUploadError, toggleReaction, totalGalleryCount, uploading, viewer, viewingMeetupPin } = state;
  const [mapPickerEngine, setMapPickerEngine] = useState<MapProvider>(() => resolveConfiguredMapProvider());
  const [meetupViewerMapEngine, setMeetupViewerMapEngine] = useState<MapProvider>(() => resolveConfiguredMapProvider());
  const [locationAttachEngine, setLocationAttachEngine] = useState<MapProvider>(() => resolveConfiguredMapProvider());

  const isNativeMapPicker = mapPickerEngine === 'google-native';
  const effectiveMapPickerFullscreen = mapPickerSheet.isFullscreen || isNativeMapPicker;
  const isNativeMeetupViewer = meetupViewerMapEngine === 'google-native';
  const effectiveMeetupViewerFullscreen = meetupViewerSheet.isFullscreen || isNativeMeetupViewer;
  const isNativeLocationAttach = tgAttachTab === 'location' && locationAttachEngine === 'google-native';

  return (
    <>
      {/* Photo Preview & Quality Sheet (Apple x Setlog Clean Sheet — Permanent Photo) */}
      {pendingPhoto && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex flex-col justify-between px-4 pt-[max(0.75rem,var(--sat))] pb-[max(1rem,var(--sab))]">
            <div className="flex items-center justify-between gap-2 py-1 min-w-0">
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                aria-label="閉じる"
                className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
              <span className="text-[14px] font-bold tracking-tight text-[var(--kn-text-primary)] truncate min-w-0">写真を確認・送信</span>
              <button
                type="button"
                onClick={() =>
                  void openImagePreview(
                    pendingPhoto.file,
                    async (edited) => {
                      const nextFile = edited[0];
                      if (!nextFile) return;
                      const prevPreviewUrl = pendingPhoto.previewUrl;
                      const staged = await prepareStagedChatPhoto(nextFile, 'edit');
                      setPendingPhoto({
                        file: staged.file,
                        previewUrl: staged.previewUrl,
                        width: staged.width,
                        height: staged.height,
                      });
                      if (prevPreviewUrl && prevPreviewUrl !== staged.previewUrl && prevPreviewUrl.startsWith('blob:')) {
                        setTimeout(() => {
                          try {
                            URL.revokeObjectURL(prevPreviewUrl);
                          } catch {
                            // Ignore revoke failures
                          }
                        }, 1_000);
                      }
                    },
                    {
                      title: '写真の調整',
                      defaultAspect: 'original',
                      defaultMaxSide: pendingQualityMode === 'hd' ? 1920 : 1280,
                      confirmLabel: '適用',
                    }
                  )
                }
                className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 kn-press smooth-tap"
              >
                編集
              </button>
            </div>
            <div className="flex-1 my-3 rounded-[24px] overflow-hidden flex items-center justify-center bg-[var(--kn-surface-subtle)] p-3">
              <Image
                src={pendingPhoto.previewUrl}
                alt="送信写真"
                width={960}
                height={960}
                unoptimized
                className="w-auto h-auto max-h-full max-w-full object-contain rounded-[18px]"
              />
            </div>
            <div className="space-y-3">
              {/* 2-Tier WebP Quality Selector (Apple Segmented Style) */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[18px] bg-[var(--kn-surface-subtle)]">
                {(
                  [
                    { id: 'standard' as const, label: '標準画質', sub: '最大200KB · 軽量' },
                    { id: 'hd' as const, label: '高画質', sub: '最大500KB · 板書向け' },
                  ] as const
                ).map((q) => {
                  const selected = pendingQualityMode === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setPendingQualityMode(q.id)}
                      className={`min-h-[44px] py-2 px-3 rounded-[var(--kn-radius-sm)] text-left transition kn-press ${
                        selected
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                          : 'bg-transparent text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-bold leading-tight">{q.label}</span>
                        {selected && (
                          <span className="w-4 h-4 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold flex items-center justify-center shrink-0">
                            ✓
                          </span>
                        )}
                      </div>
                      <div className="font-num text-[11px] mt-0.5 text-[var(--kn-text-muted)]">
                        {q.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
              {photoUploadError && (
                <div role="alert" className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)] flex items-center justify-between gap-2">
                  <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{photoUploadError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSendPendingPhoto()}
                    className="shrink-0 px-3 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold text-[11px] kn-press smooth-tap"
                  >
                    再試行
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleSendPendingPhoto()}
                className="kn-btn-primary kn-press w-full h-[50px] text-[15px] smooth-tap disabled:opacity-60"
              >
                {uploading ? '送信中...' : '送信する'}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Fullscreen Photo & Album Lightbox (isolated pinch/double-tap zoom — never zooms app viewport) */}
      {viewer && (
        <ModalPortal>
          <ChatPhotoLightbox
            items={viewer.items}
            initialIndex={viewer.initialIndex}
            onClose={() => setViewer(null)}
          />
        </ModalPortal>
      )}

      {/* Telegram-Style Half-Screen Unified Attachment Sheet with Solid White Floating Islands */}
      {tgAttachTab && (
        <ModalPortal>
          <div
            ref={tgAttachSheet.overlayRef}
            className={getExpandableSheetOverlayClass(tgAttachSheet.isFullscreen, 'z-50')}
          >
            <div
              onClick={tgAttachSheet.animateClose}
              data-native-map-scrim={isNativeLocationAttach ? 'true' : undefined}
              className="absolute inset-0 kn-overlay-scrim anim-fade"
            />
            <div
              ref={tgAttachSheet.sheetRef}
              {...(isNativeLocationAttach ? {} : tgAttachSheet.bodyHandlers)}
              data-native-map-scope={isNativeLocationAttach ? 'true' : undefined}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(
                tgAttachSheet.isFullscreen,
                tgAttachSheet.hasSheetInteracted,
                'kn-attach-size rounded-t-[24px]'
              )}${isNativeLocationAttach ? ' !bg-transparent' : ''} shadow-2xl`}
            >
              <TelegramAttachSheetHeader
                activeTab={tgAttachTab}
                selectedCount={tgStagedPhotos.length}
                isFullscreen={tgAttachSheet.isFullscreen}
                grabberProps={tgAttachSheet.grabberProps}
                headerDragZoneRef={tgAttachSheet.headerDragZoneRef}
                headerHandlers={tgAttachSheet.headerHandlers}
                onOpenAlbum={() => tgPhotoInputRef.current?.click()}
                onClose={tgAttachSheet.animateClose}
              />

              <div
                ref={tgAttachSheet.scrollRef}
                className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${
                  isNativeLocationAttach
                    ? 'bg-transparent'
                    : tgAttachTab === 'file'
                      ? 'bg-[var(--kn-bg)]'
                      : 'bg-[var(--kn-surface)]'
                }`}
              >
                {tgAttachTab === 'gallery' && (
                  <TelegramGalleryPanel
                    stagedPhotos={tgStagedPhotos}
                    deviceGalleryPhotos={deviceGalleryPhotos}
                    loadingGallery={loadingGallery}
                    loadingMoreGallery={loadingMoreGallery}
                    hasMoreGallery={hasMoreGallery}
                    totalGalleryCount={totalGalleryCount}
                    partialGalleryAccess={partialGalleryAccess}
                    onLoadMoreGallery={() => void loadMoreGalleryPhotos()}
                    permissionRequired={galleryPermissionRequired}
                    cameraReady={tgCameraReady}
                    bindVideo={bindVideo}
                    onCaptureCamera={handleCaptureTgCameraFrame}
                    onRequestGalleryAccess={() => void requestGalleryAccess()}
                    onOpenAlbum={() => tgPhotoInputRef.current?.click()}
                    onRemoveStagedPhoto={(id) =>
                      setTgStagedPhotos((prev) => prev.filter((p) => p.id !== id))
                    }
                    onToggleDevicePhoto={(photo) => void handleToggleTgDevicePhoto(photo)}
                    recentImages={localMessages
                      .filter((m) => m.mediaType === 'image' && m.mediaUrl)
                      .slice(-9)
                      .reverse()
                      .map((m) => ({
                        id: `hist-${m.id}`,
                        previewUrl: resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap) ?? null,
                        label: m.fileName || '共有済み写真',
                        onSelect: () => {
                          setTgAttachTab(null);
                          void openMediaBubble(m);
                        },
                      }))}
                    qualityMode={pendingQualityMode}
                    onChangeQualityMode={setPendingQualityMode}
                    groupPhotos={groupStagedPhotos}
                    onChangeGroupPhotos={setGroupStagedPhotos}
                    caption={tgCaption}
                    onChangeCaption={setTgCaption}
                    uploading={uploading}
                    uploadError={tgStagedUploadError}
                    onSend={() => void handleSendTgPhotos()}
                  />
                )}

                {tgAttachTab === 'file' && (
                  <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar p-3 pb-[calc(76px+var(--sab))] gap-3">
                    <div className="rounded-[18px] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTgAttachTab(null);
                          fileInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition kn-press smooth-tap"
                      >
                        <div className="w-10 h-10 rounded-[12px] bg-[var(--kn-badge-green-bg)] text-[var(--kn-badge-green-ink)] flex items-center justify-center shrink-0">
                          <AppIcon name="folder" className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">端末のファイル</div>
                          <div className="font-num text-[12px] text-[var(--kn-text-muted)] truncate">PDF · Office資料 · ZIP（最大25MB）</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPendingQualityMode('hd');
                          tgPhotoInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition kn-press smooth-tap"
                      >
                        <div className="w-10 h-10 rounded-[12px] bg-[var(--kn-badge-amber-bg)] text-[var(--kn-badge-amber-ink)] flex items-center justify-center shrink-0">
                          <AppIcon name="image" className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">ギャラリー</div>
                          <div className="text-[12px] text-[var(--kn-text-muted)] truncate">写真・動画を高画質で送信</div>
                        </div>
                      </button>

                      {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && (
                        <button
                          type="button"
                          onClick={() => {
                            setTgAttachTab(null);
                            void startVoiceRecording();
                          }}
                          className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition kn-press smooth-tap"
                        >
                          <div className="w-10 h-10 rounded-[12px] bg-[var(--kn-badge-blue-bg)] text-[var(--kn-brand)] flex items-center justify-center shrink-0">
                            <AppIcon name="mic" className="w-5 h-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">ボイスメッセージを録音</div>
                            <div className="text-[12px] text-[var(--kn-text-muted)] truncate">その場で録音してトークへ送信</div>
                          </div>
                        </button>
                      )}
                    </div>

                    {/* Recent Files Section */}
                    <div className="flex-1 flex flex-col rounded-[18px] bg-[var(--kn-surface)] p-3.5 space-y-2">
                      <div className="text-[13px] font-bold text-[var(--kn-brand)] px-1">最近のファイル</div>
                      {(() => {
                        const roomRecent: Array<{
                          id: string;
                          name: string;
                          size: number;
                          mimeType: string;
                          mediaType: ChatMediaType;
                          mediaUrl?: string;
                        }> = [];
                        for (const m of [...drawerFiles, ...drawerVoices].slice(-12).reverse()) {
                          const name = m.fileName || m.text.replace(/^\[.*?\]\s*/, '') || '共有ファイル';
                          const size = m.fileSize ?? 0;
                          if (roomRecent.some((g) => g.name === name && g.size === size)) continue;
                          roomRecent.push({
                            id: m.id,
                            name,
                            size,
                            mimeType: m.mimeType || 'application/octet-stream',
                            mediaType: (m.mediaType ?? 'file') as ChatMediaType,
                            mediaUrl: resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap),
                          });
                        }
                        const mergedRecent = roomRecent;
                        if (mergedRecent.length === 0) {
                          return (
                            <EmptyStateCard
                              icon="folder"
                              title="最近のファイルはありません"
                              borderless
                              className="flex-1 flex flex-col items-center justify-center !py-8"
                            />
                          );
                        }
                        return (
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
                                    props.onSendMessage({
                                      from: 'me',
                                      text: `[ファイル] ${rf.name}`,
                                      mediaType: rf.mediaType,
                                      mediaUrl: rf.mediaUrl,
                                      fileName: rf.name,
                                      fileSize: rf.size,
                                      mimeType: rf.mimeType,
                                      viewMode: 'keep',
                                      maxViews: null,
                                    });
                                    setTgAttachTab(null);
                                  }}
                                  className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[var(--kn-surface-subtle)] rounded-xl transition kn-press smooth-tap"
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
                        );
                      })()}
                    </div>
                  </div>
                )}

                {tgAttachTab === 'location' && (
                  <ChatLocationPicker
                    center={defaultMapCenter}
                    pin={pickedPin}
                    label={pickedPinLabel}
                    setPin={setPickedPin}
                    setLabel={setPickedPinLabel}
                    isFullscreen={tgAttachSheet.isFullscreen}
                    hasBottomDock
                    onEngineChange={setLocationAttachEngine}
                    send={() => {
                      const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                      props.onSendMessage({ from: 'me', text, mediaType: 'text' });
                      setPickedPinLabel('');
                      setCustomSpotDraft('');
                      setTgAttachTab(null);
                      setSpotDrawerOpen(false);
                    }}
                  />
                )}

                {!(tgAttachTab === 'gallery' && tgStagedPhotos.length > 0) && (
                  <TelegramAttachBottomDock
                    activeTab={tgAttachTab}
                    onSelectTab={setTgAttachTab}
                    onOpenAlbum={() => tgPhotoInputRef.current?.click()}
                  />
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaNavi Map Meetup Pin Picker Modal (Unlimited pan/zoom across map; close via ✕) */}
      {mapPickerOpen && (
        <ModalPortal>
          <div
            ref={mapPickerSheet.overlayRef}
            className={getExpandableSheetOverlayClass(effectiveMapPickerFullscreen, 'z-50')}
          >
            {!isNativeMapPicker && (
              <div onClick={mapPickerSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            )}
            <div
              ref={mapPickerSheet.sheetRef}
              {...(isNativeMapPicker ? {} : mapPickerSheet.bodyHandlers)}
              data-no-chapter-swipe="strict"
              className={
                isNativeMapPicker
                  ? 'relative min-h-0 w-full max-w-full h-full max-h-full bg-transparent rounded-none border-0 flex flex-col overflow-hidden'
                  : `${getExpandableSheetFrameClass(mapPickerSheet.isFullscreen, mapPickerSheet.hasSheetInteracted, 'kn-attach-size')} p-4 space-y-2.5 shadow-2xl`
              }
            >
              <div
                ref={mapPickerSheet.headerDragZoneRef}
                {...(isNativeMapPicker ? {} : mapPickerSheet.headerHandlers)}
                className={
                  isNativeMapPicker
                    ? 'shrink-0 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] px-4 pt-[max(10px,var(--sat))] pb-2.5 select-none'
                    : 'shrink-0 cursor-grab active:cursor-grabbing select-none'
                }
              >
                {!isNativeMapPicker && (
                  <SheetGrabberBar grabberProps={mapPickerSheet.grabberProps} isFullscreen={mapPickerSheet.isFullscreen} />
                )}
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-[14px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                      <AppIcon name="pin" className="w-4 h-4 shrink-0" />
                      <span className="truncate">コマナビマップで待ち合わせ位置を指定</span>
                    </h4>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={isNativeMapPicker ? () => setMapPickerOpen(false) : mapPickerSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <ChatLocationPicker
                center={defaultMapCenter}
                pin={pickedPin}
                label={pickedPinLabel}
                setPin={setPickedPin}
                setLabel={setPickedPinLabel}
                isFullscreen={effectiveMapPickerFullscreen}
                hasBottomDock={false}
                onEngineChange={setMapPickerEngine}
                send={() => {
                  const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                  props.onSendMessage({ from: 'me', text, mediaType: 'text' });
                  setPickedPinLabel('');
                  setCustomSpotDraft('');
                  setMapPickerOpen(false);
                  setSpotDrawerOpen(false);
                }}
              />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Meetup Pin Viewer Modal (KomaNavi Map — vertical/pinch swipe pans/zooms map freely) */}
      {viewingMeetupPin && (
        <ModalPortal>
          <div
            ref={meetupViewerSheet.overlayRef}
            className={getExpandableSheetOverlayClass(effectiveMeetupViewerFullscreen, 'z-50')}
          >
            {!isNativeMeetupViewer && (
              <div onClick={meetupViewerSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            )}
            <div
              ref={meetupViewerSheet.sheetRef}
              {...(isNativeMeetupViewer ? {} : meetupViewerSheet.bodyHandlers)}
              data-no-chapter-swipe="strict"
              className={
                isNativeMeetupViewer
                  ? 'relative min-h-0 w-full max-w-full h-full max-h-full bg-transparent rounded-none border-0 flex flex-col overflow-hidden'
                  : `${getExpandableSheetFrameClass(meetupViewerSheet.isFullscreen, meetupViewerSheet.hasSheetInteracted, 'h-[76dvh]')} p-4 space-y-3 shadow-2xl`
              }
            >
              <div
                ref={meetupViewerSheet.headerDragZoneRef}
                {...(isNativeMeetupViewer ? {} : meetupViewerSheet.headerHandlers)}
                className={
                  isNativeMeetupViewer
                    ? 'shrink-0 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] px-4 pt-[max(10px,var(--sat))] pb-2.5 select-none'
                    : 'shrink-0 cursor-grab active:cursor-grabbing select-none'
                }
              >
                {!isNativeMeetupViewer && (
                  <SheetGrabberBar grabberProps={meetupViewerSheet.grabberProps} isFullscreen={meetupViewerSheet.isFullscreen} />
                )}
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[var(--kn-text-muted)] flex items-center gap-1">
                      <AppIcon name="pin" className="w-3 h-3" />
                      <span>待ち合わせスポット</span>
                    </div>
                    <h4 className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">{viewingMeetupPin.label}</h4>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={isNativeMeetupViewer ? () => setViewingMeetupPin(null) : meetupViewerSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={meetupViewerSheet.scrollRef}
                className={
                  isNativeMeetupViewer
                    ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent'
                    : 'flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto no-scrollbar'
                }
              >
                <div
                  data-native-map-modal="true"
                  data-no-sheet-drag="true"
                  data-no-chapter-swipe="strict"
                  style={{ touchAction: 'none' }}
                  className={
                    isNativeMeetupViewer
                      ? 'relative flex-1 min-h-0 w-full overflow-hidden bg-transparent'
                      : `relative w-full rounded-2xl overflow-hidden border border-[var(--kn-border-subtle)] ${
                          meetupViewerSheet.isFullscreen ? 'flex-1 min-h-[320px]' : 'h-[268px]'
                        }`
                  }
                >
                  <div className="absolute inset-0">
                    <CampusMapAdapter
                      ref={meetupViewerMapRef}
                      provider="osm"
                      center={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                      totalRadiusMeters={0}
                      campusEdgeRadiusMeters={0}
                      radiusMeters={0}
                      pins={[]}
                      activePinId={null}
                      pickerPin={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                      pickerLabel={viewingMeetupPin.label}
                      freeZoom
                      initialZoom={16}
                      active
                      transparencyMode="modal"
                      onEngineChange={setMeetupViewerMapEngine}
                    />
                  </div>
                  <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1.5">
                    <button
                      type="button"
                      aria-label="ピン位置へ戻る"
                      onClick={() => meetupViewerMapRef.current?.panTo(viewingMeetupPin.lat, viewingMeetupPin.lng)}
                      className="w-9 h-9 rounded-full bg-surface-card/95 border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] shadow-md flex items-center justify-center kn-press smooth-tap"
                    >
                      <AppIcon name="pin" className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="マップを拡大"
                      onClick={() => meetupViewerMapRef.current?.zoomIn()}
                      className="w-9 h-9 rounded-full bg-surface-card/95 border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[15px] shadow-md flex items-center justify-center kn-press smooth-tap"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="マップを縮小"
                      onClick={() => meetupViewerMapRef.current?.zoomOut()}
                      className="w-9 h-9 rounded-full bg-surface-card/95 border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[15px] shadow-md flex items-center justify-center kn-press smooth-tap"
                    >
                      −
                    </button>
                  </div>
                </div>
                <div
                  className={
                    isNativeMeetupViewer
                      ? 'space-y-2 shrink-0 bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)] px-4 pt-3 pb-[max(14px,var(--sab))]'
                      : 'space-y-2 shrink-0 mt-auto'
                  }
                >
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const { lat, lng, label } = viewingMeetupPin;
                        const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
                        const queryText = encodeURIComponent(label || `${lat},${lng}`);
                        const externalUrl = isApple
                          ? `https://maps.apple.com/?ll=${lat},${lng}&q=${queryText}`
                          : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
                        openExternalMapUrl(externalUrl);
                      }}
                      className="min-h-[44px] py-2.5 px-2 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 kn-press smooth-tap"
                    >
                      <AppIcon name="map" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">地図アプリで開く</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const { lat, lng, label } = viewingMeetupPin;
                        const directionsUrl = buildGoogleMapsDirectionsUrl({
                          lat,
                          lng,
                          label,
                          travelMode: 'walking',
                        });
                        openExternalMapUrl(directionsUrl);
                      }}
                      className="kn-btn-primary kn-press min-h-[44px] py-2.5 px-2 rounded-[var(--kn-radius-md)] text-[12px] inline-flex items-center justify-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">経路案内</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingMeetupPin(null)}
                    className="w-full min-h-[40px] py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[12px] font-bold kn-press smooth-tap"
                  >
                    閉じる
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <ChatThreadDetailOverlay props={props} state={state} />

      {contextMenuMsgId && (() => {
        const m = localMessages.find((item) => item.id === contextMenuMsgId);
        if (!m) return null;
        const isMeMsg = m.from === 'me';
        const actions: ChatContextMenuAction[] = [
          ...(!props.isReadOnlyChannel
            ? [
                {
                  key: 'reply',
                  label: '返信',
                  icon: 'reply' as const,
                  onClick: () => {
                    setReplyTarget(m);
                    setContextMenuMsgId(null);
                    composerFocusRef.current?.();
                  },
                },
              ]
            : []),
          ...(canManagePinnedAnnouncement
            ? [
                {
                  key: 'announce',
                  label: 'お知らせに固定',
                  icon: 'pin' as const,
                  onClick: () => setPinnedAnnouncementMessage(m.text || getReplyPreviewText(m) || 'お知らせ', m.id),
                },
              ]
            : []),
          ...(isMeMsg && !props.isReadOnlyChannel && m.deliveryStatus !== 'sending' && props.onUnsendMessage
            ? [
                {
                  key: 'unsend',
                  label: '送信を取り消す',
                  icon: 'unsend' as const,
                  tone: 'danger' as const,
                  onClick: async () => {
                    setContextMenuMsgId(null);
                    const ok = await props.onUnsendMessage?.(m.id);
                    if (ok !== false) {
                      props.onToast?.('メッセージの送信を取り消しました');
                    }
                  },
                },
              ]
            : []),
          ...(!isMeMsg && m.senderId && props.userId
            ? [
                {
                  key: 'report',
                  label: '通報する',
                  icon: 'report' as const,
                  tone: 'danger' as const,
                  onClick: async () => {
                    try {
                      await submitChatSafetyReport({
                        reporterId: props.userId!,
                        targetUserId: m.senderId!,
                        universityId: props.universityId ?? '',
                        messageId: m.id,
                        messageText: m.text,
                      });
                      setContextMenuMsgId(null);
                    } catch (error) {
                      props.onToast?.(error instanceof Error ? error.message : '通報に失敗しました');
                    }
                  },
                },
                {
                  key: 'block',
                  label: 'ブロックする',
                  icon: 'block' as const,
                  tone: 'danger' as const,
                  onClick: async () => {
                    try {
                      if (props.onBlockUser) await props.onBlockUser(m.senderId!, m.senderName || props.partnerName);
                      else await blockAuthorRemote(props.userId!, props.universityId ?? '', m.senderName || props.partnerName, m.senderId);
                      setLocallyBlockedIds((prev) => (prev.includes(m.senderId!) ? prev : [...prev, m.senderId!]));
                      setContextMenuMsgId(null);
                      props.onBack();
                    } catch (error) {
                      props.onToast?.(error instanceof Error ? error.message : 'ブロックに失敗しました');
                    }
                  },
                },
              ]
            : []),
        ];
        const copyableText =
          m.text && !m.text.startsWith('[写真') && m.text !== 'メディアを送信しました'
            ? m.text
            : '';
        const normalizedMine = myReactions[m.id] ? normalizeReactionEmoji(myReactions[m.id]) : '';
        return (
          <ChatMessageContextMenu
            open
            isMe={isMeMsg}
            timestamp={m.time || undefined}
            reactions={QUICK_REACTIONS}
            activeReaction={normalizedMine}
            onSelectReaction={(em) => {
              toggleReaction(m.id, em);
              setContextMenuMsgId(null);
            }}
            copyText={copyableText}
            actions={actions}
            dataAttr={{ 'data-rich-context-menu': 'true' }}
            onToast={props.onToast}
            onClose={() => setContextMenuMsgId(null)}
          />
        );
      })()}

      {props.inviteCandidates && props.inviteCandidates.length > 0 && props.onInviteFriends && (
        <ChatInviteModal
          open={drawerInviteOpen}
          mode="invite"
          candidates={props.inviteCandidates}
          onClose={() => setDrawerInviteOpen(false)}
          onConfirmInvite={(picked) => {
            props.onInviteFriends?.(picked);
            setDrawerInviteOpen(false);
            setDrawerOpen(false);
          }}
        />
      )}

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}

    </>
  );
}
