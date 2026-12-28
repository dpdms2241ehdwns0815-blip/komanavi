'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { findChatSearchMatchIds } from '@/lib/chatEngine';
import { shouldRepinChatToBottom } from '@/lib/chatScrollPin';
import type { CampusOpenChatMessage } from '@/lib/campusGroups';

interface UseCampusGroupOpenChatTimelineProps {
  activeRoomId: string | null;
  activeRoomKey: string | null;
  activeRoomSortedMessages: readonly CampusOpenChatMessage[];
  activeRoomTailId: string | null;
  activeRoomTailIsMe: boolean;
  activeRoomTailIsSystem: boolean;
  chatSearchQuery: string;
  openChatTypingPeer: string | null;
}

export function useCampusGroupOpenChatTimeline({
  activeRoomId,
  activeRoomKey,
  activeRoomSortedMessages,
  activeRoomTailId,
  activeRoomTailIsMe,
  activeRoomTailIsSystem,
  chatSearchQuery,
  openChatTypingPeer,
}: UseCampusGroupOpenChatTimelineProps) {
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const openChatMsgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [openChatVisibleLimit, setOpenChatVisibleLimit] = useState(50);
  const [openChatHighlightedMsgId, setOpenChatHighlightedMsgId] = useState<string | null>(null);
  const [openChatSearchIdx, setOpenChatSearchIdx] = useState(0);
  const isOpenChatNearBottomRef = useRef(true);
  const openChatUserScrolledUpRef = useRef(false);
  const openChatEntryPinToBottomRef = useRef(true);
  const openChatUserTouchActiveRef = useRef(false);
  const openChatTouchStartYRef = useRef<number | null>(null);
  const openChatLastUserScrollGestureAtRef = useRef(0);
  const openChatProgrammaticScrollUntilRef = useRef(0);
  const [isOpenChatNearBottom, setIsOpenChatNearBottom] = useState(true);
  const [openChatNewCount, setOpenChatNewCount] = useState(0);
  const openChatPrependAnchorRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const openChatPrevRoomKeyRef = useRef<string>('');
  const openChatPrevTailMsgIdRef = useRef<string | null>(null);

  const scrollOpenChatToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    openChatProgrammaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 750 : 280);
    if (behavior === 'smooth') {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
    } else {
      scroller.scrollTop = scroller.scrollHeight;
    }
    isOpenChatNearBottomRef.current = true;
    openChatUserScrolledUpRef.current = false;
    openChatEntryPinToBottomRef.current = true;
    setIsOpenChatNearBottom(true);
    setOpenChatNewCount(0);
  }, []);

  const repinOpenChatBottomIfPinned = useCallback(() => {
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (
      !shouldRepinChatToBottom({
        hasPrependAnchor: Boolean(openChatPrependAnchorRef.current),
        hasSearchQuery: Boolean(chatSearchQuery.trim()),
        userScrolledUp: openChatUserScrolledUpRef.current,
        userTouchActive: openChatUserTouchActiveRef.current,
        entryPinToBottom: openChatEntryPinToBottomRef.current,
        isPinnedToBottom: isOpenChatNearBottomRef.current,
        nowMs: Date.now(),
        lastUserGestureAtMs: openChatLastUserScrollGestureAtRef.current,
        distanceFromBottom,
      })
    ) {
      return;
    }
    openChatProgrammaticScrollUntilRef.current = Date.now() + 240;
    scroller.scrollTop = scroller.scrollHeight;
    isOpenChatNearBottomRef.current = true;
    setIsOpenChatNearBottom(true);
    setOpenChatNewCount(0);
  }, [chatSearchQuery]);

  useEffect(() => {
    const scroller = chatScrollRef.current;
    if (!scroller || !activeRoomKey || typeof ResizeObserver === 'undefined') return;
    let prevScrollH = scroller.scrollHeight;
    let prevClientH = scroller.clientHeight;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      const nextScrollH = scroller.scrollHeight;
      const nextClientH = scroller.clientHeight;
      if (Math.abs(nextScrollH - prevScrollH) <= 1 && Math.abs(nextClientH - prevClientH) <= 1) return;
      prevScrollH = nextScrollH;
      prevClientH = nextClientH;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        repinOpenChatBottomIfPinned();
      });
    });
    ro.observe(scroller);
    if (scroller.firstElementChild) {
      ro.observe(scroller.firstElementChild);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [activeRoomKey, repinOpenChatBottomIfPinned]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const syncOpenChatOnKeyboard = () => {
      if (
        openChatUserScrolledUpRef.current ||
        openChatUserTouchActiveRef.current ||
        !isOpenChatNearBottomRef.current
      ) {
        return;
      }
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const scroller = chatScrollRef.current;
        if (
          !scroller ||
          openChatUserScrolledUpRef.current ||
          openChatUserTouchActiveRef.current ||
          !isOpenChatNearBottomRef.current
        ) {
          return;
        }
        openChatProgrammaticScrollUntilRef.current = Date.now() + 120;
        scroller.scrollTop = scroller.scrollHeight;
      });
    };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncOpenChatOnKeyboard);
    window.addEventListener('keyboardDidShow', syncOpenChatOnKeyboard);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', syncOpenChatOnKeyboard);
      window.removeEventListener('keyboardDidShow', syncOpenChatOnKeyboard);
    };
  }, []);

  const openChatHighlightTimerRef = useRef<number | null>(null);
  const openChatPendingJumpMsgRef = useRef<{ id: string; highlight: boolean } | null>(null);

  useEffect(() => () => {
    if (openChatHighlightTimerRef.current !== null) {
      window.clearTimeout(openChatHighlightTimerRef.current);
    }
  }, []);

  const triggerOpenChatHighlight = useCallback((id: string) => {
    setOpenChatHighlightedMsgId(id);
    if (openChatHighlightTimerRef.current !== null) {
      window.clearTimeout(openChatHighlightTimerRef.current);
    }
    openChatHighlightTimerRef.current = window.setTimeout(() => {
      setOpenChatHighlightedMsgId((cur) => (cur === id ? null : cur));
      openChatHighlightTimerRef.current = null;
    }, 1500);
  }, []);

  const scrollToOpenChatMessage = useCallback(
    (id: string, totalMessages?: readonly CampusOpenChatMessage[], highlight = true) => {
      const el = openChatMsgRefs.current[id];
      if (el) {
        openChatPendingJumpMsgRef.current = null;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (highlight) triggerOpenChatHighlight(id);
        return true;
      }
      if (!totalMessages || totalMessages.length === 0) return false;
      const targetIdx = totalMessages.findIndex((m) => m.id === id);
      if (targetIdx < 0) return false;
      openChatPendingJumpMsgRef.current = { id, highlight };
      const neededLimit = totalMessages.length - targetIdx + 10;
      setOpenChatVisibleLimit((prev) => Math.max(prev, neededLimit));
      return true;
    },
    [triggerOpenChatHighlight]
  );

  useEffect(() => {
    const pending = openChatPendingJumpMsgRef.current;
    if (!pending) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const el = openChatMsgRefs.current[pending.id];
        if (!el) return;
        openChatPendingJumpMsgRef.current = null;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (pending.highlight) triggerOpenChatHighlight(pending.id);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [openChatVisibleLimit, activeRoomId, triggerOpenChatHighlight]);

  const openChatSearchMatchIds = useMemo(
    () => findChatSearchMatchIds(
      activeRoomSortedMessages.map((m) => ({
        ...m,
        from: m.msgType === 'system' ? ('system' as const) : m.isMe ? ('me' as const) : ('them' as const),
      })),
      chatSearchQuery
    ),
    [activeRoomSortedMessages, chatSearchQuery]
  );
  const openChatSearchMatchSet = useMemo(() => new Set(openChatSearchMatchIds), [openChatSearchMatchIds]);
  const [openChatBaselineState, setOpenChatBaselineState] = useState<{ roomKey: string | null; count: number }>({
    roomKey: activeRoomKey,
    count: activeRoomSortedMessages.length,
  });
  useEffect(() => {
    if (openChatBaselineState.roomKey !== activeRoomKey) {
      setOpenChatBaselineState({ roomKey: activeRoomKey, count: activeRoomSortedMessages.length });
      setOpenChatVisibleLimit(50);
      return;
    }
    const prevCount = openChatBaselineState.count;
    if (prevCount !== activeRoomSortedMessages.length) {
      // Grow the reverse window on new outgoing/incoming messages so older visible messages don't vanish.
      if (prevCount > 0 && activeRoomSortedMessages.length > prevCount) {
        const delta = activeRoomSortedMessages.length - prevCount;
        if (delta <= 20) {
          setOpenChatVisibleLimit((prev) => Math.max(prev + delta, 50));
        }
      }
      setOpenChatBaselineState({ roomKey: activeRoomKey, count: activeRoomSortedMessages.length });
    }
  }, [activeRoomKey, activeRoomSortedMessages.length, openChatBaselineState.count, openChatBaselineState.roomKey]);

  const liveOpenChatReverseDelta =
    openChatBaselineState.roomKey === activeRoomKey &&
    openChatBaselineState.count > 0 &&
    activeRoomSortedMessages.length > openChatBaselineState.count &&
    activeRoomSortedMessages.length - openChatBaselineState.count <= 20
      ? activeRoomSortedMessages.length - openChatBaselineState.count
      : 0;
  const openChatEffectiveLimit =
    chatSearchQuery.trim() && openChatSearchMatchIds.length > 0
      ? Math.max(80, activeRoomSortedMessages.length)
      : (openChatBaselineState.roomKey !== activeRoomKey ? 50 : openChatVisibleLimit) + liveOpenChatReverseDelta;

  useLayoutEffect(() => {
    const scroller = chatScrollRef.current;
    if (!scroller || !activeRoomKey) return;

    if (openChatPrependAnchorRef.current) {
      const { prevScrollHeight, prevScrollTop } = openChatPrependAnchorRef.current;
      openChatPrependAnchorRef.current = null;
      const delta = scroller.scrollHeight - prevScrollHeight;
      if (delta > 0) {
        scroller.scrollTop = prevScrollTop + delta;
      }
      openChatPrevTailMsgIdRef.current = activeRoomTailId;
      return;
    }

    const roomChanged = openChatPrevRoomKeyRef.current !== activeRoomKey;
    const tailChanged = openChatPrevTailMsgIdRef.current !== activeRoomTailId;
    openChatPrevRoomKeyRef.current = activeRoomKey;
    openChatPrevTailMsgIdRef.current = activeRoomTailId;

    if (roomChanged) {
      openChatUserScrolledUpRef.current = false;
      openChatEntryPinToBottomRef.current = true;
      openChatLastUserScrollGestureAtRef.current = 0;
      isOpenChatNearBottomRef.current = true;
      setIsOpenChatNearBottom(true);
      setOpenChatNewCount(0);
      scrollOpenChatToBottom('auto');
      let raf2 = 0;
      const pinIfEntered = () => {
        if (
          !openChatUserScrolledUpRef.current &&
          !openChatUserTouchActiveRef.current &&
          openChatEntryPinToBottomRef.current &&
          openChatLastUserScrollGestureAtRef.current === 0
        ) {
          scrollOpenChatToBottom('auto');
        }
      };
      const raf1 = window.requestAnimationFrame(() => {
        pinIfEntered();
        raf2 = window.requestAnimationFrame(pinIfEntered);
      });
      const settle1 = window.setTimeout(pinIfEntered, 100);
      const settle2 = window.setTimeout(pinIfEntered, 260);
      const settle3 = window.setTimeout(pinIfEntered, 520);
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
        window.clearTimeout(settle1);
        window.clearTimeout(settle2);
        window.clearTimeout(settle3);
      };
    }

    // Keep pinned at very bottom when async messages/cache hydrate above an identical tail ID
    if (
      !chatSearchQuery.trim() &&
      openChatEntryPinToBottomRef.current &&
      !openChatUserScrolledUpRef.current &&
      !openChatUserTouchActiveRef.current &&
      openChatLastUserScrollGestureAtRef.current === 0 &&
      activeRoomSortedMessages.length > 0 &&
      !tailChanged
    ) {
      scrollOpenChatToBottom('auto');
      const raf = window.requestAnimationFrame(() => {
        if (
          openChatEntryPinToBottomRef.current &&
          !openChatUserScrolledUpRef.current &&
          !openChatUserTouchActiveRef.current &&
          openChatLastUserScrollGestureAtRef.current === 0
        ) {
          scrollOpenChatToBottom('auto');
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (tailChanged && activeRoomTailId && !chatSearchQuery.trim()) {
      const stillPinnedOnEntry =
        openChatEntryPinToBottomRef.current &&
        !openChatUserScrolledUpRef.current &&
        !openChatUserTouchActiveRef.current &&
        openChatLastUserScrollGestureAtRef.current === 0;
      if (activeRoomTailIsMe || stillPinnedOnEntry || isOpenChatNearBottomRef.current) {
        if (activeRoomTailIsMe || stillPinnedOnEntry) openChatUserScrolledUpRef.current = false;
        const useAutoScroll =
          activeRoomTailIsMe ||
          stillPinnedOnEntry ||
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 28;
        if (useAutoScroll) {
          scrollOpenChatToBottom('auto');
        }
        const raf = window.requestAnimationFrame(() => scrollOpenChatToBottom(useAutoScroll ? 'auto' : 'smooth'));
        return () => window.cancelAnimationFrame(raf);
      }
      if (!activeRoomTailIsSystem) {
        setOpenChatNewCount((c) => c + 1);
      }
    }
  }, [
    activeRoomKey,
    activeRoomTailId,
    activeRoomTailIsMe,
    activeRoomTailIsSystem,
    activeRoomSortedMessages.length,
    chatSearchQuery,
    scrollOpenChatToBottom,
  ]);

  useEffect(() => {
    if (!openChatTypingPeer || chatSearchQuery.trim() || !isOpenChatNearBottomRef.current) return;
    const raf = window.requestAnimationFrame(() => scrollOpenChatToBottom('smooth'));
    return () => window.cancelAnimationFrame(raf);
  }, [openChatTypingPeer, chatSearchQuery, scrollOpenChatToBottom]);

  useEffect(() => {
    if (!chatSearchQuery.trim() || openChatSearchMatchIds.length === 0) {
      setOpenChatSearchIdx(0);
      return;
    }
    const lastIdx = openChatSearchMatchIds.length - 1;
    setOpenChatSearchIdx(lastIdx);
    const targetId = openChatSearchMatchIds[lastIdx];
    const raf = window.requestAnimationFrame(() => {
      scrollToOpenChatMessage(targetId);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chatSearchQuery, openChatSearchMatchIds, scrollToOpenChatMessage]);

  const jumpOpenChatSearchMatch = (delta: number) => {
    if (openChatSearchMatchIds.length === 0) return;
    const nextIdx = (openChatSearchIdx + delta + openChatSearchMatchIds.length) % openChatSearchMatchIds.length;
    setOpenChatSearchIdx(nextIdx);
    scrollToOpenChatMessage(openChatSearchMatchIds[nextIdx]);
  };

  return {
    chatEndRef,
    chatScrollRef,
    isOpenChatNearBottom,
    isOpenChatNearBottomRef,
    jumpOpenChatSearchMatch,
    openChatEffectiveLimit,
    openChatHighlightedMsgId,
    openChatMsgRefs,
    openChatNewCount,
    openChatEntryPinToBottomRef,
    openChatLastUserScrollGestureAtRef,
    openChatPrependAnchorRef,
    openChatPrevTailMsgIdRef,
    openChatProgrammaticScrollUntilRef,
    openChatSearchIdx,
    openChatSearchMatchIds,
    openChatSearchMatchSet,
    openChatTouchStartYRef,
    openChatUserScrolledUpRef,
    openChatUserTouchActiveRef,
    openChatVisibleLimit,
    repinOpenChatBottomIfPinned,
    scrollOpenChatToBottom,
    scrollToOpenChatMessage,
    setIsOpenChatNearBottom,
    setOpenChatNewCount,
    setOpenChatVisibleLimit,
  };
}
