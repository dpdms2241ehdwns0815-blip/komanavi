'use client';

import { WallpaperChoices } from '@/components/chat/WallpaperChoices';
import type { Dispatch, SetStateAction } from 'react';
import type { ImagePreviewPresetOptions } from '@/components/ImageUploadPreviewModal';
import { ChatPhotoLightbox } from '@/components/chat/ChatPhotoLightbox';
import { TelegramAttachBottomDock, TelegramAttachSheetHeader, TelegramGalleryPanel } from '@/components/chat/TelegramGalleryPanel';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import { CampusMapAdapter } from '@/components/map/CampusMapAdapter';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { ChatMessageContextMenu, type ChatContextMenuAction } from '@/components/chat/ChatMessageContextMenu';
import { ChatLocationPicker } from '@/components/chat/ChatLocationPicker';
import { ChatInviteModal } from '@/components/chat/ChatInviteModal';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { resolveChatMediaDisplayUrl } from '@/hooks/useResolvedChatMediaUrls';
import { backgroundName, processChatWallpaperFile, saveChatWallpaper } from '@/lib/chatWallpaper';
import { formatFileSizeLabel, getChatMediaSignedUrl } from '@/lib/chatMediaService';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { prepareStagedChatPhoto } from '@/lib/media/chatCameraHelper';
import { buildGoogleMapsDirectionsUrl, openExternalMapUrl } from '@/lib/externalMapLinks';
import { getFileExtensionBadge } from '@/lib/recentChatFiles';
import { buildMeetupText } from '@/lib/meetupMessage';
import { blockAuthorRemote } from '@/lib/liveSocialService';
import { submitChatSafetyReport } from '@/lib/komanaviService';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import type { ChatMediaType, CircleBadgeConfig } from '@/types/komanavi';
import Image from 'next/image';
import type { RichChatThreadViewProps } from '@/components/RichChatThreadView';

type StagedTelegramPhoto = { id: string; file: File; previewUrl: string; width?: number; height?: number };
type ChatThreadOverlayState = Record<string, any> & {
  openImagePreview: (
    rawFiles: File | File[] | FileList | null | undefined,
    onConfirm: (editedFiles: File[]) => void | Promise<void>,
    options?: ImagePreviewPresetOptions
  ) => Promise<void>;
  setTgStagedPhotos: Dispatch<SetStateAction<StagedTelegramPhoto[]>>;
  setLocallyBlockedIds: Dispatch<SetStateAction<string[]>>;
  setDrawerParticipantsExpanded: Dispatch<SetStateAction<boolean>>;
  drawerMediaImages: any[];
  drawerFiles: any[];
  drawerVoices: any[];
  drawerLinks: any[];
  drawerParticipants: any[];
  localMessages: any[];
  getReplyPreviewText: (target?: import('@/components/RichChatThreadView').UnifiedChatMessage | null) => string | undefined;
  normalizeReactionEmoji: (raw: string) => string;
  QUICK_REACTIONS: readonly string[];
};

