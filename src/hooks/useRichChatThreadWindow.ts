import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RichChatThreadViewProps, UnifiedChatMessage } from '@/components/RichChatThreadView';
import { findChatSearchMatchIds, findFirstUnreadMessageId } from '@/lib/chatEngine';
import { shouldRepinChatToBottom } from '@/lib/chatScrollPin';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import type { RoomReadWatermark } from '@/lib/unreadState';
import { useResolvedChatMediaState } from '@/hooks/useResolvedChatMediaUrls';

export interface UseRichChatThreadWindowOptions {
  props: Pick<RichChatThreadViewProps, 'threadId' | 'blockedUserIds' | 'initialJumpMessageId' | 'initialSearchQuery' | 'externalPartnerTyping'>;
  localMessages: UnifiedChatMessage[];
  localUploadingPhotos: ReadonlyArray<{ id: string }>;
  chatSearchQuery: string;
  locallyBlockedIds: string[];
  partnerTyping: boolean;
  setChatSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setChatSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  scrollToMessage: (id: string, highlight?: boolean) => void;
  scrollThreadToBottom: (behavior?: ScrollBehavior) => void;
  triggerMessageHighlight: (id: string) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  visibleMessagesRef: React.RefObject<UnifiedChatMessage[]>;
  ensureVisibleMessageCountRef: React.RefObject<(count: number) => void>;
  entryWatermarkRef: React.RefObject<{ threadId: string; wm: RoomReadWatermark | null }>;
  pendingScrollMsgRef: React.RefObject<{ id: string; highlight: boolean } | null>;
  msgRefs: React.RefObject<Record<string, HTMLDivElement | null>>;
  prependAnchorRef: React.RefObject<{ prevScrollHeight: number; prevScrollTop: number } | null>;
  userScrolledUpRef: React.RefObject<boolean>;
  userTouchActiveRef: React.RefObject<boolean>;
  lastUserScrollGestureAtRef: React.RefObject<number>;
  entryPinToBottomRef: React.RefObject<boolean>;
  isNearBottomRef: React.RefObject<boolean>;
  programmaticScrollBottomUntilRef: React.RefObject<number>;
  prevThreadScrollKeyRef: React.RefObject<string>;
  prevTailMsgIdRef: React.RefObject<string | null>;
  setIsNearBottom: React.Dispatch<React.SetStateAction<boolean>>;
  setScrolledNewCount: React.Dispatch<React.SetStateAction<number>>;
  resolvedMediaMap: ReturnType<typeof useResolvedChatMediaState>['resolvedMap'];
}

