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
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';

interface ClubDetailViewProps {
  room: CampusGroupRoom;
  isExiting?: boolean;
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
  onOpenMemberProfile?: (memberId: string, memberName: string) => void;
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
    <div className="fixed inset-0 z-50 overflow-hidden pointer-events-auto">
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-black/20 pointer-events-none ${
          edgeDragging ? '' : isExiting ? 'kn-detail-scrim-out' : 'kn-detail-scrim-in'
        }`}
        style={scrimOpacity !== undefined ? { opacity: scrimOpacity } : undefined}
      />
      <div
        onPointerDown={handleEdgePointerDown}
        onPointerMove={handleEdgePointerMove}
        onPointerUp={handleEdgePointerEnd}
        onPointerCancel={handleEdgePointerEnd}
        style={
          edgeDragging || edgeDragX > 0
            ? {
                transform: `translate3d(${edgeDragX}px, 0, 0)`,
                transition: edgeDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
        className={`absolute inset-0 w-full max-w-full overflow-x-hidden bg-[var(--kn-bg)] flex flex-col shadow-[-8px_0_24px_rgba(25,31,40,0.12)] ${
          edgeDragging || edgeDragX > 0
            ? ''
            : isExiting
              ? 'kn-detail-pop-out pointer-events-none'
              : 'kn-detail-push-in'
        }`}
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
      {/* Top Sticky Navigation Bar */}
      <header className="px-4 pt-[max(0.75rem,var(--sat))] pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="一覧へ戻る"
            className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
          >
            <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center">
              <AppIcon name="chevronLeft" className="w-4 h-4" />
            </span>
          </button>
          <span className="text-[15px] font-bold text-[var(--kn-text-primary)] leading-[1.3] truncate min-w-0">
            {headerCompact ? room.title : '募集詳細'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canShare && onShareClub && (
            <button
              type="button"
              onClick={onShareClub}
              aria-label="グループを共有"
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
            >
              <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center">
                <AppIcon name="share" className="w-4 h-4" />
              </span>
            </button>
          )}
          {isManager && (
            <button
              type="button"
              onClick={onOpenManager}
              className="relative px-3 py-1.5 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold whitespace-nowrap shrink-0 kn-press smooth-tap"
            >
              <span>管理</span>
              {(room.pendingRequests?.length ?? 0) > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--kn-status-danger)] ring-2 ring-[var(--kn-surface)]" />
              )}
            </button>
          )}
          {!isManager && onReportClub && (
            <button
              type="button"
              onClick={() => setConfirmReportOpen(true)}
              aria-label="募集を通報"
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
            >
              <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-status-danger)] flex items-center justify-center">
                <AppIcon name="alert" className="w-4 h-4" />
              </span>
            </button>
          )}
          {room.joined && !isManager && (
            <button
              type="button"
              onClick={onLeaveClub}
              className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap"
            >
              退出
            </button>
          )}
        </div>
      </header>

      {/* Main Scroll Body (3 Clean Sections + Pull-to-Refresh) */}
      <div
        ref={detailScrollRef}
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 56;
          setHeaderCompact((prev) => (prev === next ? prev : next));
        }}
        className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-24"
      >
        <div className="space-y-2.5">
          <section className="bg-[var(--kn-surface)] px-5 pt-5 pb-5">
            <div className="flex items-start gap-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-md bg-[var(--kn-badge-blue-bg)] text-[11px] font-bold text-[var(--kn-badge-blue-ink)] [overflow-wrap:anywhere]">
                    {room.category}
                  </span>
                  {room.circleBadge?.label && (
                    <span className={`${getCircleBadgeClass(room.circleBadge.tone)} max-w-full px-2 py-0.5 kn-tag [overflow-wrap:anywhere]`}>
                      {room.circleBadge.label}
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold font-num tabular-nums ${
                      closed || remaining === 0
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                        : isAlmostFull
                          ? 'bg-[var(--kn-badge-amber-bg)] text-[var(--kn-badge-amber-ink)]'
                          : room.joined
                            ? 'bg-[var(--kn-badge-green-bg)] text-[var(--kn-badge-green-ink)]'
                            : 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
                    }`}
                  >
                    {room.joined && !closed ? '参加中' : status}
                  </span>
                </div>
                <h1 className="kn-readable mt-2 text-[22px] font-bold leading-[1.28] tracking-[-0.02em] text-[var(--kn-text-primary)] [overflow-wrap:anywhere]">
                  {room.title}
                </h1>
              </div>
              <div className="relative flex size-[72px] shrink-0 items-center justify-center overflow-hidden rounded-[20px] bg-[var(--kn-surface-subtle)] ring-1 ring-inset ring-black/[0.05]">
                {room.coverImageUrl ? (
                  <CachedNextImage
                    src={room.coverImageUrl}
                    alt=""
                    fill
                    sizes="72px"
                    className="object-cover"
                  />
                ) : (
                  <UserAvatar
                    doodleIdx={hostAv.doodleIdx}
                    customPhotoUrl={hostAv.photoUrl}
                    sizeClass="size-11"
                  />
                )}
              </div>
            </div>

            <div className="mt-2.5 flex items-center gap-2 text-[12px] text-[var(--kn-text-secondary)] min-w-0">
              <button
                type="button"
                disabled={!onOpenMemberProfile || !room.hostUserId}
                onClick={() => room.hostUserId && onOpenMemberProfile?.(room.hostUserId, room.hostName)}
                className="inline-flex items-center gap-1.5 min-w-0 text-left enabled:hover:text-[var(--kn-text-primary)] kn-press"
              >
                <UserAvatar doodleIdx={hostAv.doodleIdx} customPhotoUrl={hostAv.photoUrl} sizeClass="w-5 h-5 shrink-0" />
                <span className="font-semibold text-[var(--kn-text-primary)] truncate">{room.hostName}</span>
              </button>
              <span aria-hidden="true" className="text-[var(--kn-text-muted)] shrink-0">·</span>
              <span className="truncate text-[var(--kn-text-muted)]">{room.universityName}</span>
            </div>

            {limited && (
              <div className="mt-4 p-3 rounded-[16px] bg-[var(--kn-surface-subtle)] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[var(--kn-text-secondary)] font-num tabular-nums">
                    参加中 <strong className="text-[var(--kn-text-primary)]">{memberCount}</strong> / {room.maxMembers}名
                  </span>
                  <span
                    className={`font-bold font-num tabular-nums ${
                      closed || remaining === 0
                        ? 'text-[var(--kn-text-muted)]'
                        : isAlmostFull
                          ? 'text-[var(--kn-status-warning)]'
                          : 'text-[var(--kn-badge-blue-ink)]'
                    }`}
                  >
                    {status}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[var(--kn-surface-hover)] overflow-hidden">
                  <div
                    className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      closed || remaining === 0
                        ? 'bg-[var(--kn-text-muted)]'
                        : isAlmostFull
                          ? 'bg-[var(--kn-status-warning)]'
                          : 'bg-[var(--kn-brand)]'
                    }`}
                    style={{ transform: `scaleX(${capacityRatio})` }}
                  />
                </div>
              </div>
            )}

            <dl className="mt-4 grid grid-cols-2 gap-2 text-[13px] leading-snug text-[var(--kn-text-primary)]">
              <div className="min-w-0 p-3 rounded-[14px] bg-[var(--kn-surface-subtle)]">
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--kn-text-muted)]">
                  <AppIcon name="clock" className="size-3.5 shrink-0 text-[var(--kn-badge-blue-ink)]" />
                  活動時間
                </dt>
                <dd className="mt-1 font-bold [overflow-wrap:anywhere]">{time}</dd>
              </div>
              <div className="min-w-0 p-3 rounded-[14px] bg-[var(--kn-surface-subtle)]">
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--kn-text-muted)]">
                  <AppIcon name="pin" className="size-3.5 shrink-0 text-[var(--kn-badge-blue-ink)]" />
                  活動場所
                </dt>
                <dd className="mt-1 font-bold [overflow-wrap:anywhere]">{place}</dd>
              </div>
              <div className="min-w-0 p-3 rounded-[14px] bg-[var(--kn-surface-subtle)]">
                <dt className="text-[11px] font-semibold text-[var(--kn-text-muted)]">募集人数</dt>
                <dd className={`mt-1 font-bold tabular-nums ${closed || remaining === 0 ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-text-primary)]'}`}>
                  {!closed && remaining === null ? `${memberCount}名 · 定員なし` : `${memberCount}/${room.maxMembers}名`}
                </dd>
              </div>
              <div className="min-w-0 p-3 rounded-[14px] bg-[var(--kn-surface-subtle)]">
                <dt className="text-[11px] font-semibold text-[var(--kn-text-muted)]">参加方式</dt>
                <dd className="mt-1 font-bold">{room.joinApprovalRequired ? '承認制' : '自由参加'}</dd>
              </div>
            </dl>

            {room.description?.trim() && (
              <div className="mt-5">
                <h2 className="text-[14px] font-bold text-[var(--kn-text-primary)]">グループ紹介</h2>
                <p className="kn-readable mt-1.5 text-[14px] leading-[1.75] whitespace-pre-line text-[var(--kn-text-secondary)] [overflow-wrap:anywhere]">
                  {room.description}
                </p>
              </div>
            )}

            <div className="mt-4 space-y-2 text-[13px] text-[var(--kn-text-secondary)]">
              <div className="flex items-start gap-2 min-w-0">
                <AppIcon name="users" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0 mt-0.5" />
                <span className="break-words [overflow-wrap:anywhere] [word-break:normal] leading-snug min-w-0">{room.targetConditionLabel || '全学部歓迎'}</span>
              </div>
              <div className="flex items-start gap-2 min-w-0">
                <AppIcon name="shield" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0 mt-0.5" />
                <span className="break-words [overflow-wrap:anywhere] [word-break:normal] leading-snug min-w-0">
                  在学メール認証必須 · 3名以上のグループ
                </span>
              </div>
            </div>

            {room.pinnedAnnouncement && (
              <div className="mt-4 p-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-start gap-2">
                <AppIcon name="bell" className="w-4 h-4 text-[var(--kn-text-primary)] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold text-[var(--kn-text-muted)]">お知らせ</div>
                  <p className="text-[12px] font-medium text-[var(--kn-text-primary)] leading-relaxed mt-0.5 break-words">
                    {room.pinnedAnnouncement}
                  </p>
                </div>
              </div>
            )}
          </section>

          <section className="bg-[var(--kn-surface)] px-5 py-4">
            <div className="flex min-h-11 items-center justify-between gap-2">
              <h2 className="flex flex-wrap items-baseline gap-x-2 text-[17px] font-bold text-[var(--kn-text-primary)]">
                メンバー <span className="text-[12px] font-medium tabular-nums text-[var(--kn-text-secondary)]">{memberCount}名</span>
              </h2>
              {room.joined && isManager && (
                <button
                  type="button"
                  onClick={onOpenManager}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[12px] font-bold text-[var(--kn-badge-blue-ink)] kn-press"
                >
                  メンバー管理
                  <AppIcon name="chevronRight" className="size-3.5" />
                </button>
              )}
            </div>
            {members.length === 0 ? (
              <p className="border-t border-[var(--kn-border-subtle)] py-3 text-[13px] text-[var(--kn-text-secondary)]">
                {memberCount > 0 ? '表示できるメンバー情報がありません' : 'まだメンバーがいません'}
              </p>
            ) : (
              <ul className="grid auto-cols-[68px] grid-flow-col gap-2 overflow-x-auto pb-2 pt-1">
                {members.slice(0, 5).map((m) => {
                  const av = resolveKomaMemberAvatar(
                    m.name,
                    myName,
                    myDoodleIdx,
                    myAvatarUrl,
                    peerHints,
                    { id: m.id, doodleIdx: m.doodleIdx, avatarUrl: m.avatarUrl }
                  );
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        disabled={!onOpenMemberProfile || !m.id}
                        onClick={() => onOpenMemberProfile?.(m.id, m.name)}
                        className="flex h-full min-h-11 w-full flex-col items-center gap-1.5 rounded-xl px-1 py-1.5 text-center transition-colors enabled:hover:bg-[var(--kn-surface-subtle)]"
                      >
                        <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="size-11 shrink-0" />
                        <span className="max-w-full line-clamp-2 text-[12px] font-semibold leading-snug text-[var(--kn-text-primary)] [overflow-wrap:anywhere]">{m.name}</span>
                        {m.role === 'manager' && (
                          <span className="text-[11px] font-bold leading-snug text-[var(--kn-badge-blue-ink)]">マネージャー</span>
                        )}
                        {m.role === 'sub_manager' && (
                          <span className="text-[11px] font-bold leading-snug text-[var(--kn-text-secondary)]">副マネージャー</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {members.length > 0 && (
              <button
                type="button"
                onClick={() => setAllMembersOpen(true)}
                className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-[var(--kn-border-subtle)] text-left text-[13px] font-bold text-[var(--kn-badge-blue-ink)] kn-press smooth-tap"
              >
                <span>メンバーをすべて見る</span>
                <AppIcon name="chevronRight" className="size-4 shrink-0" />
              </button>
            )}
          </section>

          <section className="bg-[var(--kn-surface)] px-5 py-4">
            <div className="flex min-h-11 items-center justify-between gap-2">
              <h2 className="flex flex-wrap items-baseline gap-x-2 text-[17px] font-bold text-[var(--kn-text-primary)]">
                日程・集合予定 <span className="text-[12px] font-medium tabular-nums text-[var(--kn-text-secondary)]">{schedules.length}件</span>
              </h2>
              {room.joined && (
                <button
                  type="button"
                  onClick={() => setCreateScheduleOpen(true)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[12px] font-bold text-[var(--kn-badge-blue-ink)] kn-press smooth-tap"
                >
                  <span aria-hidden="true">＋</span>
                  日程を作る
                </button>
              )}
            </div>

            {schedules.length === 0 ? (
              <p className="border-t border-[var(--kn-border-subtle)] py-3 text-[13px] text-[var(--kn-text-secondary)]">まだ予定がありません</p>
            ) : (
              <ul className="divide-y divide-[var(--kn-border-subtle)] border-t border-[var(--kn-border-subtle)]">
                {schedules.map((sch: ClubMeetupSchedule) => {
                  const isJoinedSch = sch.participants.includes(myCleanName) || sch.participants.includes(myName);
                  const isFull = sch.participants.length >= sch.maxParticipants;
                  const isEnded = sch.status === 'ended';
                  return (
                    <li key={sch.id} className="py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <p className="min-w-0 text-[12px] font-bold tabular-nums text-[var(--kn-badge-blue-ink)] [overflow-wrap:anywhere]">
                          {sch.dateMonth}{sch.dateDay}日{sch.dateWeekday ? `（${sch.dateWeekday}）` : ''}
                        </p>
                        <span className={`text-[12px] font-semibold ${isEnded || isFull ? 'text-[var(--kn-text-secondary)]' : 'text-[var(--kn-badge-blue-ink)]'}`}>
                          {isEnded ? '終了' : isFull ? '満員' : '募集中'}
                        </span>
                      </div>
                      <h3 className="mt-1 text-[15px] font-bold leading-snug text-[var(--kn-text-primary)] [overflow-wrap:anywhere]">{sch.title}</h3>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] leading-snug text-[var(--kn-text-secondary)]">
                        <span className="flex min-w-0 items-start gap-1.5">
                          <AppIcon name="clock" className="size-3.5 shrink-0 text-[var(--kn-badge-blue-ink)]" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">{sch.timeLabel?.trim() || '時間未定'}</span>
                        </span>
                        <span className="flex min-w-0 items-start gap-1.5">
                          <AppIcon name="pin" className="size-3.5 shrink-0 text-[var(--kn-badge-blue-ink)]" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">{sch.location?.trim() || '場所未定'}</span>
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="text-[12px] tabular-nums text-[var(--kn-text-secondary)]">{sch.participants.length}/{sch.maxParticipants}名</span>
                        {room.joined && (!isEnded || isManager) && (
                          <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2.5">
                            {isManager && (
                              <button
                                type="button"
                                onClick={() => onToggleEndSchedule(sch.id)}
                                className="min-h-11 px-1 text-[12px] font-semibold text-[var(--kn-text-secondary)] kn-press"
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
                                className="min-h-11 rounded-xl bg-[var(--kn-badge-blue-bg)] px-3 text-[12px] font-bold text-[var(--kn-badge-blue-ink)] aria-pressed:bg-[var(--kn-surface-subtle)] aria-pressed:text-[var(--kn-text-primary)] disabled:bg-[var(--kn-surface-subtle)] disabled:text-[var(--kn-text-muted)] kn-press smooth-tap"
                              >
                                {isJoinedSch ? '参加中' : '参加'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
        </div>
      </div>

      {/* Fixed Bottom Action Bar */}
      <div className="px-4 py-3 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-3 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
        <button
          type="button"
          onClick={onToggleInterest}
          aria-pressed={Boolean(room.interestedByMe)}
          aria-label="お気に入りに追加"
          className={`px-3 py-2 rounded-[var(--kn-radius-md)] flex flex-col items-center justify-center min-w-[56px] min-h-[48px] shrink-0 transition-colors kn-press smooth-tap ${
            room.interestedByMe
              ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-hover)]'
          }`}
        >
          <AppIcon name="bookmark" className="w-4 h-4" />
          <span className="font-num tabular-nums text-[11px] font-bold mt-0.5">{interestCount}</span>
        </button>

        {room.joined ? (
          <button
            type="button"
            onClick={onOpenChat}
            className="flex-1 min-w-0 min-h-[48px] py-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-xs)] truncate kn-press smooth-tap"
          >
            グループトークへ (<span className="font-num tabular-nums">{room.messages.length}</span>)
          </button>
        ) : !isManager && (closed || remaining === 0) ? (
          <button
            type="button"
            disabled
            className="flex-1 min-w-0 min-h-[48px] py-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] text-[13px] font-bold"
          >
            {status}
          </button>
        ) : !isManager && hasPendingRequest ? (
          <button
            type="button"
            disabled
            className="flex-1 min-w-0 min-h-[48px] py-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[13px] font-bold"
          >
            参加申請中（承認待ち）
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmJoinOpen(true)}
            className="flex-1 min-w-0 min-h-[48px] py-3.5 px-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-xs)] truncate kn-press smooth-tap"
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
                        onOpenMemberProfile?.(m.id, m.name);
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
