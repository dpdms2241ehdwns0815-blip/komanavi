'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { UNIVERSAL_STATUS_NOTE_PRESETS } from '@/data/constants';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';

const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);
import { UniversityLogo } from '@/components/UniversityLogo';
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import { loadDmThreadPrefs, saveDmThreadPrefs, type DmThreadPrefs } from '@/lib/unreadState';
import { getThreadLastMessageTimestamp, sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { useProgressiveList } from '@/hooks/useProgressiveList';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import type {
  ChatMessage,
  CircleBadgeConfig,
  DmThread,
  DmThreadMember,
  FriendNote,
  KomaProfile,
  MsgFilter,
  UniversityName,
} from '@/types/komanavi';

export const getDmThreadLastMessageTimestamp = getThreadLastMessageTimestamp;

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
  friendNotes: FriendNote[];
  dmThreads: DmThread[];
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
  onToggleThreadMemberManager?: (id: string, memberId: string) => void;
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
  onApplyOfficialAccount?: (payload: {
    organizationName: string;
    departmentRole: string;
    officialEmail: string;
  }) => void;
  onApplyCancelNoticeToTimetable?: (noticeText: string) => void;
  onJumpToMap: () => void;
  onRefresh?: () => Promise<void>;
  onToast?: (msg: string) => void;
}

/**
 * Monochrome Obsidian Black countdown gauge for <=10 minute expiring notes.
 * Sparkle white halo is turned off cleanly once <=10m so the black gauge stands out crisply.
 */
function getExpiringGaugeStroke(remaining: number): string {
  if (remaining <= 3) return '#111111';
  if (remaining <= 6) return '#27272A';
  return '#3F3F46';
}

function AvatarWithCountdownRing({
  remaining,
  unread,
  children,
}: {
  remaining: number;
  unread: boolean;
  children: React.ReactNode;
}) {
  const isExpiringSoon = remaining > 0 && remaining <= 10;
  // Disable sparkle ring once remaining <= 10m; show refined Obsidian Black countdown ring instead
  const showSparkle = unread && !isExpiringSoon;
  const radius = 29;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.max(0.06, Math.min(1, remaining / 10));
  const strokeOffset = circumference * (1 - ratio);
  const strokeColor = getExpiringGaugeStroke(remaining);

  return (
    <div className="relative w-[62px] h-[62px] flex items-center justify-center">
      {isExpiringSoon && (
        <svg
          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-10"
          viewBox="0 0 64 64"
          aria-label={`残り${remaining}分で消滅`}
        >
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="#E4E4E7"
            strokeWidth="2.4"
          />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="3.1"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeOffset}
            style={{ transition: 'stroke-dashoffset 0.75s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.35s ease' }}
          />
        </svg>
      )}

      <div
        className={`relative w-14 h-14 rounded-full p-[3.5px] transition-colors ${
          showSparkle ? 'note-ring-sparkle' : isExpiringSoon ? 'bg-[#FFFFFF]' : 'border border-[#E4E4E7] bg-[#FFFFFF]'
        }`}
      >
        {children}
      </div>

      {showSparkle && (
        <>
          <svg
            className="note-twinkle-1 absolute -top-0.5 right-0 w-4 h-4 text-[#111111] pointer-events-none z-20"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
          </svg>
          <svg
            className="note-twinkle-white-1 absolute top-[11px] -right-[2px] w-[11px] h-[11px] pointer-events-none z-20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
              fill="#FFFFFF"
              stroke="#111111"
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
          </svg>
          <svg
            className="note-twinkle-2 absolute bottom-0 left-0 w-3 h-3 text-[#111111] pointer-events-none z-20"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
          </svg>
          <svg
            className="note-twinkle-white-2 absolute bottom-[10.5px] -left-[2px] w-[9.5px] h-[9.5px] pointer-events-none z-20"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
              fill="#FFFFFF"
              stroke="#111111"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        </>
      )}
    </div>
  );
}

