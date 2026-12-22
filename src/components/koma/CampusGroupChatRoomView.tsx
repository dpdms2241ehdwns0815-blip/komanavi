'use client';

import { useState } from 'react';
import { DEFAULT_GROUP_CHAT_BACKGROUND } from '@/lib/chatWallpaper';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { CampusGroupOverlays } from './CampusGroupOverlays';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { CampusGroupChatMessageCanvas, type ChatRoomViewValues } from './CampusGroupChatMessageCanvas';

const chatToolButtonClassName = 'inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)] disabled:opacity-40 smooth-tap';

export function CampusGroupChatRoomView({ values }: { values: ChatRoomViewValues }) {
  const { AppIcon, CHAT_DISPATCH_PHASE_PCT, CachedNativeImg, ChatFloatingDatePill, ChatInlineDateDivider, ChatSentPhotoThumb, ChatUploadingPhotoBubble, GroupAvatarTile, ModalPortal, OPEN_CHAT_QUICK_REACTIONS, OPEN_CHAT_WAVE_BARS, OpenChatComposer, UserAvatar, actionError, activeRoom, activeRoomPeerHints, activeRoomSortedMessages, activeRoomWallpaper, blockedUserSet, chatDrawerAsideRef, chatDrawerBackdropRef, chatDrawerOpen, chatDrawerSettingsRef, chatEndRef, chatError, chatNowMs, chatScrollRef, chatSearchOpen, chatSearchQuery, chatSwipeRef, chatToolDrag, chatToolModal, chatToolSheet, computeMessageClusters, currentRemoteRoomId, drawerSwipeRef, expandedChatParticipantsRoomId, floatingDateLabel, floatingDateVisible, formatChatBubbleTime, formatChatDateDividerLabel, formatFileSizeLabel, getChatDateBucketKey, getChatMediaSignedUrl, getOpenChatReplyPreview, getStandaloneEmojiSizeClass, handleChatScroll, handleChatTouchMove, handleCreatePoll, handleCreateScheduleOrLightning, handleDirectJoin, handleLeaveRoom, handleRateManner, handleRetryOpenChatMessage, handleSaveManagerSettings, handleSendOpenChat, handleSendOpenChatAttachment, handleToggleJoinSchedule, handleUpdateRoomCover, handleVotePoll, hapticLight, isAndroidNativeApp, isClubManager, isDirectPlayableMediaUrl, isGroupAutoArchived, isOpenChatNearBottom, isOpenChatNearBottomRef, isStandaloneEmojiMessage, jumpOpenChatSearchMatch, mutedGroupRoomIds, myAvatarUrl, myDoodleIdx, myName, onBlockUser, onOpenMemberProfile, onShareToFeed, onToast, openChatAudioElRef, openChatComposerFocusRef, openChatContextMenuMsgId, openChatEffectiveLimit, openChatHighlightedMsgId, openChatLocallyBlockedIds, openChatLongPressTimerRef, openChatLongPressTriggeredRef, openChatMediaFailedMap, openChatMediaProgressMap, openChatMeetupPin, openChatMsgRefs, openChatNewCount, openChatPlayingVoiceId, openChatPrependAnchorRef, openChatProgrammaticScrollUntilRef, openChatRecordSec, openChatRecording, openChatReplyTarget, openChatSearchIdx, openChatSearchMatchIds, openChatSearchMatchSet, openChatSendTypingRef, openChatTapRef, openChatTypingPeer, openChatUploadingPhotos, openChatUserScrolledUpRef, openChatViewerMedia, openChatVoiceSpeed, openImagePreview, openOpenChatMediaBubble, parseMeetupText, pinOpenChatMessageAsAnnouncement, pinnedGroupRoomIds, pinnedOpenChatMsgIdsRef, practice, remoteUserId, replySwipe, requestShareGroupInvite, resolveCampusMemberAvatar, resolveChatMediaDisplayUrl, resolvedOpenChatMediaMap, retryOpenChatMediaRef, roomCoverUploading, roomWallpaperInputRef, saveMediaUrlFile, saving, scrollOpenChatToBottom, scrollToOpenChatMessage, setActionError, setActiveRoomId, setActiveRoomWallpaper, setChatDrawerOpen, setChatError, setChatSearchOpen, setChatSearchQuery, setChatToolModal, setDetailRoomId, setExpandedChatParticipantsRoomId, setIsOpenChatNearBottom, setManagerRoomId, setOpenChatContextMenuMsgId, setOpenChatLocallyBlockedIds, setOpenChatMeetupPin, setOpenChatNewCount, setOpenChatReplyTarget, setOpenChatUploadingPhotos, setOpenChatViewerMedia, setOpenChatVisibleLimit, setOpenChatVoiceSpeed, setPendingConfirm, setRefreshKey, setShowMannerPicker, setTgAttachTab, setToolNoticeDraft, setToolPollOpts, setToolPollQ, setToolSchDay, setToolSchLoc, setToolSchMax, setToolSchMonth, setToolSchTime, setToolSchTitle, setToolSchWeekday, showMannerPicker, startOpenChatVoiceRecording, stopOpenChatVoiceRecording, tgAttachTab, toggleGroupMute, toggleGroupPin, toggleOpenChatReaction, toggleOpenChatVoicePlay, toolNoticeDraft, toolPollOpts, toolPollQ, toolSchDay, toolSchLoc, toolSchMax, toolSchMonth, toolSchTime, toolSchTitle, toolSchWeekday, uni, userId, wallpaperScope } = values;

  const noticeStorageKey = `komanavi_group_hidden_notices_v1_${uni}_${userId || 'guest'}`;
  const [noticePreferences, setNoticePreferences] = useState<{
    storageKey: string;
    hiddenByRoom: Record<string, string>;
  } | null>(null);
  const hiddenByRoom = noticePreferences?.storageKey === noticeStorageKey
    ? noticePreferences.hiddenByRoom
    : readCachedJson<Record<string, string>>(noticeStorageKey, {});
  const roomId = activeRoom?.id;
  const announcement = activeRoom?.pinnedAnnouncement?.trim();
  const noticeKey = announcement ? JSON.stringify([activeRoom?.pinnedMessageId ?? null, announcement]) : null;
  const isNoticeHidden = Boolean(roomId && noticeKey && hiddenByRoom[roomId] === noticeKey);

  const setNoticeHidden = (hidden: boolean) => {
    if (!roomId || !noticeKey) return;
    const next = { ...readCachedJson<Record<string, string>>(noticeStorageKey, {}) };
    if (hidden) {
      next[roomId] = noticeKey;
    } else {
      delete next[roomId];
    }
    writeCachedJson(noticeStorageKey, next);
    setNoticePreferences({ storageKey: noticeStorageKey, hiddenByRoom: next });
  };

  return (
    <>
      {activeRoom && activeRoom.joined && (
        <ModalPortal>
          <TabletFloatingWindow
            zIndexClass="z-50"
            solidBackdrop
            enterDirection="east"
            onBackdropClick={() => {
              setActiveRoomId(null);
              setChatDrawerOpen(false);
              setChatSearchOpen(false);
              setChatSearchQuery('');
              setChatToolModal(null);
            }}
          >
            <div
              data-no-chapter-swipe="strict"
              onTouchStart={(e) => {
                if (chatDrawerOpen || chatToolModal || e.touches.length !== 1 || (typeof window !== 'undefined' && window.innerWidth >= 768)) return;
              const targetEl = e.target as Element;
              const t = e.touches[0];
              if (!t) return;
              if (
                targetEl.closest('input, textarea, select, [data-no-chat-drawer-swipe]') ||
                (t.clientX < window.innerWidth - 30 && targetEl.closest('[data-reply-bubble]'))
              ) {
                return;
              }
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
            data-paper={activeRoomWallpaper?.startsWith('data:') ? 'photo' : activeRoomWallpaper ?? DEFAULT_GROUP_CHAT_BACKGROUND}
            style={
              activeRoomWallpaper?.startsWith('data:image/')
                ? {
                    backgroundImage: `linear-gradient(rgba(255,255,255,0.22), rgba(255,255,255,0.22)), url(${activeRoomWallpaper})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
            className={`relative w-full h-full flex flex-col anim-slide lg:animate-none overflow-hidden kn-chat-grid-bg ${
              activeRoomWallpaper?.startsWith('data:image/') ? 'bg-[var(--kn-surface)]' : ''
            }`}
          >
            {/* Header with Clean Club Info + Search + Menu Drawer — White Top Bar */}
            <div className="px-4 py-2.5 bg-[var(--kn-surface)] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 w-full max-w-full">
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
                  className="w-9 h-9 -ml-1.5 rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRoomId(activeRoom.id)}
                  className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 text-left kn-press smooth-tap"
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
                      <span className="text-[14px] sm:text-[15px] font-bold text-[var(--kn-text-primary)] leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">
                        {activeRoom.title}
                      </span>
                      <span className="font-num tabular-nums text-[11px] sm:text-[12px] font-semibold text-[var(--kn-brand)] shrink-0 pt-0.5">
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
              <div className="flex items-center gap-0.5 -mr-1 shrink-0">
                <button
                  type="button"
                  aria-label="トーク内検索"
                  onClick={() => {
                    setChatSearchOpen((v) => !v);
                    if (chatSearchOpen) setChatSearchQuery('');
                  }}
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                >
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                      chatSearchOpen
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)]'
                    }`}
                  >
                    <AppIcon name="search" className="w-4 h-4" />
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="グループメニュー"
                  onClick={() => setChatDrawerOpen(true)}
                  className="relative w-9 h-9 rounded-full text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4.5 h-4.5">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                  {isClubManager(activeRoom) && (activeRoom.pendingRequests?.length ?? 0) > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--kn-status-danger)]" />
                  )}
                </button>
              </div>
            </div>

            {/* Inline Chat Message Search Bar */}
            {chatSearchOpen && (
              <div className="px-4 py-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-1.5 shrink-0 anim-fade">
                <div className="relative flex-1 min-w-0">
                  <AppIcon
                    name="search"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--kn-text-muted)]"
                  />
                  <input
                    type="text"
                    autoFocus
                    name="komanavi-chat-search"
                    autoComplete="off"
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    placeholder="トーク内のメッセージを検索..."
                    className="kn-input w-full h-9 pl-8 pr-3 text-[13px]"
                  />
                </div>
                {chatSearchQuery && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <span className="font-num tabular-nums text-[11px] font-semibold text-[var(--kn-text-muted)] px-1">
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
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                        >
                          <span className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold flex items-center justify-center transition-colors">
                            ↑
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label="次の検索結果"
                          onClick={() => jumpOpenChatSearchMatch(1)}
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                        >
                          <span className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold flex items-center justify-center transition-colors">
                            ↓
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}
                {chatSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setChatSearchQuery('')}
                    className="text-[11px] font-bold text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 kn-press"
                  >
                    クリア
                  </button>
                )}
              </div>
            )}

            <div className="flex shrink-0 flex-wrap items-center gap-x-2 bg-[var(--kn-surface)] px-4 pb-1">
              {announcement && !isNoticeHidden && (
                <div className="flex min-w-0 basis-full items-center min-[420px]:flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      const storedPinId = activeRoom.pinnedMessageId ?? pinnedOpenChatMsgIdsRef.current[activeRoom.id];
                      let targetMsgId: string | null =
                        storedPinId && activeRoomSortedMessages.some((m) => m.id === storedPinId)
                          ? storedPinId
                          : null;
                      if (!targetMsgId) {
                        const normalizedNotice = announcement.replace(/\s+/g, ' ');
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
                    title={announcement}
                    className="flex min-h-[40px] min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1 text-left hover:bg-[var(--kn-surface-subtle)] focus-visible:outline-offset-[-2px] smooth-tap"
                  >
                    <AppIcon name="bellOutline" className="size-3.5 shrink-0 text-[var(--kn-badge-blue-ink)]" />
                    <span className="min-w-0 truncate text-[12px] font-medium text-[var(--kn-text-primary)]">
                      {announcement}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="お知らせを非表示"
                    onClick={() => setNoticeHidden(true)}
                    className="min-h-[40px] shrink-0 rounded-lg px-2 text-[11px] font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)] focus-visible:outline-offset-[-2px] smooth-tap"
                  >
                    非表示
                  </button>
                </div>
              )}

              <div
                {...chatToolDrag.handlers}
                className="flex max-w-full shrink-0 items-center overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing"
              >
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolSchTitle('');
                    setToolSchLoc('');
                    setChatToolModal('schedule');
                  }}
                  className={chatToolButtonClassName}
                >
                  <AppIcon name="calendar" className="size-3.5" />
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
                  className={chatToolButtonClassName}
                >
                  <AppIcon name="clipboard" className="size-3.5" />
                  <span>投票</span>
                </button>
                {isNoticeHidden && (
                  <button
                    type="button"
                    onClick={() => setNoticeHidden(false)}
                    className={chatToolButtonClassName}
                  >
                    お知らせを再表示
                  </button>
                )}
                {isClubManager(activeRoom) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                        setChatToolModal('notice');
                      }}
                      className={chatToolButtonClassName}
                    >
                      <AppIcon name="bell" className="size-3.5" />
                      <span>お知らせ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setManagerRoomId(activeRoom.id)}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-bold text-[var(--kn-brand)] hover:bg-[var(--kn-surface-subtle)] smooth-tap"
                    >
                      <AppIcon name="shield" className="size-3.5" />
                      <span>管理</span>
                      {(activeRoom.pendingRequests?.length ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] font-num tabular-nums text-[11px] font-bold leading-none">
                          {activeRoom.pendingRequests?.length}
                        </span>
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>

            <CampusGroupChatMessageCanvas activeRoom={activeRoom} values={values} />
            {/* Bottom Composer — Seamless Floating Pill over Continuous Background */}
            <div className="px-4 pt-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] space-y-2 shrink-0">
              {(actionError || chatError) && currentRemoteRoomId && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] px-3 py-1.5 text-[11px] font-medium text-[var(--kn-text-secondary)] shadow-[var(--kn-shadow-xs)]"
                >
                  <p className="min-w-0 flex-1 leading-snug">{actionError || chatError}</p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {chatError && (
                      <button
                        type="button"
                        onClick={() => {
                          setChatError(null);
                          setRefreshKey((key: number) => key + 1);
                        }}
                        className="font-bold text-[var(--kn-text-primary)] underline px-1 py-0.5 kn-press smooth-tap"
                      >
                        再試行
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="エラー表示を閉じる"
                      onClick={() => {
                        setActionError(null);
                        setChatError(null);
                      }}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-subtle)] kn-press smooth-tap"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}
              {isGroupAutoArchived(activeRoom) ? (
                <div className="w-full py-2.5 text-center text-[12px] font-semibold text-[var(--kn-text-secondary)] bg-surface-card/90 kn-control shadow-[var(--kn-shadow-xs)]">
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
                  className="w-full min-h-[44px] py-3 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold shadow-[var(--kn-shadow-sm)] kn-press smooth-tap"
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
          </TabletFloatingWindow>
        </ModalPortal>
      )}
    </>
  );
}
