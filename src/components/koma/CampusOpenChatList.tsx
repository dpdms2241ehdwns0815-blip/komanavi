'use client';

import React, { useEffect, useRef } from 'react';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { hapticLight } from '@/lib/haptics';
import {
  groupTopic,
  type CampusGroupRoom,
  type GroupFilter,
} from '@/lib/campusGroups';
import type { KomaProfile } from '@/types/komanavi';
import {
  isGroupRankable, isGroupRecruiting, sortGroupsByLatest, sortGroupsByPopular, sortGroupsByRecommended,
  type GroupRankingContext,
} from '@/lib/ranking/groupRanking';
import { HOUR_MS, timestamp } from '@/lib/ranking/scoringUtils';
import { getThreadLastMessageTimestamp } from '@/lib/threadSort';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { CampusGroupListItem } from './CampusGroupListItem';
import { CampusOpenChatListSection } from './CampusOpenChatListSection';

type QuickFilter = 'all' | 'joined' | 'open';
export type GroupSort = 'recommended' | 'popular' | 'latest';

interface CampusOpenChatListProps {
  groups: CampusGroupRoom[];
  pinnedGroupRoomIds: string[];
  onJoinedRoomsChange?: (rooms: CampusGroupRoom[]) => void;
  catFilter: GroupFilter;
  setCatFilter: (filter: GroupFilter) => void;
  sort: GroupSort;
  setSort: (sort: GroupSort) => void;
  quickFilter: QuickFilter;
  setQuickFilter: React.Dispatch<React.SetStateAction<QuickFilter>>;
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  reportedGroupIds: string[];
  isGuest: boolean;
  blockedUserIds: ReadonlySet<string>;
  myCampus?: string;
  myFaculty: string;
  myYear: string;
  myGender?: string;
  classHours: GroupRankingContext['classHours'];
  komaProfiles: KomaProfile[];
  myFreeSlotLabels: string[];
  myInterestTags: string[];
  remoteUserId?: string | null;
  loaded: boolean;
  showGroupsSkeleton: boolean;
  mutedGroupRoomIds: React.ComponentProps<typeof CampusGroupListItem>['mutedGroupRoomIds'];
  unreadGroupIds: React.ComponentProps<typeof CampusGroupListItem>['unreadGroupIds'];
  chatNowMs: number;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  canShare: boolean;
  onToast: React.ComponentProps<typeof CampusGroupListItem>['onToast'];
  handleJoinAndOpen: React.ComponentProps<typeof CampusGroupListItem>['handleJoinAndOpen'];
  openRoomChat: React.ComponentProps<typeof CampusGroupListItem>['openRoomChat'];
  requestShareGroupInvite: React.ComponentProps<typeof CampusGroupListItem>['requestShareGroupInvite'];
}