function MessagesChapterInner(props: MessagesChapterProps) {
  const [filter, setFilter] = useState<MsgFilter>('すべて');
  const [unreadOnly, setUnreadOnly] = useState(false);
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
  const [noteReply, setNoteReply] = useState('');
  const [chatInput, setChatInput] = useState('');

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
  const viewNoteSheet = useExpandableSheet({ onClose: () => setViewingNote(null) });
  const partnerProfileSheet = useExpandableSheet({ onClose: () => setPartnerProfileOpen(false) });
  const composeSheet = useExpandableSheet({ onClose: () => setComposeOpen(false) });
  const notesDrag = useHorizontalDragScroll();
  const filterDrag = useHorizontalDragScroll();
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

  const filters: MsgFilter[] = ['すべて', '友だち', 'サークル', '公式・通知'];
  const filtered = sortThreadsPinnedFirstNewest(
    props.dmThreads.filter(
      (t) =>
        (t.category === '公式・通知' || !locallyDeletedIds.includes(t.id)) &&
        (filter === 'すべて' || t.category === filter) &&
        (!unreadOnly || (t.unread && !threadPrefs.muted.includes(t.id)))
    ),
    threadPrefs.pinned
  );
  const {
    visibleItems: renderedThreads,
    hasMore: hasMoreThreads,
    sentinelRef: threadsSentinelRef,
  } = useProgressiveList(filtered, {
    initialCount: 30,
    step: 25,
    direction: 'forward',
    resetKey: `${filter}::${unreadOnly ? '1' : '0'}`,
  });
  const unreadCount = props.dmThreads.filter(
    (t) => t.unread && !threadPrefs.muted.includes(t.id) && (t.category === '公式・通知' || !locallyDeletedIds.includes(t.id))
  ).length;
  const activeThread = props.activeThreadId
    ? props.dmThreads.find((t) => t.id === props.activeThreadId) ?? null
    : null;

  // Scope: only mutual / DM friends' notes are displayed
  const visibleFriendNotes = props.friendNotes.filter((n) => n.friendsOnly !== false);

  const isThreadVerified = (th: DmThread) =>
    th.officialTier === 'official_verified' ||
    (th.category === '公式・通知' && Boolean(props.officialAccountVerified));

  const allInviteCandidates = React.useMemo(() => {
    const candidateMap = new Map<string, { id: string; name: string; sub: string; doodleIdx: number }>();
    for (const prof of props.komaProfiles ?? []) {
      candidateMap.set(prof.id, {
        id: prof.id,
        name: prof.name,
        sub: prof.sub || 'キャンパスメンバー',
        doodleIdx: prof.doodleIdx,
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

  return (
    <div
      ref={msgRootRef}
      {...msgPull.handlers}
      className="relative w-full max-w-full overflow-x-hidden pb-16 min-h-full"
    >
      <PullToRefreshIndicator pullPx={msgPull.pullPx} refreshing={msgPull.refreshing} armed={msgPull.armed} />
      <div style={msgPull.contentStyle} className={msgPull.contentClassName}>
      <AppHeader
        title="メッセージ"
        right={
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="px-3 py-1.5 rounded-full bg-brand text-white text-[11px] font-bold smooth-tap inline-flex items-center gap-1"
          >
            <span>+ 新規トーク</span>
          </button>
        }
      />

      {/* Notes Tray with Unread White Sparkle + <=10m Shrinking Countdown Gauge */}
      <div
        {...notesDrag.handlers}
        className="px-4 pt-3.5 pb-3 border-b border-line-subtle flex items-start gap-3 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none"
      >
        <button
          data-tutorial-target="tutorial-my-note"
          onClick={() => {
            setNoteDraft(props.myNote);
            setEditingNote(true);
          }}
          className="w-[74px] shrink-0 flex flex-col items-center text-center smooth-tap"
        >
          <div className="px-2 py-1 rounded-2xl bg-surface-card border border-line-subtle text-[11px] font-medium text-ink-primary truncate max-w-[74px] mb-1.5 shadow-sm">
            {props.myNote || '+ メモ'}
          </div>
          <AvatarWithCountdownRing remaining={props.myNote ? props.myNoteRemaining : 0} unread={false}>
            <div className="relative w-full h-full">
              <UserAvatar doodleIdx={props.myDoodleIdx} customPhotoUrl={props.myCustomPhotoUrl} sizeClass="w-full h-full" />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-brand text-white text-xs font-bold flex items-center justify-center border-2 border-surface-card">
                +
              </span>
            </div>
          </AvatarWithCountdownRing>
          <span className="text-[11px] font-bold text-ink-primary mt-1.5 truncate w-full">自分のメモ</span>
          <span
            className={`font-num text-[11px] font-medium ${
              props.myNote && props.myNoteRemaining <= 10 ? 'text-brand font-bold' : 'text-ink-secondary'
            }`}
          >
            {props.myNote ? `残り${props.myNoteRemaining}m` : '追加'}
          </span>
        </button>

        {visibleFriendNotes.map((fn) => {
          const isSoon = fn.remaining > 0 && fn.remaining <= 10;
          return (
            <button
              key={fn.id}
              onClick={() => {
                if (fn.unread) props.onMarkNoteRead(fn.id);
                setViewingNote({ ...fn, unread: false });
                setNoteReply('');
              }}
              className="w-[74px] shrink-0 flex flex-col items-center text-center smooth-tap"
            >
              <div
                className={`px-2 py-1 rounded-2xl border text-[11px] truncate max-w-[74px] mb-1.5 shadow-sm ${
                  fn.unread && !isSoon
                    ? 'bg-surface-card border-line-strong font-semibold text-ink-primary'
                    : 'bg-surface-subtle border-line-subtle font-medium text-ink-secondary'
                }`}
              >
                {fn.text}
              </div>
              <AvatarWithCountdownRing remaining={fn.remaining} unread={fn.unread}>
                <UserAvatar doodleIdx={fn.doodleIdx} sizeClass="w-full h-full" />
              </AvatarWithCountdownRing>
              <span className={`text-[11px] mt-1.5 truncate w-full ${fn.unread && !isSoon ? 'font-bold text-ink-primary' : 'font-medium text-ink-secondary'}`}>
                {fn.name}
              </span>
              <span
                className={`font-num text-[11px] ${
                  isSoon ? 'px-1.5 rounded-full bg-brand-soft text-brand-ink font-bold mt-0.5' : 'text-ink-secondary'
                }`}
              >
                {isSoon ? `残${fn.remaining}m` : `残り${fn.remaining}m`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Category Filters */}
      <div {...filterDrag.handlers} className="px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
        {filters.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors smooth-tap ${
              filter === f
                ? 'bg-brand text-white'
                : 'bg-surface-subtle border border-line-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            {f}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setUnreadOnly((v) => !v)}
          className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border smooth-tap inline-flex items-center gap-1 ${
            unreadOnly
              ? 'bg-brand border-brand text-white'
              : 'bg-surface-card border-line-subtle text-ink-secondary'
          }`}
        >
          <span>未読</span>
          {unreadCount > 0 && (
            <span className="font-num text-[11px] font-bold text-current">
              ({unreadCount})
            </span>
          )}
        </button>
      </div>

      {/* DM Thread List */}
      <div className="divide-y divide-line-subtle">
        {filtered.length === 0 ? (
          <div className="px-4 py-6">
            <EmptyStateCard
              icon="message"
              title={unreadOnly ? '未読メッセージはありません' : 'メッセージはありません'}
            />
          </div>
        ) : (
        <>
        {renderedThreads.map((th, idx) => {
          const lastMsg = th.messages[th.messages.length - 1];
          const isUniOfficial = th.category === '公式・通知';
          const verified = isThreadVerified(th);
          const displayName = isUniOfficial ? `${props.uni} 学事お知らせ` : th.name;
          const isPinned = threadPrefs.pinned.includes(th.id);
          const isMuted = threadPrefs.muted.includes(th.id);
          return (
            <div
              key={th.id}
              data-tutorial-target={idx === 0 ? 'tutorial-dm-first-thread' : undefined}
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
              className={`px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-[#FAFAFA] transition select-none ${
                isPinned ? 'bg-[#FAFAFA]/70' : ''
              }`}
            >
              {isUniOfficial ? (
                <UniversityLogo uni={props.uni} sizeClass="w-12 h-12 rounded-full" />
              ) : (
                <UserAvatar doodleIdx={th.doodleIdx} sizeClass="w-12 h-12" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isPinned && (
                      <span className="text-[#111111] shrink-0 inline-flex" title="固定表示中">
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 17v5" />
                          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                        </svg>
                      </span>
                    )}
                    <span className={`text-[13.5px] truncate ${th.unread ? 'font-bold text-[#111111]' : 'font-semibold text-[#111111]'}`}>
                      {displayName}
                    </span>
                    {isMuted && (
                      <span className="text-[#71717A] shrink-0 inline-flex" title="通知オフ">
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                          <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                          <path d="m2 2 20 20" />
                        </svg>
                      </span>
                    )}
                    {isUniOfficial ? (
                      <span
                        className={`text-[9.5px] shrink-0 ${
                          verified
                            ? 'font-bold text-[#111111]'
                            : 'font-medium text-[#71717A]'
                        }`}
                      >
                        {verified ? '公式認証 ✓' : '非公式・参考要約'}
                      </span>
                    ) : th.circleBadge?.label ? (
                      <span
                        className={`${getCircleBadgeClass(th.circleBadge.tone)} px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0`}
                      >
                        {th.circleBadge.label}
                      </span>
                    ) : (
                      th.category !== '友だち' && (
                        <span className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[9.5px] font-semibold shrink-0">
                          {th.category}
                        </span>
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-num text-[10px] text-[#71717A]">{th.time}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <p className={`text-[12px] truncate ${th.unread && !isMuted ? 'font-semibold text-[#111111]' : 'text-[#71717A]'}`}>
                    {lastMsg ? formatMeetupPreview(lastMsg.text) : ''}
                  </p>
                  {th.unread && !isMuted && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" aria-label="未読" />}
                </div>
              </div>
            </div>
          );
        })}
        {hasMoreThreads && <div ref={threadsSentinelRef} className="h-6" aria-hidden="true" />}
        </>
        )}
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
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={editNoteSheet.grabberProps} isFullscreen={editNoteSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-bold text-[#111111]">自分のメモ</h3>
                  <button onClick={() => setEditingNote(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                    ✕
                  </button>
                </div>
              </div>
              <div
                ref={editNoteSheet.scrollRef}
                className={`flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  editNoteSheet.isFullscreen ? 'pb-[max(1.25rem,env(safe-area-inset-bottom))]' : ''
                }`}
              >
                <div className={editNoteSheet.isFullscreen ? 'space-y-4 pt-2' : 'space-y-3'}>
                  <input
                    type="text"
                    maxLength={20}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="今の気分や居場所をひとこと · 20文字以内"
                    className={`w-full bg-[#FAF9F6] rounded-[18px] px-4 font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] transition ${
                      editNoteSheet.isFullscreen ? 'py-4 text-[16px]' : 'py-3 text-[13.5px]'
                    }`}
                  />
                  <div className="flex flex-wrap gap-2">
                    {UNIVERSAL_STATUS_NOTE_PRESETS.map((pr) => (
                      <button
                        key={pr}
                        type="button"
                        onClick={() => setNoteDraft(pr)}
                        className={`rounded-full bg-[#FAF9F6] text-[#111111] font-medium hover:bg-[#F4F4F5] smooth-tap ${
                          editNoteSheet.isFullscreen ? 'px-3.5 py-2 text-[13px]' : 'px-3 py-1.5 text-[11.5px]'
                        }`}
                      >
                        {pr}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-auto pt-2 flex items-center gap-2 shrink-0">
                  {props.myNote && (
                    <button
                      onClick={() => {
                        props.onUpdateMyNote('');
                        setEditingNote(false);
                      }}
                      className="px-4 h-[50px] rounded-[16px] bg-[#F4F4F5] text-[13px] font-semibold text-[#71717A] smooth-tap"
                    >
                      削除
                    </button>
                  )}
                  <button
                    onClick={() => {
                      props.onUpdateMyNote(noteDraft.trim());
                      setEditingNote(false);
                    }}
                    className="flex-1 h-[50px] rounded-[16px] bg-[#111111] text-[#FFFFFF] text-[14px] font-bold shadow-[0_6px_18px_rgba(17,17,17,0.12)] smooth-tap"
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
              sub: activeThread.sub,
              doodleIdx: activeThread.doodleIdx,
              officialVerified: isThreadVerified(activeThread),
              members: activeThread.members,
              managerNames: activeThread.managerNames,
              messages: activeThread.messages,
            }
          : {
              id: 'draft_pending',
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
          if (currentView.members && currentView.members.length > 0) return currentView.members;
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
              <div className="relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide">
                <RichChatThreadView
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
                    currentView.category === '公式・通知' ? (
                      <UniversityLogo uni={props.uni} sizeClass="w-8 h-8 rounded-full" />
                    ) : (
                      <UserAvatar doodleIdx={currentView.doodleIdx} sizeClass="w-8 h-8" />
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
                  isRoomManager={isRoomManager}
                  myMemberName={myNick}
                  members={resolvedMembers}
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
                    currentView.category !== '公式・通知' && (!isGroupRoom || isRoomManager)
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
                  onToggleMemberManager={(memberId) => {
                    if (isDraft && draftThread?.members) {
                      const nextMembers: DmThreadMember[] = draftThread.members.map((m) =>
                        m.id === memberId
                          ? { ...m, role: m.role === 'manager' ? 'member' : 'manager' }
                          : m
                      );
                      setDraftThread({ ...draftThread, members: nextMembers });
                    } else if (activeThread) {
                      props.onToggleThreadMemberManager?.(activeThread.id, memberId);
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
                      <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
                        <span className="text-[10.5px] text-[#71717A] truncate">
                          {currentView.officialVerified
                            ? `✓ ${props.uni} 公式組織として認証・直接運用中`
                            : '自動要約'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOfficialPortalOpen(true)}
                          className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] shrink-0 smooth-tap"
                        >
                          {currentView.officialVerified ? '公式管理' : '大学公式認証 ›'}
                        </button>
                      </div>
                    ) : isDraft ? (
                      <div className="px-4 py-1.5 bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10.5px] text-[#71717A] text-center shrink-0">
                        最初のメッセージを送信するとトークルームが作成されます
                      </div>
                    ) : undefined
                  }
                  messages={currentView.messages.map((m, idx): UnifiedChatMessage => ({
                    id: m.id ?? `${currentView.id}_${idx}`,
                    from: m.from,
                    text: m.text,
                    time: m.time,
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
                  onSendMessage={(msg) => {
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
                className="px-5 pt-2.5 pb-2.5 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={partnerProfileSheet.grabberProps} isFullscreen={partnerProfileSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar doodleIdx={activeThread.doodleIdx} sizeClass="w-11 h-11" />
                    <div className="min-w-0">
                      <h3 className="text-[15.5px] font-bold text-[#111111] truncate">{activeThread.name}</h3>
                      <p className="text-[11px] text-[#71717A] truncate">{activeThread.sub}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPartnerProfileOpen(false)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0"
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
                        <p className="text-[11px] font-semibold text-[#71717A]">
                          {`${matchedProf.faculty ?? '学部'} · ${matchedProf.ageOrYear}`}
                        </p>
                        <p className="text-[12.5px] text-[#111111] leading-relaxed">{matchedProf.specs.bio}</p>
                        {(() => {
                          const partnerCourses = matchedProf.commonCourses ?? [];
                          const sharedClasses = (props.myCourseNames ?? []).filter((c) =>
                            partnerCourses.some((pc) => c.includes(pc) || pc.includes(c))
                          );
                          const displayClasses = sharedClasses.length > 0 ? sharedClasses : partnerCourses;
                          if (displayClasses.length === 0) return null;
                          return (
                            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                              <div className="text-[10.5px] font-bold text-[#71717A]">共通の履修授業</div>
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
                          <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                            <div className="text-[10.5px] font-bold text-[#71717A]">共通の空きコマ</div>
                            <div className="flex flex-wrap gap-1">
                              {matchedProf.freeMatch.map((slot) => (
                                <span key={slot} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-semibold">
                                  {slot}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {matchedProf.konomiCards.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[10.5px] font-bold text-[#71717A]">興味・趣味タグ</div>
                            <div className="flex flex-wrap gap-1.5">
                              {matchedProf.konomiCards.map((card) => (
                                <span key={card} className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]">
                                  {card}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] text-[#71717A]">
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
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={portalSheet.grabberProps} isFullscreen={portalSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UniversityLogo uni={props.uni} sizeClass="w-8 h-8" />
                    <div>
                      <h3 className="text-[14.5px] font-bold text-[#111111]">大学公式アカウント連携申請</h3>
                      <p className="text-[10.5px] text-[#71717A]">{props.uni} 教務・学生支援・広報室向け</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setOfficialPortalOpen(false)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={portalSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-3">
                <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                  大学法人が直接参加・認証されると、「公式認証 ✓」バッジへ切り替わり、ロゴ管理や休講・履修通知の一斉配信がご利用いただけます。
                </p>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="組織名 例: 〇〇大学 教務課"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12px] font-semibold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={deptRole}
                    onChange={(e) => setDeptRole(e.target.value)}
                    className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[11.5px] font-semibold"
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
                    className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[11.5px] font-num"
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
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  公式アカウント認証を申請
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Friend Note Viewer Modal */}
      {viewingNote && (
        <ModalPortal>
          <div ref={viewNoteSheet.overlayRef} className={getExpandableSheetOverlayClass(viewNoteSheet.isFullscreen, 'z-40')}>
            <div onClick={() => setViewingNote(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={viewNoteSheet.sheetRef}
              {...viewNoteSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(viewNoteSheet.isFullscreen, viewNoteSheet.hasSheetInteracted, 'max-h-[75dvh]')}
            >
              <div
                ref={viewNoteSheet.headerDragZoneRef}
                {...viewNoteSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={viewNoteSheet.grabberProps} isFullscreen={viewNoteSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar doodleIdx={viewingNote.doodleIdx} sizeClass="w-10 h-10" />
                    <div>
                      <div className="text-[14px] font-bold text-[#111111]">{viewingNote.name}のメモ</div>
                      <div className="font-num text-[10px] text-[#71717A]">
                        残り {viewingNote.remaining}分 · 既読
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => setViewingNote(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div
                ref={viewNoteSheet.scrollRef}
                className={`flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  viewNoteSheet.isFullscreen ? 'pb-[max(1.25rem,env(safe-area-inset-bottom))]' : ''
                }`}
              >
                <div
                  className={`rounded-2xl bg-[#FAF9F6] font-semibold text-[#111111] text-center flex items-center justify-center ${
                    viewNoteSheet.isFullscreen ? 'flex-1 p-6 text-[18px] leading-relaxed' : 'p-4 text-[13.5px]'
                  }`}
                >
                  “{viewingNote.text}”
                </div>
                <div className="mt-auto flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={noteReply}
                    onChange={(e) => setNoteReply(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && noteReply.trim()) {
                        props.onSendDm(viewingNote.threadId, `メモ「${viewingNote.text}」へ返信: ${noteReply.trim()}`);
                        const tid = viewingNote.threadId;
                        setViewingNote(null);
                        props.onOpenThread(tid);
                      }
                    }}
                    placeholder={`${viewingNote.name}にメモへ返信...`}
                    className={`flex-1 bg-[#F4F4F5] rounded-full px-4 focus:outline-none focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] ${
                      viewNoteSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[12.5px]'
                    }`}
                  />
                  <button
                    onClick={() => {
                      const tid = viewingNote.threadId;
                      if (noteReply.trim()) {
                        props.onSendDm(tid, `メモ「${viewingNote.text}」へ返信: ${noteReply.trim()}`);
                      }
                      setViewingNote(null);
                      props.onOpenThread(tid);
                    }}
                    className={`px-4 rounded-full bg-[#111111] text-[#FFFFFF] font-bold shrink-0 smooth-tap ${
                      viewNoteSheet.isFullscreen ? 'py-3 text-[13px]' : 'py-2.5 text-[11.5px]'
                    }`}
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
            <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
              <div onClick={() => setThreadMenuId(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
              <div
                ref={threadMenuSwipe.sheetRef}
                {...threadMenuSwipe.sheetHandlers}
                className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-4 pb-6 space-y-2 anim-up"
              >
                <div {...threadMenuSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-1 cursor-grab" />
                <div className="px-1 pb-1 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[#111111] truncate">{menuTitle}</span>
                  <button
                    type="button"
                    onClick={() => setThreadMenuId(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#71717A] text-[12px] shrink-0"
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
                  className="w-full px-3.5 py-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between text-[12.5px] font-bold text-[#111111] smooth-tap"
                >
                  <span>{menuPinned ? '上部固定を解除する' : 'トークを上部に固定する'}</span>
                  <span className="text-[11px] text-[#71717A]">{menuPinned ? '解除' : '固定'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleMuteThread(menuThread.id);
                    setThreadMenuId(null);
                  }}
                  className="w-full px-3.5 py-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between text-[12.5px] font-bold text-[#111111] smooth-tap"
                >
                  <span>{menuMuted ? '通知をオンにする' : '通知をオフにする'}</span>
                  <span className="text-[11px] text-[#71717A]">{menuMuted ? 'ON' : 'OFF'}</span>
                </button>
                {menuThread.category === '公式・通知' ? (
                  <div className="w-full px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] text-[#71717A] leading-snug">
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
                  'h-[82dvh] max-h-[90dvh] sm:h-[740px]'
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
                      className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#52525B] text-[13px] shrink-0 flex items-center justify-center"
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
                      className="w-full rounded-[14px] bg-[#F4F4F5] focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#111111] pl-10 pr-8 py-2.5 text-[13px] text-[#111111] placeholder:text-[#8E8E93] outline-none transition"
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
                    <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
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
                      className="mt-2.5 w-full rounded-[14px] bg-[#F4F4F5] focus:bg-[#FFFFFF] focus:ring-1.5 focus:ring-[#111111] px-3.5 py-2.5 text-[13px] text-[#111111] placeholder:text-[#8E8E93] outline-none transition"
                    />
                  )}
                </div>

                <div className="flex-1 min-h-0 flex flex-col px-5 pb-3 gap-2 overflow-hidden">
                  <div className="flex items-center justify-between shrink-0">
                    <span className="text-[12px] font-semibold text-[#71717A]">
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
                    <div className="flex-1 flex items-center justify-center text-[13px] text-[#71717A] bg-[#FAF9F6] rounded-[20px]">
                      一致する友だちが見つかりません
                    </div>
                  ) : (
                    <div
                      ref={composeSheet.scrollRef}
                      className="flex-1 min-h-0 divide-y divide-[#F1F1F3] bg-[#FFFFFF] overflow-y-auto no-scrollbar"
                    >
                      {filteredCandidates.slice(0, 60).map((prof) => {
                        const checked = selectedInviteIds.includes(prof.id);
                        return (
                          <button
                            key={prof.id}
                            type="button"
                            onClick={() => toggleInviteId(prof.id)}
                            className="w-full py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] text-left transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <UserAvatar doodleIdx={prof.doodleIdx} sizeClass="w-10 h-10" />
                              <div className="min-w-0">
                                <div className="text-[14px] font-bold text-[#111111] truncate">{prof.name}</div>
                                <div className="text-[11.5px] text-[#71717A] truncate">{prof.sub}</div>
                              </div>
                            </div>
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#111111] text-[#FFFFFF]'
                                  : 'bg-[#F4F4F5] text-transparent'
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
                    className="w-full h-[50px] rounded-[16px] bg-[#111111] text-[#FFFFFF] text-[14px] font-bold disabled:bg-[#F4F4F5] disabled:text-[#A1A1AA] smooth-tap"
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
