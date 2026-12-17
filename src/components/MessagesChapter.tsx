'use client';

import { useCategorySwipe } from '@/components/koma/useCommunitySwipe';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { getUniversitySchoolColor } from '@/data/universities';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { ChatInvitationInbox } from '@/components/ChatInvitationInbox';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { TossActionPopup } from '@/components/TossActionPopup';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';
import { HeaderPill } from '@/components/ui/AppHeader';

const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import { ChatListMessagePreview } from '@/components/chat/ChatListMessagePreview';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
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
import { getLatestThreadMessage, sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import { findGlobalMessageSearchHits, normalizeChatSearchText } from '@/lib/chatEngine';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { ChatInviteModal } from '@/components/chat/ChatInviteModal';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import { buildChatInviteCandidates } from '@/lib/dmInviteCandidates';
import {
  fetchSameUniversityPublicProfiles,
  type SameUniversityPublicProfile,
} from '@/lib/komanaviService';
import { normalizeOfficialNoticeMessages } from '@/lib/universityNoticeService';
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
    category: '友だち' | 'サークル';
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
  const chatNowMs = useChatClockTick();
  const [threadPrefs, setThreadPrefs] = useState<DmThreadPrefs>(() => loadDmThreadPrefs(props.userId));

  useEffect(() => {
    setThreadPrefs(loadDmThreadPrefs(props.userId));
  }, [props.userId]);

  // Pre-warm cached 320px chat thumbnails from local IndexedDB (0 network calls) while browsing the list
  useEffect(() => {
    if (props.activeThreadId || !props.userId || props.dmThreads.length === 0) return;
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
    if (refs.length > 0) {
      void prewarmPrivateChatThumbsFromDisk(refs, props.userId);
    }
  }, [props.activeThreadId, props.dmThreads, props.userId]);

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
  const [draftThread, setDraftThread] = useState<{
    draftKey?: string;
    isTutorialDemo?: boolean;
    category: '友だち' | 'サークル';
    name: string;
    sub: string;
    doodleIdx: number;
    circleBadge?: CircleBadgeConfig | null;
    members?: DmThreadMember[];
    messages?: ChatMessage[];
  } | null>(null);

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
  const threadHoldTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const threadLongPressedRef = React.useRef(false);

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
        <AppHeader title="メッセージ" className="!bg-[#FFFFFF]" />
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
                大学メール（<span className="font-num font-semibold">.ac.jp</span>
                ）の認証後、同じ大学の友だちとメッセージや待ち合わせ位置を共有できます。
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
          className="!static !bg-[#FFFFFF] !border-b-0 shrink-0"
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

      <div
        ref={msgScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar pb-16"
      >
        <div data-no-filter-toggle="true" className="px-4 pt-2.5 pb-1" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2 h-10 px-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)]">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
            <input
              type="text"
              value={inboxSearchQuery}
              onChange={(e) => setInboxSearchQuery(e.target.value)}
              placeholder="トーク・メッセージを検索"
              aria-label="トーク・メッセージを検索"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
            />
            {inboxSearchQuery && (
              <button
                type="button"
                aria-label="検索をクリア"
                onClick={() => setInboxSearchQuery('')}
                className="w-6 h-6 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
        <div
          className="flex items-center gap-2 px-4 pt-1.5 pb-2"
          role="group"
          aria-label="トークの絞り込み"
        >
          {(['all', 'unread'] as const).map((filter) => (
            <button
              type="button"
              key={filter}
              aria-pressed={threadFilter === filter}
              onClick={(e) => {
                e.stopPropagation();
                if (threadFilter === filter) toggleThreadFilter();
                else selectThreadFilter(filter);
              }}
              className="kn-control kn-press inline-flex min-h-[40px] items-center gap-1.5 px-4 text-[14px] font-bold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] aria-pressed:bg-[var(--kn-text-primary)] aria-pressed:text-[var(--kn-surface)]"
            >
              {filter === 'all' ? 'すべて' : '未読'}
              {filter === 'unread' && unreadThreads.length > 0 && (
                <span className="font-num inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-[#F04452] text-[12px] text-white">
                  {unreadThreads.length > 99 ? '99+' : unreadThreads.length}
                </span>
              )}
            </button>
          ))}
        </div>
      <div key={threadFilter} data-community-panel className={`overflow-hidden ${filterAnimClass}`}>
        {!normalizedInboxSearch && (
          <div className="px-4">
            <ChatInvitationInbox onAccepted={() => { void props.onRefresh?.(); }} />
          </div>
        )}
        {normalizedInboxSearch && filtered.length > 0 && (
          <div className="px-4 pt-1 pb-1 text-[11px] font-bold text-[var(--kn-text-muted)]">
            トーク ({filtered.length}件)
          </div>
        )}
        {filtered.length === 0 && globalMessageHits.length === 0 ? (
          props.isLoadingThreads || msgPull.refreshing ? (
            showThreadsSkeleton ? <SkeletonLoader variant="messagesRows" /> : null
          ) : (
            <div className="px-4 py-6 cursor-pointer">
              <EmptyStateCard
                borderless
                emoji="💬"
                title={
                  normalizedInboxSearch
                    ? '一致するトーク・メッセージはありません'
                    : threadFilter === 'unread'
                      ? '未読のトークはありません'
                      : 'メッセージはありません'
                }
              />
            </div>
          )
        ) : (
        <>
        {filtered.length > 0 && (
        <div
          ref={threadsWrapperRef}
          className="kn-inbox-list"
          style={
            threadsTopSpacerPx > 0 || threadsBottomSpacerPx > 0
              ? { paddingTop: threadsTopSpacerPx, paddingBottom: threadsBottomSpacerPx }
              : undefined
          }
        >
        {renderedThreads.map((th, idx) => {
          const absIdx = threadsStartIdx + idx;
          const lastMsg = getLatestThreadMessage(th.messages, chatNowMs);
          const isUniOfficial = th.category === '公式・通知';
          const isWithdrawnPeer = !isUniOfficial && Boolean(th.peerWithdrawn);
          const verified = isThreadVerified(th);
          const displayName = isUniOfficial
            ? `${props.uni} 学事お知らせ`
            : isWithdrawnPeer
              ? '退会済みユーザー'
              : th.name;
          const isPinned = threadPrefs.pinned.includes(th.id);
          const isMuted = threadPrefs.muted.includes(th.id);
          const showUnreadDot = hasReadableUnread(th);
          return (
            <div
              key={th.id}
              ref={measureThreadRowRef(absIdx)}
              data-thread-row="true"
              data-tutorial-target={absIdx === 0 ? 'tutorial-dm-first-thread' : undefined}
              onPointerDown={() => {
                threadLongPressedRef.current = false;
                if (threadHoldTimerRef.current) clearTimeout(threadHoldTimerRef.current);
                threadHoldTimerRef.current = setTimeout(() => {
                  threadLongPressedRef.current = true;
                  setThreadMenuId(th.id);
                }, 480);
              }}
              onPointerUp={() => {
                if (threadHoldTimerRef.current) {
                  clearTimeout(threadHoldTimerRef.current);
                  threadHoldTimerRef.current = null;
                }
              }}
              onPointerLeave={() => {
                if (threadHoldTimerRef.current) {
                  clearTimeout(threadHoldTimerRef.current);
                  threadHoldTimerRef.current = null;
                }
              }}
              onPointerCancel={() => {
                if (threadHoldTimerRef.current) {
                  clearTimeout(threadHoldTimerRef.current);
                  threadHoldTimerRef.current = null;
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setThreadMenuId(th.id);
              }}
              onClick={() => {
                if (threadLongPressedRef.current) {
                  threadLongPressedRef.current = false;
                  return;
                }
                setPendingJumpMsg(null);
                props.onOpenThread(th.id);
              }}
              className={`kn-inbox-row px-4 py-3.5 cursor-pointer transition-colors select-none kn-press active:bg-[var(--kn-surface-subtle)] [@media(hover:hover)and(pointer:fine)]:hover:bg-[var(--kn-surface-subtle)] ${
                isUniOfficial ? 'block space-y-1.5' : 'flex items-center gap-3.5'
              } ${
                props.activeThreadId === th.id
                  ? 'bg-[var(--kn-surface-subtle)]'
                  : 'bg-[var(--kn-surface)]'
              }`}
            >
              {isUniOfficial ? (
                <>
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isPinned && (
                        <span className="text-[var(--kn-text-primary)] shrink-0 inline-flex" title="固定表示中">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 17v5" />
                            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                          </svg>
                        </span>
                      )}
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: getUniversitySchoolColor(props.uni) }}
                      />
                      <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                        {displayName}
                      </span>
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--kn-bg)] text-[var(--kn-text-secondary)] shrink-0">
                        {verified ? '公式認証 ✓' : '非公式・参考要約'}
                      </span>
                      {isMuted && (
                        <span className="text-[var(--kn-text-muted)] shrink-0 inline-flex" title="通知オフ">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                            <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                            <path d="m2 2 20 20" />
                          </svg>
                        </span>
                      )}
                    </div>
                    <span className="font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
                      {formatNoticeRelativeDate(
                        lastMsg?.createdAtIso ?? th.lastMessageAt ?? lastMsg?.time ?? th.time,
                        { now: chatNowMs }
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2.5 min-w-0">
                    <p
                      className={`text-[13px] text-[var(--kn-text-primary)] truncate flex-1 ${
                        showUnreadDot ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {lastMsg ? formatMeetupPreview(lastMsg.text) : ''}
                    </p>
                    {showUnreadDot && <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />}
                  </div>
                </>
              ) : (
                <>
              {isWithdrawnPeer ? (
                <div className="w-12 h-12 rounded-full bg-[#E5E8EB] text-[#8B95A1] flex items-center justify-center shrink-0">
                  <AppIcon name="user" className="w-6 h-6" />
                </div>
              ) : (
                <UserAvatar doodleIdx={th.doodleIdx} customPhotoUrl={th.avatarUrl} sizeClass="w-12 h-12 shrink-0" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-x-1.5 gap-y-1 flex-wrap min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                      {isPinned && (
                        <span className="text-[var(--kn-text-primary)] shrink-0 inline-flex" title="固定表示中">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 17v5" />
                            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                          </svg>
                        </span>
                      )}
                      <span
                        className={`text-[15px] leading-[1.35] truncate font-semibold ${
                          isWithdrawnPeer ? 'text-[var(--kn-text-secondary)]' : 'text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {displayName}
                      </span>
                      {isWithdrawnPeer && (
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                          退会済み
                        </span>
                      )}
                      {isMuted && (
                        <span className="text-[var(--kn-text-muted)] shrink-0 inline-flex" title="通知オフ">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                            <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                            <path d="m2 2 20 20" />
                          </svg>
                        </span>
                      )}
                    </span>
                    {th.circleBadge?.label && (
                      <span
                        className={`${getCircleBadgeClass(th.circleBadge.tone)} px-2 py-0.5 kn-tag shrink-0 whitespace-nowrap`}
                      >
                        {th.circleBadge.label}
                      </span>
                    )}
                  </div>
                  <span className="font-num text-[11px] font-normal shrink-0 pt-0.5 text-[var(--kn-text-muted)]">
                    {formatNoticeRelativeDate(
                      lastMsg?.createdAtIso ?? th.lastMessageAt ?? lastMsg?.time ?? th.time,
                      { now: chatNowMs }
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2.5 min-w-0">
                  <ChatListMessagePreview message={lastMsg} />
                  {showUnreadDot && <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />}
                </div>
              </div>
                </>
              )}
            </div>
          );
        })}
        {hasMoreThreads && <div ref={threadsSentinelRef} className="h-6" aria-hidden="true" />}
        </div>
        )}
        {normalizedInboxSearch && globalMessageHits.length > 0 && (
          <div data-no-filter-toggle="true" className="pt-2">
            <div className="px-4 py-1 text-[11px] font-bold text-[var(--kn-text-muted)]">
              メッセージ ({globalMessageHits.length}件)
            </div>
            <div className="kn-inbox-list">
              {globalMessageHits.map((hit) => {
                const th = hit.thread;
                const isUniOfficial = th.category === '公式・通知';
                const isWithdrawnPeer = !isUniOfficial && Boolean(th.peerWithdrawn);
                const roomName = isUniOfficial
                  ? `${props.uni} 学事お知らせ`
                  : isWithdrawnPeer
                    ? '退会済みユーザー'
                    : th.name;
                return (
                  <button
                    key={`${th.id}:${hit.messageId}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingJumpMsg({
                        threadId: th.id,
                        msgId: hit.messageId,
                        query: inboxSearchQuery.trim(),
                      });
                      props.onOpenThread(th.id);
                    }}
                    className="kn-inbox-row w-full text-left px-4 py-3 flex items-center gap-3 bg-[var(--kn-surface)] [@media(hover:hover)and(pointer:fine)]:hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
                  >
                    {isUniOfficial ? (
                      <div
                        className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: getUniversitySchoolColor(props.uni) }}
                        />
                      </div>
                    ) : (
                      <UserAvatar doodleIdx={th.doodleIdx} customPhotoUrl={th.avatarUrl} sizeClass="w-10 h-10 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                          {roomName}
                        </span>
                        <span className="font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
                          {formatNoticeRelativeDate(hit.createdAtIso ?? hit.time, { now: chatNowMs })}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2 break-words mt-0.5">
                        {hit.senderName ? <span className="font-semibold text-[var(--kn-text-primary)]">{hit.senderName}: </span> : null}
                        {hit.text}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        </>
        )}
      </div>
      </div>
      </div>

      {/* Fullscreen DM Thread Modal (Real Thread OR Unsaved Draft Thread) */}
      {(activeThread || draftThread) && (() => {
        const isDraft = !activeThread && Boolean(draftThread);
        const myNick = (props.myName || 'あなた').trim();
        const currentView = activeThread
          ? {
              id: activeThread.id,
              category: activeThread.category,
              name: activeThread.name,
              avatarUrl: activeThread.avatarUrl,
              sub: activeThread.sub,
              doodleIdx: activeThread.doodleIdx,
              peerWithdrawn: Boolean(activeThread.peerWithdrawn),
              officialVerified: isThreadVerified(activeThread),
              circleBadge: activeThread.circleBadge,
              members: activeThread.members,
              managerNames: activeThread.managerNames,
              messages: activeThread.messages,
            }
          : {
              id: `draft_pending_${draftThread!.category === 'サークル' ? 'circle' : 'dm'}_${encodeURIComponent((draftThread!.name || 'chat').trim())}`,
              category: draftThread!.category,
              name: draftThread!.name,
              sub: draftThread!.sub,
              doodleIdx: draftThread!.doodleIdx,
              peerWithdrawn: false,
              officialVerified: false,
              circleBadge: draftThread!.circleBadge,
              members: draftThread!.members,
              managerNames: draftThread!.category === 'サークル' ? [myNick] : undefined,
              messages: draftThread!.messages ?? ([] as ChatMessage[]),
            };

        const isGroupRoom = currentView.category === 'サークル';
        const resolvedMembers: DmThreadMember[] = (() => {
          if (!isGroupRoom) return [];
          if (currentView.members && currentView.members.length > 0) {
            const currentSelfSub = [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生';
            const selfMemberIndex = currentView.members.findIndex(
              (member) => member.id === 'self' || member.id === props.userId || member.name === myNick
            );
            if (selfMemberIndex < 0) {
              return [
                {
                  id: 'self',
                  name: myNick,
                  sub: currentSelfSub,
                  doodleIdx: props.myDoodleIdx,
                  avatarUrl: props.myCustomPhotoUrl,
                  role: currentView.managerNames?.includes(myNick) ? 'manager' : 'member',
                },
                ...currentView.members,
              ];
            }
            return currentView.members.map((member, index) =>
              index === selfMemberIndex
                ? {
                    ...member,
                    name: myNick,
                    sub: currentSelfSub,
                    doodleIdx: props.myDoodleIdx,
                    avatarUrl: props.myCustomPhotoUrl ?? null,
                  }
                : member
            );
          }
          if (currentView.id === 'dm8') {
            return [
              { id: 'dm8_host', name: 'サークル代表', sub: 'マネージャー', doodleIdx: 12, role: 'manager' },
              {
                id: 'self',
                name: myNick,
                sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生',
                doodleIdx: props.myDoodleIdx,
                role: 'member',
              },
            ];
          }
          const rawNames = currentView.sub.startsWith('メンバー:')
            ? currentView.sub.replace(/^メンバー:\s*/, '').split('・').map((s) => s.trim()).filter(Boolean)
            : [];
          const mgrSet = new Set(currentView.managerNames ?? []);
          const baseList: DmThreadMember[] = rawNames.map((nm, idx) => {
            const cleanNm = nm.replace(/（.*$/, '').trim() || nm;
            const profMatch = remoteCampusProfiles.find((p) => (p.nickname || '').trim() === cleanNm);
            const komaMatch = props.komaProfiles?.find((p) => p.name.trim() === cleanNm);
            const subFromProf = profMatch
              ? [profMatch.faculty, profMatch.grade].filter(Boolean).join(' ')
              : komaMatch?.sub;
            return {
              id: profMatch?.id || komaMatch?.id || `mem_${idx}_${nm}`,
              name: nm,
              sub: mgrSet.has(nm) ? 'マネージャー' : (subFromProf || 'メンバー'),
              doodleIdx: profMatch?.doodle_no
                ? Math.max(0, Math.min(34, profMatch.doodle_no - 1))
                : (komaMatch?.doodleIdx ?? (nm.length * 5 + idx) % 35),
              avatarUrl: profMatch?.custom_photo_key ?? komaMatch?.avatarUrl ?? null,
              role: mgrSet.has(nm) ? 'manager' : 'member',
            };
          });
          if (!baseList.some((m) => m.name === myNick || (props.userId && m.id === props.userId))) {
            baseList.unshift({
              id: 'self',
              name: myNick,
              sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生',
              doodleIdx: props.myDoodleIdx,
              avatarUrl: props.myCustomPhotoUrl ?? null,
              role: mgrSet.has(myNick) ? 'manager' : 'member',
            });
          }
          return baseList;
        })();

        const isRoomManager = isGroupRoom
          ? resolvedMembers.some((m) => m.role === 'manager' && m.name === myNick) ||
            Boolean(currentView.managerNames?.includes(myNick))
          : true;

        return (
          <ModalPortal>
            <div className="absolute inset-0 z-40 flex items-center justify-center">
              <div
                data-chat-drawer={currentView.category === '公式・通知' ? 'official' : isGroupRoom ? 'group' : 'dm'}
                className="kn-thread-drawer relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide"
              >
                <RichChatThreadView
                  key={activeThread?.clientTempId || draftThread?.draftKey || currentView.id}
                  threadId={currentView.id}
                  userId={props.userId}
                  mapCenter={props.mapCenter}
                  partnerName={
                    currentView.category === '公式・通知'
                      ? `${props.uni} 教務・学事通知`
                      : currentView.peerWithdrawn
                        ? '退会済みユーザー'
                        : currentView.name
                  }
                  partnerSub={
                    currentView.category === '公式・通知'
                      ? currentView.officialVerified
                        ? '公式認証アカウント · 大学教務課直接連携'
                        : '参考要約'
                      : currentView.peerWithdrawn
                        ? '退会したユーザー'
                        : currentView.sub
                  }
                  partnerAvatar={
                    currentView.category === '公式・通知' ? null : currentView.peerWithdrawn ? (
                      <div className="w-8 h-8 rounded-full bg-[#E5E8EB] text-[#8B95A1] flex items-center justify-center shrink-0">
                        <AppIcon name="user" className="w-4 h-4" />
                      </div>
                    ) : (
                      <UserAvatar doodleIdx={currentView.doodleIdx} customPhotoUrl={currentView.avatarUrl} sizeClass="w-8 h-8" />
                    )
                  }
                  onBack={() => {
                    if (activeThread) {
                      props.onMarkThreadRead?.(activeThread.id);
                    }
                    setPendingJumpMsg(null);
                    setDraftThread(null);
                    setPartnerProfileOpen(false);
                    props.onOpenThread(null);
                  }}
                  initialJumpMessageId={
                    pendingJumpMsg?.threadId === currentView.id ? pendingJumpMsg.msgId : null
                  }
                  initialSearchQuery={
                    pendingJumpMsg?.threadId === currentView.id ? pendingJumpMsg.query : null
                  }
                  onMarkThreadRead={isDraft ? undefined : props.onMarkThreadRead}
                  onOpenPartnerProfile={
                    !isDraft && currentView.category !== '公式・通知' && !currentView.peerWithdrawn
                      ? () => setPartnerProfileOpen(true)
                      : undefined
                  }
                  isGroupRoom={isGroupRoom}
                  isRoomManager={isGroupRoom && isRoomManager}
                  isReadOnlyChannel={currentView.category === '公式・通知' || Boolean(currentView.peerWithdrawn)}
                  readOnlyNoticeText={
                    currentView.peerWithdrawn
                      ? '退会したユーザーとはメッセージのやり取りができません'
                      : '配信専用チャンネルです'
                  }
                  myMemberName={myNick}
                  myDoodleIdx={props.myDoodleIdx}
                  myAvatarUrl={props.myCustomPhotoUrl}
                  members={resolvedMembers}
                  isOfficialNoticeChannel={currentView.category === '公式・通知'}
                  canRename={
                    currentView.category !== '公式・通知' &&
                    !currentView.peerWithdrawn &&
                    (!isGroupRoom || isRoomManager)
                  }
                  onRenameThread={(nextName) => {
                    if (isDraft && draftThread) {
                      setDraftThread({ ...draftThread, category: 'サークル', name: nextName });
                    } else if (activeThread) {
                      props.onRenameThread?.(activeThread.id, nextName);
                    }
                  }}
                  circleBadge={currentView.circleBadge ?? null}
                  canEditCircleBadge={
                    isGroupRoom &&
                    (isRoomManager || resolvedMembers.every((m) => m.role !== 'manager'))
                  }
                  onUpdateCircleBadge={(nextBadge) => {
                    if (isDraft && draftThread) {
                      const memberSub =
                        draftThread.members && draftThread.members.length > 0
                          ? `メンバー: ${draftThread.members.map((m) => m.name).join('・')}`
                          : 'グループチャット';
                      setDraftThread({
                        ...draftThread,
                        circleBadge: nextBadge,
                        sub: nextBadge?.label ?? memberSub,
                      });
                    } else if (activeThread) {
                      props.onUpdateThreadCircleBadge?.(activeThread.id, nextBadge);
                    }
                  }}
                  isMuted={activeThread ? threadPrefs.muted.includes(activeThread.id) : false}
                  onToggleMute={activeThread ? () => toggleMuteThread(activeThread.id) : undefined}
                  isPinned={activeThread ? threadPrefs.pinned.includes(activeThread.id) : false}
                  onTogglePin={activeThread ? () => togglePinThread(activeThread.id) : undefined}
                  inviteCandidates={
                    currentView.category !== '公式・通知' && !currentView.peerWithdrawn
                      ? friendInviteCandidates.filter(
                          (c) =>
                            !currentView.name.includes(c.name) &&
                            !currentView.sub.includes(c.name) &&
                            !resolvedMembers.some((m) => m.name === c.name)
                        )
                      : []
                  }
                  onInviteFriends={(friends) => {
                    if (friends.length === 0) return;
                    const names = friends.map((f) => f.name).join('・');
                    if (isDraft && draftThread) {
                      const baseMembers: DmThreadMember[] =
                        draftThread.members && draftThread.members.length > 0
                          ? draftThread.members
                          : [
                              {
                                id: 'self',
                                name: myNick,
                                sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '管理者',
                                doodleIdx: props.myDoodleIdx,
                                role: 'manager',
                              },
                              {
                                id: 'draft_partner',
                                name: draftThread.name,
                                sub: draftThread.sub || '友だち',
                                doodleIdx: draftThread.doodleIdx,
                                role: 'member',
                              },
                            ];
                      const nextMembers: DmThreadMember[] = [
                        ...baseMembers,
                        ...friends.map((f) => ({ ...f, role: 'member' as const })),
                      ];
                      setDraftThread({
                        ...draftThread,
                        category: 'サークル',
                        name: draftThread.category === '友だち' ? `${draftThread.name}・${names}` : draftThread.name,
                        sub: `メンバー: ${nextMembers.map((m) => m.name).join('・')}`,
                        members: nextMembers,
                      });
                    } else if (activeThread) {
                      props.onInviteToThread?.(activeThread.id, friends);
                    }
                  }}
                  onKickMember={(memberId) => {
                    if (isDraft && draftThread?.members) {
                      const nextMembers = draftThread.members.filter((m) => m.id !== memberId);
                      setDraftThread({
                        ...draftThread,
                        members: nextMembers,
                        sub: `メンバー: ${nextMembers.map((m) => m.name).join('・')}`,
                      });
                    } else if (activeThread) {
                      props.onKickThreadMember?.(activeThread.id, memberId);
                    }
                  }}
                  onJumpToMap={() => {
                    setDraftThread(null);
                    props.onOpenThread(null);
                    props.onJumpToMap();
                  }}
                  onLeaveThread={
                    isDraft
                      ? () => {
                          setDraftThread(null);
                        }
                      : activeThread && activeThread.category === 'サークル'
                        ? () => {
                            persistPrefs({
                              ...addDeletedThreadPref(threadPrefs, activeThread.id),
                              pinned: threadPrefs.pinned.filter((id) => id !== activeThread.id),
                              muted: threadPrefs.muted.filter((id) => id !== activeThread.id),
                            });
                            if (props.onLeaveThread) {
                              props.onLeaveThread(activeThread.id);
                            } else {
                              props.onDeleteThread?.(activeThread.id);
                            }
                          }
                        : undefined
                  }
                  onDeleteThread={
                    activeThread && activeThread.category !== '公式・通知'
                      ? () => {
                          persistPrefs({
                            ...addDeletedThreadPref(threadPrefs, activeThread.id),
                            pinned: threadPrefs.pinned.filter((id) => id !== activeThread.id),
                            muted: threadPrefs.muted.filter((id) => id !== activeThread.id),
                          });
                          props.onDeleteThread?.(activeThread.id);
                        }
                      : undefined
                  }
                  subBanner={
                    currentView.category === '公式・通知' ? (
                      <div className="px-4 py-2 bg-[#F9FAFB] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
                        <span className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                          {currentView.officialVerified
                            ? `✓ ${props.uni} 公式組織として認証・直接運用中`
                            : '自動要約'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOfficialPortalOpen(true)}
                          className="px-2.5 py-1 kn-control bg-[#FFFFFF] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-ink-primary hover:border-[#191F28] shrink-0 smooth-tap"
                        >
                          {currentView.officialVerified ? '公式管理' : '大学公式認証 ›'}
                        </button>
                      </div>
                    ) : isDraft ? (
                      <div className="px-4 py-1.5 bg-[#F9FAFB] border-b border-[var(--kn-border-subtle)] text-[11px] text-[var(--kn-text-secondary)] text-center shrink-0">
                        最初のメッセージを送るとトークが始まります
                      </div>
                    ) : undefined
                  }
                  messages={(currentView.category === '公式・通知'
                    ? normalizeOfficialNoticeMessages(currentView.messages)
                    : currentView.messages).map((m, idx): UnifiedChatMessage => ({
                    id: m.id ?? `${currentView.id}_${idx}`,
                    senderId: m.senderId,
                    from: m.from,
                    text: m.text,
                    time: m.time,
                    createdAtIso: m.createdAtIso,
                    deliveryStatus: m.deliveryStatus,
                    sysKind: m.sysKind,
                    actorName: m.actorName,
                    mediaType: m.mediaType,
                    mediaUrl: m.mediaUrl,
                    mediaUrls: m.mediaUrls,
                    mediaWidth: m.mediaWidth,
                    mediaHeight: m.mediaHeight,
                    scene: m.scene,
                    fileName: m.fileName,
                    fileSize: m.fileSize,
                    mimeType: m.mimeType,
                    voiceDurationSec: m.voiceDurationSec,
                    viewMode: m.viewMode,
                    maxViews: m.maxViews,
                    viewCount: m.viewCount,
                    replyToId: m.replyToId,
                    replyPreview: m.replyPreview,
                    reactions: m.reactions,
                  }))}
                  readWatermark={props.readWatermarks?.[currentView.id] ?? null}
                  onRetryMessage={
                    activeThread && props.onRetryDmMessage
                      ? (msg) =>
                          props.onRetryDmMessage?.(activeThread.id, {
                            id: msg.id,
                            from: msg.from,
                            text: msg.text,
                            time: msg.time,
                            createdAtIso: msg.createdAtIso ?? undefined,
                            deliveryStatus: msg.deliveryStatus,
                            mediaType: msg.mediaType,
                            mediaUrl: msg.mediaUrl,
                            mediaUrls: msg.mediaUrls,
                            mediaWidth: msg.mediaWidth,
                            mediaHeight: msg.mediaHeight,
                            scene: msg.scene,
                            fileName: msg.fileName,
                            fileSize: msg.fileSize,
                            mimeType: msg.mimeType,
                            voiceDurationSec: msg.voiceDurationSec,
                            viewMode: msg.viewMode,
                            maxViews: msg.maxViews,
                            viewCount: msg.viewCount,
                            replyToId: msg.replyToId,
                            replyPreview: msg.replyPreview,
                          })
                      : undefined
                  }
                  onEnsureThreadId={async () => {
                    if (isDraft && draftThread) {
                      if (draftThread.isTutorialDemo || props.tutorialActive) {
                        return null;
                      }
                      const created = await props.onCreateThread?.({
                        clientTempId: draftThread.draftKey,
                        category: draftThread.category,
                        name: draftThread.name,
                        sub: draftThread.sub,
                        doodleIdx: draftThread.doodleIdx,
                        circleBadge: draftThread.circleBadge,
                        members: draftThread.members,
                      });
                      setDraftThread(null);
                      return created?.remoteRoomId ?? created?.threadId ?? null;
                    }
                    if (activeThread) {
                      return (await props.onEnsureDmRoomId?.(activeThread.id)) ?? activeThread.id;
                    }
                    return null;
                  }}
                  onSendMessage={async (msg) => {
                    if (currentView.category === '公式・通知') return false;
                    const cleanText = (msg.text || '').trim();
                    const hasAttachment = Boolean(msg.mediaUrl || msg.fileName);
                    const sendText = cleanText || (hasAttachment ? 'メディアを送信しました' : '');
                    if (!sendText) return false;
                    const extraPayload: Partial<ChatMessage> = {
                      ...(msg.id ? { id: msg.id } : {}),
                      mediaType: msg.mediaType,
                      mediaUrl: msg.mediaUrl,
                      ...(msg.mediaUrls ? { mediaUrls: msg.mediaUrls } : {}),
                      ...(msg.mediaWidth ? { mediaWidth: msg.mediaWidth } : {}),
                      ...(msg.mediaHeight ? { mediaHeight: msg.mediaHeight } : {}),
                      scene: msg.scene,
                      fileName: msg.fileName,
                      fileSize: msg.fileSize,
                      mimeType: msg.mimeType,
                      voiceDurationSec: msg.voiceDurationSec,
                      viewMode: msg.viewMode,
                      maxViews: msg.maxViews,
                      viewCount: msg.viewCount,
                      replyToId: msg.replyToId,
                      replyPreview: msg.replyPreview,
                    };
                    if (isDraft && draftThread) {
                      if (draftThread.isTutorialDemo || props.tutorialActive) {
                        const previewMsg: ChatMessage = {
                          id: msg.id || `tutorial_msg_${Date.now()}`,
                          from: 'me',
                          text: sendText,
                          time: 'たった今',
                          createdAtIso: new Date().toISOString(),
                          deliveryStatus: 'sent',
                          ...extraPayload,
                        };
                        setDraftThread((prev) =>
                          prev ? { ...prev, messages: [...(prev.messages ?? []), previewMsg] } : prev
                        );
                        return true;
                      }
                      const created = await props.onCreateThread?.({
                        clientTempId: draftThread.draftKey,
                        category: draftThread.category,
                        name: draftThread.name,
                        sub: draftThread.sub,
                        doodleIdx: draftThread.doodleIdx,
                        circleBadge: draftThread.circleBadge,
                        members: draftThread.members,
                        initialMessage: sendText,
                        initialExtra: extraPayload,
                      });
                      setDraftThread(null);
                      return created ? created.messageSent : true;
                    }
                    if (activeThread) {
                      if (props.tutorialActive) return true;
                      const res = await props.onSendDm(activeThread.id, sendText, extraPayload);
                      return res !== false;
                    }
                    return false;
                  }}
                  blockedUserIds={props.blockedAuthors}
                  universityId={props.universityId}
                  onBlockUser={props.onBlockUser}
                  onToast={props.onToast}
                  onApplyNoticeToTimetable={
                    currentView.category === '公式・通知' ? props.onApplyCancelNoticeToTimetable : undefined
                  }
                  externalPartnerTyping={Boolean(props.typingThreadIds?.[currentView.id])}
                  lastOutgoingRead={(() => {
                    if (props.unreadPendingThreadIds?.[currentView.id]) return false;
                    if (currentView.category === '公式・通知') return true;
                    const lastOutgoing = [...currentView.messages].reverse().find((m) => m.from === 'me');
                    const isRemoteId = /^[0-9a-f-]{36}$/i.test(currentView.id);
                    const isRemoteSession = Boolean(props.userId && /^[0-9a-f-]{36}$/i.test(props.userId));
                    if (!isRemoteId) {
                      if (currentView.id.startsWith('dm_custom_') && isRemoteSession) return false;
                      return true;
                    }
                    if (!lastOutgoing) return true;
                    const lastMeMs = lastOutgoing.createdAtIso ? Date.parse(lastOutgoing.createdAtIso) : 0;
                    if (!Number.isFinite(lastMeMs) || lastMeMs <= 0) return false;
                    return (activeThread?.peerLastReadAtMs ?? 0) >= lastMeMs;
                  })()}
                />
              </div>
            </div>
          </ModalPortal>
        );
      })()}

      {/* Partner Detail Profile Modal from Chat Header Avatar */}
      {partnerProfileOpen && activeThread && (
        <ModalPortal>
          <div ref={partnerProfileSheet.overlayRef} className={getExpandableSheetOverlayClass(partnerProfileSheet.isFullscreen, 'z-50')}>
            <div onClick={partnerProfileSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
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
                      <h3 className="text-[16px] font-bold text-ink-primary truncate">{activeThread.name}</h3>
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
                            <div className="p-3 rounded-2xl bg-[#F9FAFB] border border-[var(--kn-border-subtle)] space-y-1.5">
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
                      <div className="p-3.5 rounded-2xl bg-[#F9FAFB] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-secondary)]">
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
            <div onClick={portalSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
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
                    <h3 className="text-[15px] font-bold text-ink-primary">大学公式アカウント連携申請</h3>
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
                ? '大学からのお知らせは削除できません。通知をオフにできます。'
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
