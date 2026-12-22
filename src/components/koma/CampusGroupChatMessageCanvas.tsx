'use client';

import React, { useRef } from 'react';
import type { CampusOpenChatMessage, CampusGroupRoom } from '@/lib/campusGroups';
import type { KomaAvatarPeerHint } from '@/components/koma/komaShared';
import { sliceProgressiveWindow } from '@/hooks/useProgressiveList';
import { evaluateChatScrollEvent } from '@/lib/chatScrollPin';

type ChatRoomViewKey = 'AppIcon' | 'CHAT_DISPATCH_PHASE_PCT' | 'CachedNativeImg' | 'ChatFloatingDatePill' | 'ChatInlineDateDivider' | 'ChatSentPhotoThumb' | 'ChatUploadingPhotoBubble' | 'GroupAvatarTile' | 'ModalPortal' | 'OPEN_CHAT_QUICK_REACTIONS' | 'OPEN_CHAT_WAVE_BARS' | 'OpenChatComposer' | 'UserAvatar' | 'actionError' | 'activeRoom' | 'activeRoomPeerHints' | 'activeRoomSortedMessages' | 'activeRoomWallpaper' | 'blockedUserSet' | 'chatDrawerAsideRef' | 'chatDrawerBackdropRef' | 'chatDrawerOpen' | 'chatDrawerSettingsRef' | 'chatEndRef' | 'chatError' | 'chatNowMs' | 'chatScrollRef' | 'chatSearchOpen' | 'chatSearchQuery' | 'chatSwipeRef' | 'chatToolDrag' | 'chatToolModal' | 'chatToolSheet' | 'computeMessageClusters' | 'currentRemoteRoomId' | 'drawerSwipeRef' | 'expandedChatParticipantsRoomId' | 'floatingDateLabel' | 'floatingDateVisible' | 'formatChatBubbleTime' | 'formatChatDateDividerLabel' | 'formatFileSizeLabel' | 'getChatDateBucketKey' | 'getChatMediaSignedUrl' | 'getOpenChatReplyPreview' | 'getStandaloneEmojiSizeClass' | 'handleChatScroll' | 'handleChatTouchMove' | 'handleCreatePoll' | 'handleCreateScheduleOrLightning' | 'handleDirectJoin' | 'handleLeaveRoom' | 'handleRateManner' | 'handleRetryOpenChatMessage' | 'handleSaveManagerSettings' | 'handleSendOpenChat' | 'handleSendOpenChatAttachment' | 'handleToggleJoinSchedule' | 'handleUnsendOpenChatMessage' | 'handleUpdateRoomCover' | 'handleVotePoll' | 'hapticLight' | 'isAndroidNativeApp' | 'isClubManager' | 'isDirectPlayableMediaUrl' | 'isGroupAutoArchived' | 'isOpenChatNearBottom' | 'isOpenChatNearBottomRef' | 'isStandaloneEmojiMessage' | 'jumpOpenChatSearchMatch' | 'mutedGroupRoomIds' | 'myAvatarUrl' | 'myDoodleIdx' | 'myName' | 'onBlockUser' | 'onOpenMemberProfile' | 'onShareToFeed' | 'onToast' | 'openChatAudioElRef' | 'openChatComposerFocusRef' | 'openChatContextMenuMsgId' | 'openChatEffectiveLimit' | 'openChatEntryPinToBottomRef' | 'openChatHighlightedMsgId' | 'openChatLastUserScrollGestureAtRef' | 'openChatLocallyBlockedIds' | 'openChatLongPressTimerRef' | 'openChatLongPressTriggeredRef' | 'openChatMediaFailedMap' | 'openChatMediaProgressMap' | 'openChatMeetupPin' | 'openChatMsgRefs' | 'openChatNewCount' | 'openChatPlayingVoiceId' | 'openChatPrependAnchorRef' | 'openChatProgrammaticScrollUntilRef' | 'openChatRecordSec' | 'openChatRecording' | 'openChatReplyTarget' | 'openChatSearchIdx' | 'openChatSearchMatchIds' | 'openChatSearchMatchSet' | 'openChatSendTypingRef' | 'openChatTapRef' | 'openChatTouchStartYRef' | 'openChatTypingPeer' | 'openChatUploadingPhotos' | 'openChatUserScrolledUpRef' | 'openChatUserTouchActiveRef' | 'openChatViewerMedia' | 'openChatVoiceSpeed' | 'openImagePreview' | 'openOpenChatMediaBubble' | 'parseMeetupText' | 'pinOpenChatMessageAsAnnouncement' | 'pinnedGroupRoomIds' | 'pinnedOpenChatMsgIdsRef' | 'practice' | 'remoteUserId' | 'repinOpenChatBottomIfPinned' | 'replySwipe' | 'requestShareGroupInvite' | 'resolveCampusMemberAvatar' | 'resolveChatMediaDisplayUrl' | 'resolvedOpenChatMediaMap' | 'retryOpenChatMediaRef' | 'roomCoverUploading' | 'roomWallpaperInputRef' | 'saveMediaUrlFile' | 'saving' | 'scrollOpenChatToBottom' | 'scrollToOpenChatMessage' | 'setActionError' | 'setActiveRoomId' | 'setActiveRoomWallpaper' | 'setChatDrawerOpen' | 'setChatError' | 'setChatSearchOpen' | 'setChatSearchQuery' | 'setChatToolModal' | 'setDetailRoomId' | 'setExpandedChatParticipantsRoomId' | 'setIsOpenChatNearBottom' | 'setManagerRoomId' | 'setOpenChatContextMenuMsgId' | 'setOpenChatLocallyBlockedIds' | 'setOpenChatMeetupPin' | 'setOpenChatNewCount' | 'setOpenChatReplyTarget' | 'setOpenChatUploadingPhotos' | 'setOpenChatViewerMedia' | 'setOpenChatVisibleLimit' | 'setOpenChatVoiceSpeed' | 'setPendingConfirm' | 'setRefreshKey' | 'setShowMannerPicker' | 'setTgAttachTab' | 'setToolNoticeDraft' | 'setToolPollOpts' | 'setToolPollQ' | 'setToolSchDay' | 'setToolSchLoc' | 'setToolSchMax' | 'setToolSchMonth' | 'setToolSchTime' | 'setToolSchTitle' | 'setToolSchWeekday' | 'showMannerPicker' | 'startOpenChatVoiceRecording' | 'stopOpenChatVoiceRecording' | 'tgAttachTab' | 'toggleGroupMute' | 'toggleGroupPin' | 'toggleOpenChatReaction' | 'toggleOpenChatVoicePlay' | 'toolNoticeDraft' | 'toolPollOpts' | 'toolPollQ' | 'toolSchDay' | 'toolSchLoc' | 'toolSchMax' | 'toolSchMonth' | 'toolSchTime' | 'toolSchTitle' | 'toolSchWeekday' | 'uni' | 'userId' | 'wallpaperScope';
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
export type ChatRoomViewValues = Partial<Record<Exclude<ChatRoomViewKey, ChatRoomViewTypedKey>, any>> & {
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

export function CampusGroupChatMessageCanvas({
  values,
  activeRoom,
}: {
  values: ChatRoomViewValues;
  activeRoom: CampusGroupRoom;
}) {
  const { AppIcon, CachedNativeImg, ChatFloatingDatePill, ChatInlineDateDivider, ChatSentPhotoThumb, ChatUploadingPhotoBubble, OPEN_CHAT_WAVE_BARS, UserAvatar, activeRoomPeerHints, activeRoomSortedMessages, blockedUserSet, chatEndRef, chatNowMs, chatScrollRef, chatSearchQuery, computeMessageClusters, floatingDateLabel, floatingDateVisible, formatChatBubbleTime, formatChatDateDividerLabel, formatFileSizeLabel, getChatDateBucketKey, getChatMediaSignedUrl, getOpenChatReplyPreview, getStandaloneEmojiSizeClass, handleChatScroll, handleChatTouchMove, handleRetryOpenChatMessage, handleToggleJoinSchedule, handleVotePoll, hapticLight, isAndroidNativeApp, isDirectPlayableMediaUrl, isOpenChatNearBottom, isOpenChatNearBottomRef, isStandaloneEmojiMessage, myAvatarUrl, myDoodleIdx, myName, onOpenMemberProfile, userId, openChatAudioElRef, openChatComposerFocusRef, openChatContextMenuMsgId, openChatEffectiveLimit, openChatEntryPinToBottomRef, openChatHighlightedMsgId, openChatLastUserScrollGestureAtRef, openChatLocallyBlockedIds, openChatLongPressTimerRef, openChatLongPressTriggeredRef, openChatMediaFailedMap, openChatMediaProgressMap, openChatMeetupPin, openChatMsgRefs, openChatNewCount, openChatPlayingVoiceId, openChatPrependAnchorRef, openChatProgrammaticScrollUntilRef, openChatReplyTarget, openChatSearchIdx, openChatSearchMatchIds, openChatSearchMatchSet, openChatTapRef, openChatTouchStartYRef, openChatTypingPeer, openChatUploadingPhotos, openChatUserScrolledUpRef, openChatUserTouchActiveRef, openChatVoiceSpeed, openOpenChatMediaBubble, parseMeetupText, remoteUserId, repinOpenChatBottomIfPinned, replySwipe, resolveCampusMemberAvatar, resolveChatMediaDisplayUrl, resolvedOpenChatMediaMap, retryOpenChatMediaRef, saveMediaUrlFile, scrollOpenChatToBottom, scrollToOpenChatMessage, setIsOpenChatNearBottom, setOpenChatContextMenuMsgId, setOpenChatMeetupPin, setOpenChatNewCount, setOpenChatReplyTarget, setOpenChatVisibleLimit, setOpenChatVoiceSpeed, toggleOpenChatReaction, toggleOpenChatVoicePlay } = values;
  const prevScrollMetricsRef = useRef<{ roomId: string; top: number; height: number } | null>(null);
  const isDraggingUpRef = useRef(false);

  return (
    <>
      {/* Message Canvas — Transparent over Continuous Background */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <ChatFloatingDatePill label={floatingDateLabel} visible={floatingDateVisible} />
        <div
          ref={chatScrollRef}
          onTouchStartCapture={(e) => {
            openChatUserTouchActiveRef.current = true;
            isDraggingUpRef.current = false;
            openChatTouchStartYRef.current = e.touches[0]?.clientY ?? null;
            openChatProgrammaticScrollUntilRef.current = 0;
            openChatLastUserScrollGestureAtRef.current = Date.now();
          }}
          onTouchMoveCapture={(e) => {
            openChatLastUserScrollGestureAtRef.current = Date.now();
            const curY = e.touches[0]?.clientY;
            if (curY !== undefined) {
              if (openChatTouchStartYRef.current === null) {
                openChatTouchStartYRef.current = curY;
              } else if (curY - openChatTouchStartYRef.current > 6) {
                isDraggingUpRef.current = true;
                openChatEntryPinToBottomRef.current = false;
                openChatUserScrolledUpRef.current = true;
                isOpenChatNearBottomRef.current = false;
                openChatProgrammaticScrollUntilRef.current = 0;
              } else if (openChatTouchStartYRef.current - curY > 6) {
                isDraggingUpRef.current = false;
              }
            }
            handleChatTouchMove();
          }}
          onTouchEndCapture={() => {
            openChatUserTouchActiveRef.current = false;
            isDraggingUpRef.current = false;
            openChatTouchStartYRef.current = null;
            openChatLastUserScrollGestureAtRef.current = Date.now();
          }}
          onTouchCancelCapture={() => {
            openChatUserTouchActiveRef.current = false;
            isDraggingUpRef.current = false;
            openChatTouchStartYRef.current = null;
          }}
          onPointerDownCapture={() => {
            openChatProgrammaticScrollUntilRef.current = 0;
            openChatLastUserScrollGestureAtRef.current = Date.now();
          }}
          onWheel={(e) => {
            openChatProgrammaticScrollUntilRef.current = 0;
            openChatLastUserScrollGestureAtRef.current = Date.now();
            if (e.deltaY < 0) {
              openChatEntryPinToBottomRef.current = false;
              openChatUserScrolledUpRef.current = true;
              isOpenChatNearBottomRef.current = false;
            }
          }}
          onLoadCapture={() => {
            repinOpenChatBottomIfPinned();
            window.requestAnimationFrame(repinOpenChatBottomIfPinned);
          }}
          onLoadedMetadataCapture={() => {
            repinOpenChatBottomIfPinned();
            window.requestAnimationFrame(repinOpenChatBottomIfPinned);
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const prev =
              prevScrollMetricsRef.current?.roomId === activeRoom.id
                ? prevScrollMetricsRef.current
                : null;
            const result = evaluateChatScrollEvent({
              scrollTop: el.scrollTop,
              scrollHeight: el.scrollHeight,
              clientHeight: el.clientHeight,
              prevScrollTop: prev?.top ?? null,
              prevScrollHeight: prev?.height ?? null,
              isTouchActive: openChatUserTouchActiveRef.current,
              isDraggingUp: isDraggingUpRef.current,
              nowMs: Date.now(),
              lastUserGestureAtMs: openChatLastUserScrollGestureAtRef.current,
              programmaticScrollUntilMs: openChatProgrammaticScrollUntilRef.current,
              currentShowJumpToBottom: !isOpenChatNearBottom,
            });
            prevScrollMetricsRef.current = {
              roomId: activeRoom.id,
              top: el.scrollTop,
              height: el.scrollHeight,
            };
            if (result.clearProgrammaticGuard) {
              openChatProgrammaticScrollUntilRef.current = 0;
            }
            if (result.pinnedToBottom === false) {
              isOpenChatNearBottomRef.current = false;
              openChatUserScrolledUpRef.current = true;
              openChatEntryPinToBottomRef.current = false;
            } else if (result.pinnedToBottom === true) {
              isOpenChatNearBottomRef.current = true;
              openChatUserScrolledUpRef.current = false;
              if (result.resetUnreadCount && openChatNewCount !== 0) {
                setOpenChatNewCount(0);
              }
            }
            const nextNearBottom = !result.showJumpToBottom;
            if (nextNearBottom !== isOpenChatNearBottom) {
              setIsOpenChatNearBottom(nextNearBottom);
            }
            handleChatScroll();
          }}
          onClick={() => setOpenChatContextMenuMsgId(null)}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain touch-pan-y no-scrollbar p-4 bg-transparent"
        >
        <div className="space-y-1.5">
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
                    className="px-3.5 py-1 kn-control bg-surface-card/90 border border-[var(--kn-border-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] kn-press smooth-tap"
                  >
                    以前のメッセージを表示（残り<span className="font-num tabular-nums">{windowed.hiddenCount}</span>件）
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
                    <div className="max-w-[90%] px-3.5 py-1.5 kn-control bg-ink-primary/[0.08] text-[11px] font-medium text-[var(--kn-text-secondary)] text-center">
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
                    <div className="w-full max-w-[min(92%,460px)] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-4 space-y-2.5 shadow-[var(--kn-shadow-xs)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                          <AppIcon name={sch.kind === 'lightning' ? 'zap' : 'calendar'} className="w-3 h-3" />
                          <span>{sch.kind === 'lightning' ? '突発集合' : 'グループ日程'}</span>
                        </span>
                        <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">{bubbleTimeLabel}</span>
                      </div>
                      <div>
                        <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{sch.title}</div>
                        <div className="text-[12px] text-[var(--kn-text-secondary)] mt-1 flex items-center gap-2 flex-wrap">
                          <span className="font-num tabular-nums">{sch.dateMonth}{sch.dateDay}日({sch.dateWeekday}) {sch.timeLabel}</span>
                          <span>·</span>
                          <span>{sch.location}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
                        <span className="font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                          参加 {sch.participants.length}/{sch.maxParticipants}名
                        </span>
                        <button
                          type="button"
                          disabled={ended || full || !activeRoom.joined}
                          onClick={() => handleToggleJoinSchedule(activeRoom, sch.id)}
                          className={`px-3.5 py-1.5 rounded-[var(--kn-radius-xs)] text-[12px] font-bold whitespace-nowrap transition-colors kn-press smooth-tap ${
                            ended
                              ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                              : joinedSch
                                ? 'bg-[var(--kn-surface)] border border-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
                                : full
                                  ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                                  : 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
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
                    <div className="w-full max-w-[min(92%,460px)] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-4 space-y-2.5 shadow-[var(--kn-shadow-xs)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                          <AppIcon name="clipboard" className="w-3 h-3" />
                          <span>グループ投票 · {poll.creatorName}</span>
                        </span>
                        <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">{totalVotes}票</span>
                      </div>
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{poll.question}</div>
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
                              className={`relative w-full min-h-[38px] text-left px-3 py-2 rounded-[var(--kn-radius-xs)] overflow-hidden transition-colors kn-press smooth-tap ${
                                voted
                                  ? 'bg-[var(--kn-surface-subtle)] ring-1 ring-[var(--kn-text-primary)]'
                                  : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)]'
                              }`}
                            >
                              <div
                                className="absolute inset-y-0 left-0 bg-ink-primary/[0.07] transition-[width] duration-200"
                                style={{ width: `${ratio}%` }}
                              />
                              <div className="relative flex items-center justify-between gap-2 text-[12px]">
                                <span className={`font-semibold min-w-0 truncate ${voted ? 'text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-secondary)]'}`}>
                                  {voted ? `✓ ${opt.label}` : opt.label}
                                </span>
                                <span className="font-num tabular-nums text-[11px] font-bold text-[var(--kn-text-secondary)] shrink-0">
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
                    <div className="w-full max-w-[min(92%,460px)] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-4 space-y-2 shadow-[var(--kn-shadow-xs)]">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                        <AppIcon name="bell" className="w-3 h-3" />
                        <span>マネージャーお知らせ</span>
                      </span>
                      <p className="text-[13px] text-[var(--kn-text-primary)] leading-relaxed whitespace-pre-line">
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
                        className="rounded-2xl overflow-hidden w-[min(68vw,272px)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)]"
                      >
                        <div
                          className={`grid gap-[2px] bg-[var(--kn-surface-hover)] ${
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
                                className={`relative overflow-hidden bg-[var(--kn-surface-subtle)] kn-press smooth-tap ${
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
                                  <div className="w-full h-full bg-[var(--kn-surface-subtle)]" />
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
                      className="relative w-fit max-w-[min(64vw,280px)] rounded-[18px] overflow-hidden border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] block kn-press smooth-tap"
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
                        onErrorRetry={msg.mediaUrl ? () => retryOpenChatMediaRef(msg.mediaUrl!) : undefined}
                      />
                    </button>
                    {msg.text && !msg.text.startsWith('[写真]') && msg.text !== 'メディアを送信しました' && (
                      <div
                        className={`px-3.5 py-2 rounded-[18px] text-[13px] leading-snug break-words whitespace-pre-wrap ${
                          darkBg ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]' : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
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
                        : 'rounded-tl-[6px] kn-chat-peer bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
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
                    className={`rounded-2xl overflow-hidden border ${darkBg ? 'border-[var(--kn-brand)]' : 'border-[var(--kn-border-subtle)]'} bg-[var(--kn-text-primary)] w-[min(66vw,320px)] max-w-full`}
                  >
                    {resolvedVideoUrl ? (
                      <video
                        src={resolvedVideoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-[260px] object-contain bg-[var(--kn-text-primary)]"
                      />
                    ) : msg.mediaUrl ? (
                      <div className="w-full h-[140px] flex items-center justify-center text-[11px] text-white/70">
                        動画を読み込み中...
                      </div>
                    ) : null}
                    <div className="px-3 py-1 bg-[var(--kn-surface)] flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[var(--kn-text-primary)] truncate">{msg.fileName || '動画'}</span>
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
                                feedback: 'file',
                              });
                              return;
                            }
                            if (!isDirectPlayableMediaUrl(msg.mediaUrl)) {
                              e.preventDefault();
                              if (downloadUrl) window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="font-bold text-[var(--kn-link)] underline shrink-0"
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
                        : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold truncate inline-flex items-center gap-1">
                        <AppIcon name="mic" className="w-3.5 h-3.5" />
                        <span>{msg.fileName || '音声ファイル'}</span>
                      </span>
                      <span className={`font-num tabular-nums text-[11px] shrink-0 ${darkBg ? 'text-white/80' : 'text-[var(--kn-text-secondary)]'}`}>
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
                          feedback: 'file',
                        });
                        return;
                      }
                      if (!isDirectUrl) {
                        e.preventDefault();
                        const url = await getChatMediaSignedUrl(msg.mediaUrl);
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className={`px-4 py-2.5 rounded-[18px] flex items-center gap-2.5 text-left kn-press smooth-tap shadow-[var(--kn-shadow-xs)] ${
                      darkBg
                        ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'rounded-tl-[6px] kn-chat-peer bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${darkBg ? 'bg-white/20 text-white' : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'}`}>
                      <AppIcon name="folder" className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold truncate max-w-[170px]">{msg.fileName || '添付ファイル'}</div>
                      <div className={`font-num tabular-nums text-[11px] ${darkBg ? 'text-white/80' : 'text-[var(--kn-text-secondary)]'}`}>
                        {formatFileSizeLabel(msg.fileSize)} · タップで開く
                      </div>
                    </div>
                  </a>
                );
              }
              if (msg.mediaType === 'voice') {
                return (
                  <div
                    className={`px-3 py-1.5 rounded-[18px] flex items-center gap-2 shadow-[var(--kn-shadow-xs)] ${
                      darkBg
                        ? 'rounded-tr-[6px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'rounded-tl-[6px] kn-chat-peer bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={openChatPlayingVoiceId === msg.id ? '一時停止' : '再生'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleOpenChatVoicePlay(msg);
                      }}
                      className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                    >
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold ${
                          darkBg ? 'bg-white/20 text-white' : 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        }`}
                      >
                        <AppIcon name={openChatPlayingVoiceId === msg.id ? 'pause' : 'play'} className="w-3 h-3" />
                      </span>
                    </button>
                    <div className="flex items-center gap-[2px] h-5">
                      {OPEN_CHAT_WAVE_BARS.map((h, idx) => (
                        <span
                          key={idx}
                          className={`w-[2.5px] rounded-full ${darkBg ? 'bg-white/80' : 'bg-ink-primary/75'}`}
                          style={{
                            height: `${Math.max(
                              25,
                              openChatPlayingVoiceId === msg.id ? ((h + idx * 17) % 90) + 10 : h
                            )}%`,
                          }}
                        />
                      ))}
                    </div>
                    <span className="font-num tabular-nums text-[11px] shrink-0">{msg.voiceDurationSec ?? 5}s</span>
                    <button
                      type="button"
                      aria-label={`再生速度 ${openChatVoiceSpeed}倍`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = openChatVoiceSpeed === 1 ? 1.5 : 1;
                        setOpenChatVoiceSpeed(next);
                        if (openChatAudioElRef.current) openChatAudioElRef.current.playbackRate = next;
                      }}
                      className={`px-1.5 py-0.5 kn-tag font-num tabular-nums shrink-0 kn-press smooth-tap ${
                        darkBg ? 'bg-white/20 text-white' : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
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
                        : 'rounded-tl-[6px] kn-chat-peer bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <AppIcon name="pin" className="w-3.5 h-3.5 shrink-0" />
                      <span className="text-[11px] font-bold text-[var(--kn-text-secondary)]">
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
                        className={`w-full min-h-[36px] py-1.5 px-2.5 rounded-[var(--kn-radius-xs)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition kn-press smooth-tap ${
                          darkBg
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                            : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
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
                      : 'rounded-tl-[6px] kn-chat-peer bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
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
                          darkBg ? 'text-[var(--kn-brand-ink)]' : 'text-[var(--kn-link)]'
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
                        className={`min-h-[28px] px-2 py-0.5 kn-control text-[13px] leading-none font-num tabular-nums shadow-[var(--kn-shadow-xs)] inline-flex items-center gap-1 transition kn-press smooth-tap ${
                          active
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] border border-[var(--kn-border-subtle)]'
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
                  } ${openChatHighlightedMsgId === msg.id ? 'bg-[var(--kn-badge-yellow-bg)] ring-1 ring-[var(--kn-chat-highlight)] p-1' : isHighlighted ? 'bg-[var(--kn-badge-yellow-bg)] p-1' : ''}`}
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
                      <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-[var(--kn-text-primary)] border-white/60 text-[var(--kn-surface-hover)] text-[11px] truncate max-w-full">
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
                            className="px-1.5 py-0.5 kn-control crayon-pink-badge text-[11px] font-bold kn-press smooth-tap"
                          >
                            再送
                          </button>
                        )}
                        {msg.deliveryStatus === 'sending' && (
                          <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">送信中</span>
                        )}
                        {(cluster.showTimestamp || msg.deliveryStatus === 'sending' || msg.deliveryStatus === 'failed') && (
                          <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-secondary)]">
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
                } ${openChatHighlightedMsgId === msg.id ? 'bg-[var(--kn-badge-yellow-bg)] ring-1 ring-[var(--kn-chat-highlight)] p-1' : isHighlighted ? 'bg-[var(--kn-badge-yellow-bg)] p-1' : ''}`}
              >
                {renderDateDividerIfNeeded()}
                <div className="flex items-start gap-2.5 min-w-0 w-full">
                  {cluster.showSenderHeader || showDateDivider ? (
                    <button
                      type="button"
                      disabled={!onOpenMemberProfile}
                      aria-label={`${msg.senderName}のプロフィールを見る`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const targetId = senderMember?.id ?? msg.senderId ?? `group_member_${msg.senderName}`;
                        onOpenMemberProfile?.(targetId, msg.senderName, {
                          id: targetId,
                          name: msg.senderName,
                          avatarUrl: senderMember?.avatarUrl ?? msgAv.photoUrl ?? null,
                          doodleIdx: msgAv.doodleIdx,
                          campusMeta: senderMember?.campusMeta || cleanedSenderMeta,
                          intro: senderMember?.intro,
                          role: senderMember?.role,
                          isSelf: false,
                          groupTitle: activeRoom.title,
                        });
                      }}
                      className="mt-0.5 shrink-0 rounded-full kn-press smooth-tap disabled:pointer-events-none"
                    >
                      <UserAvatar
                        doodleIdx={msgAv.doodleIdx}
                        customPhotoUrl={msgAv.photoUrl}
                        sizeClass="w-8 h-8"
                      />
                    </button>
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
                      <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate max-w-[140px]">
                        {msg.isMe ? (myName.trim() || msg.senderName) : msg.senderName}
                      </span>
                      {senderMember?.role === 'manager' && (
                        <span className="inline-flex items-center rounded-[5px] bg-[var(--kn-brand)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--kn-brand-ink)] shrink-0">
                          マネージャー
                        </span>
                      )}
                      {senderMember?.role === 'sub_manager' && (
                        <span className="inline-flex items-center rounded-[5px] kn-chat-sub-manager px-1.5 py-0.5 text-[11px] font-bold shrink-0">
                          副マネージャー
                        </span>
                      )}
                      {cleanedSenderMeta && (
                        <span className="text-[11px] text-[var(--kn-text-secondary)] truncate">{cleanedSenderMeta}</span>
                      )}
                    </div>
                    )}
                    {msg.replyPreview && (
                      <div className="mb-1 px-2.5 py-1 rounded-xl border-l-2 bg-[var(--kn-surface-subtle)] border-[var(--kn-text-primary)] text-[var(--kn-text-muted)] text-[11px] truncate max-w-[78%]">
                        {msg.replyPreview}
                      </div>
                    )}
                    <div className="flex items-end gap-1.5 max-w-[78%] min-w-0">
                      {renderBubbleBody(false)}
                      {cluster.showTimestamp && (
                        <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-secondary)] shrink-0 pb-0.5">{bubbleTimeLabel}</span>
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
            <div className="px-3.5 py-2 rounded-[18px] rounded-tl-[6px] kn-chat-peer bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] text-[11px] text-[var(--kn-text-muted)] inline-flex items-center gap-1.5">
              <span className="font-semibold text-[var(--kn-text-primary)]">{openChatTypingPeer}</span>
              <span>が入力中</span>
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="w-1 h-1 rounded-full bg-[var(--kn-text-muted)] kn-typing-dot [animation-delay:-0.25s]" />
                <span className="w-1 h-1 rounded-full bg-[var(--kn-text-muted)] kn-typing-dot [animation-delay:-0.12s]" />
                <span className="w-1 h-1 rounded-full bg-[var(--kn-text-muted)] kn-typing-dot" />
              </span>
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
        </div>
        </div>
        {!isOpenChatNearBottom && (
          <button
            type="button"
            onClick={() => scrollOpenChatToBottom('smooth')}
            aria-label="最新メッセージへ移動"
            className="absolute right-4 bottom-3 z-20 px-3 py-1.5 kn-control bg-surface-card/95 border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sm)] text-[11px] font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1 kn-press smooth-tap"
          >
            {openChatNewCount > 0 ? (
              <>
                <span className="text-[var(--kn-brand)] font-num tabular-nums">新着{openChatNewCount}件</span>
                <span>↓</span>
              </>
            ) : (
              <span>↓ 最新</span>
            )}
          </button>
        )}
      </div>

      {openChatReplyTarget && (
        <div className="mx-4 mb-1 px-3.5 py-2 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)] flex items-center justify-between gap-2 shrink-0 anim-fade">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[var(--kn-text-primary)]">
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
            className="w-9 h-9 -mr-1.5 rounded-full flex items-center justify-center text-[12px] text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-subtle)] shrink-0 kn-press smooth-tap"
          >
            ✕
          </button>
        </div>
      )}

    </>
  );
}
