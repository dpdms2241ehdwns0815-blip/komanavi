'use client';

import { useCategorySwipe } from '@/components/koma/useCommunitySwipe';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { TossActionPopup } from '@/components/TossActionPopup';
import { HeaderPill } from '@/components/ui/AppHeader';
import { MessagesInboxList } from '@/components/chat/MessagesInboxList';
import { MessagesThreadModal, type MessagesDraftThread } from '@/components/chat/MessagesThreadModal';

import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import {
  addDeletedThreadPref,
  loadDmThreadPrefs,
  removeDeletedThreadPrefs,
  saveDmThreadPrefs,
  shouldKeepDeletedThreadHidden,
  type DmThreadPrefs,
  type RoomReadWatermark,
} from '@/lib/unreadState';
import { sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import { findGlobalMessageSearchHits, normalizeChatSearchText } from '@/lib/chatEngine';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { ChatInviteModal } from '@/components/chat/ChatInviteModal';
import { buildChatInviteCandidates } from '@/lib/dmInviteCandidates';
import {
  fetchSameUniversityPublicProfiles,
  type SameUniversityPublicProfile,
} from '@/lib/komanaviService';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import { prewarmPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import type {
  ChatMessage,
  CircleBadgeConfig,
  CircleBadgeTone,
  DmThread,
  DmThreadMember,
  FriendNote,
  KomaProfile,
  KomaThread,
  UniversityName,
} from '@/types/komanavi';

interface MessagesChapterProps {
  isActive?: boolean;
  swipeEdges?: { left?: () => void; right?: () => void };
  toggleFilterSignal?: number;
  resetToAllSignal?: number;
  uni: UniversityName;
  userId?: string | null;
  myName?: string;
  myFaculty?: string;
  myYear?: string;
  myDoodleIdx: number;
  myCustomPhotoUrl: string | null;
  friendNotes: FriendNote[];
  dmThreads: DmThread[];
  isLoadingThreads?: boolean;
  komaProfiles?: KomaProfile[];
  komaThreads?: KomaThread[];
  myCourseNames?: string[];
  mapCenter?: [number, number];
  activeThreadId: string | null;
  officialAccountVerified?: boolean;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onOpenThread: (id: string | null) => void;
  onMarkThreadRead?: (id: string) => void;
  onDeleteThread?: (id: string) => void;
  onLeaveThread?: (id: string) => void;
  onRenameThread?: (id: string, nextName: string) => void;
  onUpdateThreadCircleBadge?: (id: string, badge: CircleBadgeConfig | null) => void;
  onInviteToThread?: (id: string, members: Array<{ id: string; name: string; sub: string; doodleIdx: number }>) => void;
  onKickThreadMember?: (id: string, memberId: string) => void;
  onCreateThread?: (payload: {
    clientTempId?: string;
    category: MessagesDraftThread['category'];
    name: string;
    sub?: string;
    doodleIdx?: number;
    circleBadge?: CircleBadgeConfig | null;
    members?: DmThreadMember[];
    initialMessage?: string;
    initialExtra?: Partial<ChatMessage>;
  }) => void | Promise<{ threadId: string; remoteRoomId: string | null; messageSent: boolean } | null>;
  onEnsureDmRoomId?: (threadId: string) => Promise<string | null>;
  onSendDm: (threadId: string, text: string, extra?: Partial<ChatMessage>) => void | Promise<boolean>;
  blockedAuthors?: string[];
  universityId?: string;
  onBlockUser?: (userId: string, name: string) => Promise<void> | void;
  onRetryDmMessage?: (threadId: string, msg: ChatMessage) => void;
  onUnsendDmMessage?: (threadId: string, msgId: string) => Promise<boolean>;
  readWatermarks?: Record<string, RoomReadWatermark>;
  onApplyOfficialAccount?: (payload: {
    organizationName: string;
    departmentRole: string;
    officialEmail: string;
  }) => void;
  onApplyCancelNoticeToTimetable?: (noticeText: string) => void;
  onJumpToMap: () => void;
  onRefresh?: () => Promise<void>;
  onToast?: (msg: string) => void;
  typingThreadIds?: Record<string, boolean>;
  unreadPendingThreadIds?: Record<string, boolean>;
  isGuest?: boolean;
  tutorialActive?: boolean;
  tutorialStepId?: string | null;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

function MessagesChapterInner(props: MessagesChapterProps) {
  const chatNowMs = useChatClockTick(15_000, props.isActive !== false);
  const [threadPrefs, setThreadPrefs] = useState<DmThreadPrefs>(() => loadDmThreadPrefs(props.userId));

  useEffect(() => {
    setThreadPrefs(loadDmThreadPrefs(props.userId));
  }, [props.userId]);

  // Pre-warm cached 320px chat thumbnails from local IndexedDB (0 network calls) during idle time while viewing the list
  useEffect(() => {
    if (props.isActive === false || props.activeThreadId || !props.userId || props.dmThreads.length === 0) return;
    const refs: string[] = [];
    for (const thread of props.dmThreads.slice(0, 8)) {
      const msgs = thread.messages ?? [];
      let picked = 0;
      for (let i = msgs.length - 1; i >= 0 && picked < 3; i -= 1) {
        const m = msgs[i];
        if (m?.mediaType === 'image' && m.mediaUrl) {
          refs.push(m.mediaUrl);
          picked += 1;
        }
      }
      if (refs.length >= 24) break;
    }
    if (refs.length === 0) return;
    const targetUserId = props.userId;
    const reqIdle = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    const cancelIdle = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    let idleId: number | null = null;
    let fallbackTimer: number | null = null;
    if (typeof reqIdle === 'function') {
      idleId = reqIdle(() => {
        void prewarmPrivateChatThumbsFromDisk(refs, targetUserId);
      }, { timeout: 1200 });
    } else {
      fallbackTimer = window.setTimeout(() => {
        void prewarmPrivateChatThumbsFromDisk(refs, targetUserId);
      }, 250);
    }
    return () => {
      if (idleId !== null && typeof cancelIdle === 'function') cancelIdle(idleId);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [props.isActive, props.activeThreadId, props.dmThreads, props.userId]);

  const persistPrefs = (next: DmThreadPrefs) => {
    setThreadPrefs(next);
    saveDmThreadPrefs(props.userId, next);
  };

  const togglePinThread = (threadId: string) => {
    const nextPinned = threadPrefs.pinned.includes(threadId)
      ? threadPrefs.pinned.filter((x) => x !== threadId)
      : [threadId, ...threadPrefs.pinned];
    persistPrefs({ ...threadPrefs, pinned: nextPinned });
  };

  const toggleMuteThread = (threadId: string) => {
    const nextMuted = threadPrefs.muted.includes(threadId)
      ? threadPrefs.muted.filter((x) => x !== threadId)
      : [...threadPrefs.muted, threadId];
    persistPrefs({ ...threadPrefs, muted: nextMuted });
  };

  const [threadFilter, setThreadFilter] = useState<'all' | 'unread'>('all');
  const [inboxSearchQuery, setInboxSearchQuery] = useState('');
  const [pendingJumpMsg, setPendingJumpMsg] = useState<{ threadId: string; msgId: string; query: string } | null>(null);
  const [filterAnimClass, setFilterAnimClass] = useState<'koma-subtab-enter-right' | 'koma-subtab-enter-left' | ''>('');
  const selectThreadFilter = (next: 'all' | 'unread') => {
    if (next === threadFilter) return;
    setFilterAnimClass(next === 'unread' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    setThreadFilter(next);
    msgScrollRef.current?.scrollTo({ top: 0 });
  };
  const filterSwipe = useCategorySwipe(
    ['all', 'unread'] as const,
    threadFilter,
    selectThreadFilter,
    props.swipeEdges
  );
  const toggleThreadFilter = () => {
    selectThreadFilter(threadFilter === 'all' ? 'unread' : 'all');
  };
  const handleSurfaceTapToToggle = (e: React.MouseEvent<HTMLDivElement>) => {
    if (inboxSearchQuery.trim()) return;
    if (
      e.target instanceof Element &&
      e.target.closest('button, a, input, textarea, select, [role="button"], [data-thread-row], [data-no-filter-toggle]')
    ) {
      return;
    }
    toggleThreadFilter();
  };

  useEffect(() => {
    if (!props.toggleFilterSignal) return;
    setThreadFilter((prev) => {
      const next = prev === 'all' ? 'unread' : 'all';
      setFilterAnimClass(next === 'unread' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
      return next;
    });
    msgScrollRef.current?.scrollTo({ top: 0 });
  }, [props.toggleFilterSignal]);

  useEffect(() => {
    if (!props.resetToAllSignal) return;
    setThreadFilter((prev) => {
      if (prev === 'all') return prev;
      setFilterAnimClass('koma-subtab-enter-left');
      return 'all';
    });
    msgScrollRef.current?.scrollTo({ top: 0 });
  }, [props.resetToAllSignal]);

  // Official university portal onboarding modal
  const [officialPortalOpen, setOfficialPortalOpen] = useState(false);
  const [partnerProfileOpen, setPartnerProfileOpen] = useState(false);
  const [orgName, setOrgName] = useState(`${props.uni} 教務課`);
  const [deptRole, setDeptRole] = useState('教務・学事課');
  const [officialEmail, setOfficialEmail] = useState('');

  // KakaoTalk-style new chat composer & deferred draft thread (created on first sent message)
  const [composeOpen, setComposeOpen] = useState(false);
  const [circleBadgeEnabled, setCircleBadgeEnabled] = useState(false);
  const [circleBadgeLabel, setCircleBadgeLabel] = useState('新歓中');
  const [circleBadgeTone, setCircleBadgeTone] = useState<CircleBadgeTone>('blue');
  const [remoteCampusProfiles, setRemoteCampusProfiles] = useState<SameUniversityPublicProfile[]>([]);
  const loadedCampusUserRef = useRef<string | null>(null);
  const [draftThread, setDraftThread] = useState<MessagesDraftThread | null>(null);
  const isTutorialDraftPreview = (draftThread: MessagesDraftThread) => {
    if (draftThread.isTutorialDemo || props.tutorialActive) return true;
    return false;
  };

  const portalSheet = useExpandableSheet({ onClose: () => setOfficialPortalOpen(false) });
  const partnerProfileSheet = useExpandableSheet({ onClose: () => setPartnerProfileOpen(false) });

  useEffect(() => {
    const uid = props.userId ?? '';
    if (props.isGuest || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid)) {
      loadedCampusUserRef.current = null;
      setRemoteCampusProfiles([]);
      return;
    }
    if (!composeOpen && !props.activeThreadId && (!draftThread || draftThread.isTutorialDemo)) return;
    if (loadedCampusUserRef.current === uid) return;
    let cancelled = false;
    loadedCampusUserRef.current = uid;
    void fetchSameUniversityPublicProfiles()
      .then((rows) => {
        if (!cancelled) setRemoteCampusProfiles(rows);
      })
      .catch(() => {
        if (!cancelled && loadedCampusUserRef.current === uid) {
          loadedCampusUserRef.current = null;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [composeOpen, props.activeThreadId, draftThread, props.isGuest, props.userId]);
  const [threadMenuId, setThreadMenuId] = useState<string | null>(null);
  const deletedSet = React.useMemo(() => new Set(threadPrefs.deleted), [threadPrefs.deleted]);
  const deletedAtMap = threadPrefs.deletedAt;

  // Auto-restore thread if opened, created, or re-invited by a newer incoming message after deletion
  useEffect(() => {
    const restoreIds: string[] = [];
    if (props.activeThreadId && threadPrefs.deleted.includes(props.activeThreadId)) {
      restoreIds.push(props.activeThreadId);
    }
    for (const t of props.dmThreads) {
      if (
        threadPrefs.deleted.includes(t.id) &&
        !shouldKeepDeletedThreadHidden(t, { deletedSet, deletedAtMap })
      ) {
        restoreIds.push(t.id);
      }
    }
    if (restoreIds.length > 0) {
      persistPrefs(removeDeletedThreadPrefs(threadPrefs, restoreIds));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.activeThreadId, props.dmThreads]);

  // Muted / hidden threads never show a dot, so they must not keep the global unread badge alive
  useEffect(() => {
    if (!props.onMarkThreadRead) return;
    props.dmThreads.forEach((t) => {
      const hidden =
        t.category !== '公式・通知' &&
        shouldKeepDeletedThreadHidden(t, { deletedSet, deletedAtMap });
      if (t.unread && (threadPrefs.muted.includes(t.id) || hidden)) {
        props.onMarkThreadRead?.(t.id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.dmThreads, threadPrefs.muted, deletedSet, deletedAtMap]);

  useOverlayLock(officialPortalOpen, () => setOfficialPortalOpen(false));
  useOverlayLock(partnerProfileOpen, () => setPartnerProfileOpen(false));
  useOverlayLock(composeOpen, () => setComposeOpen(false));
  useOverlayLock(Boolean(threadMenuId), () => setThreadMenuId(null));

  useEffect(() => {
    if (draftThread?.isTutorialDemo && (!props.tutorialActive || props.tutorialStepId !== 'messages_meetup_pin')) {
      setDraftThread(null);
    }
  }, [draftThread?.isTutorialDemo, props.tutorialActive, props.tutorialStepId]);

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === '__tutorial_end__') {
        setDraftThread(null);
        setComposeOpen(false);
        setPartnerProfileOpen(false);
        setOfficialPortalOpen(false);
        setThreadMenuId(null);
        return;
      }
      if (stepId === 'messages_meetup_pin') {
        setDraftThread({
          draftKey: 'tutorial_meetup_demo',
          isTutorialDemo: true,
          category: '友だち',
          name: 'デモトーク（ガイド）',
          sub: '在学生 · ガイド体験用',
          doodleIdx: 0,
          members: [
            { id: 'demo_peer', name: 'デモトーク', sub: '在学生', doodleIdx: 0, role: 'member' },
          ],
          messages: [],
        });
        return;
      }
      setDraftThread((cur) => (cur?.isTutorialDemo ? null : cur));
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, []);

  // The parent reconciles read watermarks, including attachment-only messages.
  const blockedSet = React.useMemo(() => new Set(props.blockedAuthors ?? []), [props.blockedAuthors]);
  const hasReadableUnread = (thread: DmThread) =>
    thread.unread && !threadPrefs.muted.includes(thread.id) && thread.id !== props.activeThreadId;
  const allThreads = React.useMemo(
    () =>
      sortThreadsPinnedFirstNewest(
        props.dmThreads.filter(
          (t) =>
            (t.category === '公式・通知' || !shouldKeepDeletedThreadHidden(t, { deletedSet, deletedAtMap })) &&
            (t.category !== '友だち' ||
              (!blockedSet.has(t.profileId ?? '') &&
                !t.members?.some((m) => m.id !== props.userId && blockedSet.has(m.id))))
        ),
        threadPrefs.pinned,
        chatNowMs
      ),
    [props.dmThreads, deletedSet, deletedAtMap, blockedSet, props.userId, threadPrefs.pinned, chatNowMs]
  );
  const unreadThreads = React.useMemo(
    () =>
      allThreads.filter(
        (thread) =>
          thread.unread &&
          !threadPrefs.muted.includes(thread.id) &&
          thread.id !== props.activeThreadId
      ),
    [allThreads, threadPrefs.muted, props.activeThreadId]
  );
  const scopedThreads = threadFilter === 'unread' ? unreadThreads : allThreads;
  const normalizedInboxSearch = normalizeChatSearchText(inboxSearchQuery);
  const filtered = React.useMemo(() => {
    if (!normalizedInboxSearch) return scopedThreads;
    return scopedThreads.filter((t) => {
      const displayName =
        t.category === '公式・通知'
          ? `${props.uni} 学事お知らせ`
          : t.peerWithdrawn
            ? '退会済みユーザー'
            : t.name;
      const memberNames = (t.members ?? []).map((m) => m.name).join(' ');
      const hay = normalizeChatSearchText(`${displayName} ${t.sub ?? ''} ${memberNames}`);
      return hay.includes(normalizedInboxSearch);
    });
  }, [scopedThreads, normalizedInboxSearch, props.uni]);
  const globalMessageHits = React.useMemo(
    () =>
      normalizedInboxSearch
        ? findGlobalMessageSearchHits(scopedThreads, inboxSearchQuery, {
            refNowMs: chatNowMs,
            limit: 50,
          })
        : [],
    [scopedThreads, normalizedInboxSearch, inboxSearchQuery, chatNowMs]
  );
  const threadListResetKey = `${threadFilter}::${normalizedInboxSearch}`;
  const {
    visibleItems: progressiveThreads,
    hasMore: hasMoreThreads,
    sentinelRef: threadsSentinelRef,
  } = useProgressiveList(filtered, {
    initialCount: 30,
    step: 25,
    direction: 'forward',
    resetKey: threadListResetKey,
  });
  const {
    listWrapperRef: threadsWrapperRef,
    virtualItems: renderedThreads,
    startIndex: threadsStartIdx,
    topSpacerPx: threadsTopSpacerPx,
    bottomSpacerPx: threadsBottomSpacerPx,
    measureRowRef: measureThreadRowRef,
  } = useVirtualListWindow(progressiveThreads, {
    estimatedHeight: 72,
    minItemsToVirtualize: 35,
    resetKey: threadListResetKey,
    getItemKey: (t) => t.id,
  });
  const activeThread = props.activeThreadId
    ? props.dmThreads.find((t) => t.id === props.activeThreadId) ?? null
    : null;

  const isThreadVerified = (th: DmThread) =>
    th.officialTier === 'official_verified' ||
    (th.category === '公式・通知' && Boolean(props.officialAccountVerified));

  const friendInviteCandidates = React.useMemo(
    () =>
      buildChatInviteCandidates({
        userId: props.userId,
        myName: props.myName,
        blockedAuthors: props.blockedAuthors,
        komaThreads: props.komaThreads,
        dmThreads: props.dmThreads,
        friendNotes: props.friendNotes,
      }),
    [
      props.userId,
      props.myName,
      props.blockedAuthors,
      props.komaThreads,
      props.dmThreads,
      props.friendNotes,
    ]
  );

  const allInviteCandidates = React.useMemo(
    () =>
      buildChatInviteCandidates({
        userId: props.userId,
        myName: props.myName,
        blockedAuthors: props.blockedAuthors,
        komaProfiles: props.komaProfiles,
        komaThreads: props.komaThreads,
        remoteCampusProfiles,
        dmThreads: props.dmThreads,
        friendNotes: props.friendNotes,
      }),
    [
      props.userId,
      props.myName,
      props.blockedAuthors,
      props.komaProfiles,
      props.komaThreads,
      remoteCampusProfiles,
      props.dmThreads,
      props.friendNotes,
    ]
  );

  const msgRootRef = useRef<HTMLDivElement | null>(null);
  const msgScrollRef = useRef<HTMLDivElement | null>(null);
  const msgPull = usePullToRefresh({
    getScrollTop: () => msgScrollRef.current?.scrollTop ?? 0,
    disabled: Boolean(props.activeThreadId || draftThread || officialPortalOpen || partnerProfileOpen || composeOpen),
    onRefresh: async () => {
      const started = Date.now();
      try {
        await props.onRefresh?.();
      } finally {
        const remain = 320 - (Date.now() - started);
        if (remain > 0) await new Promise((r) => setTimeout(r, remain));
      }
    },
  });
  const msgPullContainerRef = msgPull.containerRef;
  const setMsgRootRef = useCallback(
    (el: HTMLDivElement | null) => {
      msgRootRef.current = el;
      msgPullContainerRef(el);
    },
    [msgPullContainerRef]
  );
  const showThreadsSkeleton = useDelayedLoading(Boolean(props.isLoadingThreads || msgPull.refreshing));

  if (props.isGuest) {
    return (
      <div className="relative w-full max-w-full h-full overflow-y-auto bg-[var(--kn-bg)] flex flex-col pb-16">
        <AppHeader title="メッセージ" className="kn-chat-header !px-3 sm:!px-4" />
        <div className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
              <AppIcon name="lock" className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                メッセージは在学生限定です
              </h2>
              <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal]">
                大学メール（<span className="font-num font-semibold">.ac.jp</span>）の認証後に利用できます。
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                props.onRequireAuthGate?.(
                  'メッセージの利用には大学メール（.ac.jp）の認証が必要です。',
                  '在学生認証が必要です'
                )
              }
              className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-sm)] kn-press"
            >
              会員登録する
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={setMsgRootRef}
      {...msgPull.handlers}
      className="relative w-full max-w-full h-full min-h-0 overflow-hidden flex flex-col bg-[var(--kn-surface)]"
    >
      <PullToRefreshIndicator
        indicatorRef={msgPull.indicatorRef}
        pullPx={msgPull.pullPx}
        refreshing={msgPull.refreshing}
        armed={msgPull.armed}
      />
      <div
        ref={msgPull.contentRef}
        {...filterSwipe}
        data-no-chapter-swipe="strict"
        onClick={handleSurfaceTapToToggle}
        style={msgPull.contentStyle}
        className={`${msgPull.contentClassName} relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden touch-pan-y bg-[var(--kn-surface)]`}
      >
        <AppHeader
          title="メッセージ"
          className="kn-chat-header !px-3 sm:!px-4"
          right={
            <HeaderPill
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setComposeOpen(true);
              }}
            >
              <span>+ 新規トーク</span>
            </HeaderPill>
          }
        />

      <MessagesInboxList
        uni={props.uni}
        onRefresh={props.onRefresh}
        isLoadingThreads={props.isLoadingThreads}
        isRefreshing={msgPull.refreshing}
        activeThreadId={props.activeThreadId}
        onOpenThread={props.onOpenThread}
        searchQuery={inboxSearchQuery}
        onSearchQueryChange={setInboxSearchQuery}
        threadFilter={threadFilter}
        toggleThreadFilter={toggleThreadFilter}
        selectThreadFilter={selectThreadFilter}
        unreadCount={unreadThreads.length}
        filterAnimClass={filterAnimClass}
        normalizedInboxSearch={normalizedInboxSearch}
        filtered={filtered}
        globalMessageHits={globalMessageHits}
        showThreadsSkeleton={showThreadsSkeleton}
        msgScrollRef={msgScrollRef}
        threadsWrapperRef={threadsWrapperRef}
        renderedThreads={renderedThreads}
        threadsStartIdx={threadsStartIdx}
        threadsTopSpacerPx={threadsTopSpacerPx}
        threadsBottomSpacerPx={threadsBottomSpacerPx}
        measureThreadRowRef={measureThreadRowRef}
        threadsSentinelRef={threadsSentinelRef}
        hasMoreThreads={hasMoreThreads}
        chatNowMs={chatNowMs}
        isThreadVerified={isThreadVerified}
        pinnedThreadIds={threadPrefs.pinned}
        mutedThreadIds={threadPrefs.muted}
        hasReadableUnread={hasReadableUnread}
        onOpenThreadMenu={setThreadMenuId}
        onSetPendingJumpMsg={setPendingJumpMsg}
      />
      </div>

      <MessagesThreadModal
        chapter={props}
        activeThread={activeThread}
        draftThread={draftThread}
        setDraftThread={setDraftThread}
        isTutorialDraftPreview={isTutorialDraftPreview}
        isThreadVerified={isThreadVerified}
        remoteCampusProfiles={remoteCampusProfiles}
        friendInviteCandidates={friendInviteCandidates}
        pendingJumpMsg={pendingJumpMsg}
        setPendingJumpMsg={setPendingJumpMsg}
        setPartnerProfileOpen={setPartnerProfileOpen}
        setOfficialPortalOpen={setOfficialPortalOpen}
        threadPrefs={threadPrefs}
        persistPrefs={persistPrefs}
        toggleMuteThread={toggleMuteThread}
        togglePinThread={togglePinThread}
      />      {/* Partner Detail Profile Modal from Chat Header Avatar */}
      {partnerProfileOpen && activeThread && (
        <ModalPortal>
          <div ref={partnerProfileSheet.overlayRef} className={getExpandableSheetOverlayClass(partnerProfileSheet.isFullscreen, 'z-50')}>
            <div onClick={partnerProfileSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={partnerProfileSheet.sheetRef}
              {...partnerProfileSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(partnerProfileSheet.isFullscreen, partnerProfileSheet.hasSheetInteracted, 'h-[76dvh]')}
            >
              <div
                ref={partnerProfileSheet.headerDragZoneRef}
                {...partnerProfileSheet.headerHandlers}
                className="px-5 pt-2.5 pb-2.5 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={partnerProfileSheet.grabberProps} isFullscreen={partnerProfileSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar doodleIdx={activeThread.doodleIdx} customPhotoUrl={activeThread.avatarUrl} sizeClass="w-11 h-11" />
                    <div className="min-w-0">
                      <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)] truncate">{activeThread.name}</h3>
                      <p className="text-[11px] text-[var(--kn-text-secondary)] truncate">{activeThread.sub}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={partnerProfileSheet.animateClose}
                    className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={partnerProfileSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 space-y-3.5">
              {(() => {
                const matchedProf =
                  activeThread.isAnonymousPeer || activeThread.sub === 'フリマ取引'
                    ? undefined
                    : (props.komaProfiles ?? []).find((p) => {
                      if (activeThread.profileId && p.id === activeThread.profileId) return true;
                      if (
                        Array.isArray(activeThread.members) &&
                        activeThread.members.some((m) => m.id && m.id !== 'self' && m.id === p.id)
                      ) {
                        return true;
                      }
                      return Boolean(
                        !activeThread.profileId &&
                          activeThread.name.trim() &&
                          p.name.trim() === activeThread.name.trim()
                      );
                    });
                return (
                  <>
                    {matchedProf ? (
                      <>
                        <p className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                          {`${matchedProf.faculty ?? '学部'} · ${matchedProf.ageOrYear}`}
                        </p>
                        {(() => {
                          const partnerCourses = matchedProf.commonCourses ?? [];
                          const sharedClasses = (props.myCourseNames ?? []).filter((c) =>
                            partnerCourses.some((pc) => c.includes(pc) || pc.includes(c))
                          );
                          const displayClasses = sharedClasses.length > 0 ? sharedClasses : partnerCourses;
                          if (displayClasses.length === 0) return null;
                          return (
                            <div className="p-3 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] space-y-1.5">
                              <div className="text-[11px] font-bold text-[var(--kn-text-secondary)]">共通の履修授業</div>
                              <div className="flex flex-wrap gap-1">
                                {displayClasses.map((cls) => (
                                  <span key={cls} className="px-2 py-0.5 kn-tag crayon-blue-badge">
                                    {cls}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                        {matchedProf.freeMatch.length > 0 && (
                          <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] space-y-2">
                            <div className="text-[11px] font-bold text-[var(--kn-text-secondary)]">共通の空きコマ</div>
                            <div className="flex flex-wrap gap-1.5">
                              {matchedProf.freeMatch.map((slot) => (
                                <span key={slot} className="px-2.5 py-0.5 kn-tag crayon-neutral-badge">
                                  {slot}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-secondary)]">
                        {activeThread.sub}
                      </div>
                    )}
                  </>
                );
              })()}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Official Campus Portal Direct Onboarding Modal */}
      {officialPortalOpen && (
        <ModalPortal>
          <div ref={portalSheet.overlayRef} className={getExpandableSheetOverlayClass(portalSheet.isFullscreen, 'z-50')}>
            <div onClick={portalSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={portalSheet.sheetRef}
              {...portalSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(portalSheet.isFullscreen, portalSheet.hasSheetInteracted, 'h-[76dvh]')}
            >
              <div
                ref={portalSheet.headerDragZoneRef}
                {...portalSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={portalSheet.grabberProps} isFullscreen={portalSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">大学公式アカウント連携申請</h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)]">{props.uni} 教務・学生支援・広報室向け</p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={portalSheet.animateClose}
                    className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={portalSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-3">
                <p className="text-[12px] text-[var(--kn-text-secondary)]">
                  公式アカウント申請
                </p>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="組織名"
                  className="kn-input w-full px-3.5 py-2.5 text-[13px] font-medium"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={deptRole}
                    onChange={(e) => setDeptRole(e.target.value)}
                    className="kn-input px-3 py-2.5 text-[12px] font-medium"
                  >
                    <option value="教務・学事課">教務・学事課</option>
                    <option value="学生部・キャリア">学生部・キャリア</option>
                    <option value="広報室・大学法人">広報室・大学法人</option>
                    <option value="学生団体・自治会">学生団体</option>
                  </select>
                  <input
                    type="email"
                    value={officialEmail}
                    onChange={(e) => setOfficialEmail(e.target.value)}
                    placeholder="office@university.ac.jp"
                    className="kn-input px-3 py-2.5 text-[12px] font-num"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    props.onApplyOfficialAccount?.({
                      organizationName: orgName.trim() || `${props.uni} 教務課`,
                      departmentRole: deptRole,
                      officialEmail: officialEmail.trim() || 'office@university.ac.jp',
                    });
                    setOfficialPortalOpen(false);
                  }}
                  className="w-full py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                >
                  公式アカウント認証を申請
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Long-Press Thread Action Sheet (Pin / Mute / Delete) */}
      {threadMenuId && (() => {
        const menuThread = props.dmThreads.find((t) => t.id === threadMenuId);
        if (!menuThread) return null;
        const menuPinned = threadPrefs.pinned.includes(menuThread.id);
        const menuMuted = threadPrefs.muted.includes(menuThread.id);
        const menuTitle = menuThread.category === '公式・通知' ? `${props.uni} 教務・学事通知` : menuThread.name;
        const actions = [
          {
            key: 'pin',
            label: menuPinned ? '上部固定を解除する' : 'トークを上部に固定する',
            badge: menuPinned ? '解除' : '固定',
            onClick: () => {
              togglePinThread(menuThread.id);
              setThreadMenuId(null);
            },
          },
          {
            key: 'mute',
            label: menuMuted ? '通知をオンにする' : '通知をオフにする',
            badge: menuMuted ? 'ON' : 'OFF',
            onClick: () => {
              toggleMuteThread(menuThread.id);
              setThreadMenuId(null);
            },
          },
          ...(menuThread.category !== '公式・通知'
            ? [
                {
                  key: 'delete',
                  label: 'このトークを削除する',
                  badge: '削除',
                  tone: 'danger' as const,
                  onClick: () => {
                    const tid = menuThread.id;
                    persistPrefs(addDeletedThreadPref(threadPrefs, tid));
                    props.onMarkThreadRead?.(tid);
                    props.onDeleteThread?.(tid);
                    setThreadMenuId(null);
                  },
                },
              ]
            : []),
        ];
        return (
          <TossActionPopup
            open
            title={menuTitle}
            actions={actions}
            footerNote={
              menuThread.category === '公式・通知'
                ? '大学からのお知らせは削除できません'
                : undefined
            }
            onClose={() => setThreadMenuId(null)}
          />
        );
      })()}

      {/* KakaoTalk-style Two-Step New Chat Invite & Group Setup Modal */}
      <ChatInviteModal
        open={composeOpen}
        mode="create"
        candidates={friendInviteCandidates}
        searchCandidates={allInviteCandidates}
        existingThreads={props.dmThreads}
        onClose={() => {
          setComposeOpen(false);
          setCircleBadgeEnabled(false);
          setCircleBadgeLabel('新歓中');
          setCircleBadgeTone('blue');
        }}
        onOpenExistingThread={(threadId) => {
          setComposeOpen(false);
          setCircleBadgeEnabled(false);
          props.onOpenThread(threadId);
        }}
        onConfirmDirect={(target) => {
          const isTargetUuid = /^[0-9a-f-]{36}$/i.test(target.id);
          const existing = props.dmThreads.find(
            (t) =>
              t.category === '友だち' &&
              ((t.profileId && t.profileId === target.id) ||
                t.members?.some((m) => m.id === target.id) ||
                (t.name === target.name &&
                  (!isTargetUuid || /^[0-9a-f-]{36}$/i.test(t.id))))
          );
          setComposeOpen(false);
          setCircleBadgeEnabled(false);
          if (existing) {
            props.onOpenThread(existing.id);
            return;
          }
          setDraftThread({
            draftKey: `dm_custom_${Date.now()}`,
            category: '友だち',
            name: target.name,
            sub: target.sub || '友だち',
            doodleIdx: target.doodleIdx,
            members: [
              {
                id: target.id,
                name: target.name,
                sub: target.sub || '友だち',
                doodleIdx: target.doodleIdx,
                ...(target.avatarUrl ? { avatarUrl: target.avatarUrl } : {}),
                role: 'member',
              },
            ],
          });
        }}
        onCreateGroup={({ title, candidates: selectedCandidates }) => {
          const cleanTitle =
            title.trim() ||
            `${selectedCandidates.slice(0, 3).map((s) => s.name).join('・')} (${selectedCandidates.length + 1}名)`;
          const cleanBadgeLabel = (circleBadgeLabel.trim() || 'サークル').slice(0, 14);
          const nextCircleBadge: CircleBadgeConfig | null = circleBadgeEnabled
            ? { label: cleanBadgeLabel, tone: circleBadgeTone }
            : null;
          const myNick = (props.myName || 'あなた').trim();
          const groupMembers: DmThreadMember[] = [
            {
              id: 'self',
              name: myNick,
              sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '管理者',
              doodleIdx: props.myDoodleIdx,
              role: 'manager',
            },
            ...selectedCandidates.map((s) => ({ ...s, role: 'member' as const })),
          ];
          const invitedSub = `メンバー: ${groupMembers.map((m) => m.name).join('・')}`;
          setComposeOpen(false);
          setCircleBadgeEnabled(false);
          setCircleBadgeLabel('新歓中');
          setCircleBadgeTone('blue');
          if (props.onCreateThread) {
            setDraftThread(null);
            void props.onCreateThread({
              clientTempId: `dm_custom_${Date.now()}`,
              category: 'サークル',
              name: cleanTitle,
              sub: nextCircleBadge?.label || invitedSub,
              doodleIdx: (cleanTitle.length * 5) % 35,
              circleBadge: nextCircleBadge,
              members: groupMembers,
            });
            return;
          }
          setDraftThread({
            draftKey: `dm_custom_${Date.now()}`,
            category: 'サークル',
            name: cleanTitle,
            sub: nextCircleBadge?.label || invitedSub,
            doodleIdx: (cleanTitle.length * 5) % 35,
            circleBadge: nextCircleBadge,
            members: groupMembers,
          });
        }}
        renderGroupExtra={() => (
          <CircleBadgePicker
            enabled={circleBadgeEnabled}
            onToggleEnabled={setCircleBadgeEnabled}
            label={circleBadgeLabel}
            onChangeLabel={setCircleBadgeLabel}
            tone={circleBadgeTone}
            onChangeTone={setCircleBadgeTone}
          />
        )}
      />
    </div>
  );
}

export const MessagesChapter = memoWithStableCallbacks(MessagesChapterInner);
