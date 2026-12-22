'use client';

import React from 'react';
import { RichChatMessageItem, type RichChatMessageItemProps } from '@/components/RichChatMessageItem';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';
import { computeMessageClusters } from '@/lib/chatEngine';
import { formatChatDateDividerLabel, getChatDateBucketKey } from '@/lib/chatTimestamp';

export interface RichChatMessageListProps extends Omit<
  RichChatMessageItemProps,
  'm' | 'absIdx' | 'dateLabel' | 'showDateDivider' | 'cluster' | 'isFirstUnread' | 'isLastLocalMessage'
> {
  messages: UnifiedChatMessage[];
  progressiveMessages: UnifiedChatMessage[];
  localMessages: UnifiedChatMessage[];
  chatStartIdx: number;
  chatTopSpacerPx: number;
  chatBottomSpacerPx: number;
  chatListWrapperRef: React.RefObject<HTMLDivElement | null>;
  firstUnreadMsgId: string | null;
}

export function RichChatMessageList({
  messages, progressiveMessages, localMessages, chatStartIdx,
  chatTopSpacerPx, chatBottomSpacerPx, chatListWrapperRef, firstUnreadMsgId,
  isGroupRoom, isReadOnlyChannel, lastOutgoingRead, chatNowMs, chatSearchQuery,
  measureChatRowRef, msgRefs, replySwipe, setReplyTarget, setContextMenuMsgId,
  composerFocusRef, handleBubblePointerDown, handleBubblePointerUp, handleBubbleTap,
  scrollToMessage, resolvedMediaMap, mediaProgressMap, mediaFailedMap,
  mediaExpiredMap, retryMediaRef, openMediaBubble, playingVoiceId,
  toggleVoicePlay, voiceSpeed, setVoiceSpeed, audioElRef, setViewingMeetupPin,
  onSendMessage, onApplyNoticeToTimetable, serverReactionCounts, myReactions,
  toggleReaction, onRetryMessage, onOpenSenderProfile,
}: RichChatMessageListProps) {
  const clusterFlags = React.useMemo(
    () => computeMessageClusters(progressiveMessages, { refNowMs: chatNowMs }),
    [progressiveMessages, chatNowMs]
  );

  return (
    <div
      ref={chatListWrapperRef}
      className="flex flex-col"
      style={
        chatTopSpacerPx > 0 || chatBottomSpacerPx > 0
          ? { paddingTop: chatTopSpacerPx, paddingBottom: chatBottomSpacerPx }
          : undefined
      }
    >
      {messages.map((m, idx) => {
        const absIdx = chatStartIdx + idx;
        const dateBucket = getChatDateBucketKey(m.createdAtIso, m.time, { now: chatNowMs });
        const prevMsg = absIdx > 0 ? progressiveMessages[absIdx - 1] : undefined;
        const prevDateBucket = prevMsg
          ? getChatDateBucketKey(prevMsg.createdAtIso, prevMsg.time, { now: chatNowMs })
          : null;
        const showDateDivider = dateBucket !== prevDateBucket;
        const dateLabel = formatChatDateDividerLabel(m.createdAtIso, m.time, { now: chatNowMs });
        const cluster = clusterFlags[absIdx] ?? {
          isClusterStart: true,
          isClusterEnd: true,
          showSenderHeader: false,
          showTimestamp: true,
        };
        const isFirstUnread = Boolean(firstUnreadMsgId && firstUnreadMsgId === m.id);

        return (
          <RichChatMessageItem
            key={m.clientMessageId ?? m.id}
            m={m}
            absIdx={absIdx}
            dateLabel={dateLabel}
            showDateDivider={showDateDivider}
            cluster={cluster}
            isFirstUnread={isFirstUnread}
            isGroupRoom={isGroupRoom}
            isReadOnlyChannel={isReadOnlyChannel}
            isLastLocalMessage={localMessages[localMessages.length - 1]?.id === m.id}
            lastOutgoingRead={lastOutgoingRead}
            chatNowMs={chatNowMs}
            chatSearchQuery={chatSearchQuery}
            measureChatRowRef={measureChatRowRef}
            msgRefs={msgRefs}
            replySwipe={replySwipe}
            setReplyTarget={setReplyTarget}
            setContextMenuMsgId={setContextMenuMsgId}
            composerFocusRef={composerFocusRef}
            handleBubblePointerDown={handleBubblePointerDown}
            handleBubblePointerUp={handleBubblePointerUp}
            handleBubbleTap={handleBubbleTap}
            scrollToMessage={scrollToMessage}
            resolvedMediaMap={resolvedMediaMap}
            mediaProgressMap={mediaProgressMap}
            mediaFailedMap={mediaFailedMap}
            mediaExpiredMap={mediaExpiredMap}
            retryMediaRef={retryMediaRef}
            openMediaBubble={openMediaBubble}
            playingVoiceId={playingVoiceId}
            toggleVoicePlay={toggleVoicePlay}
            voiceSpeed={voiceSpeed}
            setVoiceSpeed={setVoiceSpeed}
            audioElRef={audioElRef}
            setViewingMeetupPin={setViewingMeetupPin}
            onSendMessage={onSendMessage}
            onApplyNoticeToTimetable={onApplyNoticeToTimetable}
            serverReactionCounts={serverReactionCounts}
            myReactions={myReactions}
            toggleReaction={toggleReaction}
            onRetryMessage={onRetryMessage}
            onOpenSenderProfile={onOpenSenderProfile}
          />
        );
      })}
    </div>
  );
}
