'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { UNIVERSAL_STATUS_NOTE_PRESETS } from '@/data/constants';
import { getUniversitySchoolColor } from '@/data/universities';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';
import { HeaderPill } from '@/components/ui/AppHeader';

const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { formatMeetupPreview, getChatListMediaPreview } from '@/lib/meetupMessage';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import {
  computeStatusNoteRemainingDetails,
  formatStatusNoteRemainingLabel,
} from '@/lib/statusNoteTimer';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { loadDmThreadPrefs, saveDmThreadPrefs, type DmThreadPrefs, type RoomReadWatermark } from '@/lib/unreadState';
import { getLatestThreadMessage, sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import { normalizeOfficialNoticeMessages } from '@/lib/universityNoticeService';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import type {
  ChatMessage,
  CircleBadgeConfig,
  DmThread,
  DmThreadMember,
  FriendNote,
  KomaProfile,
  UniversityName,
} from '@/types/komanavi';

interface MessagesChapterProps {
  uni: UniversityName;
  userId?: string | null;
  myName?: string;
  myFaculty?: string;
  myYear?: string;
  myDoodleIdx: number;
  myCustomPhotoUrl: string | null;
  myNote: string;
  myNoteRemaining: number;
  myNoteExpiresAt?: string | null;
  friendNotes: FriendNote[];
  dmThreads: DmThread[];
  isLoadingThreads?: boolean;
  komaProfiles?: KomaProfile[];
  myCourseNames?: string[];
  mapCenter?: [number, number];
  activeThreadId: string | null;
  officialAccountVerified?: boolean;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onUpdateMyNote: (text: string) => void;
  onMarkNoteRead: (noteId: string) => void;
  onOpenThread: (id: string | null) => void;
  onMarkThreadRead?: (id: string) => void;
  onDeleteThread?: (id: string) => void;
  onLeaveThread?: (id: string) => void;
  onRenameThread?: (id: string, nextName: string) => void;
  onInviteToThread?: (id: string, members: Array<{ id: string; name: string; sub: string; doodleIdx: number }>) => void;
  onKickThreadMember?: (id: string, memberId: string) => void;
  onCreateThread?: (payload: {
    category: '友だち' | 'サークル';
    name: string;
    sub?: string;
    doodleIdx?: number;
    circleBadge?: CircleBadgeConfig | null;
    members?: DmThreadMember[];
    initialMessage?: string;
    initialExtra?: Partial<ChatMessage>;
  }) => void;
  onSendDm: (threadId: string, text: string, extra?: Partial<ChatMessage>) => void;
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
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

/**
 * Smooth pastel coral-peach-lemon gradient countdown gauge for <=10 minute expiring notes.
 * Sparkle ring is turned off cleanly once <=10m so the pastel expiry arc stands out softly.
 */
function AvatarWithCountdownRing({
  remaining,
  remainingMs,
  unread,
  children,
}: {
  remaining: number;
  remainingMs?: number;
  unread: boolean;
  children: React.ReactNode;
}) {
  const expGradId = React.useId();
  const isExpiringSoon = remaining > 0 && remaining <= 10;
  // Disable sparkle ring once remaining <= 10m; show soft pastel crayon countdown arc instead
  const showSparkle = unread && !isExpiringSoon;
  const radius = 28.5;
  const circumference = 2 * Math.PI * radius;
  const ratio =
    typeof remainingMs === 'number' && remainingMs > 0
      ? Math.max(0.04, Math.min(1, remainingMs / (10 * 60_000)))
      : Math.max(0.06, Math.min(1, remaining / 10));
  const strokeOffset = circumference * (1 - ratio);

  return (
    <div className="relative w-[60px] h-[60px] flex items-center justify-center shrink-0">
      {isExpiringSoon && (
        <svg
          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-10"
          viewBox="0 0 62 62"
          aria-label={`残り${remaining}分で消滅`}
        >
          <defs>
            <linearGradient id={expGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FDA4AF" />
              <stop offset="52%" stopColor="#FDBA74" />
              <stop offset="100%" stopColor="#FDE047" />
            </linearGradient>
          </defs>
          <circle
            cx="31"
            cy="31"
            r={radius}
            fill="none"
            stroke="#E5E8EC"
            strokeWidth="2.5"
          />
          <circle
            cx="31"
            cy="31"
            r={radius}
            fill="none"
            stroke={`url(#${expGradId})`}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeOffset}
            style={{ transition: 'stroke-dashoffset 0.75s cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
      )}

      <div className="relative w-[55px] h-[55px] rounded-full p-[3px] flex items-center justify-center">
        {showSparkle ? (
          <span
            aria-hidden="true"
            className="note-ring-sparkle note-ring-spin absolute inset-0 rounded-full pointer-events-none"
          />
        ) : (
          <span
            aria-hidden="true"
            className={`absolute inset-0 rounded-full pointer-events-none transition-colors ${
              isExpiringSoon ? 'bg-[var(--kn-surface)]' : 'border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)]'
            }`}
          />
        )}
        <div className="relative z-10 w-full h-full rounded-full bg-[var(--kn-surface)] p-[1.5px] overflow-hidden flex items-center justify-center">
          {children}
        </div>
      </div>

      {showSparkle && (
        <>
          <svg
            className="note-twinkle-1 absolute bottom-[6px] -left-[3px] w-3.5 h-3.5 pointer-events-none z-20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
              fill="#FACC15"
              stroke="#EAB308"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
          </svg>
          <svg
            className="note-twinkle-white-1 absolute bottom-[18px] -left-[4px] w-[10px] h-[10px] pointer-events-none z-20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
              fill="#FFFFFF"
              stroke="#FACC15"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
          <svg
            className="note-twinkle-2 absolute bottom-[4px] -right-[2px] w-3 h-3 pointer-events-none z-20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
              fill="#FFFFFF"
              stroke="#FACC15"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
          </svg>
          <svg
            className="note-twinkle-white-2 absolute bottom-[15px] -right-[3px] w-[9px] h-[9px] pointer-events-none z-20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
              fill="#FDE047"
              stroke="#EAB308"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </svg>
        </>
      )}
    </div>
  );
}

function MessagesChapterInner(props: MessagesChapterProps) {
  const chatNowMs = useChatClockTick();
  const [subMinuteNowMs, setSubMinuteNowMs] = useState(0);
  const noteNowMs = Math.max(chatNowMs, subMinuteNowMs);
  const [threadPrefs, setThreadPrefs] = useState<DmThreadPrefs>(() => loadDmThreadPrefs(props.userId));

  useEffect(() => {
    setThreadPrefs(loadDmThreadPrefs(props.userId));
  }, [props.userId]);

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

  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(props.myNote);
  const [viewingNote, setViewingNote] = useState<FriendNote | null>(null);
  const [notePopOrigin, setNotePopOrigin] = useState<{ dx: number; dy: number }>({ dx: 0, dy: -140 });
  const [noteReply, setNoteReply] = useState('');

  // Official university portal onboarding modal
  const [officialPortalOpen, setOfficialPortalOpen] = useState(false);
  const [partnerProfileOpen, setPartnerProfileOpen] = useState(false);
  const [orgName, setOrgName] = useState(`${props.uni} 教務課`);
  const [deptRole, setDeptRole] = useState('教務・学事課');
  const [officialEmail, setOfficialEmail] = useState('');

  // KakaoTalk-style new chat composer & deferred draft thread (created on first sent message)
  const [composeOpen, setComposeOpen] = useState(false);
  const [inviteSearchQuery, setInviteSearchQuery] = useState('');
  const [selectedInviteIds, setSelectedInviteIds] = useState<string[]>([]);
  const [circleTitle, setCircleTitle] = useState('');
  const [draftThread, setDraftThread] = useState<{
    category: '友だち' | 'サークル';
    name: string;
    sub: string;
    doodleIdx: number;
    members?: DmThreadMember[];
  } | null>(null);

  const editNoteSheet = useExpandableSheet({ onClose: () => setEditingNote(false) });
  const portalSheet = useExpandableSheet({ onClose: () => setOfficialPortalOpen(false) });
  const partnerProfileSheet = useExpandableSheet({ onClose: () => setPartnerProfileOpen(false) });
  const composeSheet = useExpandableSheet({ onClose: () => setComposeOpen(false) });
  const notesDrag = useHorizontalDragScroll();
  const inviteChipsDrag = useHorizontalDragScroll();
  const [threadMenuId, setThreadMenuId] = useState<string | null>(null);
  const locallyDeletedIds = threadPrefs.deleted;

  // Auto-restore thread if opened or newly created after a previous delete
  useEffect(() => {
    if (props.activeThreadId && threadPrefs.deleted.includes(props.activeThreadId)) {
      persistPrefs({
        ...threadPrefs,
        deleted: threadPrefs.deleted.filter((id) => id !== props.activeThreadId),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.activeThreadId]);

  // Muted / hidden threads never show a dot, so they must not keep the global unread badge alive
  useEffect(() => {
    if (!props.onMarkThreadRead) return;
    props.dmThreads.forEach((t) => {
      if (t.unread && (threadPrefs.muted.includes(t.id) || (t.category !== '公式・通知' && locallyDeletedIds.includes(t.id)))) {
        props.onMarkThreadRead?.(t.id);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.dmThreads, threadPrefs.muted, locallyDeletedIds]);
  const threadHoldTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const threadLongPressedRef = React.useRef(false);
  const threadMenuSwipe = useSwipeToClose({ onClose: () => setThreadMenuId(null) });

  useOverlayLock(editingNote, () => setEditingNote(false));
  useOverlayLock(officialPortalOpen, () => setOfficialPortalOpen(false));
  useOverlayLock(partnerProfileOpen, () => setPartnerProfileOpen(false));
  useOverlayLock(composeOpen, () => setComposeOpen(false));
  useOverlayLock(Boolean(viewingNote), () => setViewingNote(null));
  useOverlayLock(Boolean(threadMenuId), () => setThreadMenuId(null));

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === 'messages_meetup_pin') {
        const target =
          props.dmThreads.find((t) => t.category !== '公式・通知') ?? props.dmThreads[0];
        if (target) props.onOpenThread(target.id);
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, [props]);

  const hasReadableUnread = (t: DmThread) => {
    const last = getLatestThreadMessage(t.messages, chatNowMs);
    return Boolean(t.unread && !threadPrefs.muted.includes(t.id) && last && last.text.trim().length > 0);
  };
  const filtered = sortThreadsPinnedFirstNewest(
    props.dmThreads.filter(
      (t) => t.category === '公式・通知' || !locallyDeletedIds.includes(t.id)
    ),
    threadPrefs.pinned,
    chatNowMs
  );
  const {
    visibleItems: progressiveThreads,
    hasMore: hasMoreThreads,
    sentinelRef: threadsSentinelRef,
  } = useProgressiveList(filtered, {
    initialCount: 30,
    step: 25,
    direction: 'forward',
    resetKey: 'all',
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
    resetKey: 'all',
  });
  const activeThread = props.activeThreadId
    ? props.dmThreads.find((t) => t.id === props.activeThreadId) ?? null
    : null;

  const myNoteDetails = computeStatusNoteRemainingDetails(
    props.myNoteExpiresAt,
    props.myNote ? props.myNoteRemaining : 0,
    noteNowMs
  );
  const hasActiveMyNote = Boolean(props.myNote) && !myNoteDetails.expired;

  // Scope: only mutual / DM friends' active notes are displayed
  const visibleFriendNotes = props.friendNotes.filter((n) => {
    if (n.friendsOnly === false) return false;
    return !computeStatusNoteRemainingDetails(n.expiresAt, n.remaining, noteNowMs).expired;
  });

  const hasSubMinuteNote =
    (hasActiveMyNote && myNoteDetails.hasDeadline && myNoteDetails.remainingMs <= 65_000) ||
    visibleFriendNotes.some((n) => {
      const d = computeStatusNoteRemainingDetails(n.expiresAt, n.remaining, noteNowMs);
      return d.hasDeadline && !d.expired && d.remainingMs <= 65_000;
    });

  useEffect(() => {
    if (!hasSubMinuteNote) return;
    setSubMinuteNowMs(Date.now());
    const timer = window.setInterval(() => {
      setSubMinuteNowMs(Date.now());
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [hasSubMinuteNote]);

  const activeViewingNote = viewingNote
    ? props.friendNotes.find((n) => n.id === viewingNote.id) ?? viewingNote
    : null;
  const activeViewingNoteExpired = activeViewingNote
    ? computeStatusNoteRemainingDetails(activeViewingNote.expiresAt, activeViewingNote.remaining, noteNowMs).expired
    : false;

  useEffect(() => {
    if (viewingNote && activeViewingNoteExpired) {
      setViewingNote(null);
    }
  }, [viewingNote, activeViewingNoteExpired]);

  const isThreadVerified = (th: DmThread) =>
    th.officialTier === 'official_verified' ||
    (th.category === '公式・通知' && Boolean(props.officialAccountVerified));

  const allInviteCandidates = React.useMemo(() => {
    const candidateMap = new Map<string, { id: string; name: string; sub: string; doodleIdx: number; avatarUrl?: string | null }>();
    for (const prof of props.komaProfiles ?? []) {
      candidateMap.set(prof.id, {
        id: prof.id,
        name: prof.name,
        sub: prof.sub || 'キャンパスメンバー',
        doodleIdx: prof.doodleIdx,
        avatarUrl: prof.avatarUrl,
      });
    }
    for (const fn of props.friendNotes) {
      if (fn.threadId === 'dm8' || fn.threadId === 'dm5' || fn.name.endsWith('部') || fn.name.includes('同好会')) {
        continue;
      }
      if (!Array.from(candidateMap.values()).some((c) => c.name === fn.name)) {
        candidateMap.set(`fn_${fn.id}`, {
          id: `fn_${fn.id}`,
          name: fn.name,
          sub: '友だち',
          doodleIdx: fn.doodleIdx,
        });
      }
    }
    for (const th of props.dmThreads) {
      if (th.category !== '友だち') continue;
      if (!Array.from(candidateMap.values()).some((c) => c.name === th.name)) {
        candidateMap.set(`dm_${th.id}`, {
          id: `dm_${th.id}`,
          name: th.name,
          sub: th.sub || '友だち',
          doodleIdx: th.doodleIdx,
        });
      }
    }
    return Array.from(candidateMap.values());
  }, [props.komaProfiles, props.friendNotes, props.dmThreads]);

  const msgRootRef = useRef<HTMLDivElement | null>(null);
  const msgPull = usePullToRefresh({
    getScrollTop: () => msgRootRef.current?.parentElement?.scrollTop ?? 0,
    onRefresh: async () => {
      const started = Date.now();
      try {
        await props.onRefresh?.();
      } finally {
        const remain = 320 - (Date.now() - started);
        if (remain > 0) await new Promise((r) => setTimeout(r, remain));
        props.onToast?.('メッセージを最新に更新しました');
      }
    },
  });
  const showThreadsSkeleton = useDelayedLoading(Boolean(props.isLoadingThreads || msgPull.refreshing));

  if (props.isGuest) {
    return (
      <div className="relative w-full max-w-full min-h-full bg-[var(--kn-bg)] flex flex-col pb-16">
        <AppHeader variant="canvas" title="メッセージ" />
        <div className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
              <AppIcon name="lock" className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                メッセージは在学生限定です
              </h2>
              <p className="text-[12.5px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal]">
                大学メール（<span className="font-num font-semibold">.ac.jp</span>
                ）の認証後、同じ大学の友だちとメッセージや位置情報を共有できます。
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
              className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13.5px] font-bold shadow-[var(--kn-shadow-sm)] kn-press"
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
      ref={(el) => {
        msgRootRef.current = el;
        msgPull.containerRef(el);
      }}
      {...msgPull.handlers}
      className="relative w-full max-w-full overflow-x-clip pb-16 min-h-full bg-[var(--kn-bg)]"
    >
      <PullToRefreshIndicator
        indicatorRef={msgPull.indicatorRef}
        pullPx={msgPull.pullPx}
        refreshing={msgPull.refreshing}
        armed={msgPull.armed}
      />
      <div ref={msgPull.contentRef} style={msgPull.contentStyle} className={msgPull.contentClassName}>
      <AppHeader
        variant="canvas"
        title="メッセージ"
        right={
          <HeaderPill
            type="button"
            onClick={() => setComposeOpen(true)}
          >
            <span>+ 新規トーク</span>
          </HeaderPill>
        }
      />

      <div className="px-4 pt-1.5 space-y-3">
      {/* Island 1: Notes Tray — Borderless White Section Card */}
      <div className="kn-section-card relative overflow-hidden">
        <div
          {...notesDrag.handlers}
          className="pl-4 pr-7 pt-3.5 pb-3.5 flex items-start gap-2.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none"
        >
          <button
            type="button"
            data-tutorial-target="tutorial-my-note"
            onClick={() => {
              setNoteDraft(hasActiveMyNote ? props.myNote : '');
              setEditingNote(true);
            }}
            className="w-[64px] shrink-0 flex flex-col items-center text-center smooth-tap"
          >
            <div className="relative flex items-center justify-center">
              <AvatarWithCountdownRing
                remaining={hasActiveMyNote ? myNoteDetails.remainingMin : 0}
                remainingMs={hasActiveMyNote && myNoteDetails.hasDeadline ? myNoteDetails.remainingMs : undefined}
                unread={false}
              >
                <div className="relative w-full h-full">
                  <UserAvatar doodleIdx={props.myDoodleIdx} customPhotoUrl={props.myCustomPhotoUrl} sizeClass="w-full h-full" />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] text-[12px] font-bold flex items-center justify-center border border-[var(--kn-border-strong)] shadow-[var(--kn-shadow-xs)]">
                    +
                  </span>
                </div>
              </AvatarWithCountdownRing>
              <span
                className={`absolute -top-2 -right-2 z-30 max-w-[62px] px-2 py-[2.5px] rounded-2xl rounded-bl-[4px] border text-[11px] leading-[1.2] truncate shadow-[var(--kn-shadow-xs)] ${
                  hasActiveMyNote
                    ? 'bg-[var(--kn-surface)] border-[var(--kn-border-strong)] font-semibold text-[var(--kn-text-primary)]'
                    : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] font-medium text-[var(--kn-text-secondary)]'
                }`}
              >
                {hasActiveMyNote ? props.myNote : '+ メモ'}
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[var(--kn-text-primary)] leading-tight mt-1.5 truncate w-full">
              自分のメモ
            </span>
            {hasActiveMyNote && (
              <span
                className={`font-num text-[11px] leading-none mt-0.5 ${
                  myNoteDetails.remainingMin <= 10
                    ? 'px-1.5 py-[2px] rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-semibold'
                    : 'text-[var(--kn-text-muted)] font-medium'
                }`}
              >
                {formatStatusNoteRemainingLabel(props.myNoteExpiresAt, props.myNoteRemaining, noteNowMs, { compactSoon: true })}
              </span>
            )}
          </button>

          {visibleFriendNotes.map((fn) => {
            const fnDetails = computeStatusNoteRemainingDetails(fn.expiresAt, fn.remaining, noteNowMs);
            const isSoon = fnDetails.remainingMin > 0 && fnDetails.remainingMin <= 10;
            return (
              <button
                type="button"
                key={fn.id}
                aria-label={`${fn.name}のメモを見る`}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const originX = rect.left + rect.width / 2;
                  const originY = rect.top + rect.height / 2;
                  const vw = typeof window !== 'undefined' ? window.innerWidth : 360;
                  const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
                  setNotePopOrigin({
                    dx: Math.round(originX - vw / 2),
                    dy: Math.round(originY - vh / 2),
                  });
                  if (fn.unread) props.onMarkNoteRead(fn.id);
                  setViewingNote({ ...fn, remaining: fnDetails.remainingMin, unread: false });
                  setNoteReply('');
                }}
                className="w-[64px] shrink-0 flex flex-col items-center text-center smooth-tap"
              >
                <div className="relative flex items-center justify-center">
                  <AvatarWithCountdownRing
                    remaining={fnDetails.remainingMin}
                    remainingMs={fnDetails.hasDeadline ? fnDetails.remainingMs : undefined}
                    unread={fn.unread}
                  >
                    <UserAvatar doodleIdx={fn.doodleIdx} sizeClass="w-full h-full" />
                  </AvatarWithCountdownRing>
                  <span
                    className={`absolute -top-2 -right-2 z-30 max-w-[62px] px-2 py-[2.5px] rounded-2xl rounded-bl-[4px] border text-[11px] leading-[1.2] truncate shadow-[var(--kn-shadow-xs)] ${
                      fn.unread && !isSoon
                        ? 'bg-[var(--kn-surface)] border-[var(--kn-border-strong)] font-semibold text-[var(--kn-text-primary)]'
                        : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] font-medium text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    {fn.text}
                  </span>
                </div>
                <span className={`text-[11px] leading-tight mt-1.5 truncate w-full ${fn.unread && !isSoon ? 'font-bold text-[var(--kn-text-primary)]' : 'font-medium text-[var(--kn-text-secondary)]'}`}>
                  {fn.name}
                </span>
                <span
                  className={`font-num text-[11px] leading-none mt-0.5 ${
                    isSoon
                      ? 'px-1.5 py-[2px] rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-semibold'
                      : 'text-[var(--kn-text-muted)]'
                  }`}
                >
                  {formatStatusNoteRemainingLabel(fn.expiresAt, fn.remaining, noteNowMs, { compactSoon: true })}
                </span>
              </button>
            );
          })}
        </div>
        {/* Subtle right-edge fade so overflowing items trail off cleanly at 360px */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-0 top-0 bottom-0 w-7 bg-gradient-to-l from-[var(--kn-surface)] to-transparent z-10"
        />
      </div>

      {/* Island 2: DM Thread List — Borderless White Section Card */}
      <div className="kn-section-card overflow-hidden">
        {filtered.length === 0 ? (
          props.isLoadingThreads || msgPull.refreshing ? (
            showThreadsSkeleton ? <SkeletonLoader variant="messagesRows" /> : null
          ) : (
            <div className="px-4 py-6">
              <EmptyStateCard
                borderless
                icon="message"
                title="メッセージはありません"
              />
            </div>
          )
        ) : (
        <div
          ref={threadsWrapperRef}
          className="divide-y divide-[var(--kn-border-subtle)]"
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
          const verified = isThreadVerified(th);
          const displayName = isUniOfficial ? `${props.uni} 学事お知らせ` : th.name;
          const isPinned = threadPrefs.pinned.includes(th.id);
          const isMuted = threadPrefs.muted.includes(th.id);
          const showUnreadDot = hasReadableUnread(th);
          return (
            <div
              key={th.id}
              ref={measureThreadRowRef(absIdx)}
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
                props.onOpenThread(th.id);
              }}
              className={`px-4 py-3.5 cursor-pointer transition-colors select-none kn-press active:bg-[var(--kn-surface-subtle)] [@media(hover:hover)and(pointer:fine)]:hover:bg-[var(--kn-surface-subtle)] ${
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
                      <span className="text-[12.5px] font-semibold text-[var(--kn-text-primary)] truncate">
                        {displayName}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--kn-bg)] text-[var(--kn-text-secondary)] shrink-0">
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
                    {showUnreadDot && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" aria-label="未読" />}
                  </div>
                </>
              ) : (
                <>
              <UserAvatar doodleIdx={th.doodleIdx} customPhotoUrl={th.avatarUrl} sizeClass="w-12 h-12 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    {isPinned && (
                      <span className="text-[var(--kn-text-primary)] shrink-0 inline-flex" title="固定表示中">
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 17v5" />
                          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                        </svg>
                      </span>
                    )}
                    <span className={`text-[15px] leading-[1.35] truncate text-[var(--kn-text-primary)] ${showUnreadDot ? 'font-bold' : 'font-semibold'}`}>
                      {displayName}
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
                    {th.circleBadge?.label ? (
                      <span
                        className={`${getCircleBadgeClass(th.circleBadge.tone)} px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 max-w-[45%] truncate`}
                      >
                        {th.circleBadge.label}
                      </span>
                    ) : (
                      th.category !== '友だち' && (
                        <span className="crayon-neutral-badge px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0">
                          {th.category}
                        </span>
                      )
                    )}
                  </div>
                  <span className={`font-num text-[11px] shrink-0 ${showUnreadDot ? 'text-[var(--kn-brand)] font-semibold' : 'text-[var(--kn-text-muted)]'}`}>
                    {formatNoticeRelativeDate(
                      lastMsg?.createdAtIso ?? th.lastMessageAt ?? lastMsg?.time ?? th.time,
                      { now: chatNowMs }
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2.5 min-w-0">
                  {(() => {
                    const mediaBadge = getChatListMediaPreview(lastMsg);
                    if (mediaBadge) {
                      return (
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                              showUnreadDot
                                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                            }`}
                          >
                            <AppIcon name={mediaBadge.icon} className="w-3 h-3" />
                            <span>{mediaBadge.label}</span>
                          </span>
                          <span
                            className={`text-[12.5px] leading-[1.45] truncate min-w-0 ${
                              showUnreadDot
                                ? 'font-semibold text-[var(--kn-text-primary)]'
                                : 'text-[var(--kn-text-secondary)]'
                            }`}
                          >
                            {mediaBadge.text}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <p
                        className={`text-[13px] leading-[1.45] truncate min-w-0 flex-1 ${
                          showUnreadDot
                            ? 'font-medium text-[var(--kn-text-primary)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {lastMsg ? formatMeetupPreview(lastMsg.text) : ''}
                      </p>
                    );
                  })()}
                  {showUnreadDot && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" aria-label="未読" />}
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
      </div>
      </div>
      </div>

      {/* My 60m Note Editor Modal */}
      {editingNote && (
        <ModalPortal>
          <div ref={editNoteSheet.overlayRef} className={getExpandableSheetOverlayClass(editNoteSheet.isFullscreen, 'z-40')}>
            <div onClick={() => setEditingNote(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={editNoteSheet.sheetRef}
              {...editNoteSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(editNoteSheet.isFullscreen, editNoteSheet.hasSheetInteracted, 'max-h-[75dvh]')}
            >
              <div
                ref={editNoteSheet.headerDragZoneRef}
                {...editNoteSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={editNoteSheet.grabberProps} isFullscreen={editNoteSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">自分のメモ</h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">12時間で自動非表示</p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setEditingNote(false)}
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={editNoteSheet.scrollRef}
                className={`flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  editNoteSheet.isFullscreen ? 'pb-5' : 'safe-sheet-pb'
                }`}
              >
                <div className={editNoteSheet.isFullscreen ? 'space-y-4 pt-2' : 'space-y-3'}>
                  <input
                    type="text"
                    maxLength={20}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="今の気分や居場所をひとこと · 20文字以内"
                    className={`w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-2xl px-4 font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors ${
                      editNoteSheet.isFullscreen ? 'py-4 text-[16px]' : 'py-3 text-[13.5px]'
                    }`}
                  />
                  <div className="flex flex-wrap gap-2">
                    {UNIVERSAL_STATUS_NOTE_PRESETS.map((pr) => (
                      <button
                        key={pr}
                        type="button"
                        onClick={() => setNoteDraft(pr)}
                        className={`rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] font-medium hover:bg-[var(--kn-surface-hover)] smooth-tap ${
                          editNoteSheet.isFullscreen ? 'px-3.5 py-2 text-[13px]' : 'px-3 py-1.5 text-[11.5px]'
                        }`}
                      >
                        {pr}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-auto pt-2 flex items-center gap-2 shrink-0">
                  {hasActiveMyNote && (
                    <button
                      onClick={() => {
                        props.onUpdateMyNote('');
                        setEditingNote(false);
                      }}
                      className="px-4 h-[48px] rounded-2xl bg-[var(--kn-surface-subtle)] text-[13px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
                    >
                      削除
                    </button>
                  )}
                  <button
                    onClick={() => {
                      props.onUpdateMyNote(noteDraft.trim());
                      setEditingNote(false);
                    }}
                    className="flex-1 h-[48px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold smooth-tap"
                  >
                    メモをシェアする
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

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
              officialVerified: isThreadVerified(activeThread),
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
              officialVerified: false,
              members: draftThread!.members,
              managerNames: draftThread!.category === 'サークル' ? [myNick] : undefined,
              messages: [] as ChatMessage[],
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
          const baseList: DmThreadMember[] = rawNames.map((nm, idx) => ({
            id: `mem_${idx}_${nm}`,
            name: nm,
            sub: mgrSet.has(nm) ? 'マネージャー' : 'メンバー',
            doodleIdx: (nm.length * 5 + idx) % 35,
            role: mgrSet.has(nm) ? 'manager' : 'member',
          }));
          if (!baseList.some((m) => m.name === myNick)) {
            baseList.unshift({
              id: 'self',
              name: myNick,
              sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生',
              doodleIdx: props.myDoodleIdx,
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
                data-chat-drawer={currentView.category === '公式・通知' ? undefined : isGroupRoom ? 'group' : 'dm'}
                className="kn-thread-drawer relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide"
              >
                <RichChatThreadView
                  key={currentView.id}
                  threadId={currentView.id}
                  userId={props.userId}
                  mapCenter={props.mapCenter}
                  partnerName={
                    currentView.category === '公式・通知'
                      ? `${props.uni} 教務・学事通知`
                      : currentView.name
                  }
                  partnerSub={
                    currentView.category === '公式・通知'
                      ? currentView.officialVerified
                        ? '公式認証アカウント · 大学教務課直接連携'
                        : '参考要約'
                      : currentView.sub
                  }
                  partnerAvatar={
                    currentView.category === '公式・通知' ? null : (
                      <UserAvatar doodleIdx={currentView.doodleIdx} customPhotoUrl={currentView.avatarUrl} sizeClass="w-8 h-8" />
                    )
                  }
                  onBack={() => {
                    if (activeThread) {
                      props.onMarkThreadRead?.(activeThread.id);
                    }
                    setDraftThread(null);
                    setPartnerProfileOpen(false);
                    props.onOpenThread(null);
                  }}
                  onMarkThreadRead={isDraft ? undefined : props.onMarkThreadRead}
                  onOpenPartnerProfile={
                    !isDraft && currentView.category !== '公式・通知'
                      ? () => setPartnerProfileOpen(true)
                      : undefined
                  }
                  isGroupRoom={isGroupRoom}
                  isRoomManager={isGroupRoom && isRoomManager}
                  isReadOnlyChannel={currentView.category === '公式・通知'}
                  readOnlyNoticeText="このチャンネルは配信専用です（ユーザーからのメッセージ送信はできません）"
                  myMemberName={myNick}
                  myDoodleIdx={props.myDoodleIdx}
                  myAvatarUrl={props.myCustomPhotoUrl}
                  members={resolvedMembers}
                  isOfficialNoticeChannel={currentView.category === '公式・通知'}
                  canRename={currentView.category !== '公式・通知' && (!isGroupRoom || isRoomManager)}
                  onRenameThread={(nextName) => {
                    if (isDraft && draftThread) {
                      setDraftThread({ ...draftThread, category: 'サークル', name: nextName });
                      props.onToast?.(`グループ名を「${nextName}」に設定しました`);
                    } else if (activeThread) {
                      props.onRenameThread?.(activeThread.id, nextName);
                    }
                  }}
                  isMuted={activeThread ? threadPrefs.muted.includes(activeThread.id) : false}
                  onToggleMute={activeThread ? () => toggleMuteThread(activeThread.id) : undefined}
                  isPinned={activeThread ? threadPrefs.pinned.includes(activeThread.id) : false}
                  onTogglePin={activeThread ? () => togglePinThread(activeThread.id) : undefined}
                  inviteCandidates={
                    currentView.category !== '公式・通知'
                      ? allInviteCandidates.filter(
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
                      props.onToast?.(`${friends.length}名をトークに追加しました`);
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
                          props.onToast?.('トークから退出しました');
                        }
                      : activeThread && activeThread.category !== '公式・通知'
                        ? () => {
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
                      ? () => props.onDeleteThread?.(activeThread.id)
                      : undefined
                  }
                  subBanner={
                    currentView.category === '公式・通知' ? (
                      <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
                        <span className="text-[10.5px] text-[var(--kn-text-secondary)] truncate">
                          {currentView.officialVerified
                            ? `✓ ${props.uni} 公式組織として認証・直接運用中`
                            : '自動要約'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOfficialPortalOpen(true)}
                          className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[var(--kn-border-subtle)] text-[10px] font-bold text-[#111111] hover:border-[#111111] shrink-0 smooth-tap"
                        >
                          {currentView.officialVerified ? '公式管理' : '大学公式認証 ›'}
                        </button>
                      </div>
                    ) : isDraft ? (
                      <div className="px-4 py-1.5 bg-[#FAFAFA] border-b border-[var(--kn-border-subtle)] text-[10.5px] text-[var(--kn-text-secondary)] text-center shrink-0">
                        最初のメッセージを送信するとトークルームが作成されます
                      </div>
                    ) : undefined
                  }
                  messages={(currentView.category === '公式・通知'
                    ? normalizeOfficialNoticeMessages(currentView.messages)
                    : currentView.messages).map((m, idx): UnifiedChatMessage => ({
                    id: m.id ?? `${currentView.id}_${idx}`,
                    from: m.from,
                    text: m.text,
                    time: m.time,
                    createdAtIso: m.createdAtIso,
                    deliveryStatus: m.deliveryStatus,
                    sysKind: m.sysKind,
                    actorName: m.actorName,
                    mediaType: m.mediaType,
                    mediaUrl: m.mediaUrl,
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
                  onSendMessage={(msg) => {
                    if (currentView.category === '公式・通知') return;
                    const cleanText = (msg.text || '').trim();
                    const hasAttachment = Boolean(msg.mediaUrl || msg.fileName);
                    const sendText = cleanText || (hasAttachment ? 'メディアを送信しました' : '');
                    if (!sendText) return;
                    const extraPayload: Partial<ChatMessage> = {
                      mediaType: msg.mediaType,
                      mediaUrl: msg.mediaUrl,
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
                      props.onCreateThread?.({
                        category: draftThread.category,
                        name: draftThread.name,
                        sub: draftThread.sub,
                        doodleIdx: draftThread.doodleIdx,
                        members: draftThread.members,
                        initialMessage: sendText,
                        initialExtra: extraPayload,
                      });
                      setDraftThread(null);
                      return;
                    }
                    if (activeThread) {
                      props.onSendDm(activeThread.id, sendText, extraPayload);
                    }
                  }}
                  onApplyNoticeToTimetable={
                    currentView.category === '公式・通知' ? props.onApplyCancelNoticeToTimetable : undefined
                  }
                  externalPartnerTyping={Boolean(props.typingThreadIds?.[currentView.id])}
                  lastOutgoingRead={!props.unreadPendingThreadIds?.[currentView.id]}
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
            <div onClick={() => setPartnerProfileOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div
              ref={partnerProfileSheet.sheetRef}
              {...partnerProfileSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(partnerProfileSheet.isFullscreen, partnerProfileSheet.hasSheetInteracted, 'max-h-[82dvh]')}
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
                      <h3 className="text-[15.5px] font-bold text-[#111111] truncate">{activeThread.name}</h3>
                      <p className="text-[11px] text-[var(--kn-text-secondary)] truncate">{activeThread.sub}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPartnerProfileOpen(false)}
                    className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={partnerProfileSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 space-y-3.5">
              {(() => {
                const matchedProf = (props.komaProfiles ?? []).find(
                  (p) => p.name === activeThread.name || p.doodleIdx === activeThread.doodleIdx
                );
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
                            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[var(--kn-border-subtle)] space-y-1.5">
                              <div className="text-[10.5px] font-bold text-[var(--kn-text-secondary)]">共通の履修授業</div>
                              <div className="flex flex-wrap gap-1">
                                {displayClasses.map((cls) => (
                                  <span key={cls} className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-semibold">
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
                                <span key={slot} className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)]">
                                  {slot}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-secondary)]">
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
            <div onClick={() => setOfficialPortalOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div
              ref={portalSheet.sheetRef}
              {...portalSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(portalSheet.isFullscreen, portalSheet.hasSheetInteracted, 'max-h-[82dvh]')}
            >
              <div
                ref={portalSheet.headerDragZoneRef}
                {...portalSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={portalSheet.grabberProps} isFullscreen={portalSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="min-w-0">
                    <h3 className="text-[14.5px] font-bold text-[#111111]">大学公式アカウント連携申請</h3>
                    <p className="text-[10.5px] text-[var(--kn-text-secondary)]">{props.uni} 教務・学生支援・広報室向け</p>
                  </div>
                  <button
                    onClick={() => setOfficialPortalOpen(false)}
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
                  placeholder="組織名 例: 〇〇大学 教務課"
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
                    <option value="公認学生団体・自治会">公認学生団体</option>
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

      {/* Friend Note Centered Pop-From-Origin Modal */}
      {activeViewingNote && !activeViewingNoteExpired && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
            <div
              onClick={() => setViewingNote(null)}
              className="absolute inset-0 bg-black/35 anim-fade"
            />
            <div
              key={activeViewingNote.id}
              role="dialog"
              aria-modal="true"
              aria-label={`${activeViewingNote.name}のメモ`}
              style={
                {
                  '--note-pop-dx': `${notePopOrigin.dx}px`,
                  '--note-pop-dy': `${notePopOrigin.dy}px`,
                } as React.CSSProperties
              }
              className="relative z-10 w-full max-w-[328px] rounded-[28px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sheet)] overflow-hidden anim-note-pop"
            >
              <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2.5 border-b border-[var(--kn-border-subtle)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar doodleIdx={activeViewingNote.doodleIdx} sizeClass="w-9 h-9 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-bold text-[var(--kn-text-primary)] truncate">
                      {activeViewingNote.name}のメモ
                    </div>
                    <div className="font-num text-[11px] text-[var(--kn-text-muted)] mt-0.5">
                      {formatStatusNoteRemainingLabel(activeViewingNote.expiresAt, activeViewingNote.remaining, noteNowMs, { unitStyle: 'ja' })} · 既読
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => setViewingNote(null)}
                  className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 flex flex-col gap-3.5">
                <div className="rounded-2xl bg-[var(--kn-surface-subtle)] px-4 py-6 text-[16px] font-bold text-[var(--kn-text-primary)] text-center leading-relaxed break-words">
                  “{activeViewingNote.text}”
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={noteReply}
                    onChange={(e) => setNoteReply(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && noteReply.trim()) {
                        props.onSendDm(activeViewingNote.threadId, `メモ「${activeViewingNote.text}」へ返信: ${noteReply.trim()}`);
                        const tid = activeViewingNote.threadId;
                        setNoteReply('');
                        setViewingNote(null);
                        props.onOpenThread(tid);
                      }
                    }}
                    placeholder={`${activeViewingNote.name}に返信...`}
                    className="flex-1 min-w-0 h-10 bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-full px-3.5 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const tid = activeViewingNote.threadId;
                      if (noteReply.trim()) {
                        props.onSendDm(tid, `メモ「${activeViewingNote.text}」へ返信: ${noteReply.trim()}`);
                        setNoteReply('');
                      }
                      setViewingNote(null);
                      props.onOpenThread(tid);
                    }}
                    className="h-10 px-4 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 smooth-tap"
                  >
                    {noteReply.trim() ? '返信' : 'DM開く'}
                  </button>
                </div>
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
        return (
          <ModalPortal>
            <div className="absolute inset-0 z-50 flex items-end justify-center p-0">
              <div onClick={() => setThreadMenuId(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
              <div
                ref={threadMenuSwipe.sheetRef}
                {...threadMenuSwipe.sheetHandlers}
                className="relative w-full max-w-full bg-[#FFFFFF] rounded-t-3xl border border-b-0 border-[var(--kn-border-subtle)] p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-2 anim-up"
              >
                <div {...threadMenuSwipe.handleHandlers} className="w-9 h-1 bg-[var(--kn-border-subtle)] rounded-full mx-auto mb-1 cursor-grab" />
                <div className="px-1 pb-1 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[#111111] truncate">{menuTitle}</span>
                  <button
                    type="button"
                    onClick={() => setThreadMenuId(null)}
                    className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    togglePinThread(menuThread.id);
                    setThreadMenuId(null);
                  }}
                  className="w-full px-3.5 py-3 rounded-2xl bg-[#FAFAFA] border border-[var(--kn-border-subtle)] hover:border-[#111111] flex items-center justify-between text-[12.5px] font-bold text-[#111111] smooth-tap"
                >
                  <span>{menuPinned ? '上部固定を解除する' : 'トークを上部に固定する'}</span>
                  <span className="text-[11px] text-[var(--kn-text-secondary)]">{menuPinned ? '解除' : '固定'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleMuteThread(menuThread.id);
                    setThreadMenuId(null);
                  }}
                  className="w-full px-3.5 py-3 rounded-2xl bg-[#FAFAFA] border border-[var(--kn-border-subtle)] hover:border-[#111111] flex items-center justify-between text-[12.5px] font-bold text-[#111111] smooth-tap"
                >
                  <span>{menuMuted ? '通知をオンにする' : '通知をオフにする'}</span>
                  <span className="text-[11px] text-[var(--kn-text-secondary)]">{menuMuted ? 'ON' : 'OFF'}</span>
                </button>
                {menuThread.category === '公式・通知' ? (
                  <div className="w-full px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[var(--kn-border-subtle)] text-[11px] text-[var(--kn-text-secondary)] leading-snug">
                    大学の教務・学事通知アカウントは全学生に自動配信されるため削除できません（上の「通知をオフにする」でミュートできます）。
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const tid = menuThread.id;
                      const nextDeleted = threadPrefs.deleted.includes(tid)
                        ? threadPrefs.deleted
                        : [...threadPrefs.deleted, tid];
                      persistPrefs({ ...threadPrefs, deleted: nextDeleted });
                      props.onMarkThreadRead?.(tid);
                      props.onDeleteThread?.(tid);
                      setThreadMenuId(null);
                    }}
                    className="w-full px-3.5 py-3 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between text-[12.5px] font-bold text-[#DC2626] smooth-tap"
                  >
                    <span>このトークを削除する</span>
                    <span className="text-[11px]">削除</span>
                  </button>
                )}
              </div>
            </div>
          </ModalPortal>
        );
      })()}

      {/* KakaoTalk-style Clean New Chat Modal (Search + Friend List, Responsive to Fullscreen) */}
      {composeOpen && (() => {
        const allCandidates = allInviteCandidates;
        const q = inviteSearchQuery.trim().toLowerCase();
        const filteredCandidates = q
          ? allCandidates.filter(
              (c) => c.name.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q)
            )
          : allCandidates;
        const selectedCandidates = allCandidates.filter((c) => selectedInviteIds.includes(c.id));
        const toggleInviteId = (id: string) => {
          setSelectedInviteIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
          );
        };

        const handleStartChat = () => {
          if (selectedCandidates.length === 0) return;
          if (selectedCandidates.length === 1) {
            const target = selectedCandidates[0];
            const existing = props.dmThreads.find(
              (t) => t.name === target.name && t.category === '友だち'
            );
            setComposeOpen(false);
            setSelectedInviteIds([]);
            setInviteSearchQuery('');
            if (existing) {
              props.onOpenThread(existing.id);
              return;
            }
            setDraftThread({
              category: '友だち',
              name: target.name,
              sub: target.sub || '友だち',
              doodleIdx: target.doodleIdx,
            });
            return;
          }

          const cleanTitle =
            circleTitle.trim() ||
            `${selectedCandidates.slice(0, 3).map((s) => s.name).join('・')} (${selectedCandidates.length + 1}名)`;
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
          setCircleTitle('');
          setSelectedInviteIds([]);
          setInviteSearchQuery('');
          setDraftThread({
            category: 'サークル',
            name: cleanTitle,
            sub: invitedSub,
            doodleIdx: (cleanTitle.length * 5) % 35,
            members: groupMembers,
          });
        };

        return (
          <ModalPortal>
            <div ref={composeSheet.overlayRef} className={getExpandableSheetOverlayClass(composeSheet.isFullscreen, 'z-50')}>
              <div onClick={() => setComposeOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
              <div
                ref={composeSheet.sheetRef}
                {...composeSheet.bodyHandlers}
                className={getExpandableSheetFrameClass(
                  composeSheet.isFullscreen,
                  composeSheet.hasSheetInteracted,
                  'h-[84%] max-h-[92%]'
                )}
              >
                <div
                  ref={composeSheet.headerDragZoneRef}
                  {...composeSheet.headerHandlers}
                  className="px-5 pt-2.5 pb-3 shrink-0 cursor-grab active:cursor-grabbing select-none"
                >
                  <SheetGrabberBar grabberProps={composeSheet.grabberProps} isFullscreen={composeSheet.isFullscreen} />
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[17px] font-bold text-[#111111] tracking-tight truncate">新しいトーク</h3>
                    <button
                      type="button"
                      onClick={() => setComposeOpen(false)}
                      className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[#52525B] text-[13px] shrink-0 flex items-center justify-center"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Apple x IG Search Input */}
                  <div className="mt-3 relative flex items-center">
                    <AppIcon name="search" className="w-4 h-4 text-[#8E8E93] absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={inviteSearchQuery}
                      onChange={(e) => setInviteSearchQuery(e.target.value)}
                      placeholder="名前 · 学部で検索"
                      className="w-full rounded-[14px] bg-[var(--kn-surface-subtle)] focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#111111] pl-10 pr-8 py-2.5 text-[13px] text-[#111111] placeholder:text-[#8E8E93] outline-none transition"
                    />
                    {inviteSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setInviteSearchQuery('')}
                        className="absolute right-3 text-[12px] font-bold text-[#8E8E93]"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Selected Chips */}
                  {selectedCandidates.length > 0 && (
                    <div
                      {...inviteChipsDrag.handlers}
                      className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing pb-0.5"
                    >
                      {selectedCandidates.map((sel) => (
                        <button
                          key={sel.id}
                          type="button"
                          onClick={() => toggleInviteId(sel.id)}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[12px] font-semibold shrink-0 smooth-tap"
                        >
                          <UserAvatar doodleIdx={sel.doodleIdx} sizeClass="w-5 h-5" />
                          <span className="max-w-[84px] truncate">{sel.name}</span>
                          <span className="text-[#A1A1AA] text-[10px]">✕</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Optional Group Name when 2+ members selected */}
                  {selectedCandidates.length >= 2 && (
                    <input
                      type="text"
                      maxLength={48}
                      value={circleTitle}
                      onChange={(e) => setCircleTitle(e.target.value)}
                      placeholder={`グループ名（任意 · 例: ${selectedCandidates.slice(0, 2).map((s) => s.name).join('・')}）`}
                      className="mt-2.5 w-full rounded-[14px] bg-[var(--kn-surface-subtle)] focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#111111] px-3.5 py-2.5 text-[13px] text-[#111111] placeholder:text-[#8E8E93] outline-none transition"
                    />
                  )}
                </div>

                <div className="flex-1 min-h-0 flex flex-col px-5 pb-3 gap-2 overflow-hidden">
                  <div className="flex items-center justify-between shrink-0">
                    <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                      {q ? `検索結果 (${filteredCandidates.length})` : `友だち・キャンパスメンバー (${filteredCandidates.length})`}
                    </span>
                    {selectedCandidates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedInviteIds([])}
                        className="text-[12px] font-semibold text-[#111111] underline"
                      >
                        選択解除 ({selectedCandidates.length})
                      </button>
                    )}
                  </div>

                  {filteredCandidates.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-[13px] text-[var(--kn-text-secondary)] bg-[var(--kn-surface-subtle)] rounded-2xl">
                      一致する友だちが見つかりません
                    </div>
                  ) : (
                    <div
                      ref={composeSheet.scrollRef}
                      className="flex-1 min-h-0 divide-y divide-[var(--kn-border-subtle)] bg-[var(--kn-surface)] overflow-y-auto no-scrollbar"
                    >
                      {filteredCandidates.slice(0, 60).map((prof) => {
                        const checked = selectedInviteIds.includes(prof.id);
                        return (
                          <button
                            key={prof.id}
                            type="button"
                            onClick={() => toggleInviteId(prof.id)}
                            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-[var(--kn-surface-subtle)] text-left transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <UserAvatar doodleIdx={prof.doodleIdx} customPhotoUrl={prof.avatarUrl} sizeClass="w-10 h-10" />
                              <div className="min-w-0">
                                <div className="text-[14px] font-bold text-[#111111] truncate">{prof.name}</div>
                                <div className="text-[11.5px] text-[var(--kn-text-secondary)] truncate">{prof.sub}</div>
                              </div>
                            </div>
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#111111] text-[#FFFFFF]'
                                  : 'bg-[var(--kn-surface-subtle)] text-transparent'
                              }`}
                            >
                              ✓
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="px-5 py-3 bg-[#FFFFFF] shrink-0">
                  <button
                    type="button"
                    disabled={selectedCandidates.length === 0}
                    onClick={handleStartChat}
                    className="w-full h-[50px] rounded-[16px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:bg-[var(--kn-surface-subtle)] disabled:text-[#A1A1AA] smooth-tap"
                  >
                    {selectedCandidates.length === 0
                      ? 'トーク相手を選択してください'
                      : selectedCandidates.length === 1
                        ? `${selectedCandidates[0].name}さんとトーク`
                        : `${selectedCandidates.length}名でグループトーク`}
                  </button>
                </div>
              </div>
            </div>
          </ModalPortal>
        );
      })()}
    </div>
  );
}

export const MessagesChapter = memoWithStableCallbacks(MessagesChapterInner);
