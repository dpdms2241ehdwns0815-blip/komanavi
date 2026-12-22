'use client';

import { GroupAvatarTile } from './GroupAvatarTile';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import { hapticLight } from '@/lib/haptics';

interface CampusOpenChatListItemProps {
  room: CampusGroupRoom;
  hasUnread?: boolean;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  openRoomChat: (room: CampusGroupRoom) => void;
}

export function CampusOpenChatListItem({
  room,
  hasUnread = false,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  openRoomChat,
}: CampusOpenChatListItemProps) {
  const memberCount = Math.max(room.memberNames.length, room.members?.length ?? 0, room.joined ? 1 : 0);
  return (
    <button
      type="button"
      onClick={() => {
        void hapticLight();
        openRoomChat(room);
      }}
      className="pl-2 pr-3 py-2 rounded-[16px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] flex items-center gap-2.5 shrink-0 max-w-[224px] text-left transition-colors kn-press smooth-tap"
    >
      <div className="relative shrink-0">
        <GroupAvatarTile
          memberNames={room.memberNames}
          members={room.members}
          category={room.category}
          coverImageUrl={room.coverImageUrl}
          myName={myName}
          myDoodleIdx={myDoodleIdx}
          myAvatarUrl={myAvatarUrl}
          compact
          showBadge={false}
        />
        {hasUnread && (
          <span
            aria-label="未読"
            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--kn-brand)] ring-2 ring-[var(--kn-surface-subtle)]"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-bold text-[var(--kn-text-primary)] leading-tight truncate">
          {room.title}
        </div>
        <div className="mt-0.5 font-num tabular-nums text-[11px] font-medium text-[var(--kn-text-muted)] leading-none truncate">
          {memberCount}名{hasUnread ? ' · 未読' : ''}
        </div>
      </div>
    </button>
  );
}
