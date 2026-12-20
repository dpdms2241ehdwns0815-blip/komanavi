'use client';

import { isGroupAutoArchived } from '@/lib/campusGroups';
import { meetupDate } from '@/lib/meetupDate';
import React, { useRef, useState } from 'react';
import { getCircleBadgeClass, type CampusGroupRoom, type ClubMeetupSchedule } from '@/lib/campusGroups';
import { AppIcon } from '@/components/AppIcon';
import { CachedNextImage } from '@/components/CachedImage';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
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

  const detailScrollRef = useRef<HTMLDivElement | null>(null);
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
  const closed = room.recruitmentClosed || isGroupAutoArchived(room);
  const status = closed ? '募集終了' : remaining === 0 ? '満員' : remaining === null ? '募集中' : 'あと' + remaining + '名';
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

  return (
    <div className="absolute inset-0 z-50 w-full max-w-full overflow-x-hidden bg-[var(--kn-bg)] flex flex-col anim-slide">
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
          <span className="text-[15px] font-bold text-[var(--kn-text-primary)] leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">募集詳細</span>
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
                <AppIcon name="externalLink" className="w-4 h-4" />
              </span>
            </button>
          )}
          {room.joined && isManager && (
            <button
              type="button"
              onClick={onOpenManager}
              className="relative min-h-[36px] px-3.5 py-1.5 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[12px] font-bold whitespace-nowrap shrink-0 kn-press smooth-tap"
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
              className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap"
            >
              退出
            </button>
          )}
        </div>
      </header>

      {/* Main Scroll Body (3 Clean Sections + Pull-to-Refresh) */}
      <div
        ref={detailScrollRef}
        className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-24"
      >
        <div className="space-y-2.5">
          {/* Section 1: Header · Intro · Activity Location/Time */}
          <section className="kn-club-profile bg-[var(--kn-surface)] px-4 pt-4 pb-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="relative w-16 h-16 rounded-2xl bg-[var(--kn-surface-subtle)] overflow-hidden shrink-0 flex items-center justify-center">
                {room.coverImageUrl ? (
                  <CachedNextImage
                    src={room.coverImageUrl}
                    alt={room.title}
                    fill
                    sizes="64px"
                    className="object-cover"
                  />
                ) : (
                  <UserAvatar
                    doodleIdx={hostAv.doodleIdx}
                    customPhotoUrl={hostAv.photoUrl}
                    sizeClass="w-11 h-11"
                  />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h1 className="kn-readable kn-h1 leading-snug break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">{room.title}</h1>
                  {room.circleBadge?.label && (
                    <span className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-0.5 kn-tag shrink-0`}>
                      {room.circleBadge.label}
                    </span>
                  )}

                </div>
                <div className="font-num tabular-nums text-[12px] text-[var(--kn-text-muted)] mt-0.5 font-medium break-words [word-break:normal] leading-snug">
                  {room.universityName} · {memberCount}名参加中
                  {!room.isUnlimited && room.maxMembers > 0 ? ` / 定員${room.maxMembers}名` : ''}
                </div>
              </div>
            </div>

            <div className="flex gap-3 items-center">
              <strong className={`font-num tabular-nums ${closed || remaining === 0 ? 'text-[var(--kn-text-secondary)]' : 'text-[var(--kn-brand)]'}`}>{status}</strong>
              {limited && <progress className="kn-capacity" value={Math.min(memberCount, room.maxMembers)} max={room.maxMembers} aria-label="参加人数" />}
              <span className="text-[13px] text-[var(--kn-text-secondary)] shrink-0">{room.joinApprovalRequired ? '承認制' : '自由参加'}</span>
            </div>
            <p className="kn-readable text-[15px] text-[var(--kn-text-primary)] leading-[1.75] whitespace-pre-line break-words [overflow-wrap:anywhere] [word-break:normal]">
              {room.description}
            </p>

            <div className="kn-club-facts !bg-[var(--kn-surface-subtle)] space-y-3 text-[14px] text-[var(--kn-text-primary)]">
              <div className="flex items-start gap-2 min-w-0">
                <AppIcon name="pin" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0 mt-0.5" />
                <span className="break-words [overflow-wrap:anywhere] [word-break:normal] leading-snug min-w-0">活動場所：{room.campusSpot || 'キャンパス内'}</span>
              </div>
              <div className="flex items-start gap-2 min-w-0">
                <AppIcon name="clock" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0 mt-0.5" />
                <span className="break-words [overflow-wrap:anywhere] [word-break:normal] leading-snug min-w-0">活動時間：{room.scheduleLabel || '相談して決定'}</span>
              </div>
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

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="px-2.5 py-1 kn-tag crayon-neutral-badge">
                {room.category}
              </span>
              <span className="font-num tabular-nums text-[12px] text-[var(--kn-text-muted)]">
                日程 {schedules.length} · 関心 {interestCount}
              </span>
            </div>

            {room.pinnedAnnouncement && (
              <div className="p-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-start gap-2">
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

          {/* Section 2: Members */}
          <section className="bg-[var(--kn-surface)] px-4 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="kn-title">
                メンバー <span className="font-num tabular-nums text-[var(--kn-text-muted)] ml-0.5">{members.length}</span>
              </h2>
              {room.joined && isManager && (
                <button
                  type="button"
                  onClick={onOpenManager}
                  className="min-h-[36px] inline-flex items-center px-1.5 -mr-1.5 text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 kn-press"
                >
                  メンバー管理 ›
                </button>
              )}
            </div>
            <div className="space-y-2.5">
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
                  <button
                    key={m.id}
                    type="button"
                    disabled={!onOpenMemberProfile || !m.id}
                    onClick={() => onOpenMemberProfile?.(m.id, m.name)}
                    className="w-full min-h-[44px] flex items-start gap-2.5 text-left rounded-[var(--kn-radius-xs)] p-1.5 -mx-1.5 hover:bg-[var(--kn-surface-subtle)] disabled:hover:bg-transparent transition-colors kn-press"
                  >
                    <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{m.name}</span>
                        <span className="text-[11px] text-[var(--kn-text-muted)] truncate">{m.campusMeta}</span>
                        {m.role === 'manager' && (
                          <span className="px-1.5 py-[1px] rounded bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0">
                            マネージャー
                          </span>
                        )}
                        {m.role === 'sub_manager' && (
                          <span className="px-1.5 py-[1px] rounded kn-chat-sub-manager text-[11px] font-bold shrink-0">
                            副マネージャー
                          </span>
                        )}
                      </div>
                      {m.intro && (
                        <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-1 mt-0.5">{m.intro}</p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {members.length > 5 && (
              <button
                type="button"
                onClick={() => setAllMembersOpen(true)}
                className="w-full min-h-[40px] py-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press smooth-tap"
              >
                すべて見る (<span className="font-num tabular-nums">{members.length}</span>名) ›
              </button>
            )}
          </section>

          {/* Section 3: Schedules & Meetups */}
          <section className="bg-[var(--kn-surface)] px-4 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="kn-title">
                日程・集合予定 <span className="font-num tabular-nums text-[var(--kn-text-muted)] ml-0.5">{schedules.length}</span>
              </h2>
              {room.joined && (
                <button
                  type="button"
                  onClick={() => setCreateScheduleOpen(true)}
                  className="min-h-[36px] px-3.5 py-1.5 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[12px] font-bold whitespace-nowrap shrink-0 kn-press smooth-tap"
                >
                  ＋ 日程を作る
                </button>
              )}
            </div>

            {schedules.length === 0 ? (
              <EmptyStateCard
                icon="calendar"
                title="まだ予定がありません"
                borderless
                className="py-6 bg-[var(--kn-surface-subtle)]"
              />
            ) : (
              <div className="space-y-2.5">
                {schedules.map((sch: ClubMeetupSchedule) => {
                  const isJoinedSch = sch.participants.includes(myCleanName) || sch.participants.includes(myName);
                  const isFull = sch.participants.length >= sch.maxParticipants && !isJoinedSch;
                  const isEnded = sch.status === 'ended';
                  return (
                    <div
                      key={sch.id}
                      className="p-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-center gap-3"
                    >
                      <div className="w-12 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] text-center shrink-0">
                        <div className="text-[11px] font-bold text-[var(--kn-text-muted)]">{sch.dateMonth}</div>
                        <div className="font-num tabular-nums text-[15px] font-extrabold text-[var(--kn-text-primary)] leading-tight">
                          {sch.dateDay}
                        </div>
                        <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">{sch.dateWeekday}</div>
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{sch.title}</span>
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-muted)] flex items-center gap-2 flex-wrap">
                          <span>{sch.timeLabel}</span>
                          <span>·</span>
                          <span className="truncate">{sch.location}</span>
                          <span>·</span>
                          <span className="font-num tabular-nums font-semibold text-[var(--kn-text-primary)]">
                            {sch.participants.length}/{sch.maxParticipants}名
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span
                            className={`px-2 py-0.5 kn-tag ${
                              isEnded
                                ? 'bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)]'
                                : isFull
                                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)]'
                                  : 'crayon-blue-badge'
                            }`}
                          >
                            {isEnded ? '終了' : isFull ? '満員' : '参加募集中'}
                          </span>
                          {room.joined && isManager && (
                            <button
                              type="button"
                              onClick={() => onToggleEndSchedule(sch.id)}
                              className="min-h-[36px] inline-flex items-center px-1.5 text-[11px] font-semibold text-[var(--kn-text-muted)] underline hover:text-[var(--kn-text-primary)] kn-press"
                            >
                              {isEnded ? '再開' : '終了にする'}
                            </button>
                          )}
                        </div>
                      </div>
                      {!isEnded && room.joined && (
                        <button
                          type="button"
                          disabled={isFull}
                          onClick={() => onToggleJoinSchedule(sch.id)}
                          className={`min-h-[36px] px-3.5 py-1.5 kn-control text-[12px] font-bold whitespace-nowrap shrink-0 disabled:opacity-40 kn-press smooth-tap ${
                            isJoinedSch
                              ? 'bg-[var(--kn-surface)] border border-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
                              : 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          }`}
                        >
                          {isJoinedSch ? '参加中' : '参加'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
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
          aria-label="お気に入りに追加"
          className={`px-3 py-2 rounded-[var(--kn-radius-md)] border flex flex-col items-center justify-center min-w-[56px] min-h-[48px] shrink-0 transition-colors kn-press smooth-tap ${
            room.interestedByMe
              ? 'bg-[var(--kn-surface-subtle)] border-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
              : 'bg-[var(--kn-surface-subtle)] border-transparent text-[var(--kn-text-muted)]'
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
        ) : closed || remaining === 0 ? (
          <button
            type="button"
            disabled
            className="flex-1 min-w-0 min-h-[48px] py-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] text-[13px] font-bold"
          >
            {status}
          </button>
        ) : hasPendingRequest ? (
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
            className="flex-1 min-w-0 min-h-[48px] py-3.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-xs)] kn-press smooth-tap"
          >
            {room.joinApprovalRequired ? '参加を申請する' : '参加する'}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmJoinOpen}
        title="グループに参加しますか？"
        message={`「${room.title}」に参加してトークルームを開きます。`}
        confirmLabel={room.joinApprovalRequired ? '参加申請を送る' : '参加する'}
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
                    <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-secondary)] flex items-center justify-center">
                      ✕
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
                    <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-secondary)] flex items-center justify-center">
                      ✕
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
                      className={`min-h-[36px] py-2 px-2 rounded-[10px] text-[12px] font-bold transition-colors kn-press smooth-tap ${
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
  );
}
