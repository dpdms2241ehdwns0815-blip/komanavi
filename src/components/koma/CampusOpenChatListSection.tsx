'use client';

import type React from 'react';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import type { CampusGroupRoom, GroupFilter } from '@/lib/campusGroups';
import { CampusOpenChatListItem } from './CampusOpenChatListItem';

type QuickFilter = 'all' | 'joined' | 'open';

interface CampusOpenChatListSectionProps {
  joinedRooms: CampusGroupRoom[];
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
  );
}
