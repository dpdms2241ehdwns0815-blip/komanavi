'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { TossActionPopup } from '@/components/TossActionPopup';
import { useCommunitySwipe } from './useCommunitySwipe';
import { hapticLight } from '@/lib/haptics';
import { ChatListMessagePreview } from '@/components/chat/ChatListMessagePreview';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { getLatestThreadMessage, getThreadLastMessageTimestamp, sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { buildGroupMemberKomaProfile, getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
import { GroupAvatarTile } from '@/components/koma/GroupAvatarTile';
import { getCircleBadgeClass, type CampusGroupRoom } from '@/lib/campusGroups';
import type { KomaProfile, KomaThread } from '@/types/komanavi';

export interface KomaIncomingTalkRequest {
  id: string;
  icebreakerId?: string;
  profile: KomaProfile;
  purposeTag?: string;
  message: string;
  receivedAt: string;
  createdAtIso?: string;
}

interface KomaInboxModalProps {
  searchOpen: boolean;
  onCloseSearch: () => void;
  onSwipeTab: (tab: 'feed' | 'my') => void;
  enterFrom?: 'east' | 'west';
  renderChrome: (close: () => void, part?: 'all' | 'header' | 'nav') => React.ReactNode;
  threads: KomaThread[];
  profiles: KomaProfile[];
  incomingRequests?: KomaIncomingTalkRequest[];
  initialTab?: 'threads' | 'requests';
  onTabChange?: (tab: 'threads' | 'requests') => void;
  pinnedThreadIds?: string[];
  mutedThreadIds?: string[];
  onTogglePinThread?: (kthId: string) => void;
  onToggleMuteThread?: (kthId: string) => void;
  onDeleteThread?: (kthId: string) => void;
  groupRooms?: CampusGroupRoom[];
  groupUnreadIds?: readonly string[] | Set<string>;
  myName?: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  pinnedGroupRoomIds?: string[];
  mutedGroupRoomIds?: string[];
  onTogglePinGroupRoom?: (roomId: string) => void;
  onToggleMuteGroupRoom?: (roomId: string) => void;
  onOpenGroupRoom?: (roomId: string) => void;
  onAcceptRequest?: (req: KomaIncomingTalkRequest) => void;
  onDeclineRequest?: (req: KomaIncomingTalkRequest) => void;
  onBlockRequest?: (req: KomaIncomingTalkRequest) => void;
  onReportRequest?: (req: KomaIncomingTalkRequest) => Promise<void>;
  onInspectProfile?: (profile: KomaProfile) => void;
  onRefresh?: () => Promise<void>;
  onCloseInbox: () => void;
  onOpenThread: (kthId: string) => void;
  seenRequestIds: string[];
  onRequestsViewed: (ids: string[]) => void;
  onToast?: (msg: string) => void;
}

export function KomaInboxModal({
  searchOpen,
  onCloseSearch,
  onSwipeTab,
  enterFrom = 'east',
  renderChrome,
  threads: allThreads,
  profiles,
  incomingRequests: allRequests = [],
  initialTab = 'threads',
  onTabChange,
  pinnedThreadIds = [],
  mutedThreadIds = [],
  onTogglePinThread,
  onToggleMuteThread,
  onDeleteThread,
  groupRooms = [],
  groupUnreadIds,
  myName = 'あなた',
  myDoodleIdx = 0,
  myAvatarUrl = null,
  pinnedGroupRoomIds = [],
  mutedGroupRoomIds = [],
  onTogglePinGroupRoom,
  onToggleMuteGroupRoom,
  onOpenGroupRoom,
  onAcceptRequest,
  onDeclineRequest,
  onBlockRequest,
  onReportRequest,
  onInspectProfile,
  onRefresh,
  onCloseInbox,
  onOpenThread,
  seenRequestIds,
  onRequestsViewed,
  onToast,
}: KomaInboxModalProps) {
  const [query, setQuery] = useState('');
  const term = searchOpen ? query.trim().toLowerCase() : '';
  const threads = useMemo(() => term ? allThreads.filter((thread) =>
    [thread.name, profiles.find((p) => p.id === thread.profileId)?.name, ...thread.messages.map((m) => m.text)]
      .some((text) => text?.toLowerCase().includes(term))) : allThreads, [allThreads, profiles, term]);
  const incomingRequests = useMemo(() => term ? allRequests.filter((r) =>
    [r.profile.name, r.message].some((text) => text.toLowerCase().includes(term))) : allRequests, [allRequests, term]);
  const filteredGroupRooms = useMemo(() => {
    const joined = groupRooms.filter((room) => room.joined);
    if (!term) return joined;
    return joined.filter((room) =>
      [room.title, room.category, room.campusSpot, room.scheduleLabel, ...room.messages.map((m) => m.text)]
        .some((text) => text?.toLowerCase().includes(term))
    );
  }, [groupRooms, term]);
  const groupMemberAvatarLookup = useMemo(() => {
    const byId = new Map<string, { avatarUrl?: string | null; doodleIdx?: number }>();
    const byName = new Map<string, { avatarUrl?: string | null; doodleIdx?: number }>();
    const isRealPhoto = (url?: string | null): url is string =>
      Boolean(url && !url.startsWith('/assets/doodles/'));
    const put = (id: string | undefined, name: string | undefined, avatarUrl?: string | null, doodleIdx?: number) => {
      const cleanName = name?.trim();
      const photo = isRealPhoto(avatarUrl) ? avatarUrl : null;
      if (id) {
        const prev = byId.get(id);
        if (!prev || (!prev.avatarUrl && photo)) {
          byId.set(id, { avatarUrl: photo ?? prev?.avatarUrl ?? null, doodleIdx: doodleIdx ?? prev?.doodleIdx });
        }
      }
      if (cleanName) {
        const prev = byName.get(cleanName);
        if (!prev || (!prev.avatarUrl && photo)) {
          byName.set(cleanName, { avatarUrl: photo ?? prev?.avatarUrl ?? null, doodleIdx: doodleIdx ?? prev?.doodleIdx });
        }
      }
    };
    for (const room of groupRooms) {
      put(room.hostUserId, room.hostName, room.hostAvatarUrl, room.hostDoodleIdx);
      for (const m of room.members ?? []) {
        put(m.id, m.name, m.avatarUrl, m.doodleIdx);
      }
    }
    return { byId, byName };
  }, [groupRooms]);
  const chatNowMs = useChatClockTick();
  const [activeTab, setActiveTab] = useState<'threads' | 'requests'>(initialTab);
  const [tabAnimClass, setTabAnimClass] = useState(
    initialTab === 'requests' ? 'koma-subtab-enter-left' : 'koma-subtab-enter-right'
  );
  useEffect(() => {
    setActiveTab((prev) => {
      if (prev === initialTab) return prev;
      setTabAnimClass(initialTab === 'requests' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
      return initialTab;
    });
  }, [initialTab]);
  const [actionSheetThread, setActionSheetThread] = useState<
    | { kind: 'thread'; thread: KomaThread }
    | { kind: 'group'; room: CampusGroupRoom }
    | null
  >(null);
  useOverlayLock(Boolean(actionSheetThread), () => setActionSheetThread(null));
  const [openMenuReqId, setOpenMenuReqId] = useState<string | null>(null);
  useOverlayLock(Boolean(openMenuReqId), () => setOpenMenuReqId(null));
  useDismissOnOutside(Boolean(openMenuReqId), () => setOpenMenuReqId(null), {
    ignoreSelectors: ['[data-inbox-req-menu]', '[data-inbox-req-trigger]'],
    dismissOnScroll: true,
  });
  const [reportedRequestIds, setReportedRequestIds] = useState<string[]>([]);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const switchInboxTab = (next: 'threads' | 'requests') => {
    if (next === activeTab) return;
    setTabAnimClass(next === 'requests' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    setActiveTab(next);
    onTabChange?.(next);
  };

  const inboxPull = usePullToRefresh({
    getScrollTop: () => scrollBodyRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      if (onRefresh) await onRefresh();
    },
    disabled: !onRefresh,
  });

  useEffect(() => {
    setOpenMenuReqId(null);
  }, [activeTab]);

  // A search can hide pending requests. Only mark the displayed subset as seen.
  const unseenRequests = useMemo(() => {
    const seen = new Set(seenRequestIds);
    return incomingRequests.filter((request) => !seen.has(request.id));
  }, [incomingRequests, seenRequestIds]);
  useEffect(() => {
    if (activeTab === 'requests' && unseenRequests.length) {
      onRequestsViewed(unseenRequests.map((request) => request.id));
    }
  }, [activeTab, unseenRequests, onRequestsViewed]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const pressStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const sortedThreads = useMemo(
    () => sortThreadsPinnedFirstNewest(threads, pinnedThreadIds, chatNowMs),
    [threads, pinnedThreadIds, chatNowMs]
  );

  type CombinedTalkItem =
    | { kind: 'thread'; id: string; pinned: boolean; ts: number; thread: KomaThread }
    | { kind: 'group'; id: string; pinned: boolean; ts: number; room: CampusGroupRoom };

  const combinedTalkItems = useMemo<CombinedTalkItem[]>(() => {
    const items: CombinedTalkItem[] = [
      ...sortedThreads.map((thread) => ({
        kind: 'thread' as const,
        id: thread.id,
        pinned: pinnedThreadIds.includes(thread.id),
        ts: getThreadLastMessageTimestamp(thread, chatNowMs),
        thread,
      })),
      ...filteredGroupRooms.map((room) => ({
        kind: 'group' as const,
        id: room.id,
        pinned: pinnedGroupRoomIds.includes(room.id),
        ts: getThreadLastMessageTimestamp(room, chatNowMs),
        room,
      })),
    ];
    return items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.ts - a.ts);
  }, [sortedThreads, filteredGroupRooms, pinnedThreadIds, pinnedGroupRoomIds, chatNowMs]);

  useSystemBarOverride(
    true,
    { topColor: '#FFFFFF', bottomColor: '#FFFFFF' },
    { topColor: '#141720', bottomColor: '#141720' }
  );

  // Feed ↔ threads ↔ requests ↔ My, including swipes across the header and segments.
  const swipeToRequests = activeTab === 'threads' ? () => {
    void hapticLight();
    switchInboxTab('requests');
  } : undefined;
  const swipeToThreads = activeTab === 'requests' ? () => {
    void hapticLight();
    switchInboxTab('threads');
  } : undefined;
  const switchCommunityTab = (tab: 'feed' | 'my') => {
    onSwipeTab(tab);
  };
  const inboxSwipe = useCommunitySwipe({
    disabled: Boolean(actionSheetThread || openMenuReqId),
    left: swipeToRequests ?? (() => switchCommunityTab('my')),
    right: swipeToThreads ?? (() => switchCommunityTab('feed')),
    onLock: () => {
      clearLongPress();
      inboxPull.cancelPull();
    },
  });
  useEffect(() => clearLongPress, []);

  const hasUnreadThreads = useMemo(
    () => sortedThreads.some((t) => t.unread && !mutedThreadIds.includes(t.id)),
    [sortedThreads, mutedThreadIds]
  );

  return (
    <ModalPortal>
      <TabletFloatingWindow
        zIndexClass="z-40"
        solidBackdrop
        enterDirection={enterFrom}
        onBackdropClick={onCloseInbox}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="コマ友メッセージ"
          {...inboxSwipe}
          className="relative w-full max-w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col touch-pan-y"
        >
          <div
            ref={inboxPull.containerRef}
            {...inboxPull.handlers}
            className="relative flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <PullToRefreshIndicator
              safeTop
              indicatorRef={inboxPull.indicatorRef}
              pullPx={inboxPull.pullPx}
              refreshing={inboxPull.refreshing}
              armed={inboxPull.armed}
            />
            <div
              ref={inboxPull.contentRef}
              style={inboxPull.contentStyle}
              className={`relative z-10 flex-1 min-h-0 flex flex-col ${
                enterFrom === 'west' ? 'koma-subtab-enter-left' : 'koma-subtab-enter-right'
              } ${inboxPull.contentClassName}`}
            >
          {renderChrome(onCloseInbox, 'header')}
          {searchOpen && (
            <div className="mx-4 flex items-center gap-1.5 pb-2">
              <button
                type="button"
                aria-label="戻る"
                title="検索を閉じる"
                onClick={onCloseSearch}
                className="kn-press smooth-tap w-11 h-11 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0"
              >
                <AppIcon name="chevronLeft" className="w-5 h-5" />
              </button>
              <input
                name="komanavi-inbox-search"
                autoComplete="off"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="トーク検索"
                placeholder="名前・メッセージを検索"
                className="min-w-0 flex-1 bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:bg-[var(--kn-surface)] focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] outline-none rounded-[var(--kn-radius-sm)] px-3.5 min-h-[44px] text-[14px] transition-colors"
              />
            </div>
          )}
          <div className="px-3.5 pb-2.5 bg-[var(--kn-surface)] shrink-0">
            <div className="grid grid-cols-[0.85fr_1.15fr] gap-1 p-1 rounded-full bg-[var(--kn-surface-hover)]">
              <button
                type="button"
                aria-pressed={activeTab === 'threads'}
                onClick={() => switchInboxTab('threads')}
                className={`min-h-[40px] px-1 rounded-full text-[12px] whitespace-nowrap tracking-tight font-semibold transition-colors inline-flex items-center justify-center gap-1 kn-press smooth-tap ${
                  activeTab === 'threads'
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <span className="font-num tabular-nums">トーク ({combinedTalkItems.length})</span>
                {hasUnreadThreads && (
                  <span className="w-2 h-2 rounded-full bg-[#F04452]" aria-label="未読トークあり" />
                )}
              </button>
              <button
                type="button"
                aria-pressed={activeTab === 'requests'}
                onClick={() => switchInboxTab('requests')}
                className={`min-h-[40px] px-1 rounded-full text-[12px] whitespace-nowrap tracking-tight font-semibold transition-colors inline-flex items-center justify-center gap-1 kn-press smooth-tap ${
                  activeTab === 'requests'
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <span>トークリクエスト</span>
                {unseenRequests.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-[#F04452]" aria-label="受信リクエストあり" />
                )}
              </button>
            </div>
          </div>

          <div key={activeTab} data-community-panel className={`flex flex-col flex-1 min-h-0 touch-pan-y ${tabAnimClass}`}>
          {activeTab === 'requests' ? (
            <div
              ref={scrollBodyRef}
              onClick={() => {
                if (openMenuReqId) setOpenMenuReqId(null);
              }}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-surface)] overscroll-y-contain touch-pan-y"
            >
              <div className="min-h-full">
              <div
                className="px-3.5 pt-1 pb-[calc(7rem+var(--sab))] space-y-3 min-h-full kn-koma-assemble"
              >
              {incomingRequests.length > 0 && (
                <p className="px-1 text-[12px] text-[var(--kn-text-secondary)] flex items-center gap-1.5">
                  <AppIcon name="shield" className="w-4 h-4 shrink-0" />
                  辞退しても相手には通知されません
                </p>
              )}

              {incomingRequests.length === 0 ? (
                <div role="status">
                  <EmptyStateCard
                    borderless
                    icon={term ? 'search' : 'mail'}
                    title={term ? '一致するリクエストはありません' : '新しいリクエストはありません'}
                    description={term ? '別のキーワードで検索' : undefined}
                    className="py-14"
                  />
                </div>
              ) : (
                incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="kn-section-card p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuReqId(null);
                          onInspectProfile?.(req.profile);
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left kn-press smooth-tap"
                      >
                        <KomaPhotoAvatar
                          photo={getKomaAccountAvatarPhoto(req.profile)}
                          doodleIdx={req.profile.doodleIdx}
                          name={req.profile.name}
                          sizeClass="w-12 h-12 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">{req.profile.name}</span>
                          </div>
                          <div className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                            {req.profile.faculty || req.profile.sub} · {req.profile.ageOrYear}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0 relative pt-0.5">
                        {reportedRequestIds.includes(req.id) && (
                          <span className="px-2 py-0.5 kn-tag crayon-pink-badge">
                            通報済
                          </span>
                        )}
                        <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                          {formatNoticeRelativeDate(req.createdAtIso || req.receivedAt, { now: chatNowMs })}
                        </span>
                        <button
                          type="button"
                          data-inbox-req-trigger="true"
                          aria-label="その他メニュー"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuReqId((prev) => (prev === req.id ? null : req.id));
                          }}
                          className="w-9 h-9 rounded-full hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[var(--kn-text-muted)] text-xs font-bold shrink-0 kn-press smooth-tap"
                        >
                          •••
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {req.message.trim().length > 0 && (
                        <p className="py-1 text-[14px] text-[var(--kn-text-primary)] leading-[1.6] break-words">
                          {req.message}
                        </p>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void hapticLight();
                            onDeclineRequest?.(req);
                          }}
                          className="px-5 h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[13px] font-semibold text-[var(--kn-text-secondary)] whitespace-nowrap transition-colors kn-press smooth-tap"
                        >
                          辞退
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void hapticLight();
                            onAcceptRequest?.(req);
                          }}
                          className="flex-1 h-[44px] px-4 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold whitespace-nowrap transition-colors kn-press smooth-tap"
                        >
                          承認してトーク
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
              </div>
              </div>
            </div>
          ) : combinedTalkItems.length === 0 ? (
            <div
              ref={scrollBodyRef}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-surface)] overscroll-y-contain touch-pan-y"
            >
              <div className="min-h-full px-3.5 pt-1 pb-[calc(7rem+var(--sab))]">
                <div role="status">
                  <EmptyStateCard
                    borderless
                    icon={term ? 'search' : 'messageOutline'}
                    title={term ? '一致するトークはありません' : 'まだトークはありません'}
                    description={
                      term
                        ? '別のキーワードで検索'
                        : incomingRequests.length > 0
                          ? `未確認のリクエストが${incomingRequests.length}件あります`
                          : undefined
                    }
                    action={
                      incomingRequests.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => switchInboxTab('requests')}
                          className="px-4 py-2 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap kn-press smooth-tap"
                        >
                          受信リクエストを確認
                        </button>
                      ) : undefined
                    }
                    className="py-14"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div
              ref={scrollBodyRef}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-surface)] overscroll-y-contain touch-pan-y"
            >
              <div className="min-h-full px-3.5 pt-1 pb-[calc(7rem+var(--sab))]">
              <div
                className="kn-inbox-list kn-koma-assemble rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] overflow-hidden"
              >
              {combinedTalkItems.map((entry) => {
                if (entry.kind === 'group') {
                  const room = entry.room;
                  const last = getLatestThreadMessage(room.messages, chatNowMs);
                  const isPinned = pinnedGroupRoomIds.includes(room.id);
                  const isMuted = mutedGroupRoomIds.includes(room.id);
                  return (
                    <div
                      key={`group-${room.id}`}
                      onPointerDown={(e) => {
                        longPressFiredRef.current = false;
                        pressStartPosRef.current = { x: e.clientX, y: e.clientY };
                        clearLongPress();
                        longPressTimerRef.current = window.setTimeout(() => {
                          longPressFiredRef.current = true;
                          setActionSheetThread({ kind: 'group', room });
                        }, 480);
                      }}
                      onPointerMove={(e) => {
                        const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
                        const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
                        if (dx > 10 || dy > 10) clearLongPress();
                      }}
                      onPointerUp={clearLongPress}
                      onPointerCancel={clearLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        clearLongPress();
                        setActionSheetThread({ kind: 'group', room });
                      }}
                      onClick={() => {
                        if (longPressFiredRef.current) {
                          longPressFiredRef.current = false;
                          return;
                        }
                        onOpenGroupRoom?.(room.id);
                      }}
                      className="kn-inbox-row px-4 py-4 flex items-center gap-3.5 cursor-pointer hover:bg-[var(--kn-surface-subtle)] transition-colors select-none"
                    >
                      <GroupAvatarTile
                        memberNames={room.memberNames}
                        members={room.members}
                        category={room.category}
                        coverImageUrl={room.coverImageUrl}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                        sizeClass="w-12 h-12 rounded-[18px] bg-[var(--kn-surface-subtle)]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-x-1.5 gap-y-1 flex-wrap min-w-0 flex-1">
                            <span className="text-[15px] font-semibold text-[var(--kn-text-primary)] truncate max-w-full">
                              {room.title}
                            </span>
                            <span className="font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                              {Math.max(room.memberNames.length, room.members?.length ?? 0, room.joined ? 1 : 0)}
                            </span>
                            <span className="px-2 py-0.5 kn-tag crayon-green-badge shrink-0 whitespace-nowrap">
                              グループ
                            </span>
                            {room.circleBadge?.label && (
                              <span
                                className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-0.5 kn-tag shrink-0 whitespace-nowrap`}
                              >
                                {room.circleBadge.label}
                              </span>
                            )}
                            {isPinned && (
                              <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
                                固定
                              </span>
                            )}
                            {isMuted && (
                              <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                                通知オフ
                              </span>
                            )}
                          </div>
                          <span className="font-num tabular-nums text-[11px] font-normal shrink-0 pt-0.5 text-[var(--kn-text-muted)]">
                            {last ? formatNoticeRelativeDate(last.createdAtIso ?? last.time, { now: chatNowMs }) : room.category}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1 min-w-0">
                          {last ? (
                            <ChatListMessagePreview message={last} />
                          ) : (
                            <p className="text-[13px] text-[var(--kn-text-secondary)] truncate">
                              {room.scheduleLabel || room.campusSpot || room.category}
                            </p>
                          )}
                          {!isMuted && (groupUnreadIds instanceof Set ? groupUnreadIds.has(room.id) : Array.isArray(groupUnreadIds) && groupUnreadIds.includes(room.id)) && (
                            <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                const kth = entry.thread;
                const profMatch =
                  profiles.find((p) => p.id === kth.profileId) ??
                  profiles.find((p) => p.name.trim() === kth.name.trim());
                const groupMemberMatch =
                  groupMemberAvatarLookup.byId.get(kth.profileId) ??
                  groupMemberAvatarLookup.byName.get(kth.name.trim());
                const fallbackAvatarUrl =
                  kth.avatarUrl && !kth.avatarUrl.startsWith('/assets/doodles/')
                    ? kth.avatarUrl
                    : groupMemberMatch?.avatarUrl && !groupMemberMatch.avatarUrl.startsWith('/assets/doodles/')
                      ? groupMemberMatch.avatarUrl
                      : null;
                const resolvedThreadPhoto =
                  (profMatch ? getKomaAccountAvatarPhoto(profMatch) : undefined) ??
                  (fallbackAvatarUrl
                    ? { scene: 'campus_coffee' as const, caption: '', customUrl: fallbackAvatarUrl }
                    : undefined);
                const resolvedDoodleIdx = profMatch?.doodleIdx ?? kth.doodleIdx ?? groupMemberMatch?.doodleIdx;
                const last = getLatestThreadMessage(kth.messages, chatNowMs);
                const isPinned = pinnedThreadIds.includes(kth.id);
                const isMuted = mutedThreadIds.includes(kth.id);
                const isUnread = Boolean(kth.unread && !isMuted);
                return (
                  <div
                    key={kth.id}
                    onPointerDown={(e) => {
                      longPressFiredRef.current = false;
                      pressStartPosRef.current = { x: e.clientX, y: e.clientY };
                      clearLongPress();
                      longPressTimerRef.current = window.setTimeout(() => {
                        longPressFiredRef.current = true;
                        setActionSheetThread({ kind: 'thread', thread: kth });
                      }, 480);
                    }}
                    onPointerMove={(e) => {
                      const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
                      const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
                      if (dx > 10 || dy > 10) clearLongPress();
                    }}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      clearLongPress();
                      setActionSheetThread({ kind: 'thread', thread: kth });
                    }}
                    onClick={() => {
                      if (longPressFiredRef.current) {
                        longPressFiredRef.current = false;
                        return;
                      }
                      onOpenThread(kth.id);
                    }}
                    className="kn-inbox-row px-4 py-4 flex items-center gap-3.5 cursor-pointer hover:bg-[var(--kn-surface-subtle)] transition-colors select-none"
                  >
                    {kth.peerWithdrawn ? (
                      <div className="w-12 h-12 rounded-full bg-[var(--kn-surface-hover)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0">
                        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                      </div>
                    ) : onInspectProfile ? (
                      <button
                        type="button"
                        aria-label={`${kth.name}のプロフィールを見る`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onContextMenu={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          clearLongPress();
                          const targetProfile =
                            profMatch ??
                            buildGroupMemberKomaProfile({
                              id: kth.profileId,
                              name: kth.name,
                              avatarUrl: resolvedThreadPhoto?.customUrl ?? null,
                              doodleIdx: resolvedDoodleIdx,
                              campusMeta: kth.sub,
                            });
                          onInspectProfile?.(targetProfile);
                        }}
                        className="rounded-full shrink-0 kn-press smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)]"
                      >
                        <KomaPhotoAvatar
                          photo={resolvedThreadPhoto}
                          doodleIdx={resolvedDoodleIdx}
                          name={kth.name}
                          sizeClass="w-12 h-12"
                        />
                      </button>
                    ) : (
                      <KomaPhotoAvatar
                        photo={resolvedThreadPhoto}
                        doodleIdx={resolvedDoodleIdx}
                        name={kth.name}
                        sizeClass="w-12 h-12 shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className={`text-[15px] font-semibold truncate ${
                              kth.peerWithdrawn ? 'text-[var(--kn-text-secondary)]' : 'text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {kth.peerWithdrawn ? '退会済みユーザー' : kth.name}
                          </span>
                          {kth.peerWithdrawn && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                              退会済み
                            </span>
                          )}
                          {isPinned && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
                              固定
                            </span>
                          )}
                          {isMuted && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                              通知オフ
                            </span>
                          )}
                        </div>
                        <span className="font-num tabular-nums text-[11px] font-normal shrink-0 text-[var(--kn-text-muted)]">
                          {formatNoticeRelativeDate(last?.createdAtIso ?? last?.time ?? kth.time, { now: chatNowMs })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1 min-w-0">
                        <ChatListMessagePreview message={last} />
                        {isUnread && <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />}
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
              </div>
            </div>
          )}

          </div>
            </div>
          </div>
          {renderChrome(onCloseInbox, 'nav')}

          {actionSheetThread && (() => {
            const isGroup = actionSheetThread.kind === 'group';
            const isPinnedItem = isGroup
              ? pinnedGroupRoomIds.includes(actionSheetThread.room.id)
              : pinnedThreadIds.includes(actionSheetThread.thread.id);
            const isMutedItem = isGroup
              ? mutedGroupRoomIds.includes(actionSheetThread.room.id)
              : mutedThreadIds.includes(actionSheetThread.thread.id);
            return (
              <TossActionPopup
                open
                title={isGroup ? actionSheetThread.room.title : actionSheetThread.thread.name}
                actions={[
                  {
                    key: 'pin',
                    label: isPinnedItem ? '上部の固定を解除' : 'トークを上部に固定',
                    badge: isPinnedItem ? '解除' : '固定',
                    onClick: () => {
                      if (actionSheetThread.kind === 'group') {
                        onTogglePinGroupRoom?.(actionSheetThread.room.id);
                      } else {
                        onTogglePinThread?.(actionSheetThread.thread.id);
                      }
                      setActionSheetThread(null);
                    },
                  },
                  {
                    key: 'mute',
                    label: isMutedItem ? '通知をオンにする' : '通知をオフにする',
                    badge: isMutedItem ? 'ON' : 'OFF',
                    onClick: () => {
                      if (actionSheetThread.kind === 'group') {
                        onToggleMuteGroupRoom?.(actionSheetThread.room.id);
                      } else {
                        onToggleMuteThread?.(actionSheetThread.thread.id);
                      }
                      setActionSheetThread(null);
                    },
                  },
                  ...(actionSheetThread.kind === 'thread'
                    ? [
                        {
                          key: 'delete',
                          label: 'トークを削除',
                          badge: '削除',
                          tone: 'danger' as const,
                          onClick: () => {
                            onDeleteThread?.(actionSheetThread.thread.id);
                            setActionSheetThread(null);
                          },
                        },
                      ]
                    : []),
                ]}
                cancelLabel="キャンセル"
                onClose={() => {
                  longPressFiredRef.current = false;
                  setActionSheetThread(null);
                }}
              />
            );
          })()}

          {openMenuReqId && (() => {
            const targetReq = incomingRequests.find((r) => r.id === openMenuReqId);
            if (!targetReq) return null;
            return (
              <TossActionPopup
                open
                title={targetReq.profile.name}
                subtitle={[targetReq.profile.faculty || targetReq.profile.sub, targetReq.profile.ageOrYear].filter(Boolean).join(' · ') || undefined}
                dataAttr={{ 'data-inbox-req-menu': 'true' }}
                actions={[
                  ...(onBlockRequest
                    ? [
                        {
                          key: 'block',
                          label: 'ブロック',
                          tone: 'danger' as const,
                          onClick: () => {
                            setOpenMenuReqId(null);
                            void hapticLight();
                            onBlockRequest(targetReq);
                          },
                        },
                      ]
                    : []),
                  ...(onReportRequest && !reportedRequestIds.includes(targetReq.id)
                    ? [
                        {
                          key: 'report',
                          label: '通報',
                          onClick: async () => {
                            setOpenMenuReqId(null);
                            void hapticLight();
                            try {
                              await onReportRequest(targetReq);
                              setReportedRequestIds((prev) => [...prev, targetReq.id]);
                            } catch {
                              onToast?.('通報できませんでした。もう一度試してください');
                            }
                          },
                        },
                      ]
                    : []),
                ]}
                onClose={() => setOpenMenuReqId(null)}
              />
            );
          })()}
        </div>
      </TabletFloatingWindow>
    </ModalPortal>
  );
}
