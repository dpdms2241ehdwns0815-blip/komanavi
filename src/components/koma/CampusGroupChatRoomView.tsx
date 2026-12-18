'use client';

import React from 'react';
import { CampusGroupOverlays } from './CampusGroupOverlays';
import type { CampusOpenChatMessage, CampusGroupRoom } from '@/lib/campusGroups';
import type { KomaAvatarPeerHint } from '@/components/koma/komaShared';
import { sliceProgressiveWindow } from '@/hooks/useProgressiveList';

type ChatRoomViewKey = 'AppIcon' | 'CHAT_DISPATCH_PHASE_PCT' | 'CachedNativeImg' | 'ChatFloatingDatePill' | 'ChatInlineDateDivider' | 'ChatSentPhotoThumb' | 'ChatUploadingPhotoBubble' | 'GroupAvatarTile' | 'ModalPortal' | 'OPEN_CHAT_QUICK_REACTIONS' | 'OPEN_CHAT_WAVE_BARS' | 'OpenChatComposer' | 'UserAvatar' | 'actionError' | 'activeRoom' | 'activeRoomPeerHints' | 'activeRoomSortedMessages' | 'activeRoomWallpaper' | 'blockedUserSet' | 'chatDrawerAsideRef' | 'chatDrawerBackdropRef' | 'chatDrawerOpen' | 'chatDrawerSettingsRef' | 'chatEndRef' | 'chatError' | 'chatNowMs' | 'chatScrollRef' | 'chatSearchOpen' | 'chatSearchQuery' | 'chatSwipeRef' | 'chatToolDrag' | 'chatToolModal' | 'chatToolSheet' | 'computeMessageClusters' | 'currentRemoteRoomId' | 'drawerSwipeRef' | 'expandedChatParticipantsRoomId' | 'floatingDateLabel' | 'floatingDateVisible' | 'formatChatBubbleTime' | 'formatChatDateDividerLabel' | 'formatFileSizeLabel' | 'getChatDateBucketKey' | 'getChatMediaSignedUrl' | 'getOpenChatReplyPreview' | 'getStandaloneEmojiSizeClass' | 'handleChatScroll' | 'handleChatTouchMove' | 'handleCreatePoll' | 'handleCreateScheduleOrLightning' | 'handleDirectJoin' | 'handleLeaveRoom' | 'handleRateManner' | 'handleRetryOpenChatMessage' | 'handleSaveManagerSettings' | 'handleSendOpenChat' | 'handleSendOpenChatAttachment' | 'handleToggleJoinSchedule' | 'handleUpdateRoomCover' | 'handleVotePoll' | 'hapticLight' | 'isAndroidNativeApp' | 'isClubManager' | 'isDirectPlayableMediaUrl' | 'isGroupAutoArchived' | 'isOpenChatNearBottom' | 'isOpenChatNearBottomRef' | 'isStandaloneEmojiMessage' | 'jumpOpenChatSearchMatch' | 'mutedGroupRoomIds' | 'myAvatarUrl' | 'myDoodleIdx' | 'myName' | 'onBlockUser' | 'onOpenMemberProfile' | 'onShareToFeed' | 'onToast' | 'openChatAudioElRef' | 'openChatComposerFocusRef' | 'openChatContextMenuMsgId' | 'openChatEffectiveLimit' | 'openChatHighlightedMsgId' | 'openChatLocallyBlockedIds' | 'openChatLongPressTimerRef' | 'openChatLongPressTriggeredRef' | 'openChatMediaFailedMap' | 'openChatMediaProgressMap' | 'openChatMeetupPin' | 'openChatMsgRefs' | 'openChatNewCount' | 'openChatPlayingVoiceId' | 'openChatPrependAnchorRef' | 'openChatProgrammaticScrollUntilRef' | 'openChatRecordSec' | 'openChatRecording' | 'openChatReplyTarget' | 'openChatSearchIdx' | 'openChatSearchMatchIds' | 'openChatSearchMatchSet' | 'openChatSendTypingRef' | 'openChatTapRef' | 'openChatTypingPeer' | 'openChatUploadingPhotos' | 'openChatUserScrolledUpRef' | 'openChatViewerMedia' | 'openChatVoiceSpeed' | 'openImagePreview' | 'openOpenChatMediaBubble' | 'parseMeetupText' | 'pinOpenChatMessageAsAnnouncement' | 'pinnedGroupRoomIds' | 'pinnedOpenChatMsgIdsRef' | 'practice' | 'remoteUserId' | 'replySwipe' | 'requestShareGroupInvite' | 'resolveCampusMemberAvatar' | 'resolveChatMediaDisplayUrl' | 'resolvedOpenChatMediaMap' | 'retryOpenChatMediaRef' | 'roomCoverUploading' | 'roomWallpaperInputRef' | 'saveMediaUrlFile' | 'saving' | 'scrollOpenChatToBottom' | 'scrollToOpenChatMessage' | 'setActiveRoomId' | 'setActiveRoomWallpaper' | 'setChatDrawerOpen' | 'setChatSearchOpen' | 'setChatSearchQuery' | 'setChatToolModal' | 'setDetailRoomId' | 'setExpandedChatParticipantsRoomId' | 'setIsOpenChatNearBottom' | 'setManagerRoomId' | 'setOpenChatContextMenuMsgId' | 'setOpenChatLocallyBlockedIds' | 'setOpenChatMeetupPin' | 'setOpenChatNewCount' | 'setOpenChatReplyTarget' | 'setOpenChatUploadingPhotos' | 'setOpenChatViewerMedia' | 'setOpenChatVisibleLimit' | 'setOpenChatVoiceSpeed' | 'setPendingConfirm' | 'setShowMannerPicker' | 'setTgAttachTab' | 'setToolNoticeDraft' | 'setToolPollOpts' | 'setToolPollQ' | 'setToolSchDay' | 'setToolSchLoc' | 'setToolSchMax' | 'setToolSchMonth' | 'setToolSchTime' | 'setToolSchTitle' | 'setToolSchWeekday' | 'showMannerPicker' | 'startOpenChatVoiceRecording' | 'stopOpenChatVoiceRecording' | 'tgAttachTab' | 'toggleGroupMute' | 'toggleGroupPin' | 'toggleOpenChatReaction' | 'toggleOpenChatVoicePlay' | 'toolNoticeDraft' | 'toolPollOpts' | 'toolPollQ' | 'toolSchDay' | 'toolSchLoc' | 'toolSchMax' | 'toolSchMonth' | 'toolSchTime' | 'toolSchTitle' | 'toolSchWeekday' | 'uni' | 'userId' | 'wallpaperScope';
type OpenChatComposerPropsForView = {
  draftKey: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  saving: boolean;
  recording: boolean;
  recordSec: number;
  tgAttachTab: 'gallery' | 'file' | 'location' | null;
  focusRef: React.MutableRefObject<(() => void) | null>;
  onOpenAttachTab: (tab: 'gallery' | 'file' | 'location') => void;
  onStartVoiceRecording: () => void;
  onStopVoiceRecording: (send: boolean) => void;
  onTypingChange?: (typing: boolean) => void;
  onSend: (cleanText: string, clearIfUnchanged: () => void) => void;
};
type ChatRoomViewTypedKey =
  | 'activeRoom'
  | 'activeRoomPeerHints'
  | 'activeRoomSortedMessages'
  | 'setChatSearchOpen'
  | 'setChatSearchQuery'
  | 'setOpenChatContextMenuMsgId'
  | 'setOpenChatVisibleLimit'
  | 'setTgAttachTab'
  | 'openChatUploadingPhotos'
  | 'OPEN_CHAT_WAVE_BARS'
  | 'OpenChatComposer';
