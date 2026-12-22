'use client';

import type React from 'react';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import type { CampusGroupRoom, GroupFilter } from '@/lib/campusGroups';
import { CampusOpenChatListItem } from './CampusOpenChatListItem';

type QuickFilter = 'all' | 'joined' | 'open';

interface CampusOpenChatListSectionProps {
  joinedRooms: CampusGroupRoom[];
  mutedGroupRoomIds?: string[];
  unreadGroupIds?: Set<string> | readonly string[];
  catFilter: GroupFilter;
  normalizedQuery: string;
  quickFilter: QuickFilter;
  setQuickFilter: React.Dispatch<React.SetStateAction<QuickFilter>>;
  joinedDragHandlers: ReturnType<typeof useHorizontalDragScroll>['handlers'];
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  openRoomChat: (room: CampusGroupRoom) => void;
}

export function CampusOpenChatListSection({
  joinedRooms,
  mutedGroupRoomIds = [],
  unreadGroupIds,
  catFilter,
  normalizedQuery,
  quickFilter,
  setQuickFilter,
  joinedDragHandlers,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  openRoomChat,
}: CampusOpenChatListSectionProps) {
  if (!(joinedRooms.length > 0 && catFilter === 'すべて' && !normalizedQuery && quickFilter === 'all')) return null;

  return (
    <>
      <section className="px-4 pt-3.5 pb-4 bg-[var(--kn-surface)] space-y-2.5 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[13px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)]">参加中のグループ</span>
            <span className="font-num tabular-nums text-[12px] font-bold text-[var(--kn-brand)]">
              {joinedRooms.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              void hapticLight();
              setQuickFilter('joined');
            }}
            className="text-[12px] font-semibold text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] shrink-0 transition-colors kn-press smooth-tap"
          >
            すべて見る ›
          </button>
        </div>
        <div
          {...joinedDragHandlers}
          className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing"
        >
          {joinedRooms.map((room) => {
            const hasUnread =
              !mutedGroupRoomIds.includes(room.id) &&
              (unreadGroupIds instanceof Set
                ? unreadGroupIds.has(room.id)
                : Array.isArray(unreadGroupIds) && unreadGroupIds.includes(room.id));
            return (
              <CampusOpenChatListItem
                key={`joined-${room.id}`}
                room={room}
                hasUnread={hasUnread}
                myName={myName}
                myDoodleIdx={myDoodleIdx}
                myAvatarUrl={myAvatarUrl}
                openRoomChat={openRoomChat}
              />
            );
          })}
        </div>
      </section>
      <div className="kn-section-band" aria-hidden="true" />
    </>
  );
}
