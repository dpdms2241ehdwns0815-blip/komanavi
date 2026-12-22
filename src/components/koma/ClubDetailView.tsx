'use client';

import { isGroupAutoArchived } from '@/lib/campusGroups';
import { meetupDate } from '@/lib/meetupDate';
import React, { useRef, useState } from 'react';
import { getCircleBadgeClass, type CampusGroupRoom, type ClubMeetupSchedule } from '@/lib/campusGroups';
import { AppIcon } from '@/components/AppIcon';
import { CachedNextImage } from '@/components/CachedImage';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { ScheduleFormFields } from '@/components/koma/ScheduleFormFields';
import { resolveKomaMemberAvatar, type GroupMemberProfileHint } from '@/components/koma/komaShared';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';

type GroupRowIconKind = 'time' | 'place' | 'mode' | 'target' | 'count' | 'intro' | 'calendar' | 'notice';

function CuteGroupRowIcon({ kind }: { kind: GroupRowIconKind }) {
  const cls = 'w-[20px] h-[20px] shrink-0';
  switch (kind) {
    case 'time':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="9.2" fill="#E8F3FF" />
          <circle cx="12" cy="12" r="7" fill="#4B9BFF" />
          <circle cx="12" cy="12" r="5" fill="#FFFFFF" />
          <path d="M12 8.6v3.5l2.4 1.6" stroke="#3182F6" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <circle cx="12" cy="12" r="1.1" fill="#FBBF24" />
        </svg>
      );
    case 'place':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <ellipse cx="12" cy="20.4" rx="4.4" ry="1.6" fill="#DBEAFE" />
          <path
            d="M12 2.8c-4.1 0-7.3 3.1-7.3 7.1 0 4.8 5.2 9.4 6.7 10.6a1 1 0 0 0 1.2 0c1.5-1.2 6.7-5.8 6.7-10.6 0-4-3.2-7.1-7.3-7.1z"
            fill="#FF7E8B"
          />
          <circle cx="12" cy="9.9" r="3.1" fill="#FFFFFF" />
          <path d="M7.8 7.1a4.8 4.8 0 0 1 2.2-1.8" stroke="#FFD6DC" strokeWidth="1.4" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'mode':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="#34D399" />
          <circle cx="12" cy="12" r="6.4" fill="#6EE7B7" />
          <path d="M8.5 12.2l2.5 2.5 4.8-5.1" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );
    case 'target':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <circle cx="16.2" cy="8.8" r="3.2" fill="#93C5FD" />
          <path d="M12.4 18.8c0-2.6 1.7-4.5 3.9-4.5s3.9 1.9 3.9 4.5a1 1 0 0 1-1 1h-5.8a1 1 0 0 1-1-1z" fill="#60A5FA" />
          <circle cx="9.2" cy="8.2" r="3.8" fill="#4B9BFF" />
          <path d="M3.6 18.9c0-3.1 2.4-5.4 5.6-5.4s5.6 2.3 5.6 5.4a1.1 1.1 0 0 1-1.1 1.1H4.7a1.1 1.1 0 0 1-1.1-1.1z" fill="#3182F6" />
        </svg>
      );
    case 'count':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="14" rx="4" fill="#E8F3FF" />
          <rect x="6" y="10.5" width="12" height="3.4" rx="1.7" fill="#FFFFFF" />
          <rect x="6" y="10.5" width="8" height="3.4" rx="1.7" fill="#3182F6" />
          <circle cx="14.2" cy="12.2" r="1.1" fill="#FFF7D6" />
        </svg>
      );
    case 'intro':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <rect x="4" y="3.5" width="16" height="17" rx="3.5" fill="#E8F3FF" />
          <path d="M8 9h8M8 12.8h6.2M8 16.4h4.4" stroke="#4B9BFF" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="17.2" cy="16.4" r="1.5" fill="#FBBF24" />
        </svg>
      );
    case 'calendar':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <rect x="3.5" y="5.5" width="17" height="15" rx="3.5" fill="#E8F3FF" />
          <path d="M3.5 9a3.5 3.5 0 0 1 3.5-3.5h10a3.5 3.5 0 0 1 3.5 3.5v1.6h-17V9z" fill="#4B9BFF" />
          <rect x="7.5" y="3.4" width="2.4" height="4.2" rx="1.2" fill="#3182F6" />
          <rect x="14.1" y="3.4" width="2.4" height="4.2" rx="1.2" fill="#3182F6" />
          <circle cx="8.6" cy="14.2" r="1.3" fill="#60A5FA" />
          <circle cx="12" cy="14.2" r="1.3" fill="#FF8A94" />
          <circle cx="15.4" cy="14.2" r="1.3" fill="#60A5FA" />
          <circle cx="8.6" cy="17.4" r="1.2" fill="#93C5FD" />
          <circle cx="12" cy="17.4" r="1.2" fill="#93C5FD" />
        </svg>
      );
    case 'notice':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path
            d="M12 3.2a6 6 0 0 0-6 6v3.7l-1.5 2.4a1.2 1.2 0 0 0 1 1.8h13a1.2 1.2 0 0 0 1-1.8L18 12.9V9.2a6 6 0 0 0-6-6z"
            fill="#FBBF24"
          />
          <path d="M9.6 17.8a2.4 2.4 0 0 0 4.8 0H9.6z" fill="#F59E0B" />
          <circle cx="17.6" cy="5.8" r="2.1" fill="#FF7E8B" />
        </svg>
      );
  }
}

