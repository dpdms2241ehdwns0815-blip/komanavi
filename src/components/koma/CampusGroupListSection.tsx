'use client';

import type React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import {
  buildDefaultCampusGroups,
  groupTopic,
  isGroupAutoArchived,
  rankCampusGroupsForStudent,
  type CampusGroupRoom,
  type GroupFilter,
} from '@/lib/campusGroups';
import type { UniversityName } from '@/types/komanavi';
import { CampusGroupListItem } from './CampusGroupListItem';
import { CampusOpenChatListItem } from './CampusOpenChatListItem';

type QuickFilter = 'all' | 'joined' | 'open';

interface CampusGroupListSectionProps {
  groups: CampusGroupRoom[];
  joinedRooms: CampusGroupRoom[];
  catFilter: GroupFilter;
  setCatFilter: (filter: GroupFilter) => void;
  quickFilter: QuickFilter;
  setQuickFilter: React.Dispatch<React.SetStateAction<QuickFilter>>;
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  reportedGroupIds: string[];
  uni: UniversityName;
  myFreeSlotLabels: string[];
  myInterestTags: string[];
  practice: boolean;
  remoteUserId?: string | null;
  canUseLocalDemoGroups: boolean;
  groupCatAnimClass: string;
  joinedDragHandlers: ReturnType<typeof useHorizontalDragScroll>['handlers'];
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

export function CampusGroupListSection({
  groups,
  joinedRooms,
  catFilter,
  setCatFilter,
  quickFilter,
  setQuickFilter,
  searchQuery,
  setSearchQuery,
  reportedGroupIds,
  uni,
  myFreeSlotLabels,
  myInterestTags,
  practice,
  remoteUserId,
  canUseLocalDemoGroups,
  groupCatAnimClass,
  joinedDragHandlers,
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
}: CampusGroupListSectionProps) {
  const filteredGroups =
    catFilter === 'すべて' ? groups : groups.filter((g) => groupTopic(g.category) === catFilter);
  const rankedGroups = rankCampusGroupsForStudent(filteredGroups, myFreeSlotLabels, myInterestTags);
  const isGuestPreview = IS_DEMO_SEED_ENABLED && !practice && !remoteUserId && !canUseLocalDemoGroups;
  const previewGroups = isGuestPreview
    ? rankCampusGroupsForStudent(
        buildDefaultCampusGroups(uni).filter((g) => catFilter === 'すべて' || groupTopic(g.category) === catFilter),
        myFreeSlotLabels,
        myInterestTags
      )
    : [];
  const baseVisibleGroups = isGuestPreview && rankedGroups.length === 0 ? previewGroups : rankedGroups;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleGroups = baseVisibleGroups.filter(({ group: room }) => {
    if (room.isBlinded || (room.reportCount ?? 0) >= 3 || reportedGroupIds.includes(room.id)) return false;
    if (quickFilter === 'joined' && !room.joined) return false;
    if (quickFilter === 'open') {
      const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
      const isFull = !unlimited && room.memberNames.length >= room.maxMembers && !room.joined;
      if (isFull || isGroupAutoArchived(room) || room.recruitmentClosed) return false;
    }
    if (!normalizedQuery) return true;
    const hay = `${room.title} ${room.description} ${room.campusSpot} ${room.scheduleLabel} ${room.category} ${room.hostName}`.toLowerCase();
    return hay.includes(normalizedQuery);
  });

  return (
      <div className={groupCatAnimClass}>
      {/* Joined Group Chats Quick Access Strip */}
      {joinedRooms.length > 0 && catFilter === 'すべて' && !normalizedQuery && quickFilter === 'all' && (
        <div className="mx-3.5 mt-3.5 px-3.5 sm:px-4 py-3 kn-section-card space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">参加中のグループ</span>
              <span className="font-num text-[12px] font-bold text-brand">{joinedRooms.length}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                void hapticLight();
                setQuickFilter('joined');
              }}
              className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
            >
              すべて見る
            </button>
          </div>
          <div
            {...joinedDragHandlers}
            className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing"
          >
            {joinedRooms.map((room) => (
              <CampusOpenChatListItem
                key={`joined-${room.id}`}
                room={room}
                myName={myName}
                myDoodleIdx={myDoodleIdx}
                myAvatarUrl={myAvatarUrl}
                openRoomChat={openRoomChat}
              />
            ))}
          </div>
        </div>
      )}

      <div className="mx-4 mt-3">
        <div className="pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="kn-h2 truncate">
              {catFilter === 'すべて' ? 'グループ一覧' : catFilter}
            </h2>
            <span className="shrink-0 font-num text-[12px] font-bold text-[var(--kn-text-secondary)]">
              {visibleGroups.length}
            </span>
          </div>
          <div className="relative shrink-0 -my-[6px] flex items-center text-[var(--kn-text-secondary)]">
            <select
              aria-label="グループ表示フィルター"
              value={quickFilter}
              onChange={(event) => setQuickFilter(event.target.value as typeof quickFilter)}
              className="min-h-[44px] appearance-none bg-transparent border-0 pl-2 pr-5 text-[12px] font-semibold text-right [text-align-last:right] cursor-pointer"
            >
              <option value="all">おすすめ</option>
              <option value="open">募集中のみ</option>
              <option value="joined">参加中{joinedRooms.length > 0 ? ` ${joinedRooms.length}` : ''}</option>
            </select>
            <AppIcon name="chevronDown" className="absolute right-0 w-[16px] h-[16px] pointer-events-none" />
          </div>
        </div>
        {isGuestPreview && (
          <p className="pb-2 text-[11px] text-[var(--kn-text-secondary)]">ログイン後に参加可</p>
        )}

        {remoteUserId && !loaded ? (
          showGroupsSkeleton ? <SkeletonLoader variant="groups" /> : null
        ) : visibleGroups.length === 0 ? (
          <div className="kn-section-card px-6 py-12 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-muted)]">
              <AppIcon name="users" className="w-5 h-5" />
            </div>
            <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{!normalizedQuery && quickFilter === 'all' && catFilter === 'すべて' ? 'まだグループがありません' : '一致するグループがありません'}</div>
            {(normalizedQuery || quickFilter !== 'all' || catFilter !== 'すべて') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setQuickFilter('all');
                  setCatFilter('すべて');
                }}
                className="mt-1 py-1 text-[12px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
              >
                フィルターをリセット
              </button>
            )}
          </div>
        ) : (
          <div className="kn-recruit-list">
            {visibleGroups.map(({ group: room, matchedTags }) => (
              <CampusGroupListItem
                key={room.id}
                room={room}
                matchedTags={matchedTags}
                isPreviewRow={isGuestPreview && rankedGroups.length === 0}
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
      </div>
  );
}