export function useRichChatThreadWindow({
  props, localMessages, localUploadingPhotos, chatSearchQuery, locallyBlockedIds, partnerTyping,
  setChatSearchOpen, setChatSearchQuery, scrollToMessage, scrollThreadToBottom, triggerMessageHighlight,
  scrollContainerRef, visibleMessagesRef, ensureVisibleMessageCountRef, entryWatermarkRef,
  pendingScrollMsgRef, msgRefs, prependAnchorRef, userScrolledUpRef, userTouchActiveRef,
  lastUserScrollGestureAtRef,
  entryPinToBottomRef, isNearBottomRef, programmaticScrollBottomUntilRef, prevThreadScrollKeyRef,
  prevTailMsgIdRef, setIsNearBottom, setScrolledNewCount, resolvedMediaMap,
}: UseRichChatThreadWindowOptions) {
  const searchMatchIds = React.useMemo(
    () => findChatSearchMatchIds(localMessages, chatSearchQuery),
    [localMessages, chatSearchQuery]
  );
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);

  const blockedUserSet = React.useMemo(
    () => new Set([...(props.blockedUserIds ?? []), ...locallyBlockedIds]),
    [props.blockedUserIds, locallyBlockedIds]
  );
  const pendingUploadingMsgIds = useMemo(
    () => new Set(localUploadingPhotos.map((photo) => photo.id)), [localUploadingPhotos]
  );
  const visibleMessages = localMessages.filter(
    (message) =>
      (!message.senderId || !blockedUserSet.has(message.senderId)) &&
      !pendingUploadingMsgIds.has(message.id) &&
      (!message.clientMessageId || !pendingUploadingMsgIds.has(message.clientMessageId))
  );
  visibleMessagesRef.current = visibleMessages;
  const progressiveInitialCount = chatSearchQuery.trim() && searchMatchIds.length > 0 ? Math.max(80, localMessages.length) : 50;

  const {
    visibleItems: progressiveMessages,
    hiddenCount: hiddenMessageCount,
    hasMore: hasMoreOlderMessages,
    loadMore: loadMoreOlderMessages,
    ensureVisibleCount: ensureVisibleMessageCount,
  } = useProgressiveList(visibleMessages, {
    initialCount: progressiveInitialCount,
    step: 40,
    direction: 'reverse',
    resetKey: `${props.threadId}::${chatSearchQuery.trim() ? 'search' : 'live'}`,
  });
  ensureVisibleMessageCountRef.current = ensureVisibleMessageCount;

  const firstUnreadMsgId = React.useMemo(
    () => findFirstUnreadMessageId(progressiveMessages, entryWatermarkRef.current.wm),
    [progressiveMessages, entryWatermarkRef]
  );

  const initialJumpHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!props.initialJumpMessageId) return;
    if (initialJumpHandledRef.current === props.initialJumpMessageId) return;
    initialJumpHandledRef.current = props.initialJumpMessageId;
    if (props.initialSearchQuery) {
      setChatSearchOpen(true);
      setChatSearchQuery(props.initialSearchQuery);
    }
    scrollToMessage(props.initialJumpMessageId, true);
  }, [props.initialJumpMessageId, props.initialSearchQuery, scrollToMessage, setChatSearchOpen, setChatSearchQuery]);

  const prevSearchJumpKeyRef = useRef<string>('');
  useEffect(() => {
    const trimmed = chatSearchQuery.trim();
    if (!trimmed || searchMatchIds.length === 0) {
      prevSearchJumpKeyRef.current = '';
      setActiveSearchIdx(0);
      return;
    }
    const jumpKey = `${trimmed}::${props.initialJumpMessageId ?? ''}`;
    if (prevSearchJumpKeyRef.current === jumpKey) return;
    prevSearchJumpKeyRef.current = jumpKey;
    const preferredIdx = props.initialJumpMessageId
      ? searchMatchIds.indexOf(props.initialJumpMessageId)
      : -1;
    const targetIdx = preferredIdx >= 0 ? preferredIdx : searchMatchIds.length - 1;
    setActiveSearchIdx(targetIdx);
    const targetId = searchMatchIds[targetIdx];
    const raf = window.requestAnimationFrame(() => {
      scrollToMessage(targetId, true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chatSearchQuery, searchMatchIds, props.initialJumpMessageId, scrollToMessage]);

  const jumpSearchMatch = (delta: number) => {
    if (searchMatchIds.length === 0) return;
    const nextIdx = (activeSearchIdx + delta + searchMatchIds.length) % searchMatchIds.length;
    setActiveSearchIdx(nextIdx);
    scrollToMessage(searchMatchIds[nextIdx]);
  };
  const {
    listWrapperRef: chatListWrapperRef,
    virtualItems: renderedMessages,
    startIndex: chatStartIdx,
    topSpacerPx: chatTopSpacerPx,
    bottomSpacerPx: chatBottomSpacerPx,
    measureRowRef: measureChatRowRef,
  } = useVirtualListWindow(progressiveMessages, {
    scrollContainerRef,
    estimatedHeight: 76,
    overscanPx: 1200,
    minItemsToVirtualize: 160,
    resetKey: `${props.threadId}::${chatSearchQuery}`,
    getItemKey: (m) => m.id,
  });

  const repinBottomIfPinned = useCallback(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (
      !shouldRepinChatToBottom({
        hasPrependAnchor: Boolean(prependAnchorRef.current),
        hasPendingJump: Boolean(pendingScrollMsgRef.current),
        hasSearchQuery: Boolean(chatSearchQuery.trim()),
        userScrolledUp: userScrolledUpRef.current,
        userTouchActive: userTouchActiveRef.current,
        entryPinToBottom: entryPinToBottomRef.current,
        isPinnedToBottom: isNearBottomRef.current,
        nowMs: Date.now(),
        lastUserGestureAtMs: lastUserScrollGestureAtRef.current,
        distanceFromBottom,
      })
    ) {
      return;
    }
    programmaticScrollBottomUntilRef.current = Date.now() + 220;
    scroller.scrollTop = scroller.scrollHeight;
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    setScrolledNewCount(0);
  }, [chatSearchQuery, scrollContainerRef, prependAnchorRef, pendingScrollMsgRef, userScrolledUpRef, userTouchActiveRef, lastUserScrollGestureAtRef, entryPinToBottomRef, isNearBottomRef, programmaticScrollBottomUntilRef, setIsNearBottom, setScrolledNewCount]);

  // Re-pin bottom automatically when late-decoding images, R2 URLs, or container resize change scrollHeight while pinned at bottom.
  useEffect(() => {
    const wrapper = chatListWrapperRef.current;
    const scroller = scrollContainerRef.current;
    if (!wrapper || !scroller || typeof ResizeObserver === 'undefined') return;
    let prevWrapperH = wrapper.getBoundingClientRect().height;
    let prevScrollerH = scroller.getBoundingClientRect().height;
    let raf = 0;
    const scheduleRepin = () => {
      if (prependAnchorRef.current || pendingScrollMsgRef.current || userScrolledUpRef.current || chatSearchQuery.trim()) return;
      if (!entryPinToBottomRef.current && !isNearBottomRef.current) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        repinBottomIfPinned();
      });
    };
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        if (entry.target === wrapper) {
          const nextH = entry.contentRect.height;
          if (Math.abs(nextH - prevWrapperH) > 1) {
            prevWrapperH = nextH;
            changed = true;
          }
        } else if (entry.target === scroller) {
          const nextH = entry.contentRect.height;
          if (Math.abs(nextH - prevScrollerH) > 1) {
            prevScrollerH = nextH;
            changed = true;
          }
        }
      }
      if (changed) scheduleRepin();
    });
    ro.observe(wrapper);
    ro.observe(scroller);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [chatListWrapperRef, chatSearchQuery, props.threadId, repinBottomIfPinned, scrollContainerRef, prependAnchorRef, pendingScrollMsgRef, userScrolledUpRef, entryPinToBottomRef, isNearBottomRef]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      repinBottomIfPinned();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [resolvedMediaMap, repinBottomIfPinned]);

  useEffect(() => {
    const pending = pendingScrollMsgRef.current;
    if (!pending) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const el = msgRefs.current[pending.id];
        if (!el) return;
        pendingScrollMsgRef.current = null;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (pending.highlight) triggerMessageHighlight(pending.id);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [progressiveMessages.length, renderedMessages, triggerMessageHighlight, msgRefs, pendingScrollMsgRef]);

  const tailMessage = progressiveMessages[progressiveMessages.length - 1];
  const tailMessageId = tailMessage?.id ?? null;
  const tailMessageFrom = tailMessage?.from ?? null;
  const threadScrollKey = `${props.threadId}::${chatSearchQuery.trim() ? 'search' : 'live'}`;
  const isTypingActive = Boolean(partnerTyping || props.externalPartnerTyping);

  // Restore scroll anchor after loading older messages, or auto-scroll to newest message on open / send / receive
  useLayoutEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    if (prependAnchorRef.current) {
      const { prevScrollHeight, prevScrollTop } = prependAnchorRef.current;
      prependAnchorRef.current = null;
      const delta = scroller.scrollHeight - prevScrollHeight;
      if (delta > 0) {
        scroller.scrollTop = prevScrollTop + delta;
      }
      prevTailMsgIdRef.current = tailMessageId;
      return;
    }

    const threadChanged = prevThreadScrollKeyRef.current !== threadScrollKey;
    const tailChanged = prevTailMsgIdRef.current !== tailMessageId;
    prevThreadScrollKeyRef.current = threadScrollKey;
    prevTailMsgIdRef.current = tailMessageId;

    if (threadChanged) {
      if (chatSearchQuery.trim() || pendingScrollMsgRef.current) return;
      userScrolledUpRef.current = false;
      isNearBottomRef.current = true;
      entryPinToBottomRef.current = true;
      lastUserScrollGestureAtRef.current = 0;
      scrollThreadToBottom('auto');
      let raf2 = 0;
      const pinIfStillEntered = () => {
        if (
          !userScrolledUpRef.current &&
          !userTouchActiveRef.current &&
          entryPinToBottomRef.current &&
          lastUserScrollGestureAtRef.current === 0 &&
          !pendingScrollMsgRef.current
        ) {
          scrollThreadToBottom('auto');
        }
      };
      const raf1 = window.requestAnimationFrame(() => {
        pinIfStillEntered();
        raf2 = window.requestAnimationFrame(pinIfStillEntered);
      });
      const settleTimer1 = window.setTimeout(pinIfStillEntered, 90);
      const settleTimer2 = window.setTimeout(pinIfStillEntered, 240);
      const settleTimer3 = window.setTimeout(pinIfStillEntered, 480);
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
        window.clearTimeout(settleTimer1);
        window.clearTimeout(settleTimer2);
        window.clearTimeout(settleTimer3);
      };
    }

    // Keep thread pinned at the very bottom when async history/media hydrates on room entry
    // (even when tailMessageId stayed identical while older messages loaded above it).
    if (
      !chatSearchQuery.trim() &&
      !pendingScrollMsgRef.current &&
      entryPinToBottomRef.current &&
      !userScrolledUpRef.current &&
      !userTouchActiveRef.current &&
      lastUserScrollGestureAtRef.current === 0 &&
      progressiveMessages.length > 0 &&
      !tailChanged
    ) {
      scrollThreadToBottom('auto');
      const raf = window.requestAnimationFrame(() => {
        if (
          entryPinToBottomRef.current &&
          !userScrolledUpRef.current &&
          !userTouchActiveRef.current &&
          lastUserScrollGestureAtRef.current === 0 &&
          !pendingScrollMsgRef.current
        ) {
          scrollThreadToBottom('auto');
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (tailChanged && tailMessageId && !chatSearchQuery.trim()) {
      const stillPinnedOnEntry =
        entryPinToBottomRef.current &&
        !userScrolledUpRef.current &&
        !userTouchActiveRef.current &&
        lastUserScrollGestureAtRef.current === 0;
      if (tailMessageFrom === 'me' || stillPinnedOnEntry || isNearBottomRef.current) {
        if (tailMessageFrom === 'me' || stillPinnedOnEntry) userScrolledUpRef.current = false;
        const useAutoScroll =
          tailMessageFrom === 'me' ||
          stillPinnedOnEntry ||
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 28;
        if (useAutoScroll) {
          scrollThreadToBottom('auto');
        }
        const raf = window.requestAnimationFrame(() => {
          scrollThreadToBottom(useAutoScroll ? 'auto' : 'smooth');
        });
        return () => window.cancelAnimationFrame(raf);
      }
      if (tailMessageFrom === 'them') {
        setScrolledNewCount((c) => c + 1);
      }
    }
  }, [
    threadScrollKey,
    tailMessageId,
    tailMessageFrom,
    progressiveMessages.length,
    chatSearchQuery,
    scrollThreadToBottom,
    scrollContainerRef,
    prependAnchorRef,
    pendingScrollMsgRef,
    userScrolledUpRef,
    userTouchActiveRef,
    lastUserScrollGestureAtRef,
    entryPinToBottomRef,
    isNearBottomRef,
    prevTailMsgIdRef,
    prevThreadScrollKeyRef,
    setScrolledNewCount,
  ]);

  useEffect(() => {
    if (!isTypingActive || chatSearchQuery.trim() || !isNearBottomRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      scrollThreadToBottom('smooth');
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isTypingActive, chatSearchQuery, scrollThreadToBottom, isNearBottomRef]);

  return {
    searchMatchIds, activeSearchIdx, jumpSearchMatch, visibleMessages, progressiveMessages,
    hiddenMessageCount, hasMoreOlderMessages, loadMoreOlderMessages, firstUnreadMsgId,
    chatListWrapperRef, renderedMessages, chatStartIdx, chatTopSpacerPx, chatBottomSpacerPx,
    measureChatRowRef, repinBottomIfPinned,
  };
}