interface ClubDetailViewProps {
  room: CampusGroupRoom;
  isExiting?: boolean;
  inline?: boolean;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  isManager: boolean;
  hasPendingRequest?: boolean;
  canShare?: boolean;
  onBack: () => void;
  onOpenChat: () => void;
  onRequestJoin: () => void;
  onLeaveClub: () => void;
  onOpenManager: () => void;
  onToggleInterest: () => void;
  onShareClub?: () => void;
  onReportClub?: () => void;
  onRefresh?: () => Promise<void>;
  onOpenMemberProfile?: (memberId: string, memberName: string, hint?: GroupMemberProfileHint) => void;
  onCreateSchedule: (input: {
    title: string;
    dateMonth: string;
    dateDay: string;
    dateWeekday: string;
    timeLabel: string;
    location: string;
    maxParticipants: number;
    kind: 'schedule' | 'lightning';
  }) => void;
  onToggleJoinSchedule: (scheduleId: string) => void;
  onToggleEndSchedule: (scheduleId: string) => void;
}

export function ClubDetailView({
  room,
  isExiting = false,
  inline = false,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  isManager,
  hasPendingRequest = false,
  canShare = false,
  onBack,
  onOpenChat,
  onRequestJoin,
  onLeaveClub,
  onOpenManager,
  onToggleInterest,
  onShareClub,
  onReportClub,
  onRefresh,
  onOpenMemberProfile,
  onCreateSchedule,
  onToggleJoinSchedule,
  onToggleEndSchedule,
}: ClubDetailViewProps) {
  const [allMembersOpen, setAllMembersOpen] = useState(false);
  const [confirmJoinOpen, setConfirmJoinOpen] = useState(false);
  const [confirmReportOpen, setConfirmReportOpen] = useState(false);
  const [createScheduleOpen, setCreateScheduleOpen] = useState(false);
  const membersSheet = useExpandableSheet({ onClose: () => setAllMembersOpen(false) });
  const scheduleSheet = useExpandableSheet({ onClose: () => setCreateScheduleOpen(false) });
  useOverlayLock(allMembersOpen, () => setAllMembersOpen(false));
  useOverlayLock(createScheduleOpen, () => setCreateScheduleOpen(false));
  const [schTitle, setSchTitle] = useState('');
  const [schMonth, setSchMonth] = useState(() => meetupDate().month);
  const [schDay, setSchDay] = useState(() => meetupDate().day);
  const [schWeekday, setSchWeekday] = useState(() => meetupDate().weekday);
  const [schTime, setSchTime] = useState('時間相談');
  const [schLoc, setSchLoc] = useState('');
  const [schMax, setSchMax] = useState(6);
  const [schKind, setSchKind] = useState<'schedule' | 'lightning'>('schedule');
  const [headerCompact, setHeaderCompact] = useState(false);

  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const edgeSwipeRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTs: number;
    lockedHorizontal: boolean;
  } | null>(null);
  const [edgeDragX, setEdgeDragX] = useState(0);
  const [edgeDragging, setEdgeDragging] = useState(false);

  const handleEdgePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isExiting || allMembersOpen || createScheduleOpen || confirmJoinOpen || confirmReportOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.clientX > 28) return;
    edgeSwipeRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTs: e.timeStamp,
      lockedHorizontal: false,
    };
  };

  const handleEdgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = edgeSwipeRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.lockedHorizontal) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        edgeSwipeRef.current = null;
        return;
      }
      if (dx > 8 && dx > Math.abs(dy) * 1.2) {
        st.lockedHorizontal = true;
        setEdgeDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failure on older WebViews
        }
      } else {
        return;
      }
    }
    st.lastX = e.clientX;
    st.lastTs = e.timeStamp;
    setEdgeDragX(Math.max(0, dx));
  };

  const handleEdgePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = edgeSwipeRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    edgeSwipeRef.current = null;
    if (!st.lockedHorizontal) return;
    const dx = Math.max(0, e.clientX - st.startX);
    const dt = Math.max(16, e.timeStamp - st.lastTs);
    const vx = (e.clientX - st.lastX) / dt;
    setEdgeDragging(false);
    if (dx > 92 || vx > 0.55) {
      setEdgeDragX(0);
      onBack();
    } else {
      setEdgeDragX(0);
    }
  };
  const detailPull = usePullToRefresh({
    getScrollTop: () => detailScrollRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      await onRefresh?.();
    },
  });

  const members = room.members ?? [];
  const memberCount = Math.max(room.memberNames.length, members.length);
  const limited = !room.isUnlimited && room.maxMembers > 0;
  const remaining = limited ? Math.max(0, room.maxMembers - memberCount) : null;
  const capacityRatio = limited ? Math.min(1, Math.max(0.06, memberCount / Math.max(1, room.maxMembers))) : 0;
  const closed = room.recruitmentClosed || isGroupAutoArchived(room);
  const status = closed ? '募集終了' : remaining === 0 ? '満員' : remaining === null ? '募集中' : 'あと' + remaining + '名';
  const isAlmostFull = !closed && remaining !== null && remaining > 0 && remaining <= 2;
  const time = room.scheduleLabel?.trim() || '時間未定';
  const place = room.campusSpot?.trim() || '場所未定';
  const schedules = room.schedules ?? [];
  const interestCount = room.interestCount ?? 0;
  const peerHints = [
    ...(room.hostUserId || room.hostAvatarUrl || typeof room.hostDoodleIdx === 'number'
      ? [{
          id: room.hostUserId,
          name: room.hostName,
          doodleIdx: room.hostDoodleIdx,
          avatarUrl: room.hostAvatarUrl,
        }]
      : []),
    ...members.map((m) => ({
      id: m.id,
      name: m.name,
      doodleIdx: m.doodleIdx,
      avatarUrl: m.avatarUrl,
    })),
  ];
  const hostAv = resolveKomaMemberAvatar(
    room.hostName,
    myName,
    myDoodleIdx,
    myAvatarUrl,
    peerHints,
    { id: room.hostUserId, doodleIdx: room.hostDoodleIdx, avatarUrl: room.hostAvatarUrl }
  );
  const myCleanName = (myName || room.myClubProfile?.nickname || 'あなた').trim();

  const submitSchedule = () => {
    if (!schTitle.trim()) return;
    onCreateSchedule({
      title: schTitle.trim(),
      dateMonth: schMonth,
      dateDay: schDay,
      dateWeekday: schWeekday,
      timeLabel: schTime.trim() || '時間相談',
      location: schLoc.trim() || room.campusSpot || 'キャンパス内',
      maxParticipants: Math.max(3, schMax),
      kind: schKind,
    });
    setSchTitle('');
    setCreateScheduleOpen(false);
  };

  const scrimOpacity = edgeDragging ? Math.max(0, 1 - edgeDragX / 360) : undefined;
  return (
    <div
      className={
        inline
          ? 'relative w-full h-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]'
          : 'fixed inset-0 lg:left-[82px] xl:left-[238px] z-50 overflow-hidden pointer-events-auto lg:flex lg:items-center lg:justify-center lg:p-5 lg:pt-[calc(var(--sat)+20px)]'
      }
    >
      {!inline && (
        <div
          aria-hidden="true"
          onClick={onBack}
          className={`absolute inset-0 bg-black/20 lg:bg-[#FFFFFF] pointer-events-none lg:pointer-events-auto ${
            edgeDragging ? '' : isExiting ? 'kn-detail-scrim-out' : 'kn-detail-scrim-in'
          }`}
          style={scrimOpacity !== undefined ? { opacity: scrimOpacity } : undefined}
        />
      )}
      <div
        onPointerDown={inline ? undefined : handleEdgePointerDown}
        onPointerMove={inline ? undefined : handleEdgePointerMove}
        onPointerUp={inline ? undefined : handleEdgePointerEnd}
        onPointerCancel={inline ? undefined : handleEdgePointerEnd}
        style={
          !inline && (edgeDragging || edgeDragX > 0)
            ? {
                transform: `translate3d(${edgeDragX}px, 0, 0)`,
                transition: edgeDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
        className={
          inline
            ? 'relative w-full h-full min-h-0 max-w-full overflow-x-hidden bg-[var(--kn-bg)] flex flex-col'
            : `absolute inset-0 lg:relative lg:inset-auto w-full max-w-full lg:w-[min(920px,calc(100%-40px))] lg:h-[min(90dvh,880px)] lg:rounded-[26px] lg:border lg:border-[#E8ECF2] overflow-hidden bg-[var(--kn-bg)] flex flex-col shadow-[-8px_0_24px_rgba(25,31,40,0.12)] lg:shadow-[0_20px_56px_rgba(25,31,40,0.14)] ${
                edgeDragging || edgeDragX > 0
                  ? ''
                  : isExiting
                    ? 'kn-detail-pop-out pointer-events-none'
                    : 'kn-detail-push-in lg:animate-none'
              }`
        }
      >
      <div
        ref={detailPull.containerRef}
        {...detailPull.handlers}
        className="relative flex-1 min-h-0 flex flex-col overflow-hidden"
      >
        <PullToRefreshIndicator
          indicatorRef={detailPull.indicatorRef}
          pullPx={detailPull.pullPx}
          refreshing={detailPull.refreshing}
          armed={detailPull.armed}
          safeTop
        />
        <div
          ref={detailPull.contentRef}
          style={detailPull.contentStyle}
          className={`relative z-10 flex-1 min-h-0 flex flex-col ${detailPull.contentClassName}`}
        >
      {/* Clean Native Canvas Header */}
      <header className="px-3 pt-[max(0.6rem,var(--sat))] pb-2 bg-[var(--kn-bg)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="一覧へ戻る"
            className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface)] shrink-0 transition-colors kn-press smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-[19px] h-[19px]" />
          </button>
          <span className="text-[16px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] truncate min-w-0">
            {headerCompact ? room.title : '募集詳細'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pr-1">
          {canShare && onShareClub && (
            <button
              type="button"
              onClick={onShareClub}
              aria-label="グループを共有"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface)] shrink-0 transition-colors kn-press smooth-tap"
            >
              <AppIcon name="share" className="w-[18px] h-[18px]" />
            </button>
          )}
          {isManager && (
            <button
              type="button"
              onClick={onOpenManager}
              className="relative h-8 px-3.5 rounded-full bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[12px] font-bold whitespace-nowrap shrink-0 kn-press smooth-tap"
            >
              <span>管理</span>
              {(room.pendingRequests?.length ?? 0) > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--kn-status-danger)] ring-2 ring-[var(--kn-bg)]" />
              )}
            </button>
          )}
          {!isManager && onReportClub && (
            <button
              type="button"
              onClick={() => setConfirmReportOpen(true)}
              aria-label="募集を通報"
              className="h-8 px-2.5 rounded-full text-[12.5px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)] hover:bg-[var(--kn-surface)] whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap"
            >
              通報
            </button>
          )}
          {room.joined && !isManager && (
            <button
              type="button"
              onClick={onLeaveClub}
              className="h-8 px-3 rounded-full bg-[var(--kn-surface)] text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap"
            >
              退出
            </button>
          )}
        </div>
      </header>

      {/* Main Scrollable List Body (Pure White Cards on Soft #F2F4F6 Canvas) */}
      <div
        ref={detailScrollRef}
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 56;
          setHeaderCompact((prev) => (prev === next ? prev : next));
        }}
        className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar px-4 pt-1.5 pb-28 space-y-3.5"
      >
        {/* 1. Compact Group Summary Card */}
        <section className="rounded-[24px] bg-[var(--kn-surface)] shadow-[0_2px_14px_-4px_rgba(25,31,40,0.06)] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3.5">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2.5 py-[3px] rounded-full bg-[var(--kn-badge-blue-bg)] text-[11px] font-bold tracking-[-0.01em] text-[var(--kn-badge-blue-ink)] [overflow-wrap:anywhere]">
                  {room.category}
                </span>
                {room.circleBadge?.label && (
                  <span className={`${getCircleBadgeClass(room.circleBadge.tone)} max-w-full px-2.5 py-[3px] rounded-full text-[11px] font-bold tracking-[-0.01em] [overflow-wrap:anywhere]`}>
                    {room.circleBadge.label}
                  </span>
                )}
                <span
                  className={`px-2.5 py-[3px] rounded-full text-[11px] font-bold font-num tabular-nums ${
                    closed || remaining === 0
                      ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                      : isAlmostFull
                        ? 'bg-[var(--kn-badge-amber-bg)] text-[var(--kn-badge-amber-ink)]'
                        : room.joined
                          ? 'bg-[var(--kn-badge-green-bg)] text-[var(--kn-badge-green-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                  }`}
                >
                  {room.joined && !closed ? '参加中' : status}
                </span>
              </div>

              <h1 className="kn-readable text-[21.5px] font-extrabold leading-[1.3] tracking-[-0.025em] text-[var(--kn-text-primary)] [overflow-wrap:anywhere]">
                {room.title}
              </h1>

              <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--kn-text-secondary)] min-w-0">
                <button
                  type="button"
                  disabled={!onOpenMemberProfile || !room.hostUserId}
                  onClick={() => {
                    const hostId = room.hostUserId || `group_host_${room.id}`;
                    onOpenMemberProfile?.(hostId, room.hostName, {
                      id: hostId,
                      name: room.hostName,
                      avatarUrl: hostAv.photoUrl ?? null,
                      doodleIdx: hostAv.doodleIdx,
                      campusMeta: [room.hostFaculty, room.hostYear].filter(Boolean).join(' · '),
                      role: 'manager',
                      isSelf: Boolean(room.isHost),
                      groupTitle: room.title,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 min-w-0 text-left enabled:hover:text-[var(--kn-text-primary)] kn-press"
                >
                  <UserAvatar doodleIdx={hostAv.doodleIdx} customPhotoUrl={hostAv.photoUrl} sizeClass="w-5 h-5 shrink-0 ring-1 ring-black/5 rounded-full" />
                  <span className="font-semibold text-[var(--kn-text-primary)] truncate">{room.hostName}</span>
                </button>
                <span aria-hidden="true" className="text-[var(--kn-text-muted)] shrink-0">·</span>
                <span className="truncate text-[var(--kn-text-muted)]">{room.universityName}</span>
              </div>
            </div>

            {room.coverImageUrl && (
              <div className="relative size-[64px] shrink-0 overflow-hidden rounded-[18px] bg-[var(--kn-surface-subtle)] shadow-[0_4px_14px_rgba(25,31,40,0.08)] ring-1 ring-inset ring-black/5">
                <CachedNextImage
                  src={room.coverImageUrl}
                  alt={room.title}
                  fill
                  sizes="64px"
                  className="object-cover"
                />
              </div>
            )}
          </div>

          {limited && (
            <div
              className={`px-4 py-3 rounded-[16px] space-y-2.5 ${
                closed || remaining === 0
                  ? 'bg-[var(--kn-surface-subtle)]'
                  : isAlmostFull
                    ? 'bg-[#FFF5F6] ring-1 ring-[#FFE1E5]'
                    : 'kn-toss-notice-card !rounded-[16px] ring-1 ring-[#E6F0FD]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="font-medium font-num tabular-nums text-[var(--kn-text-secondary)]">
                  参加中{' '}
                  <strong className="font-extrabold text-[var(--kn-text-primary)]">
                    {memberCount}
                  </strong>{' '}
                  / {room.maxMembers}名
                </span>
                <span
                  className={`font-bold font-num tabular-nums ${
                    closed || remaining === 0
                      ? 'text-[var(--kn-text-muted)]'
                      : isAlmostFull
                        ? 'text-[var(--kn-status-danger)]'
                        : 'text-[var(--kn-brand)]'
                  }`}
                >
                  {status}
                </span>
              </div>
              <div
                className={`w-full h-[6px] rounded-full overflow-hidden ${
                  closed || remaining === 0
                    ? 'bg-[var(--kn-surface-hover)]'
                    : isAlmostFull
                      ? 'bg-[#FFE4E7]'
                      : 'bg-[#E5EEFB]'
                }`}
              >
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    closed || remaining === 0
                      ? 'bg-[var(--kn-text-muted)]'
                      : isAlmostFull
                        ? 'bg-[var(--kn-status-danger)]'
                        : 'kn-toss-credit-bar-fill'
                  }`}
                  style={{ transform: `scaleX(${capacityRatio})` }}
                />
              </div>
            </div>
          )}
        </section>

        {/* 2. Cute Icon List Card: Recruitment Details */}
        <section className="rounded-[24px] bg-[var(--kn-surface)] shadow-[0_2px_14px_-4px_rgba(25,31,40,0.06)] overflow-hidden">
          <div className="px-5 pt-4 pb-1.5">
            <h2 className="text-[12.5px] font-bold text-[var(--kn-text-secondary)]">募集情報</h2>
          </div>
          <dl className="divide-y divide-[var(--kn-border-subtle)] text-[13.5px]">
            <div className="px-5 py-3.5 flex items-center justify-between gap-4">
              <dt className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--kn-text-secondary)] shrink-0">
                <CuteGroupRowIcon kind="time" />
                <span>活動時間</span>
              </dt>
              <dd className="font-semibold text-[var(--kn-text-primary)] text-right min-w-0 [overflow-wrap:anywhere]">{time}</dd>
            </div>
            <div className="px-5 py-3.5 flex items-center justify-between gap-4">
              <dt className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--kn-text-secondary)] shrink-0">
                <CuteGroupRowIcon kind="place" />
                <span>活動場所</span>
              </dt>
              <dd className="font-semibold text-[var(--kn-text-primary)] text-right min-w-0 [overflow-wrap:anywhere]">{place}</dd>
            </div>
            {!limited && (
              <div className="px-5 py-3.5 flex items-center justify-between gap-4">
                <dt className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--kn-text-secondary)] shrink-0">
                  <CuteGroupRowIcon kind="count" />
                  <span>現在の参加</span>
                </dt>
                <dd className="font-semibold font-num tabular-nums text-[var(--kn-text-primary)] text-right">
                  {memberCount}名 · 定員なし
                </dd>
              </div>
            )}
            <div className="px-5 py-3.5 flex items-center justify-between gap-4">
              <dt className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--kn-text-secondary)] shrink-0">
                <CuteGroupRowIcon kind="mode" />
                <span>参加方式</span>
              </dt>
              <dd className="font-semibold text-[var(--kn-text-primary)] text-right">
                {room.joinApprovalRequired ? '承認制' : '自由参加'}
              </dd>
            </div>
            <div className="px-5 py-3.5 flex items-center justify-between gap-4">
              <dt className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--kn-text-secondary)] shrink-0">
                <CuteGroupRowIcon kind="target" />
                <span>対象</span>
              </dt>
              <dd className="font-semibold text-[var(--kn-text-primary)] text-right min-w-0 [overflow-wrap:anywhere]">
                {room.targetConditionLabel || '全学部歓迎'}
              </dd>
            </div>
          </dl>
        </section>

        {/* 3. Description & Pinned Notice */}
        {(room.description?.trim() || room.pinnedAnnouncement) && (
          <section className="rounded-[24px] bg-[var(--kn-surface)] shadow-[0_2px_14px_-4px_rgba(25,31,40,0.06)] p-5 space-y-4">
            {room.description?.trim() && (
              <div className="space-y-2">
                <h2 className="inline-flex items-center gap-2 text-[12.5px] font-bold text-[var(--kn-text-secondary)]">
                  <CuteGroupRowIcon kind="intro" />
                  <span>グループ紹介</span>
                </h2>
                <p className="kn-readable text-[14.5px] leading-[1.72] whitespace-pre-line text-[var(--kn-text-primary)] [overflow-wrap:anywhere]">
                  {room.description}
                </p>
              </div>
            )}

            {room.pinnedAnnouncement && (
              <div className={`${room.description?.trim() ? 'pt-3.5 border-t border-[var(--kn-border-subtle)]' : ''} space-y-1.5`}>
                <div className="inline-flex items-center gap-2 text-[12.5px] font-bold text-[var(--kn-text-secondary)]">
                  <CuteGroupRowIcon kind="notice" />
                  <span>お知らせ</span>
                </div>
                <p className="text-[13.5px] font-medium text-[var(--kn-text-primary)] leading-[1.65] break-words">
                  {room.pinnedAnnouncement}
                </p>
              </div>
            )}
          </section>
        )}

        {/* 4. Clean Member List Card */}
        <section className="rounded-[24px] bg-[var(--kn-surface)] shadow-[0_2px_14px_-4px_rgba(25,31,40,0.06)] overflow-hidden">
          <div className="px-5 pt-4 pb-1.5 flex items-center justify-between gap-2">
            <h2 className="flex items-baseline gap-1.5 text-[12.5px] font-bold text-[var(--kn-text-secondary)]">
              <span>メンバー</span>
              <span className="font-num tabular-nums text-[var(--kn-text-muted)]">{memberCount}名</span>
            </h2>
            {room.joined && isManager && (
              <button
                type="button"
                onClick={onOpenManager}
                className="text-[12px] font-bold text-[var(--kn-link)] kn-press"
              >
                メンバー管理
              </button>
            )}
          </div>

          {members.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-[var(--kn-text-secondary)]">
              {memberCount > 0 ? '表示できるメンバー情報がありません' : 'まだメンバーがいません'}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--kn-border-subtle)]">
              {members.slice(0, 5).map((m) => {
                const av = resolveKomaMemberAvatar(
                  m.name,
                  myName,
                  myDoodleIdx,
                  myAvatarUrl,
                  peerHints,
                  { id: m.id, doodleIdx: m.doodleIdx, avatarUrl: m.avatarUrl }
                );
                const isSelfMember = m.name === myName || m.campusMeta === '自分';
                const cleanMeta = (m.campusMeta ?? '')
                  .replace(/^(?:マネージャー|副マネージャー|管理者)\s*[·・]\s*/, '')
                  .trim();
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      disabled={!onOpenMemberProfile || !m.id}
                      onClick={() =>
                        onOpenMemberProfile?.(m.id, m.name, {
                          id: m.id,
                          name: m.name,
                          avatarUrl: av.photoUrl ?? null,
                          doodleIdx: av.doodleIdx,
                          campusMeta: m.campusMeta,
                          intro: m.intro,
                          role: m.role,
                          isSelf: isSelfMember,
                          groupTitle: room.title,
                        })
                      }
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors enabled:hover:bg-[var(--kn-surface-subtle)] smooth-tap"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="size-10 shrink-0 ring-1 ring-black/5 rounded-full" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">
                              {m.name}
                            </span>
                            {isSelfMember && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-secondary)] shrink-0 leading-none">
                                自分
                              </span>
                            )}
                            {m.role === 'manager' && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--kn-brand)] text-[11px] font-bold text-[var(--kn-brand-ink)] shrink-0 leading-none">
                                マネージャー
                              </span>
                            )}
                            {m.role === 'sub_manager' && (
                              <span className="px-2 py-0.5 rounded-full kn-chat-sub-manager text-[11px] font-bold shrink-0 leading-none">
                                副マネージャー
                              </span>
                            )}
                          </div>
                          {cleanMeta && cleanMeta !== '自分' && (
                            <p className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                              {cleanMeta}
                            </p>
                          )}
                        </div>
                      </div>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {members.length > 5 && (
            <button
              type="button"
              onClick={() => setAllMembersOpen(true)}
              className="w-full px-5 min-h-11 border-t border-[var(--kn-border-subtle)] flex items-center justify-center gap-1 text-[13px] font-bold text-[var(--kn-link)] kn-press smooth-tap"
            >
              <span>メンバーをすべて見る（{memberCount}名）</span>
              <AppIcon name="chevronRight" className="size-3.5 shrink-0" />
            </button>
          )}
        </section>

        {/* 5. Schedules List Card */}
        <section className="rounded-[24px] bg-[var(--kn-surface)] shadow-[0_2px_14px_-4px_rgba(25,31,40,0.06)] overflow-hidden">
          <div className="px-5 pt-4 pb-2.5 flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-[12.5px] font-bold text-[var(--kn-text-secondary)]">
              <CuteGroupRowIcon kind="calendar" />
              <span>日程・集合予定</span>
              <span className="font-num tabular-nums text-[var(--kn-text-muted)]">{schedules.length}件</span>
            </h2>
            {room.joined && (
              <button
                type="button"
                onClick={() => setCreateScheduleOpen(true)}
                className="text-[12px] font-bold text-[var(--kn-link)] kn-press smooth-tap"
              >
                + 日程を作る
              </button>
            )}
          </div>

          {schedules.length === 0 ? (
            <p className="px-5 pb-5 pt-1 text-[13px] text-[var(--kn-text-muted)]">まだ予定がありません</p>
          ) : (
            <ul className="divide-y divide-[var(--kn-border-subtle)] border-t border-[var(--kn-border-subtle)]">
              {schedules.map((sch: ClubMeetupSchedule) => {
                const isJoinedSch = sch.participants.includes(myCleanName) || sch.participants.includes(myName);
                const isFull = sch.participants.length >= sch.maxParticipants;
                const isEnded = sch.status === 'ended';
                return (
                  <li key={sch.id} className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <p className="min-w-0 text-[12px] font-bold tabular-nums text-[var(--kn-badge-blue-ink)] [overflow-wrap:anywhere]">
                        {sch.dateMonth}{sch.dateDay}日{sch.dateWeekday ? `（${sch.dateWeekday}）` : ''}
                      </p>
                      <span className={`text-[11.5px] font-semibold ${isEnded || isFull ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-badge-blue-ink)]'}`}>
                        {isEnded ? '終了' : isFull ? '満員' : `${sch.participants.length}/${sch.maxParticipants}名`}
                      </span>
                    </div>
                    <h3 className="mt-1 text-[14.5px] font-bold leading-snug text-[var(--kn-text-primary)] [overflow-wrap:anywhere]">{sch.title}</h3>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] leading-snug text-[var(--kn-text-secondary)]">
                      <span>{sch.timeLabel?.trim() || '時間未定'}</span>
                      <span>·</span>
                      <span>{sch.location?.trim() || '場所未定'}</span>
                    </div>
                    {room.joined && (!isEnded || isManager) && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                        {isManager && (
                          <button
                            type="button"
                            onClick={() => onToggleEndSchedule(sch.id)}
                            className="h-8 px-2 text-[12px] font-semibold text-[var(--kn-text-secondary)] kn-press"
                          >
                            {isEnded ? '再開' : '終了にする'}
                          </button>
                        )}
                        {!isEnded && (
                          <button
                            type="button"
                            aria-pressed={isJoinedSch}
                            disabled={isFull && !isJoinedSch}
                            onClick={() => onToggleJoinSchedule(sch.id)}
                            className={`h-8 px-3.5 rounded-full text-[12px] font-bold transition-colors kn-press smooth-tap disabled:opacity-45 ${
                              isJoinedSch
                                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                                : 'kn-toss-btn-gradient text-white'
                            }`}
                          >
                            {isJoinedSch ? '参加中' : '参加'}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Quiet Safety Footnote */}
        <p className="px-2 pt-0.5 flex items-center justify-center gap-1.5 text-[11.5px] text-[var(--kn-text-muted)]">
          <AppIcon name="shield" className="w-3.5 h-3.5 shrink-0" />
          <span>在学メール認証必須 · 3名以上のグループ</span>
        </p>
      </div>
        </div>
      </div>

      {/* Clean Sticky Safe-Area Action Bar (Toss Blue Gradient CTA) */}
      <div className="px-4 py-3 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-2.5 shrink-0 pb-[max(14px,var(--sab))]">
        <button
          type="button"
          onClick={onToggleInterest}
          aria-pressed={Boolean(room.interestedByMe)}
          aria-label="お気に入りに追加"
          className={`px-3 py-2 rounded-[18px] flex flex-col items-center justify-center min-w-[54px] min-h-[52px] shrink-0 transition-colors kn-press smooth-tap ${
            room.interestedByMe
              ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-hover)]'
          }`}
        >
          <AppIcon name="bookmark" className="w-4 h-4" />
          <span className="font-num tabular-nums text-[11px] font-bold mt-0.5 leading-none">{interestCount}</span>
        </button>

        {room.joined ? (
          <button
            type="button"
            onClick={onOpenChat}
            className="kn-toss-credit-card flex-1 min-w-0 min-h-[52px] py-3.5 rounded-[18px] text-white text-[15px] font-bold truncate kn-press smooth-tap"
          >
            グループトークへ (<span className="font-num tabular-nums">{room.messages.length}</span>)
          </button>
        ) : !isManager && (closed || remaining === 0) ? (
          <button
            type="button"
            disabled
            className="flex-1 min-w-0 min-h-[52px] py-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] text-[14px] font-bold"
          >
            {status}
          </button>
        ) : !isManager && hasPendingRequest ? (
          <button
            type="button"
            disabled
            className="flex-1 min-w-0 min-h-[52px] py-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[14px] font-bold"
          >
            参加申請中（承認待ち）
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmJoinOpen(true)}
            className="kn-toss-credit-card flex-1 min-w-0 min-h-[52px] py-3.5 px-3 rounded-[18px] text-white text-[15px] font-bold truncate kn-press smooth-tap"
          >
            {room.joinApprovalRequired && !isManager
              ? remaining !== null && remaining <= 3
                ? `参加を申請する（あと${remaining}名）`
                : '参加を申請する'
              : remaining !== null && remaining <= 3
                ? `参加する（あと${remaining}名）`
                : '参加する'}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmJoinOpen}
        title={room.joinApprovalRequired && !isManager ? '参加申請を送りますか？' : 'グループに参加しますか？'}
        message={room.joinApprovalRequired && !isManager
          ? `「${room.title}」に参加申請を送ります。承認されるとトークルームに入れます。`
          : `「${room.title}」に参加してトークルームを開きます。`}
        confirmLabel={room.joinApprovalRequired && !isManager ? '参加申請を送る' : '参加する'}
        cancelLabel="キャンセル"
        onConfirm={() => {
          setConfirmJoinOpen(false);
          onRequestJoin();
        }}
        onCancel={() => setConfirmJoinOpen(false)}
      />

      <ConfirmDialog
        open={confirmReportOpen}
        title="この募集を通報しますか？"
        message="不適切な募集として運営に通報します（3件以上で自動的に非表示になります）。"
        confirmLabel="通報する"
        cancelLabel="キャンセル"
        danger
        onConfirm={() => {
          setConfirmReportOpen(false);
          onReportClub?.();
        }}
        onCancel={() => setConfirmReportOpen(false)}
      />

      {/* Sub-modal: All Members Sheet */}
      {allMembersOpen && (
        <ModalPortal>
          <div ref={membersSheet.overlayRef} className={getExpandableSheetOverlayClass(membersSheet.isFullscreen, 'z-[60]')}>
            <div onClick={membersSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={membersSheet.sheetRef}
              {...membersSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(membersSheet.isFullscreen, membersSheet.hasSheetInteracted, 'h-[74dvh]')} bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)]`}
            >
              <div
                ref={membersSheet.headerDragZoneRef}
                {...membersSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={membersSheet.grabberProps} isFullscreen={membersSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="kn-title">
                    メンバー (<span className="font-num tabular-nums">{members.length}</span>名)
                  </h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={membersSheet.animateClose}
                    className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center">
                      <AppIcon name="close" className="w-4 h-4" />
                    </span>
                  </button>
                </div>
              </div>
              <div
                ref={membersSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3"
              >
                {members.map((m) => {
                  const av = resolveKomaMemberAvatar(
                    m.name,
                    myName,
                    myDoodleIdx,
                    myAvatarUrl,
                    peerHints,
                    { id: m.id, doodleIdx: m.doodleIdx, avatarUrl: m.avatarUrl }
                  );
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!onOpenMemberProfile || !m.id}
                      onClick={() => {
                        membersSheet.animateClose();
                        onOpenMemberProfile?.(m.id, m.name, {
                          id: m.id,
                          name: m.name,
                          avatarUrl: av.photoUrl ?? null,
                          doodleIdx: av.doodleIdx,
                          campusMeta: m.campusMeta,
                          intro: m.intro,
                          role: m.role,
                          isSelf: m.name === myName || m.campusMeta === '自分',
                          groupTitle: room.title,
                        });
                      }}
                      className="w-full min-h-[44px] flex items-start gap-2.5 text-left rounded-[var(--kn-radius-xs)] p-1.5 -mx-1.5 hover:bg-[var(--kn-surface-subtle)] disabled:hover:bg-transparent transition-colors kn-press"
                    >
                      <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">{m.name}</span>
                          <span className="text-[11px] text-[var(--kn-text-muted)]">{m.campusMeta}</span>
                          {m.role === 'manager' && (
                            <span className="px-1.5 py-[1px] rounded bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold">
                              マネージャー
                            </span>
                          )}
                          {m.role === 'sub_manager' && (
                            <span className="px-1.5 py-[1px] rounded kn-chat-sub-manager text-[11px] font-bold">
                              副マネージャー
                            </span>
                          )}
                        </div>
                        {m.intro && <p className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5">{m.intro}</p>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Sub-modal: Create Schedule / Meetup */}
      {createScheduleOpen && (
        <ModalPortal>
          <div ref={scheduleSheet.overlayRef} className={getExpandableSheetOverlayClass(scheduleSheet.isFullscreen, 'z-[60]')}>
            <div onClick={scheduleSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={scheduleSheet.sheetRef}
              {...scheduleSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(scheduleSheet.isFullscreen, scheduleSheet.hasSheetInteracted, 'h-[76dvh]')} bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)]`}
            >
              <div
                ref={scheduleSheet.headerDragZoneRef}
                {...scheduleSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={scheduleSheet.grabberProps} isFullscreen={scheduleSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="kn-title">日程・集合予定を作る</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={scheduleSheet.animateClose}
                    className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center">
                      <AppIcon name="close" className="w-4 h-4" />
                    </span>
                  </button>
                </div>
              </div>
              <div
                ref={scheduleSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 pb-[calc(1.25rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3.5"
              >
                <div className="grid grid-cols-2 gap-1 p-1 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
                  {([
                    { id: 'schedule' as const, label: '日程を決めて集まる' },
                    { id: 'lightning' as const, label: '空きコマ集合' },
                  ]).map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => setSchKind(k.id)}
                      className={`py-2 px-2 rounded-[10px] text-[12px] font-bold transition-colors kn-press smooth-tap ${
                        schKind === k.id
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                          : 'text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
                <ScheduleFormFields
                  title={schTitle}
                  onChangeTitle={setSchTitle}
                  titlePlaceholder="タイトル"
                  dateMonth={schMonth}
                  onChangeDateMonth={setSchMonth}
                  dateDay={schDay}
                  onChangeDateDay={setSchDay}
                  dateWeekday={schWeekday}
                  onChangeDateWeekday={setSchWeekday}
                  timeLabel={schTime}
                  onChangeTimeLabel={setSchTime}
                  maxParticipants={schMax}
                  onChangeMaxParticipants={setSchMax}
                  location={schLoc}
                  onChangeLocation={setSchLoc}
                />
                <button
                  type="button"
                  disabled={!schTitle.trim()}
                  onClick={submitSchedule}
                  className="w-full min-h-[44px] py-3 kn-btn-primary text-[14px] disabled:opacity-45 kn-press smooth-tap"
                >
                  日程を公開してトークに共有
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
      </div>
    </div>
  );
}
