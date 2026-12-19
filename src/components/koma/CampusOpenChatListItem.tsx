'use client';

import { GroupAvatarTile } from './GroupAvatarTile';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import { hapticLight } from '@/lib/haptics';

interface CampusOpenChatListItemProps {
  room: CampusGroupRoom;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  openRoomChat: (room: CampusGroupRoom) => void;
}

export function CampusOpenChatListItem({
  room,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  openRoomChat,
}: CampusOpenChatListItemProps) {
  return (
    <button
      type="button"
      onClick={() => {
        void hapticLight();
        openRoomChat(room);
      }}
      className="pl-1.5 pr-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:scale-[0.98] flex items-center gap-2 shrink-0 max-w-[290px] transition-colors smooth-tap"
    >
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
      <span className="text-[12px] font-semibold text-[var(--kn-text-primary)] truncate">{room.title}</span>
    </button>
  );
}