export function ChatThreadOverlays({
  props,
  state,
}: { props: RichChatThreadViewProps; state: ChatThreadOverlayState }) {
  const { badgeEditing, badgeEnabled, badgeLabel, badgeTone, bindVideo, canManagePinnedAnnouncement, cancelDrawerSwipe, closeImagePreview, composerFocusRef, confirmImagePreview, contextMenuMsgId, defaultMapCenter, deleteConfirm, deviceGalleryPhotos, drawerAsideRef, drawerBackdropRef, drawerFiles, drawerInviteOpen, drawerLinks, drawerMediaImages, drawerMediaTab, drawerOpen, drawerParticipants, drawerParticipantsExpanded, drawerSettingsRef, drawerSwipeRef, drawerVoices, fileInputRef, galleryPermissionRequired, groupStagedPhotos, getReplyPreviewText, handleCaptureTgCameraFrame, handleSendPendingPhoto, handleSendTgPhotos, handleShareThread, handleToggleTgDevicePhoto, imagePreviewTask, loadingGallery, localMessages, mapPickerOpen, mapPickerSheet, meetupViewerMapRef, meetupViewerSheet, myReactions, normalizeReactionEmoji, openImagePreview, openMediaBubble, pendingPhoto, pendingQualityMode, photoUploadError, pickedPin, pickedPinLabel, playingVoiceId, QUICK_REACTIONS, renameDraft, renameEditing, requestGalleryAccess, resolvedMediaMap, setBadgeEditing, setBadgeEnabled, setBadgeLabel, setBadgeTone, setContextMenuMsgId, setCustomSpotDraft, setDeleteConfirm, setDrawerInviteOpen, setDrawerMediaTab, setDrawerOpen, setDrawerParticipantsExpanded, setGroupStagedPhotos, setLocallyBlockedIds, setMapPickerOpen, setPendingPhoto, setPendingQualityMode, setPickedPin, setPickedPinLabel, setPinnedAnnouncementMessage, setRenameDraft, setRenameEditing, setReplyTarget, setSpotDrawerOpen, setTgAttachTab, setTgCaption, setTgStagedPhotos, setViewer, setViewingMeetupPin, setWallpaperUrl, startVoiceRecording, tgAttachSheet, tgAttachTab, tgCameraReady, tgCaption, tgPhotoInputRef, tgStagedPhotos, tgStagedUploadError, toggleReaction, toggleVoicePlay, uploading, userScope, viewer, viewingMeetupPin, wallpaperInputRef, wallpaperUrl } = state;

  return (
    <>
      {/* Photo Preview & Quality Sheet (Apple x Setlog Clean Sheet — Permanent Photo) */}
      {pendingPhoto && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] text-ink-primary flex flex-col justify-between px-4 pt-3 pb-5">
            <div className="flex items-center justify-between py-1">
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-full bg-surface-subtle text-ink-primary flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
              <span className="text-[14px] font-bold tracking-tight text-ink-primary">写真を確認・送信</span>
              <button
                type="button"
                onClick={() =>
                  void openImagePreview(
                    pendingPhoto.file,
                    async (edited) => {
                      const nextFile = edited[0];
                      if (!nextFile) return;
                      const staged = await prepareStagedChatPhoto(nextFile, 'edit');
                      setPendingPhoto({
                        file: staged.file,
                        previewUrl: staged.previewUrl,
                        width: staged.width,
                        height: staged.height,
                      });
                    },
                    {
                      title: '写真の調整',
                      defaultAspect: 'original',
                      defaultMaxSide: pendingQualityMode === 'hd' ? 1920 : 1280,
                      confirmLabel: '適用',
                    }
                  )
                }
                className="px-2.5 py-1 rounded-full bg-surface-subtle hover:bg-surface-hover text-[11.5px] font-bold text-ink-primary smooth-tap"
              >
                サイズ・切り抜き
              </button>
            </div>
            <div className="flex-1 my-3 rounded-[24px] overflow-hidden flex items-center justify-center bg-[#F9FAFB] p-3">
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
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[18px] bg-surface-subtle">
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
                      className={`py-2 px-3 rounded-[12px] text-left transition ${
                        selected
                          ? 'bg-[#FFFFFF] text-ink-primary shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                          : 'bg-transparent text-[var(--kn-text-muted)] hover:text-ink-primary'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-bold leading-tight">{q.label}</span>
                        {selected && (
                          <span className="w-4 h-4 rounded-full bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold flex items-center justify-center shrink-0">
                            ✓
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] mt-0.5 text-[var(--kn-text-muted)]">
                        {q.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
              {photoUploadError && (
                <div role="alert" className="px-1 text-[12px] font-semibold text-[#BC1B2A] flex items-center justify-between gap-2">
                  <span className="truncate">{photoUploadError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSendPendingPhoto()}
                    className="shrink-0 px-3 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold text-[11px]"
                  >
                    再試行
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleSendPendingPhoto()}
                className="w-full h-[50px] rounded-[18px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[15px] font-bold smooth-tap disabled:opacity-60"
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
          <div ref={tgAttachSheet.overlayRef} className={getExpandableSheetOverlayClass(tgAttachSheet.isFullscreen, 'z-50')}>
            <div
              onClick={tgAttachSheet.animateClose}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div
              ref={tgAttachSheet.sheetRef}
              {...tgAttachSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(
                tgAttachSheet.isFullscreen,
                tgAttachSheet.hasSheetInteracted,
                `kn-attach-size rounded-t-[24px] ${
                  tgAttachTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
                }`
              )} shadow-2xl`}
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
                  tgAttachTab === 'file' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
                }`}
              >
                {tgAttachTab === 'gallery' && (
                  <TelegramGalleryPanel
                    stagedPhotos={tgStagedPhotos}
                    deviceGalleryPhotos={deviceGalleryPhotos}
                    loadingGallery={loadingGallery}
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
                          tgPhotoInputRef.current?.click();
                        }}
                        className="w-full px-4 py-3 hover:bg-[var(--kn-surface-subtle)] flex items-center gap-3 text-left transition smooth-tap"
                      >
                        <div className="w-10 h-10 rounded-[12px] bg-[#FFF2E2] text-[#D97706] flex items-center justify-center shrink-0">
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

                    {/* Recent Files Section */}
                    <div className="flex-1 flex flex-col rounded-[18px] bg-[var(--kn-surface)] p-3.5 space-y-2">
                      <div className="text-[13px] font-bold text-[#3182F6] px-1">最近のファイル</div>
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
                            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                              <div className="w-10 h-10 rounded-2xl bg-[var(--kn-bg)] flex items-center justify-center text-[var(--kn-text-muted)] mb-2">
                                <AppIcon name="folder" className="w-5 h-5" />
                              </div>
                              <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">最近のファイルはありません</div>
                            </div>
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
          <div ref={mapPickerSheet.overlayRef} className={getExpandableSheetOverlayClass(mapPickerSheet.isFullscreen, 'z-50')}>
            <div onClick={mapPickerSheet.animateClose} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              ref={mapPickerSheet.sheetRef}
              {...mapPickerSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(mapPickerSheet.isFullscreen, mapPickerSheet.hasSheetInteracted, 'kn-attach-size')} p-4 space-y-2.5 shadow-2xl`}
            >
              <div
                ref={mapPickerSheet.headerDragZoneRef}
                {...mapPickerSheet.headerHandlers}
                className="shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={mapPickerSheet.grabberProps} isFullscreen={mapPickerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-[14px] font-bold text-ink-primary flex items-center gap-1.5">
                      <AppIcon name="pin" className="w-4 h-4 shrink-0" />
                      <span>コマナビマップで待ち合わせ位置を指定</span>
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={mapPickerSheet.animateClose}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-primary text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <ChatLocationPicker center={defaultMapCenter} pin={pickedPin} label={pickedPinLabel}
                  setPin={setPickedPin} setLabel={setPickedPinLabel}
                  send={() => {
                    const text = buildMeetupText(pickedPinLabel.trim() || 'マップ指定の場所', pickedPin);
                    props.onSendMessage({ from: 'me', text, mediaType: 'text' });
                    setPickedPinLabel('');
                    setCustomSpotDraft(''); setMapPickerOpen(false); setSpotDrawerOpen(false);
                  }}
                />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Meetup Pin Viewer Modal (KomaNavi Map — vertical/pinch swipe pans/zooms map freely) */}
      {viewingMeetupPin && (
        <ModalPortal>
          <div ref={meetupViewerSheet.overlayRef} className={getExpandableSheetOverlayClass(meetupViewerSheet.isFullscreen, 'z-50')}>
            <div onClick={meetupViewerSheet.animateClose} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              ref={meetupViewerSheet.sheetRef}
              {...meetupViewerSheet.bodyHandlers}
              data-no-chapter-swipe="strict"
              className={`${getExpandableSheetFrameClass(meetupViewerSheet.isFullscreen, meetupViewerSheet.hasSheetInteracted, 'h-[76dvh]')} p-4 space-y-3 shadow-2xl`}
            >
              <div
                ref={meetupViewerSheet.headerDragZoneRef}
                {...meetupViewerSheet.headerHandlers}
                className="shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={meetupViewerSheet.grabberProps} isFullscreen={meetupViewerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-[var(--kn-text-muted)] flex items-center gap-1">
                      <AppIcon name="pin" className="w-3 h-3" />
                      <span>待ち合わせスポット</span>
                    </div>
                    <h4 className="text-[14px] font-bold text-ink-primary">{viewingMeetupPin.label}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={meetupViewerSheet.animateClose}
                    className="w-7 h-7 rounded-full bg-surface-subtle text-ink-primary text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={meetupViewerSheet.scrollRef} className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto no-scrollbar">
                <div
                  data-native-map-modal="true"
                  data-no-sheet-drag="true"
                  data-no-chapter-swipe="strict"
                  style={{ touchAction: 'none' }}
                  className={`relative w-full rounded-2xl overflow-hidden border border-line-subtle ${
                    meetupViewerSheet.isFullscreen ? 'flex-1 min-h-[320px]' : 'h-[268px]'
                  }`}
                >
                  <CampusMapAdapter
                    ref={meetupViewerMapRef}
                    center={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                    totalRadiusMeters={0}
                    campusEdgeRadiusMeters={0}
                    radiusMeters={1000}
                    locationSharing={false}
                    pins={[]}
                    activePinId={null}
                    pickerPin={[viewingMeetupPin.lat, viewingMeetupPin.lng]}
                    freeZoom
                    initialZoom={16}
                    transparencyMode="modal"
                  />
                  <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1">
                    <button
                      type="button"
                      aria-label="ピン位置へ戻る"
                      onClick={() => meetupViewerMapRef.current?.panTo(viewingMeetupPin.lat, viewingMeetupPin.lng)}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary shadow-md flex items-center justify-center smooth-tap"
                    >
                      <AppIcon name="pin" className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="マップを拡大"
                      onClick={() => meetupViewerMapRef.current?.zoomIn()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-label="マップを縮小"
                      onClick={() => meetupViewerMapRef.current?.zoomOut()}
                      className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                    >
                      −
                    </button>
                  </div>
                </div>
                <div className="space-y-2 shrink-0 mt-auto">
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
                      className="py-2.5 px-2 rounded-2xl bg-[#F9FAFB] border border-line-subtle text-ink-primary text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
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
                    className="py-2.5 px-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">経路案内</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingMeetupPin(null)}
                    className="w-full py-2 rounded-2xl bg-[#F9FAFB] border border-line-subtle text-ink-secondary text-[12px] font-bold smooth-tap"
                  >
                    閉じる
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Slide-Over Chat Menu Drawer (≡ Button / Swipe Left) */}
      <div
        aria-hidden={!drawerOpen}
        className={`absolute inset-0 z-30 flex justify-end transition-opacity duration-300 ${
          drawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div
          ref={drawerBackdropRef}
          onClick={() => {
            setDrawerOpen(false);
            setDrawerInviteOpen(false);
            setRenameEditing(false);
            setDeleteConfirm(false);
          }}
          className="absolute inset-0 kn-overlay-scrim transition-opacity duration-300"
        />
        <aside
          ref={drawerAsideRef}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
            const t = e.touches[0];
            if (t) {
              drawerSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
            }
          }}
          onTouchMove={(e) => {
            const sw = drawerSwipeRef.current;
            if (!sw.active) return;
            if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
            const t = e.touches[0];
            if (!t) return;
            const dx = t.clientX - sw.x;
            const dy = t.clientY - sw.y;
            if (!sw.dragging) {
              if (Math.hypot(dx, dy) < 12) return;
              if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                sw.dragging = true;
                sw.t0 = Date.now();
              } else {
                sw.active = false;
                return;
              }
            }
            sw.dx = Math.max(0, dx);
            const aside = drawerAsideRef.current;
            const backdrop = drawerBackdropRef.current;
            if (aside) {
              aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
              aside.style.transform = `translate3d(${sw.dx}px, 0, 0)`;
            }
            if (backdrop) {
              const w = aside?.offsetWidth || 300;
              backdrop.style.transition = 'none';
              backdrop.style.opacity = String(Math.max(0, 1 - sw.dx / w));
            }
          }}
          onTouchEnd={(e) => {
            const sw = drawerSwipeRef.current;
            if (!sw.active) return;
            const wasDragging = sw.dragging;
            sw.active = false;
            sw.dragging = false;
            const t = e.changedTouches[0];
            const dx = t ? t.clientX - sw.x : sw.dx;
            const dy = t ? t.clientY - sw.y : 0;
            const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
            const fastFlick = dx > 24 && velocity >= 0.32;
            const aside = drawerAsideRef.current;
            const backdrop = drawerBackdropRef.current;
            if (aside) {
              aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
              aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
            }
            if (backdrop) {
              backdrop.style.transition = '';
              backdrop.style.opacity = '';
            }
            if ((wasDragging && (dx > 44 || fastFlick)) || (!wasDragging && dx > 44 && Math.abs(dx) > Math.abs(dy) * 1.5)) {
              setDrawerOpen(false);
              setDrawerInviteOpen(false);
              setRenameEditing(false);
              setDeleteConfirm(false);
            }
          }}
          onTouchCancel={cancelDrawerSwipe}
          style={{
            transform: drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
            transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
          className="relative z-10 w-[86%] max-w-[348px] h-full bg-[var(--kn-bg)] flex flex-col shadow-[-10px_0_34px_rgba(25,31,40,0.14)]"
        >
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              aria-label="閉じる"
              onClick={() => setDrawerOpen(false)}
              className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1">
              {props.onToggleMute && (
                <button
                  type="button"
                  aria-label={props.isMuted ? '通知をオンにする' : '通知をオフにする'}
                  aria-pressed={!props.isMuted}
                  onClick={props.onToggleMute}
                  className={`w-9 h-9 rounded-full flex items-center justify-center smooth-tap ${props.isMuted ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-brand)]'}`}
                >
                  <AppIcon name="bell" className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                aria-label="外部共有"
                onClick={() => void handleShareThread()}
                className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="share" className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="トーク設定へ"
                onClick={() => drawerSettingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center smooth-tap"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="m19.4 15 .1.1 1.4 1.1-1.5 2.6-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-3l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.5-2.6 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.5-2.6 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h3l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.5 2.6-1.4 1.1a7 7 0 0 1 0 1.9Z" />
                </svg>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar px-3 py-2 space-y-3">
            {/* Setlog Warm Ivory Profile & Rename Block */}
            <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-3 text-center">
              <div className="flex flex-col items-center gap-2 min-w-0">
                {props.partnerAvatar}
                <div className="min-w-0 w-full">
                  <div className="text-[15px] font-bold text-ink-primary truncate">{props.partnerName}</div>
                  {props.circleBadge?.label && (
                    <div className="mt-1 flex justify-center">
                      <span className={`kn-tag px-2.5 py-0.5 shrink-0 whitespace-nowrap ${getCircleBadgeClass(props.circleBadge.tone)}`}>
                        {props.circleBadge.label}
                      </span>
                    </div>
                  )}
                  <div className="text-[12px] text-[var(--kn-text-muted)] truncate mt-0.5">{props.partnerSub}</div>
                </div>
              </div>

              {props.canRename && props.onRenameThread && (
                renameEditing ? (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      maxLength={40}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      placeholder="トーク・グループ名"
                      className="flex-1 min-w-0 rounded-[12px] bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#191F28] px-3 py-2 text-[13px] text-ink-primary outline-none"
                    />
                    <button
                      type="button"
                      disabled={!renameDraft.trim()}
                      onClick={() => {
                        const clean = renameDraft.trim();
                        if (!clean) return;
                        props.onRenameThread?.(clean);
                        setRenameEditing(false);
                      }}
                    className="px-3.5 py-2 rounded-[12px] bg-[#191F28] text-white text-[12px] font-bold shrink-0 disabled:opacity-40"
                    >
                      保存
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameDraft(props.partnerName);
                      setRenameEditing(true);
                    }}
                    className="w-full py-2.5 px-3.5 rounded-[12px] bg-[#FFFFFF] hover:bg-surface-subtle text-[13px] font-semibold text-ink-primary flex items-center justify-between transition smooth-tap"
                  >
                    <span>トーク名を変更</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </button>
                )
              )}

              {props.canEditCircleBadge && props.onUpdateCircleBadge && (
                badgeEditing ? (
                  <div className="pt-1 space-y-2 text-left">
                    <CircleBadgePicker
                      enabled={badgeEnabled}
                      onToggleEnabled={setBadgeEnabled}
                      label={badgeLabel}
                      onChangeLabel={setBadgeLabel}
                      tone={badgeTone}
                      onChangeTone={setBadgeTone}
                      title="サークルバッジ"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBadgeEnabled(Boolean(props.circleBadge?.label));
                          setBadgeLabel(props.circleBadge?.label ?? '新歓中');
                          setBadgeTone(
                            props.circleBadge?.tone === 'purple' || props.circleBadge?.tone === 'neutral'
                              ? props.circleBadge.tone
                              : 'blue'
                          );
                          setBadgeEditing(false);
                        }}
                        className="px-3 py-1.5 rounded-[12px] bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cleanLabel = (badgeLabel.trim() || 'サークル').slice(0, 14);
                          const nextBadge: CircleBadgeConfig | null = badgeEnabled
                            ? { label: cleanLabel, tone: badgeTone }
                            : null;
                          props.onUpdateCircleBadge?.(nextBadge);
                          setBadgeEditing(false);
                        }}
                        className="px-3.5 py-1.5 rounded-[12px] bg-[#191F28] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setBadgeEnabled(Boolean(props.circleBadge?.label));
                      setBadgeLabel(props.circleBadge?.label ?? '新歓中');
                      setBadgeTone(
                        props.circleBadge?.tone === 'purple' || props.circleBadge?.tone === 'neutral'
                          ? props.circleBadge.tone
                          : 'blue'
                      );
                      setBadgeEditing(true);
                    }}
                    className="w-full py-2.5 px-3.5 rounded-[12px] bg-[#FFFFFF] hover:bg-surface-subtle text-[13px] font-semibold text-ink-primary flex items-center justify-between gap-2 transition smooth-tap"
                  >
                    <span>サークルバッジを設定</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {props.circleBadge?.label ? (
                        <span className={`kn-tag px-2 py-0.5 whitespace-nowrap ${getCircleBadgeClass(props.circleBadge.tone)}`}>
                          {props.circleBadge.label}
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">なし</span>
                      )}
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                    </div>
                  </button>
                )
              )}
            </div>

            {/* Media / Files / Voice Archive */}
            <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">共有メディア</span>
                <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-[12px] bg-surface-subtle">
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('media')}
                    className={`px-2.5 py-1 rounded-[12px] text-[11px] font-bold transition ${
                      drawerMediaTab === 'media'
                        ? 'bg-[#FFFFFF] text-ink-primary shadow-xs'
                        : 'text-[var(--kn-text-muted)]'
                    }`}
                  >
                    写真 ({drawerMediaImages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerMediaTab('files')}
                    className={`px-2.5 py-1 rounded-[12px] text-[11px] font-bold transition ${
                      drawerMediaTab === 'files'
                        ? 'bg-[#FFFFFF] text-ink-primary shadow-xs'
                        : 'text-[var(--kn-text-muted)]'
                    }`}
                  >
                    ファイル ({drawerFiles.length + drawerVoices.length + drawerLinks.length})
                  </button>
                </div>
              </div>

              {drawerMediaTab === 'media' ? (
                drawerMediaImages.length === 0 ? (
                  <div className="py-5 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-[18px]">
                    共有された写真はありません
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {drawerMediaImages.map((m) => {
                      const src = resolveChatMediaDisplayUrl(m.mediaUrl, resolvedMediaMap);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setDrawerOpen(false);
                            void openMediaBubble(m);
                          }}
                          className="aspect-square rounded-[12px] overflow-hidden bg-surface-subtle relative smooth-tap"
                        >
                          {src && (src.startsWith('http') || src.startsWith('data:') || src.startsWith('blob:')) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt="共有メディア" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : m.scene ? (
                            <EditorialPhoto scene={m.scene} caption="" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[11px] font-semibold text-[var(--kn-text-muted)]">
                              画像
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="space-y-1.5">
                  {drawerFiles.length === 0 && drawerVoices.length === 0 && drawerLinks.length === 0 ? (
                    <div className="py-5 text-center text-[12px] text-[var(--kn-text-muted)] bg-[#F9FAFB] rounded-[18px]">
                      ファイル・音声はまだありません
                    </div>
                  ) : (
                    <>
                      {drawerFiles.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={async () => {
                            if (f.mediaUrl) {
                              const url = await getChatMediaSignedUrl(f.mediaUrl);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="w-full px-3.5 py-2.5 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-ink-primary truncate">
                              {f.fileName ?? f.text}
                            </div>
                            <div className="text-[11px] text-[var(--kn-text-muted)]">
                              {f.fileSize ? formatFileSizeLabel(f.fileSize) : 'ファイル'} · {f.time}
                            </div>
                          </div>
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                        </button>
                      ))}
                      {drawerVoices.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => void toggleVoicePlay(v)}
                          className="w-full px-3.5 py-2.5 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle flex items-center justify-between gap-2 text-left transition"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-full bg-[#191F28] text-[#FFFFFF] text-[11px] flex items-center justify-center shrink-0">
                              {playingVoiceId === v.id ? '■' : '▶'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[13px] font-bold text-ink-primary truncate">
                                ボイスメッセージ ({v.voiceDurationSec ?? 3}秒)
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-muted)]">{v.time}</div>
                            </div>
                          </div>
                        </button>
                      ))}
                      {drawerLinks.map((lnk) => (
                        <a
                          key={lnk.id}
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block px-3.5 py-2.5 rounded-[12px] bg-[#F9FAFB] hover:bg-surface-subtle transition"
                        >
                          <div className="text-[12px] font-semibold text-brand truncate">{lnk.url}</div>
                          <div className="text-[11px] text-[var(--kn-text-muted)]">{lnk.time}</div>
                        </a>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Clean Borderless Apple Settings List */}
            <div ref={drawerSettingsRef} className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-1">
              <div className="text-[12px] font-semibold text-[var(--kn-text-muted)] pb-1">トーク設定</div>
              <div className="divide-y divide-[var(--kn-bg)]">
              {props.onToggleMute && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={!props.isMuted}
                  onClick={props.onToggleMute}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>通知設定</span>
                  <span
                    className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                      !props.isMuted ? 'bg-[#03B26C]' : 'bg-[#E5E8EB]'
                    }`}
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-full bg-[#FFFFFF] shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition-transform ${
                        !props.isMuted ? 'translate-x-[18px]' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              )}

              {props.onTogglePin && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(props.isPinned)}
                  onClick={props.onTogglePin}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>ピン留め</span>
                  <span
                    className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                      props.isPinned ? 'bg-[#029359]' : 'bg-[#E5E8EB]'
                    }`}
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-full bg-[#FFFFFF] shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition-transform ${
                        props.isPinned ? 'translate-x-[18px]' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleShareThread()}
                className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
              >
                <span>友だちに共有</span>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
              </button>

              {props.inviteCandidates && props.inviteCandidates.length > 0 && props.onInviteFriends && (
                <div>
                  <button
                    type="button"
                    onClick={() => setDrawerInviteOpen(true)}
                    className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                  >
                    <span>友だちを招待</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </button>
                </div>
              )}

              {props.onOpenPartnerProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onOpenPartnerProfile?.();
                  }}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>詳細プロフィール</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                </button>
              )}

              {props.onJumpToMap && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    props.onJumpToMap?.();
                  }}
                  className="w-full py-3.5 text-[14px] font-semibold text-ink-primary flex items-center justify-between smooth-tap"
                >
                  <span>キャンパスマップを見る</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                </button>
              )}

              <WallpaperChoices scope={userScope} room={props.threadId} value={wallpaperUrl} change={setWallpaperUrl} toast={props.onToast} />
                <div className="py-3.5 flex items-center justify-between gap-2">
                <input
                  ref={wallpaperInputRef}
                  type="file"
                  accept={UNIVERSAL_IMAGE_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void openImagePreview(
                      file,
                      async (edited) => {
                        try {
                          const dataUrl = await processChatWallpaperFile(edited[0] ?? file);
                          if (!saveChatWallpaper(userScope, props.threadId, dataUrl)) { props.onToast?.('背景を保存できませんでした'); return; }
                          setWallpaperUrl(dataUrl);
                        } catch {
                          props.onToast?.('画像の読み込みに失敗しました');
                        }
                      },
                      {
                        title: 'トーク背景の調整',
                        defaultAspect: 'original',
                        defaultMaxSide: 1280,
                      }
                    );
                  }}
                />
                <button
                  type="button"
                  onClick={() => wallpaperInputRef.current?.click()}
                  className="text-[14px] font-semibold text-ink-primary flex-1 text-left flex items-center justify-between smooth-tap"
                >
                  <span>トーク背景を変更</span>
                  <span className="text-[12px] font-medium text-[var(--kn-text-muted)] inline-flex items-center gap-1">
                    {backgroundName(wallpaperUrl)}
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1]" />
                  </span>
                </button>
                {wallpaperUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!saveChatWallpaper(userScope, props.threadId, null)) { props.onToast?.('背景を保存できませんでした'); return; }
                      setWallpaperUrl(null);
                    }}
                    className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0 smooth-tap"
                  >
                    戻す
                  </button>
                )}
              </div>
              </div>

              {drawerParticipants.length > 0 && (
                <div className="p-3.5 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">
                      メンバー <span className="tabular-nums">{drawerParticipants.length}</span>
                    </span>
                    {props.isRoomManager && (
                      <span className="px-2 py-0.5 kn-tag bg-[#191F28]/[0.07] text-ink-primary">
                        管理者
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[var(--kn-bg)] rounded-[18px] bg-[var(--kn-surface-subtle)] overflow-hidden">
                    {(drawerParticipantsExpanded ? drawerParticipants : drawerParticipants.slice(0, 6)).map((mem) => {
                      const isSelf = mem.sub === '自分' || Boolean(props.myMemberName && mem.name === props.myMemberName);
                      const participantAvatar = isSelf ? (
                        <UserAvatar doodleIdx={mem.doodleIdx} customPhotoUrl={mem.avatarUrl} sizeClass="w-9 h-9" />
                      ) : props.members?.some((member) => member.id === mem.id) ? (
                        <UserAvatar doodleIdx={mem.doodleIdx} customPhotoUrl={mem.avatarUrl} sizeClass="w-9 h-9" />
                      ) : props.partnerAvatar ? (
                        props.partnerAvatar
                      ) : (
                        <UserAvatar doodleIdx={mem.doodleIdx} customPhotoUrl={mem.avatarUrl} sizeClass="w-9 h-9" />
                      );
                      return (
                        <div key={mem.id} className="px-3.5 py-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {participantAvatar}
                              <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[13px] font-bold text-ink-primary truncate">{mem.name}</span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                                    自分
                                  </span>
                                )}
                                {mem.role === 'manager' && (
                                  <span className="px-2 py-0.5 kn-tag bg-[#191F28]/[0.07] text-ink-primary shrink-0">
                                    マネージャー
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-muted)] truncate">{mem.sub}</div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {drawerParticipants.length > 6 && (
                    <button
                      type="button"
                      aria-expanded={drawerParticipantsExpanded}
                      onClick={() => setDrawerParticipantsExpanded((expanded) => !expanded)}
                      className="w-full py-1 text-[12px] font-semibold text-[var(--kn-text-muted)] smooth-tap"
                    >
                      {drawerParticipantsExpanded ? '閉じる' : 'メンバーをすべて表示'}
                    </button>
                  )}
                </div>
              )}

              {(props.onLeaveThread || props.onDeleteThread) && (
                <div className="p-3 rounded-[18px] border-0 shadow-none bg-[var(--kn-surface)]">
                  {deleteConfirm ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(false)}
                        className="py-2.5 rounded-[12px] bg-surface-subtle text-ink-secondary text-[13px] font-semibold"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirm(false);
                          setDrawerOpen(false);
                          if (props.onLeaveThread) {
                            props.onLeaveThread();
                          } else {
                            props.onDeleteThread?.();
                          }
                        }}
                        className="py-2.5 rounded-[12px] bg-[#F04452] text-[#FFFFFF] text-[13px] font-bold"
                      >
                        {props.onLeaveThread ? '退出する' : '削除する'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(true)}
                      className="w-full py-3 rounded-[12px] text-[#D22030] hover:bg-[#FFEEEE] text-[13px] font-bold transition smooth-tap"
                    >
                      {props.onLeaveThread ? 'このトークから退出' : 'このトークを削除'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>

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