type ChatRoomViewValues = Partial<Record<Exclude<ChatRoomViewKey, ChatRoomViewTypedKey>, any>> & {
  activeRoom: CampusGroupRoom | null;
  activeRoomPeerHints: KomaAvatarPeerHint[];
  activeRoomSortedMessages: CampusOpenChatMessage[];
  setChatSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setChatSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  setOpenChatContextMenuMsgId: React.Dispatch<React.SetStateAction<string | null>>;
  setOpenChatVisibleLimit: React.Dispatch<React.SetStateAction<number>>;
  setTgAttachTab: React.Dispatch<React.SetStateAction<'gallery' | 'file' | 'location' | null>>;
  openChatUploadingPhotos: Array<{ id: string; roomId: string; previewUrl: string; previewUrls?: string[]; progress: number; width?: number; height?: number; caption?: string; pendingMessageId?: string }>;
  OPEN_CHAT_WAVE_BARS: number[];
  OpenChatComposer: React.ComponentType<OpenChatComposerPropsForView>;
};

export function CampusGroupChatRoomView({ values }: { values: ChatRoomViewValues }) {
  const { AppIcon, CHAT_DISPATCH_PHASE_PCT, CachedNativeImg, ChatFloatingDatePill, ChatInlineDateDivider, ChatSentPhotoThumb, ChatUploadingPhotoBubble, GroupAvatarTile, ModalPortal, OPEN_CHAT_QUICK_REACTIONS, OPEN_CHAT_WAVE_BARS, OpenChatComposer, UserAvatar, actionError, activeRoom, activeRoomPeerHints, activeRoomSortedMessages, activeRoomWallpaper, blockedUserSet, chatDrawerAsideRef, chatDrawerBackdropRef, chatDrawerOpen, chatDrawerSettingsRef, chatEndRef, chatError, chatNowMs, chatScrollRef, chatSearchOpen, chatSearchQuery, chatSwipeRef, chatToolDrag, chatToolModal, chatToolSheet, computeMessageClusters, currentRemoteRoomId, drawerSwipeRef, expandedChatParticipantsRoomId, floatingDateLabel, floatingDateVisible, formatChatBubbleTime, formatChatDateDividerLabel, formatFileSizeLabel, getChatDateBucketKey, getChatMediaSignedUrl, getOpenChatReplyPreview, getStandaloneEmojiSizeClass, handleChatScroll, handleChatTouchMove, handleCreatePoll, handleCreateScheduleOrLightning, handleDirectJoin, handleLeaveRoom, handleRateManner, handleRetryOpenChatMessage, handleSaveManagerSettings, handleSendOpenChat, handleSendOpenChatAttachment, handleToggleJoinSchedule, handleUpdateRoomCover, handleVotePoll, hapticLight, isAndroidNativeApp, isClubManager, isDirectPlayableMediaUrl, isGroupAutoArchived, isOpenChatNearBottom, isOpenChatNearBottomRef, isStandaloneEmojiMessage, jumpOpenChatSearchMatch, mutedGroupRoomIds, myAvatarUrl, myDoodleIdx, myName, onBlockUser, onOpenMemberProfile, onShareToFeed, onToast, openChatAudioElRef, openChatComposerFocusRef, openChatContextMenuMsgId, openChatEffectiveLimit, openChatHighlightedMsgId, openChatLocallyBlockedIds, openChatLongPressTimerRef, openChatLongPressTriggeredRef, openChatMediaFailedMap, openChatMediaProgressMap, openChatMeetupPin, openChatMsgRefs, openChatNewCount, openChatPlayingVoiceId, openChatPrependAnchorRef, openChatProgrammaticScrollUntilRef, openChatRecordSec, openChatRecording, openChatReplyTarget, openChatSearchIdx, openChatSearchMatchIds, openChatSearchMatchSet, openChatSendTypingRef, openChatTapRef, openChatTypingPeer, openChatUploadingPhotos, openChatUserScrolledUpRef, openChatViewerMedia, openChatVoiceSpeed, openImagePreview, openOpenChatMediaBubble, parseMeetupText, pinOpenChatMessageAsAnnouncement, pinnedGroupRoomIds, pinnedOpenChatMsgIdsRef, practice, remoteUserId, replySwipe, requestShareGroupInvite, resolveCampusMemberAvatar, resolveChatMediaDisplayUrl, resolvedOpenChatMediaMap, retryOpenChatMediaRef, roomCoverUploading, roomWallpaperInputRef, saveMediaUrlFile, saving, scrollOpenChatToBottom, scrollToOpenChatMessage, setActiveRoomId, setActiveRoomWallpaper, setChatDrawerOpen, setChatSearchOpen, setChatSearchQuery, setChatToolModal, setDetailRoomId, setExpandedChatParticipantsRoomId, setIsOpenChatNearBottom, setManagerRoomId, setOpenChatContextMenuMsgId, setOpenChatLocallyBlockedIds, setOpenChatMeetupPin, setOpenChatNewCount, setOpenChatReplyTarget, setOpenChatUploadingPhotos, setOpenChatViewerMedia, setOpenChatVisibleLimit, setOpenChatVoiceSpeed, setPendingConfirm, setShowMannerPicker, setTgAttachTab, setToolNoticeDraft, setToolPollOpts, setToolPollQ, setToolSchDay, setToolSchLoc, setToolSchMax, setToolSchMonth, setToolSchTime, setToolSchTitle, setToolSchWeekday, showMannerPicker, startOpenChatVoiceRecording, stopOpenChatVoiceRecording, tgAttachTab, toggleGroupMute, toggleGroupPin, toggleOpenChatReaction, toggleOpenChatVoicePlay, toolNoticeDraft, toolPollOpts, toolPollQ, toolSchDay, toolSchLoc, toolSchMax, toolSchMonth, toolSchTime, toolSchTitle, toolSchWeekday, uni, userId, wallpaperScope } = values;

  return (
    <>
      {activeRoom && activeRoom.joined && (
        <ModalPortal>
          <div
            data-no-chapter-swipe="strict"
            onTouchStart={(e) => {
              if (chatDrawerOpen || chatToolModal || e.touches.length !== 1 ||
                  (e.target as Element).closest('input, textarea, select, [data-no-chat-drawer-swipe]')) return;
              const t = e.touches[0];
              if (!t) return;
              chatSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
            }}
            onTouchMove={(e) => {
              const sw = chatSwipeRef.current;
              if (!sw.active || chatDrawerOpen || chatToolModal) return;
              const t = e.touches[0];
              if (!t) return;
              const dx = t.clientX - sw.x;
              const dy = t.clientY - sw.y;
              if (!sw.dragging) {
                if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                  sw.dragging = true;
                  sw.t0 = Date.now();
                } else {
                  sw.active = false;
                  return;
                }
              }
              sw.dx = Math.min(0, dx);
              const aside = chatDrawerAsideRef.current;
              const backdrop = chatDrawerBackdropRef.current;
              if (aside) {
                const w = aside.offsetWidth || 300;
                const pct = Math.max(0, Math.min(100, 100 + (sw.dx / w) * 100));
                aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
                aside.style.transform = `translate3d(${pct}%, 0, 0)`;
              }
              if (backdrop) {
                const w = chatDrawerAsideRef.current?.offsetWidth || 300;
                backdrop.style.transition = 'none';
                backdrop.style.opacity = String(Math.min(1, Math.abs(sw.dx) / w));
              }
            }}
            onTouchEnd={(e) => {
              const sw = chatSwipeRef.current;
              if (!sw.active) return;
              const wasDragging = sw.dragging;
              sw.active = false;
              sw.dragging = false;
              const t = e.changedTouches[0];
              const dx = t ? t.clientX - sw.x : sw.dx;
              const dy = t ? t.clientY - sw.y : 0;
              const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
              const fastFlick = dx < -24 && velocity >= 0.32;
              const aside = chatDrawerAsideRef.current;
              const backdrop = chatDrawerBackdropRef.current;
              if (aside) {
                aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
              }
              if (backdrop) {
                backdrop.style.transition = '';
                backdrop.style.opacity = '';
              }
              if ((wasDragging && (dx < -44 || fastFlick)) || (!wasDragging && dx < -44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
                setChatDrawerOpen(true);
              }
            }}
            onTouchCancel={() => {
              chatSwipeRef.current.active = false;
              chatSwipeRef.current.dragging = false;
              if (chatDrawerAsideRef.current) {
                chatDrawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                chatDrawerAsideRef.current.parentElement?.classList.remove('kn-dragging-drawer');
      chatDrawerAsideRef.current.style.transform = chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
              }
              if (chatDrawerBackdropRef.current) {
                chatDrawerBackdropRef.current.style.transition = '';
                chatDrawerBackdropRef.current.style.opacity = '';
              }
            }}
            data-paper={activeRoomWallpaper?.startsWith('data:') ? 'photo' : activeRoomWallpaper || 'grid'}
            style={
              activeRoomWallpaper?.startsWith('data:image/')
                ? {
                    backgroundImage: `linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)), url(${activeRoomWallpaper})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
            className={`absolute inset-0 z-50 flex flex-col anim-slide overflow-hidden kn-chat-grid-bg ${
              activeRoomWallpaper?.startsWith('data:image/') ? 'bg-[#FFFFFF]' : ''
            }`}
          >
            {/* Header with Clean Club Info + Search + Menu Drawer — White Top Bar */}
            <div className="px-2.5 sm:px-4 py-2.5 sm:py-3 bg-[var(--kn-surface)] border-b border-black/[0.06] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 w-full max-w-full">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  aria-label="一覧に戻る"
                  onClick={() => {
                    setActiveRoomId(null);
                    setChatDrawerOpen(false);
                    setChatSearchOpen(false);
                    setChatSearchQuery('');
                    setChatToolModal(null);
                  }}
                  className="w-8 h-8 rounded-full text-ink-primary hover:bg-surface-subtle flex items-center justify-center shrink-0 smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRoomId(activeRoom.id)}
                  className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 text-left smooth-tap"
                >
                  <GroupAvatarTile
                    memberNames={activeRoom.memberNames}
                    members={activeRoom.members}
                    category={activeRoom.category}
                    coverImageUrl={activeRoom.coverImageUrl}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                    compact
                    showBadge={false}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <span className="text-[14px] sm:text-[15px] font-bold text-ink-primary leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">
                        {activeRoom.title}
                      </span>
                      <span className="font-num text-[11px] sm:text-[12px] font-semibold text-brand shrink-0 pt-0.5">
                        {(() => {
                          const count = Math.max(activeRoom.memberNames.length, activeRoom.members?.length ?? 0, activeRoom.joined ? 1 : 0);
                          return activeRoom.isUnlimited || activeRoom.maxMembers === 0
                            ? `${count}`
                            : `${count}/${activeRoom.maxMembers}`;
                        })()}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-muted)] leading-[1.35] line-clamp-1 break-words [overflow-wrap:anywhere] [word-break:normal] mt-0.5">
                      {activeRoom.campusSpot || activeRoom.category}
                    </div>
                  </div>
                </button>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="トーク内検索"
                  onClick={() => {
                    setChatSearchOpen((v) => !v);
                    if (chatSearchOpen) setChatSearchQuery('');
                  }}
                  className={`w-8 h-8 rounded-full flex items-center justify-center smooth-tap transition ${
                    chatSearchOpen
                      ? 'bg-[#191F28] text-[#FFFFFF]'
                      : 'text-ink-secondary hover:bg-surface-subtle'
                  }`}
                >
                  <AppIcon name="search" className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="グループメニュー"
                  onClick={() => setChatDrawerOpen(true)}
                  className="relative w-8 h-8 rounded-full text-ink-secondary hover:bg-surface-subtle flex items-center justify-center smooth-tap"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4.5 h-4.5">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                  {isClubManager(activeRoom) && (activeRoom.pendingRequests?.length ?? 0) > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#F04452]" />
                  )}
                </button>
              </div>
            </div>

            {/* Inline Chat Message Search Bar */}
            {chatSearchOpen && (
              <div className="px-4 py-2 border-b border-line-subtle bg-[var(--kn-surface)] flex items-center gap-2 shrink-0 anim-fade">
                <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
                <input
                  type="text"
                  autoFocus
                  name="komanavi-chat-search"
                  autoComplete="off"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="トーク内のメッセージを検索..."
                  className="flex-1 bg-transparent text-[12px] text-ink-primary placeholder:text-[#8B95A1] outline-none"
                />
                {chatSearchQuery && (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-num text-[11px] font-semibold text-[var(--kn-text-muted)] tabular-nums">
                      {openChatSearchMatchIds.length > 0
                        ? `${openChatSearchIdx + 1}/${openChatSearchMatchIds.length}`
                        : '0件'}
                    </span>
                    {openChatSearchMatchIds.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="前の検索結果"
                          onClick={() => jumpOpenChatSearchMatch(-1)}
                          className="w-6 h-6 rounded-full bg-surface-subtle text-ink-primary text-[11px] font-bold flex items-center justify-center"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label="次の検索結果"
                          onClick={() => jumpOpenChatSearchMatch(1)}
                          className="w-6 h-6 rounded-full bg-surface-subtle text-ink-primary text-[11px] font-bold flex items-center justify-center"
                        >
                          ↓
                        </button>
                      </>
                    )}
                  </div>
                )}
                {chatSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setChatSearchQuery('')}
                    className="text-[11px] font-bold text-[var(--kn-text-muted)]"
                  >
                    クリア
                  </button>
                )}
              </div>
            )}

            {/* Top Action Strip: 日程 · 投票 · お知らせ — Crisp White Badges over Continuous Canvas */}
            <div className="px-4 py-2 border-b border-black/[0.05] space-y-2 shrink-0">
              {activeRoom.pinnedAnnouncement && (
                <button
                  type="button"
                  onClick={() => {
                    const storedPinId = activeRoom.pinnedMessageId ?? pinnedOpenChatMsgIdsRef.current[activeRoom.id];
                    let targetMsgId: string | null =
                      storedPinId && activeRoomSortedMessages.some((m) => m.id === storedPinId)
                        ? storedPinId
                        : null;
                    if (!targetMsgId) {
                      const normalizedNotice = (activeRoom.pinnedAnnouncement ?? '').replace(/\s+/g, ' ').trim();
                      for (let i = activeRoomSortedMessages.length - 1; i >= 0; i -= 1) {
                        const candidate = activeRoomSortedMessages[i];
                        const candidateText = (
                          (candidate.text && candidate.text !== 'メディアを送信しました'
                            ? candidate.text
                            : getOpenChatReplyPreview(candidate)) || ''
                        )
                          .replace(/\s+/g, ' ')
                          .trim()
                          .slice(0, 200);
                        if (
                          candidateText &&
                          (candidateText === normalizedNotice || candidateText.startsWith(normalizedNotice))
                        ) {
                          targetMsgId = candidate.id;
                          break;
                        }
                      }
                    }
                    if (targetMsgId && scrollToOpenChatMessage(targetMsgId, activeRoomSortedMessages, false)) {
                      return;
                    }
                    if (isClubManager(activeRoom)) {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    } else {
                      setDetailRoomId(activeRoom.id);
                    }
                  }}
                  className="w-full px-3.5 py-2 rounded-[12px] bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] flex items-start gap-2 text-left transition smooth-tap"
                >
                  <AppIcon name="bell" className="w-3.5 h-3.5 text-ink-primary shrink-0 mt-0.5" />
                  <span className="text-[12px] font-semibold text-ink-primary leading-[1.35] break-words [overflow-wrap:anywhere] [word-break:normal] flex-1 min-w-0">
                    {activeRoom.pinnedAnnouncement}
                  </span>
                  <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[#8B95A1] shrink-0 mt-0.5" />
                </button>
              )}

              <div
                {...chatToolDrag.handlers}
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing pt-0.5"
              >
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolSchTitle('');
                    setToolSchLoc('');
                    setChatToolModal('schedule');
                  }}
                  className="px-3.5 py-1.5 kn-control bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-ink-primary shrink-0 inline-flex items-center gap-1.5 disabled:opacity-40 transition smooth-tap"
                >
                  <AppIcon name="calendar" className="w-3.5 h-3.5 text-ink-primary" />
                  <span>日程</span>
                </button>
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolPollQ('');
                    setToolPollOpts(['', '', '']);
                    setChatToolModal('poll');
                  }}
                  className="px-3.5 py-1.5 kn-control bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-ink-primary shrink-0 inline-flex items-center gap-1.5 disabled:opacity-40 transition smooth-tap"
                >
                  <AppIcon name="clipboard" className="w-3.5 h-3.5 text-ink-primary" />
                  <span>投票</span>
                </button>
                {isClubManager(activeRoom) && (
                  <button
                    type="button"
                    onClick={() => {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    }}
                    className="px-3.5 py-1.5 kn-control bg-[#FFFFFF] hover:bg-[#F9FAFB] ring-1 ring-black/[0.06] shadow-[var(--kn-shadow-xs)] text-[11px] font-semibold text-ink-primary shrink-0 inline-flex items-center gap-1.5 transition smooth-tap"
                  >
                    <AppIcon name="bell" className="w-3.5 h-3.5 text-ink-primary" />
                    <span>お知らせ</span>
                  </button>
                )}
              </div>
            </div>

            {/* Message Canvas — Transparent over Continuous Background */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              <ChatFloatingDatePill label={floatingDateLabel} visible={floatingDateVisible} />
              <div
                ref={chatScrollRef}
                onTouchStart={() => {
                  openChatProgrammaticScrollUntilRef.current = 0;
                }}
                onWheel={() => {
                  openChatProgrammaticScrollUntilRef.current = 0;
                }}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                  const nearBottom = distanceFromBottom <= 160;
                  if (nearBottom) {
                    openChatProgrammaticScrollUntilRef.current = 0;
                    isOpenChatNearBottomRef.current = true;
                    openChatUserScrolledUpRef.current = false;
                    if (!isOpenChatNearBottom) setIsOpenChatNearBottom(true);
                    if (openChatNewCount !== 0) setOpenChatNewCount(0);
                  } else if (Date.now() >= openChatProgrammaticScrollUntilRef.current) {
                    isOpenChatNearBottomRef.current = false;
                    openChatUserScrolledUpRef.current = true;
                    if (isOpenChatNearBottom) setIsOpenChatNearBottom(false);
                  }
                  handleChatScroll();
                }}
                onTouchMove={handleChatTouchMove}
                onClick={() => setOpenChatContextMenuMsgId(null)}
                className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-1.5 bg-transparent"
              >
              <div className="flex justify-center pb-1">
                <span className="px-3 py-1 kn-tag bg-[#191F28]/[0.05] text-[var(--kn-text-secondary)]">
                  メンバー同士で日程や投票を作成できます
                </span>
              </div>
              {(() => {
                if (activeRoomSortedMessages.length === 0) {
                  return (
                    <div className="py-10 text-center text-[12px] text-[var(--kn-text-muted)]">
                      まだメッセージがありません
                    </div>
                  );
                }

                const pendingUploadMsgIds = new Set(
                  openChatUploadingPhotos
                    .filter((opt) => opt.roomId === activeRoom.id && opt.pendingMessageId)
                    .map((opt) => opt.pendingMessageId!)
                );
                const unblockedChatMessages = activeRoomSortedMessages.filter(
                  (msg) =>
                    (!msg.senderId || (!openChatLocallyBlockedIds.includes(msg.senderId) && !blockedUserSet.has(msg.senderId))) &&
                    !pendingUploadMsgIds.has(msg.id)
                );
                const windowed = sliceProgressiveWindow(unblockedChatMessages, openChatEffectiveLimit, 'reverse');
                const openClusters = computeMessageClusters(
                  windowed.visibleItems.map((m) => ({
                    ...m,
                    from: (
                      m.msgType === 'system' || m.senderName === 'システム' || m.senderName === '安全チェックイン'
                        ? 'system'
                        : m.isMe
                          ? 'me'
                          : 'them'
                    ) as 'me' | 'them' | 'system',
                  })),
                  { refNowMs: chatNowMs }
                );

                return (
                  <>
                    {windowed.hasMore && (
                      <div className="flex justify-center pb-1">
                        <button
                          type="button"
                          onClick={() => {
                            const el = chatScrollRef.current;
                            if (el) {
                              openChatPrependAnchorRef.current = {
                                prevScrollHeight: el.scrollHeight,
                                prevScrollTop: el.scrollTop,
                              };
                            }
                            setOpenChatVisibleLimit((prev) => prev + 40);
                          }}
                          className="px-3.5 py-1 kn-control bg-[#FFFFFF]/90 border border-line-subtle text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-ink-primary smooth-tap"
                        >
                          以前のメッセージを表示（残り{windowed.hiddenCount}件）
                        </button>
                      </div>
                    )}
                    {windowed.visibleItems.map((msg, msgIdx) => {
                  const cluster = openClusters[msgIdx] ?? {
                    isClusterStart: true,
                    isClusterEnd: true,
                    showSenderHeader: true,
                    showTimestamp: true,
                  };
                  const isSearchMatch = Boolean(chatSearchQuery.trim() && openChatSearchMatchSet.has(msg.id));
                  const isHighlighted = openChatHighlightedMsgId === msg.id || isSearchMatch;
                  const msgDateBucket = getChatDateBucketKey(msg.createdAtIso, msg.time, { now: chatNowMs });
                  const prevGroupMsg = msgIdx > 0 ? windowed.visibleItems[msgIdx - 1] : undefined;
                  const prevGroupBucket = prevGroupMsg
                    ? getChatDateBucketKey(prevGroupMsg.createdAtIso, prevGroupMsg.time, { now: chatNowMs })
                    : null;
                  const showDateDivider = msgDateBucket !== prevGroupBucket;
                  const dateLabel = formatChatDateDividerLabel(msg.createdAtIso, msg.time, { now: chatNowMs });
                  const bubbleTimeLabel = formatChatBubbleTime(msg.createdAtIso, msg.time, { now: chatNowMs });

                  const renderDateDividerIfNeeded = () =>
                    showDateDivider ? <ChatInlineDateDivider label={dateLabel} /> : null;

                  const isSystemNotice =
                    msg.msgType === 'system' ||
                    msg.senderName === 'システム' ||
                    msg.senderName === '安全チェックイン';
                  if (isSystemNotice) {
                    return (
                      <div key={msg.id} data-chat-date-label={dateLabel}>
                        {renderDateDividerIfNeeded()}
                        <div className="flex justify-center">
                          <div className="max-w-[90%] px-3.5 py-1.5 kn-control bg-[#191F28]/[0.08] text-[11px] font-medium text-[#333D4B] text-center">
                            {msg.text}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if ((msg.msgType === 'schedule_card' || msg.msgType === 'lightning_card') && msg.refId) {
                    const sch = (activeRoom.schedules ?? []).find((s) => s.id === msg.refId);
                    if (sch) {
                      const myNick = (myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた').trim();
                      const joinedSch = sch.participants.includes(myNick);
                      const ended = sch.status === 'ended';
                      const full = !joinedSch && sch.participants.length >= sch.maxParticipants;
                      return (
                        <div key={msg.id} data-chat-date-label={dateLabel}>
                          {renderDateDividerIfNeeded()}
                          <div className="flex justify-center">
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-line-subtle p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                                <AppIcon name={sch.kind === 'lightning' ? 'zap' : 'calendar'} className="w-3 h-3" />
                                <span>{sch.kind === 'lightning' ? '突発集合' : 'グループ日程'}</span>
                              </span>
                              <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">{bubbleTimeLabel}</span>
                            </div>
                            <div>
                              <div className="text-[14px] font-bold text-ink-primary">{sch.title}</div>
                              <div className="text-[12px] text-ink-secondary mt-1 flex items-center gap-2 flex-wrap">
                                <span>{sch.dateMonth}{sch.dateDay}日({sch.dateWeekday}) {sch.timeLabel}</span>
                                <span>·</span>
                                <span>{sch.location}</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F2F4F6]">
                              <span className="font-num text-[11px] font-semibold text-ink-secondary">
                                参加 {sch.participants.length}/{sch.maxParticipants}名
                              </span>
                              <button
                                type="button"
                                disabled={ended || full || !activeRoom.joined}
                                onClick={() => handleToggleJoinSchedule(activeRoom, sch.id)}
                                className={`px-3.5 py-1.5 rounded-xl text-[12px] font-bold transition-colors smooth-tap ${
                                  ended
                                    ? 'bg-surface-subtle text-[#8B95A1]'
                                    : joinedSch
                                      ? 'bg-[#FFFFFF] border border-[#191F28] text-ink-primary'
                                      : full
                                        ? 'bg-surface-subtle text-[#8B95A1]'
                                        : 'bg-[#191F28] text-[#FFFFFF]'
                                }`}
                              >
                                {ended ? '終了' : joinedSch ? '参加中 ✓' : full ? '満員' : '参加する'}
                              </button>
                            </div>
                          </div>
                          </div>
                        </div>
                      );
                    }
                  }

                  if (msg.msgType === 'poll_card' && msg.refId) {
                    const poll = (activeRoom.polls ?? []).find((p) => p.id === msg.refId);
                    if (poll) {
                      const voter = (myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた').trim();
                      const totalVotes = poll.options.reduce((acc, o) => acc + o.voters.length, 0);
                      return (
                        <div key={msg.id} data-chat-date-label={dateLabel}>
                          {renderDateDividerIfNeeded()}
                          <div className="flex justify-center">
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-line-subtle p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                                <AppIcon name="clipboard" className="w-3 h-3" />
                                <span>グループ投票 · {poll.creatorName}</span>
                              </span>
                              <span className="font-num text-[11px] text-[var(--kn-text-muted)]">{totalVotes}票</span>
                            </div>
                            <div className="text-[13px] font-bold text-ink-primary">{poll.question}</div>
                            <div className="space-y-1.5">
                              {poll.options.map((opt) => {
                                const voted = opt.voters.includes(voter);
                                const ratio = totalVotes > 0 ? Math.round((opt.voters.length / totalVotes) * 100) : 0;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    disabled={!activeRoom.joined}
                                    onClick={() => handleVotePoll(activeRoom, poll.id, opt.id)}
                                    className={`relative w-full text-left px-3 py-2 rounded-xl border overflow-hidden transition-colors smooth-tap ${
                                      voted
                                        ? 'border-[#191F28] bg-[#F9FAFB]'
                                        : 'border-line-subtle bg-[#FFFFFF]'
                                    }`}
                                  >
                                    <div
                                      className="absolute inset-y-0 left-0 bg-[#191F28]/[0.06] transition-[width] duration-200"
                                      style={{ width: `${ratio}%` }}
                                    />
                                    <div className="relative flex items-center justify-between gap-2 text-[12px]">
                                      <span className={`font-semibold ${voted ? 'text-ink-primary' : 'text-[#333D4B]'}`}>
                                        {voted ? `✓ ${opt.label}` : opt.label}
                                      </span>
                                      <span className="font-num text-[11px] font-bold text-ink-secondary">
                                        {opt.voters.length}票
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          </div>
                        </div>
                      );
                    }
                  }

                  if (msg.msgType === 'notice_card') {
                    return (
                      <div key={msg.id} data-chat-date-label={dateLabel}>
                        {renderDateDividerIfNeeded()}
                        <div className="flex justify-center">
                          <div className="w-full max-w-[min(92%,460px)] rounded-2xl bg-[#FFFFFF] border border-line-subtle p-3.5 space-y-2 shadow-sm">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                              <AppIcon name="bell" className="w-3 h-3" />
                              <span>マネージャーお知らせ</span>
                            </span>
                            <p className="text-[13px] text-ink-primary leading-relaxed whitespace-pre-line">
                              {msg.text}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const msgAv = resolveCampusMemberAvatar(
                    msg.senderName,
                    myName,
                    myDoodleIdx,
                    msg.isMe ? myAvatarUrl : null,
                    activeRoomPeerHints,
                    msg.isMe
                      ? { id: remoteUserId ?? undefined, doodleIdx: myDoodleIdx, avatarUrl: myAvatarUrl }
                      : { id: msg.senderId, doodleIdx: msg.senderDoodleIdx, avatarUrl: msg.senderAvatarUrl }
                  );
                  const rxEntries = Object.entries(msg.reactions ?? {}).filter(([, count]) => count > 0);
                  const startLongPress = () => {
                    openChatLongPressTriggeredRef.current = false;
                    if (openChatLongPressTimerRef.current) clearTimeout(openChatLongPressTimerRef.current);
                    openChatLongPressTimerRef.current = setTimeout(() => {
                      openChatLongPressTriggeredRef.current = true;
                      void hapticLight();
                      setOpenChatContextMenuMsgId((cur) => (cur === msg.id ? null : msg.id));
                    }, 450);
                  };
                  const cancelLongPress = () => {
                    if (openChatLongPressTimerRef.current) {
                      clearTimeout(openChatLongPressTimerRef.current);
                      openChatLongPressTimerRef.current = null;
                    }
                  };
                  const handleBubbleTap = () => {
                    if (openChatLongPressTriggeredRef.current) {
                      openChatLongPressTriggeredRef.current = false;
                      return;
                    }
                    if (openChatContextMenuMsgId) {
                      setOpenChatContextMenuMsgId(null);
                      return;
                    }
                    const now = Date.now();
                    if (
                      openChatTapRef.current &&
                      openChatTapRef.current.id === msg.id &&
                      now - openChatTapRef.current.time < 280
                    ) {
                      openChatTapRef.current = null;
                      toggleOpenChatReaction(msg.id, '❤️');
                      return;
                    }
                    openChatTapRef.current = { id: msg.id, time: now };
                  };
                  const renderBubbleBody = (darkBg: boolean) => {
                    if (msg.mediaType === 'image') {
                      if (msg.mediaUrls && msg.mediaUrls.length >= 2) {
                        return (
                          <div className="space-y-1">
                            <div
                              className="rounded-2xl overflow-hidden w-[min(68vw,272px)] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)]"
                            >
                              <div
                                className={`grid gap-[2px] bg-[#E5E8EB] ${
                                  msg.mediaUrls.length >= 5 ? 'grid-cols-3' : 'grid-cols-2'
                                }`}
                              >
                                {msg.mediaUrls.slice(0, 6).map((ref, idx) => {
                                  const tileSrc = resolveChatMediaDisplayUrl(ref, resolvedOpenChatMediaMap);
                                  const spanFull = msg.mediaUrls!.length === 3 && idx === 0;
                                  return (
                                    <button
                                      key={`${msg.id}-album-${idx}`}
                                      type="button"
                                      aria-label={`写真 ${idx + 1}枚目を拡大`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void openOpenChatMediaBubble(msg, idx);
                                      }}
                                      className={`relative overflow-hidden bg-[#F2F4F6] smooth-tap ${
                                        spanFull ? 'col-span-2 aspect-[2/1]' : 'aspect-square'
                                      }`}
                                    >
                                      {tileSrc ? (
                                        <CachedNativeImg
                                          src={tileSrc}
                                          alt={`${msg.fileName || '写真'} (${idx + 1})`}
                                          loading="eager"
                                          decoding={tileSrc.startsWith('blob:') || tileSrc.startsWith('data:') ? 'sync' : 'async'}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <div className="w-full h-full bg-[#F2F4F6]" />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                              {msg.text && !msg.text.startsWith('[写真') && msg.text !== 'メディアを送信しました' && (
                                <div className="px-3 py-2 text-[13px] text-[var(--kn-text-primary)] leading-snug break-words whitespace-pre-wrap">
                                  {msg.text}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                      const resolvedImageUrl = resolveChatMediaDisplayUrl(msg.mediaUrl, resolvedOpenChatMediaMap);
                      return msg.mediaUrl ? (
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (msg.mediaUrl && openChatMediaFailedMap[msg.mediaUrl]) {
                                retryOpenChatMediaRef(msg.mediaUrl);
                                return;
                              }
                              void openOpenChatMediaBubble(msg);
                            }}
                            className="relative w-fit max-w-[min(64vw,280px)] rounded-[18px] overflow-hidden border border-line-subtle bg-[#FFFFFF] block smooth-tap"
                          >
                            <ChatSentPhotoThumb
                              src={resolvedImageUrl}
                              alt={msg.fileName || '添付写真'}
                              mediaWidth={msg.mediaWidth}
                              mediaHeight={msg.mediaHeight}
                              downloadProgress={openChatMediaProgressMap[msg.mediaUrl] ?? 0}
                              failed={Boolean(openChatMediaFailedMap[msg.mediaUrl])}
                              maxW={280}
                              maxH={320}
                            />
                          </button>
                          {msg.text && !msg.text.startsWith('[写真]') && msg.text !== 'メディアを送信しました' && (
                            <div
                              className={`px-3.5 py-2 rounded-[18px] text-[13px] leading-snug break-words whitespace-pre-wrap ${
                                darkBg ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]' : 'bg-[#FFFFFF] text-ink-primary'
                              }`}
                            >
                              {msg.text}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div
                          className={`px-4 py-2.5 rounded-[18px] text-[14px] leading-[1.55] shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          {msg.text || '[写真]'}
                        </div>
                      );
                    }
                    if (msg.mediaType === 'video') {
                      const resolvedVideoUrl = resolveChatMediaDisplayUrl(msg.mediaUrl, resolvedOpenChatMediaMap);
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`rounded-2xl overflow-hidden border ${darkBg ? 'border-[var(--kn-brand)]' : 'border-line-subtle'} bg-[#191F28] w-[min(66vw,320px)] max-w-full`}
                        >
                          {resolvedVideoUrl ? (
                            <video
                              src={resolvedVideoUrl}
                              controls
                              playsInline
                              preload="metadata"
                              className="w-full max-h-[260px] object-contain bg-[#191F28]"
                            />
                          ) : msg.mediaUrl ? (
                            <div className="w-full h-[140px] flex items-center justify-center text-[11px] text-[#FFFFFF]/70">
                              動画を読み込み中...
                            </div>
                          ) : null}
                          <div className="px-3 py-1.5 bg-[#FFFFFF] flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-ink-primary truncate">{msg.fileName || '動画'}</span>
                            {msg.mediaUrl && (
                              <a
                                href={resolvedVideoUrl || '#'}
                                download={msg.fileName || 'video.mp4'}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!msg.mediaUrl) {
                                    e.preventDefault();
                                    return;
                                  }
                                  const downloadUrl = isDirectPlayableMediaUrl(msg.mediaUrl)
                                    ? msg.mediaUrl
                                    : resolvedVideoUrl || (await getChatMediaSignedUrl(msg.mediaUrl));
                                  if (isAndroidNativeApp()) {
                                    e.preventDefault();
                                    await saveMediaUrlFile({
                                      url: downloadUrl,
                                      filename: msg.fileName || 'video.mp4',
                                      mimeType: msg.mimeType || 'video/mp4',
                                      showNativeToast: true,
                                    });
                                    return;
                                  }
                                  if (!isDirectPlayableMediaUrl(msg.mediaUrl)) {
                                    e.preventDefault();
                                    if (downloadUrl) window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                                  }
                                }}
                                className="font-bold text-ink-primary underline shrink-0"
                              >
                                保存
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    }
                    if (msg.mediaType === 'audio') {
                      const resolvedAudioUrl = resolveChatMediaDisplayUrl(msg.mediaUrl, resolvedOpenChatMediaMap);
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`p-2.5 rounded-2xl border space-y-1.5 w-[min(68vw,320px)] max-w-full ${
                            darkBg
                              ? 'bg-[var(--kn-brand)] border-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                              : 'bg-[#FFFFFF] border-line-subtle text-ink-primary'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold truncate inline-flex items-center gap-1">
                              <AppIcon name="mic" className="w-3.5 h-3.5" />
                              <span>{msg.fileName || '音声ファイル'}</span>
                            </span>
                            <span className="font-num text-[11px] shrink-0 text-ink-secondary">
                              {formatFileSizeLabel(msg.fileSize)}
                            </span>
                          </div>
                          {resolvedAudioUrl && (
                            <audio src={resolvedAudioUrl} controls preload="metadata" className="w-full h-8" />
                          )}
                        </div>
                      );
                    }
                    if (msg.mediaType === 'file') {
                      return (
                        <a
                          href={msg.mediaUrl || '#'}
                          download={msg.fileName || 'attachment'}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (!msg.mediaUrl) {
                              e.preventDefault();
                              return;
                            }
                            const isDirectUrl =
                              msg.mediaUrl.startsWith('blob:') ||
                              msg.mediaUrl.startsWith('data:') ||
                              msg.mediaUrl.startsWith('http');
                            if (isAndroidNativeApp()) {
                              e.preventDefault();
                              const resolved = isDirectUrl ? msg.mediaUrl : await getChatMediaSignedUrl(msg.mediaUrl);
                              await saveMediaUrlFile({
                                url: resolved,
                                filename: msg.fileName || 'attachment',
                                mimeType: msg.mimeType,
                                showNativeToast: true,
                              });
                              return;
                            }
                            if (!isDirectUrl) {
                              e.preventDefault();
                              const url = await getChatMediaSignedUrl(msg.mediaUrl);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className={`px-4 py-2.5 rounded-[18px] flex items-center gap-2.5 text-left smooth-tap shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          <span className="w-8 h-8 rounded-xl bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0">
                            <AppIcon name="folder" className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[12px] font-bold truncate max-w-[170px]">{msg.fileName || '添付ファイル'}</div>
                            <div className="font-num text-[11px] text-ink-secondary">
                              {formatFileSizeLabel(msg.fileSize)} · タップで開く
                            </div>
                          </div>
                        </a>
                      );
                    }
                    if (msg.mediaType === 'voice') {
                      return (
                        <div
                          className={`px-3.5 py-2.5 rounded-[18px] flex items-center gap-2.5 shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                              ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleOpenChatVoicePlay(msg);
                            }}
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                              darkBg ? 'bg-white/20 text-white' : 'bg-[#191F28] text-[#FFFFFF]'
                            }`}
                          >
                            <AppIcon name={openChatPlayingVoiceId === msg.id ? 'pause' : 'play'} className="w-3 h-3" />
                          </button>
                          <div className="flex items-center gap-[2px] h-5">
                            {OPEN_CHAT_WAVE_BARS.map((h, idx) => (
                              <span
                                key={idx}
                            className="w-[2.5px] rounded-full bg-[#191F28]/75"
                                style={{
                                  height: `${Math.max(
                                    25,
                                    openChatPlayingVoiceId === msg.id ? ((h + idx * 17) % 90) + 10 : h
                                  )}%`,
                                }}
                              />
                            ))}
                          </div>
                          <span className="font-num text-[11px] shrink-0">{msg.voiceDurationSec ?? 5}s</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const next = openChatVoiceSpeed === 1 ? 1.5 : 1;
                              setOpenChatVoiceSpeed(next);
                              if (openChatAudioElRef.current) openChatAudioElRef.current.playbackRate = next;
                            }}
                            className={`px-1.5 py-0.5 kn-tag font-num ${
                              darkBg ? 'bg-white/20 text-white' : 'bg-surface-subtle text-ink-primary'
                            }`}
                          >
                            {openChatVoiceSpeed}x
                          </button>
                        </div>
                      );
                    }
                    const meetup = parseMeetupText(msg.text);
                    if (meetup) {
                      return (
                        <div
                          className={`px-4 py-3 rounded-[18px] space-y-2 w-[min(66vw,310px)] min-w-[180px] max-w-full shadow-[var(--kn-shadow-xs)] ${
                            darkBg
                                  ? 'rounded-tr-[6px] kn-chat-outgoing'
                              : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <AppIcon name="pin" className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-[11px] font-bold text-ink-secondary">
                              待ち合わせ場所
                            </span>
                          </div>
                          <div className="text-[13px] font-bold leading-snug break-words">{meetup.label}</div>
                          {typeof meetup.lat === 'number' && typeof meetup.lng === 'number' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenChatMeetupPin({
                                  label: meetup.label,
                                  lat: meetup.lat!,
                                  lng: meetup.lng!,
                                });
                              }}
                              className={`w-full py-1.5 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition smooth-tap ${
                                darkBg
                                  ? 'bg-[#FFFFFF] text-ink-primary'
                                  : 'bg-surface-subtle text-ink-primary border border-line-subtle'
                              }`}
                            >
                              <AppIcon name="map" className="w-3.5 h-3.5" />
                              <span>ピン位置を確認</span>
                            </button>
                          )}
                        </div>
                      );
                    }
                    const standaloneEmoji = isStandaloneEmojiMessage(msg.text);
                    if (standaloneEmoji.isEmojiOnly) {
                      return (
                        <div
                          className={`px-1 py-0.5 native-emoji select-none ${getStandaloneEmojiSizeClass(
                            standaloneEmoji.count
                          )} ${darkBg ? 'text-right' : 'text-left'}`}
                        >
                          {msg.text.trim()}
                        </div>
                      );
                    }
                    return (
                      <div
                        className={`min-w-0 max-w-full px-4 py-2.5 rounded-[18px] text-[14px] leading-[1.55] break-words whitespace-pre-wrap ${
                          darkBg
                            ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[var(--kn-shadow-xs)]'
                            : 'rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] text-ink-primary shadow-[var(--kn-shadow-xs)]'
                        }`}
                      >
                        {msg.text.split(/(https?:\/\/[^\s]+)/g).map((part, pIdx) =>
                          /^https?:\/\/[^\s]+$/i.test(part) ? (
                            <a
                              key={pIdx}
                              href={part}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className={`underline font-semibold break-all ${
                              'text-brand'
                              }`}
                            >
                              {part}
                            </a>
                          ) : (
                            <React.Fragment key={pIdx}>{part}</React.Fragment>
                          )
                        )}
                      </div>
                    );
                  };
                  const renderReactionChips = (alignEnd: boolean) =>
                    rxEntries.length > 0 ? (
                      <div className={`flex flex-wrap gap-1 mt-1 ${alignEnd ? 'justify-end' : 'justify-start'}`}>
                        {rxEntries.map(([em, count]) => {
                          const active = msg.myReaction === em;
                          return (
                            <button
                              key={em}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleOpenChatReaction(msg.id, em);
                              }}
                              className={`px-2 py-0.5 kn-control text-[13px] leading-none font-num shadow-[var(--kn-shadow-xs)] inline-flex items-center gap-1 transition ${
                                active
                                  ? 'bg-[#191F28] text-[#FFFFFF] ring-1 ring-[#191F28]'
                                  : 'bg-[#FFFFFF] text-ink-primary ring-1 ring-black/[0.06]'
                              }`}
                            >
                              <span className="native-emoji">{em}</span>
                              {count > 1 ? <span className="text-[11px] font-bold">{count}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null;

                  if (msg.isMe) {
                    return (
                      <div
                        key={msg.id}
                        ref={(el) => {
                          openChatMsgRefs.current[msg.id] = el;
                        }}
                        data-chat-date-label={dateLabel}
                        className={`flex flex-col items-end rounded-xl transition-colors ${
                          msgIdx === 0 ? '' : cluster.isClusterStart ? 'mt-2.5' : 'mt-1'
                        } ${openChatHighlightedMsgId === msg.id ? 'bg-[#FFEFBF]/70 p-1' : isHighlighted ? 'bg-[#FFF9E7]/55 p-1' : ''}`}
                      >
                        {renderDateDividerIfNeeded()}
                        <div
                          {...replySwipe(() => {
                            setOpenChatReplyTarget(msg);
                            setOpenChatContextMenuMsgId(null);
                            openChatComposerFocusRef.current?.();
                          }, cancelLongPress)}
                          onPointerDown={startLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onClick={handleBubbleTap}
                          className="flex flex-col items-end max-w-[78%] min-w-0 select-none"
                        >
                          {msg.replyPreview && (
                            <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-[#191F28] border-[#FFFFFF]/60 text-[#E5E8EB] text-[11px] truncate max-w-full">
                              {msg.replyPreview}
                            </div>
                          )}
                          <div className="flex items-end gap-1.5 min-w-0 flex-row-reverse">
                            {renderBubbleBody(true)}
                            <div className="flex flex-col items-end shrink-0 pb-0.5 gap-0.5">
                              {msg.deliveryStatus === 'failed' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRetryOpenChatMessage(activeRoom, msg);
                                  }}
                                  className="px-1.5 py-0.5 kn-control crayon-pink-badge text-[11px] font-bold smooth-tap"
                                >
                                  再送
                                </button>
                              )}
                              {msg.deliveryStatus === 'sending' && (
                                <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">送信中</span>
                              )}
                              {(cluster.showTimestamp || msg.deliveryStatus === 'sending' || msg.deliveryStatus === 'failed') && (
                                <span className="font-num tabular-nums text-[11px] text-ink-secondary">
                                  {bubbleTimeLabel}
                                </span>
                              )}
                            </div>
                          </div>
                          {renderReactionChips(true)}
                        </div>
                      </div>
                    );
                  }
                  const senderMember = (activeRoom.members ?? []).find((m) => m.name === msg.senderName || (msg.isMe && m.id === userId));
                  const cleanedSenderMeta = msg.senderMeta
                    ? msg.senderMeta.replace(/^(マネージャー|副マネージャー)\s*·\s*/, '').trim()
                    : '';
                  return (
                    <div
                      key={msg.id}
                      ref={(el) => {
                        openChatMsgRefs.current[msg.id] = el;
                      }}
                      data-chat-date-label={dateLabel}
                      className={`flex flex-col items-start rounded-xl transition-colors ${
                        msgIdx === 0 ? '' : cluster.isClusterStart ? 'mt-2.5' : 'mt-1'
                      } ${openChatHighlightedMsgId === msg.id ? 'bg-[#FFEFBF]/70 p-1' : isHighlighted ? 'bg-[#FFF9E7]/55 p-1' : ''}`}
                    >
                      {renderDateDividerIfNeeded()}
                      <div className="flex items-start gap-2.5 min-w-0 w-full">
                        {cluster.showSenderHeader || showDateDivider ? (
                          <UserAvatar
                            doodleIdx={msgAv.doodleIdx}
                            customPhotoUrl={msgAv.photoUrl}
                            sizeClass="w-8 h-8 mt-0.5 shrink-0"
                          />
                        ) : (
                          <div className="w-8 shrink-0" aria-hidden="true" />
                        )}
                        <div
                          {...replySwipe(() => {
                            setOpenChatReplyTarget(msg);
                            setOpenChatContextMenuMsgId(null);
                            openChatComposerFocusRef.current?.();
                          }, cancelLongPress)}
                          onPointerDown={startLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onClick={handleBubbleTap}
                          className="flex-1 min-w-0 flex flex-col items-start select-none"
                        >
                          {(cluster.showSenderHeader || showDateDivider) && (
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap min-w-0">
                            <span className="text-[12px] font-bold text-ink-primary truncate max-w-[140px]">
                              {msg.isMe ? (myName.trim() || msg.senderName) : msg.senderName}
                            </span>
                            {senderMember?.role === 'manager' && (
                              <span className="inline-flex items-center rounded-[5px] bg-brand px-1.5 py-0.5 text-[11px] font-bold text-white shrink-0">
                                マネージャー
                              </span>
                            )}
                            {senderMember?.role === 'sub_manager' && (
                              <span className="inline-flex items-center rounded-[5px] kn-chat-sub-manager px-1.5 py-0.5 text-[11px] font-bold shrink-0">
                                副マネージャー
                              </span>
                            )}
                            {cleanedSenderMeta && (
                              <span className="text-[11px] text-ink-secondary truncate">{cleanedSenderMeta}</span>
                            )}
                          </div>
                          )}
                          {msg.replyPreview && (
                            <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-surface-subtle border-[#191F28] text-[var(--kn-text-muted)] text-[11px] truncate max-w-[78%]">
                              {msg.replyPreview}
                            </div>
                          )}
                          <div className="flex items-end gap-1.5 max-w-[78%] min-w-0">
                            {renderBubbleBody(false)}
                            {cluster.showTimestamp && (
                              <span className="font-num tabular-nums text-[11px] text-ink-secondary shrink-0 pb-0.5">{bubbleTimeLabel}</span>
                            )}
                          </div>
                          {renderReactionChips(false)}
                        </div>
                      </div>
                    </div>
                  );
                })}
                  </>
                );
              })()}
              {openChatUploadingPhotos
                .filter((opt) => opt.roomId === activeRoom.id)
                .map((opt) => (
                <ChatUploadingPhotoBubble
                  key={opt.id}
                  previewUrl={opt.previewUrl}
                  previewUrls={opt.previewUrls}
                  progress={opt.progress}
                  width={opt.width}
                  height={opt.height}
                  caption={opt.caption}
                />
              ))}
              {openChatTypingPeer && (
                <div className="flex items-start gap-2 pt-2 anim-fade">
                  <div className="px-3.5 py-2 rounded-[18px] rounded-tl-[6px] kn-chat-peer bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.06)] text-[11px] text-[var(--kn-text-muted)] inline-flex items-center gap-1.5">
                    <span className="font-semibold text-ink-primary">{openChatTypingPeer}</span>
                    <span>が入力中</span>
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot [animation-delay:-0.25s]" />
                      <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot [animation-delay:-0.12s]" />
                      <span className="w-1 h-1 rounded-full bg-[#6B7684] kn-typing-dot" />
                    </span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
              </div>
              {!isOpenChatNearBottom && (
                <button
                  type="button"
                  onClick={() => scrollOpenChatToBottom('smooth')}
                  aria-label="最新メッセージへ移動"
                  className="absolute right-3.5 bottom-3 z-20 px-3 py-1.5 kn-control bg-[#FFFFFF]/95 border border-line-subtle shadow-[0_4px_14px_rgba(25,31,40,0.12)] text-[11px] font-bold text-ink-primary inline-flex items-center gap-1 smooth-tap"
                >
                  {openChatNewCount > 0 ? (
                    <>
                      <span className="text-brand">新着{openChatNewCount}件</span>
                      <span>↓</span>
                    </>
                  ) : (
                    <span>↓ 最新</span>
                  )}
                </button>
              )}
            </div>

            {openChatReplyTarget && (
              <div className="mx-3 mb-1 px-3.5 py-2 rounded-[18px] bg-[#FFFFFF] border border-line-subtle shadow-[var(--kn-shadow-xs)] flex items-center justify-between gap-2 shrink-0 anim-fade">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-ink-primary">
                    {openChatReplyTarget.senderName} に返信
                  </div>
                  <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
                    {getOpenChatReplyPreview(openChatReplyTarget) || openChatReplyTarget.text}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="返信を取り消す"
                  onClick={() => setOpenChatReplyTarget(null)}
                  className="text-xs text-[var(--kn-text-muted)] px-1.5"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Bottom Composer — Seamless Floating Pill over Continuous Background */}
            <div className="px-3 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] space-y-2 shrink-0">
              {(actionError || chatError) && currentRemoteRoomId && (
                <p role="status" className="text-[11px] font-medium text-ink-secondary px-2">
                  {actionError || chatError}
                </p>
              )}
              {isGroupAutoArchived(activeRoom) ? (
                <div className="w-full py-2.5 text-center text-xs font-semibold text-[var(--kn-text-secondary)] bg-[#FFFFFF]/90 kn-control shadow-xs">
                  アーカイブ済み（閲覧専用）
                </div>
              ) : !activeRoom.joined ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    setPendingConfirm({
                      title: 'グループに参加しますか？',
                      message: `「${activeRoom.title}」に参加するとメンバーとのトーク・位置・メディア共有ができます。`,
                      confirmLabel: '参加する',
                      onConfirm: () => {
                        setPendingConfirm(null);
                        handleDirectJoin(activeRoom);
                      },
                    })
                  }
                  className="w-full py-3 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-xs font-bold shadow-[var(--kn-shadow-sm)] smooth-tap"
                >
                  グループに参加してチャットを開く
                </button>
              ) : (
                <OpenChatComposer
                  draftKey={practice ? '' : 'komanavi.talk.' + wallpaperScope + '.' + activeRoom.id}
                  key={activeRoom.id}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  saving={saving}
                  recording={openChatRecording}
                  recordSec={openChatRecordSec}
                  tgAttachTab={tgAttachTab}
                  focusRef={openChatComposerFocusRef}
                  onOpenAttachTab={(tab) => {
                    setTgAttachTab((cur) => (cur === tab ? null : tab));
                  }}
                  onStartVoiceRecording={() => void startOpenChatVoiceRecording()}
                  onStopVoiceRecording={(sendVoice) => void stopOpenChatVoiceRecording(sendVoice)}
                  onTypingChange={(typing) => {
                    const senderNick = myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた';
                    openChatSendTypingRef.current?.(senderNick, typing);
                  }}
                  onSend={handleSendOpenChat}
                />
              )}
            </div>

<CampusGroupOverlays scope="chat" values={{ activeRoom, activeRoomSortedMessages, activeRoomPeerHints, activeRoomWallpaper, chatDrawerAsideRef, chatDrawerBackdropRef, chatDrawerOpen, chatDrawerSettingsRef, chatToolModal, chatToolSheet, drawerSwipeRef, expandedChatParticipantsRoomId, handleCreatePoll, handleCreateScheduleOrLightning, handleLeaveRoom, handleRateManner, handleSaveManagerSettings, handleSendOpenChatAttachment, handleUpdateRoomCover, isClubManager, mutedGroupRoomIds, myAvatarUrl, myDoodleIdx, myName, onBlockUser, onOpenMemberProfile, onShareToFeed, onToast, openChatComposerFocusRef, openChatContextMenuMsgId, openChatMeetupPin, openChatViewerMedia, openImagePreview, openOpenChatMediaBubble, pinnedGroupRoomIds, OPEN_CHAT_QUICK_REACTIONS, pinOpenChatMessageAsAnnouncement, remoteUserId, requestShareGroupInvite, resolvedOpenChatMediaMap, roomCoverUploading, roomWallpaperInputRef, saving, scrollOpenChatToBottom, setActiveRoomId, setActiveRoomWallpaper, setChatDrawerOpen, setChatSearchOpen, setChatToolModal, setExpandedChatParticipantsRoomId, setManagerRoomId, setOpenChatContextMenuMsgId, setOpenChatLocallyBlockedIds, setOpenChatMeetupPin, setOpenChatReplyTarget, setOpenChatUploadingPhotos, setOpenChatViewerMedia, setPendingConfirm, setShowMannerPicker, setTgAttachTab, setToolNoticeDraft, setToolPollOpts, setToolPollQ, setToolSchDay, setToolSchLoc, setToolSchMax, setToolSchMonth, setToolSchTime, setToolSchTitle, setToolSchWeekday, showMannerPicker, startOpenChatVoiceRecording, tgAttachTab, toggleGroupMute, toggleGroupPin, toggleOpenChatReaction, toolNoticeDraft, toolPollOpts, toolPollQ, toolSchDay, toolSchLoc, toolSchMax, toolSchMonth, toolSchTime, toolSchTitle, toolSchWeekday, uni, userId, wallpaperScope, CHAT_DISPATCH_PHASE_PCT }} />
          </div>
        </ModalPortal>
      )}
    </>
  );
}