export function CampusOpenChatList({
  groups,
  pinnedGroupRoomIds,
  onJoinedRoomsChange,
  catFilter,
  setCatFilter,
  sort,
  setSort,
  quickFilter,
  setQuickFilter,
  searchQuery,
  setSearchQuery,
  reportedGroupIds,
  isGuest,
  blockedUserIds,
  myCampus,
  myFaculty,
  myYear,
  myGender,
  classHours,
  komaProfiles,
  myFreeSlotLabels,
  myInterestTags,
  remoteUserId,
  loaded,
  showGroupsSkeleton,
  mutedGroupRoomIds,
  unreadGroupIds,
  chatNowMs,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  canShare,
  onToast,
  handleJoinAndOpen,
  openRoomChat,
  requestShareGroupInvite,
}: CampusOpenChatListProps) {
  const joinedDrag = useHorizontalDragScroll();
  const hostProfiles = new Map(komaProfiles.map((profile) => [profile.id, {
    faculty: profile.showFaculty === false ? undefined : profile.faculty,
    year: profile.showGrade === false ? undefined : profile.yearNum?.toString(),
    gender: profile.showGender === false ? undefined : profile.gender,
  }]));
  const context: GroupRankingContext = {
    blockedUserIds, excludedIds: new Set(reportedGroupIds), isGuest, gender: myGender,
    campus: myCampus, faculty: myFaculty, year: myYear, freeSlotLabels: myFreeSlotLabels,
    classHours, interestTags: myInterestTags, hostProfiles,
  };
  const safeGroups = groups.filter((room) => isGroupRankable(room, context));
  const joinedRooms = safeGroups
    .filter((g) => g.joined)
    .sort((a, b) =>
      Number(pinnedGroupRoomIds.includes(b.id)) - Number(pinnedGroupRoomIds.includes(a.id)) ||
      getThreadLastMessageTimestamp(b, chatNowMs) - getThreadLastMessageTimestamp(a, chatNowMs)
    );
  const lastJoinedRoomsSigRef = useRef('');
  const onJoinedRoomsChangeRef = useRef(onJoinedRoomsChange);
  onJoinedRoomsChangeRef.current = onJoinedRoomsChange;
  useEffect(() => {
    const sig = joinedRooms
      .map((r) => {
        const last = r.messages[r.messages.length - 1];
        return `${r.id}:${r.title}:${r.memberNames.length}:${r.coverImageUrl ?? ''}:${r.messages.length}:${last?.id ?? ''}:${last?.text ?? ''}`;
      })
      .join('|');
    if (sig === lastJoinedRoomsSigRef.current) return;
    lastJoinedRoomsSigRef.current = sig;
    onJoinedRoomsChangeRef.current?.(joinedRooms);
  }, [joinedRooms]);

  context.recentPurposeCategories = new Set(joinedRooms.filter((room) =>
    chatNowMs - getThreadLastMessageTimestamp(room, chatNowMs) <= 30 * 24 * HOUR_MS
      || chatNowMs - (timestamp(room.createdAt) ?? -Infinity) <= 30 * 24 * HOUR_MS
  ).map((room) => room.purposeCategory ?? room.category));
  const filteredGroups = catFilter === 'すべて' ? safeGroups : safeGroups.filter((g) => groupTopic(g.category) === catFilter);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const candidates = filteredGroups.filter((room) => {
    if (quickFilter === 'joined' && !room.joined) return false;
    if (quickFilter === 'open' && !isGroupRecruiting(room, chatNowMs)) return false;
    if (!normalizedQuery) return true;
    const hay = `${room.title} ${room.description} ${room.campusSpot} ${room.scheduleLabel} ${room.category} ${room.hostName}`.toLowerCase();
    return hay.includes(normalizedQuery);
  });

  const rank = { recommended: sortGroupsByRecommended, popular: sortGroupsByPopular, latest: sortGroupsByLatest }[sort];
  const visibleGroups = rank(candidates, chatNowMs, context);
  const openCount = filteredGroups.filter((room) => isGroupRecruiting(room, chatNowMs)).length;

  return (
    <>
      <CampusOpenChatListSection
        joinedRooms={joinedRooms}
        mutedGroupRoomIds={mutedGroupRoomIds}
        unreadGroupIds={unreadGroupIds}
        catFilter={catFilter}
        normalizedQuery={normalizedQuery}
        quickFilter={quickFilter}
        setQuickFilter={setQuickFilter}
        joinedDragHandlers={joinedDrag.handlers}
        openRoomChat={openRoomChat}
        myName={myName}
        myDoodleIdx={myDoodleIdx}
        myAvatarUrl={myAvatarUrl}
      />
      <div className="px-4 pt-4 pb-24 bg-[var(--kn-surface)]">
        <div className="pb-2.5 flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[15px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] truncate">
              {catFilter === 'すべて' ? 'グループ一覧' : catFilter}
            </h2>
            <span className="shrink-0 font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-muted)]">
              {visibleGroups.length}
            </span>
          </div>
          <select
            aria-label="グループの並び替え"
            value={sort}
            onChange={(event) => { void hapticLight(); setSort(event.target.value as GroupSort); }}
            className="kn-control shrink-0 bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] px-2 py-1 text-[12px] font-semibold"
          >
            <option value="recommended">おすすめ</option>
            <option value="popular">人気</option>
            <option value="latest">新着</option>
          </select>
        </div>
        <div
          role="group"
          aria-label="グループ表示フィルター"
          className="flex items-center gap-1 pb-2"
        >
          {([
            { id: 'all' as const, label: 'すべて' },
            { id: 'open' as const, label: openCount > 0 ? `募集中 ${openCount}` : '募集中' },
            { id: 'joined' as const, label: joinedRooms.length > 0 ? `参加中 ${joinedRooms.length}` : '参加中' },
          ]).map((opt) => {
            const active = quickFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  void hapticLight();
                  setQuickFilter(opt.id);
                }}
                className={`px-2.5 py-1 kn-control font-num text-[11px] whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap ${
                  active
                    ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)] font-bold'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] font-semibold hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {remoteUserId && !loaded ? (
          showGroupsSkeleton ? <SkeletonLoader variant="groups" /> : null
        ) : visibleGroups.length === 0 ? (
          <div className="py-6">
            <EmptyStateCard
              borderless
              icon="users"
              title={!normalizedQuery && quickFilter === 'all' && catFilter === 'すべて' ? 'まだグループがありません' : '一致するグループがありません'}
              action={
                (normalizedQuery || quickFilter !== 'all' || catFilter !== 'すべて') ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setQuickFilter('all');
                      setCatFilter('すべて');
                    }}
                    className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press smooth-tap"
                  >
                    フィルターをリセット
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="kn-recruit-list kn-koma-assemble">
            {visibleGroups.map(({ group: room, matchedTags }) => (
              <CampusGroupListItem
                key={room.id}
                room={room}
                showCategory={catFilter === 'すべて'}
                matchedTags={matchedTags}
                isPreviewRow={isGuest}
                mutedGroupRoomIds={mutedGroupRoomIds}
                unreadGroupIds={unreadGroupIds}
                chatNowMs={chatNowMs}
                myName={myName}
                myDoodleIdx={myDoodleIdx}
                myAvatarUrl={myAvatarUrl}
                canShare={canShare}
                onToast={onToast}
                handleJoinAndOpen={handleJoinAndOpen}
                openRoomChat={openRoomChat}
                requestShareGroupInvite={requestShareGroupInvite}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
