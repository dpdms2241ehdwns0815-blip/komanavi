import { GroupAvatarTile } from './GroupAvatarTile';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import { resolveKomaMemberAvatar as resolveCampusMemberAvatar, type KomaAvatarPeerHint } from '@/components/koma/komaShared';
import { formatLastConversationLabel, getCircleBadgeClass, isGroupAutoArchived, type CampusGroupRoom } from '@/lib/campusGroups';
import { hapticLight } from '@/lib/haptics';
import styles from './CampusGroupListItem.module.css';

interface CampusGroupListItemProps {
  room: CampusGroupRoom;
  matchedTags: string[];
  isPreviewRow: boolean;
  mutedGroupRoomIds: string[];
  unreadGroupIds?: Set<string> | readonly string[];
  chatNowMs: number;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  canShare: boolean;
  onToast?: (message: string) => void;
  handleJoinAndOpen: (room: CampusGroupRoom) => void;
  openRoomChat: (room: CampusGroupRoom) => void;
  requestShareGroupInvite: (room: CampusGroupRoom) => void;
}

function ParticipantAvatarStrip({
  memberNames,
  members,
  myName,
  myDoodleIdx,
  myAvatarUrl,
}: {
  memberNames: string[];
  members?: readonly KomaAvatarPeerHint[];
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
}) {
  if (memberNames.length === 0) return null;
  const shown = memberNames.slice(0, 5);
  const hasOverflow = memberNames.length >= 6;
  return (
    <div className="flex items-center gap-0.5 shrink-0" aria-label={`参加者 ${memberNames.length}名`}>
      {shown.map((m, idx) => {
        const av = resolveCampusMemberAvatar(m, myName, myDoodleIdx, myAvatarUrl, members);
        return (
          <div key={`${m}-${idx}`} className="shrink-0">
            <UserAvatar
              doodleIdx={av.doodleIdx}
              customPhotoUrl={av.photoUrl}
              sizeClass="w-[17px] h-[17px]"
            />
          </div>
        );
      })}
      {hasOverflow && (
        <span
          className={`text-[11px] font-bold tracking-[0.12em] pl-0.5 leading-none select-none shrink-0 ${styles.muted}`}
          aria-label={`ほか${memberNames.length - 5}名`}
        >
          ...
        </span>
      )}
    </div>
  );
}

export function CampusGroupListItem({
  room, matchedTags, isPreviewRow, mutedGroupRoomIds, unreadGroupIds, chatNowMs,
  myName, myDoodleIdx, myAvatarUrl, canShare, onToast, handleJoinAndOpen,
  openRoomChat, requestShareGroupInvite,
}: CampusGroupListItemProps) {
  const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
  const isFull = !unlimited && room.memberNames.length >= room.maxMembers && !room.joined;
  const archived = isGroupAutoArchived(room);
  const openScheduleCount = (room.schedules ?? []).filter((s) => s.status === 'open').length;
  const descriptionText = room.description?.trim() || room.aiSummaryHeadline?.trim() || room.scheduleLabel || '';

  return (
    <article
      onClick={() => {
        if (window.getSelection()?.toString()) return;
        void hapticLight();
        if (isPreviewRow) {
          onToast?.('大学アカウントにログインするとグループに参加できます');
          return;
        }
        handleJoinAndOpen(room);
      }}
      className={`py-4 transition-colors cursor-pointer flex items-start gap-2.5 kn-press komanavi-list-item ${styles.item}`}
    >
      <GroupAvatarTile
        memberNames={room.memberNames}
        members={room.members}
        category={room.category}
        coverImageUrl={room.coverImageUrl}
        myName={myName}
        myDoodleIdx={myDoodleIdx}
        myAvatarUrl={myAvatarUrl}
      />
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-start justify-between gap-2 min-w-0">
          <h3 className="min-w-0 text-[14px] font-bold tracking-[-0.015em] text-ink-primary leading-snug">
            <button type="button" className={`max-w-full text-left line-clamp-2 [overflow-wrap:anywhere] ${styles.title}`}>
              {room.title}
            </button>
          </h3>
          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
            {room.joined && !mutedGroupRoomIds.includes(room.id) && (unreadGroupIds instanceof Set ? unreadGroupIds.has(room.id) : Array.isArray(unreadGroupIds) && unreadGroupIds.includes(room.id)) && (
              <span className={`w-[7px] h-[7px] rounded-full shrink-0 ${styles.unread}`} aria-label="未読" />
            )}
            <span className={`font-num text-[11px] font-medium ${styles.secondary}`}>
              {formatLastConversationLabel(room, chatNowMs)}
            </span>
          </div>
        </div>
    
        {descriptionText && (
          <p className="text-[13px] text-ink-secondary leading-[1.45] line-clamp-1 [overflow-wrap:anywhere]">
            {descriptionText}
          </p>
        )}
    
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
            {room.recruitmentClosed ? (
              <span className={`text-[12px] font-semibold ${styles.secondary}`}>募集停止 ·</span>
            ) : room.joined ? (
              <span className={`text-[12px] font-semibold ${styles.danger}`}>参加中 ·</span>
            ) : archived ? (
              <span className={`text-[12px] font-semibold ${styles.secondary}`}>募集終了 ·</span>
            ) : isFull ? (
              <span className={`text-[12px] font-semibold ${styles.secondary}`}>満員 ·</span>
            ) : (
              <span className={`text-[12px] font-semibold ${styles.brand}`}>募集中 ·</span>
            )}
            {room.circleBadge?.label && (
              <span className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-0.5 kn-tag shrink-0 whitespace-nowrap`}>
                {room.circleBadge.label}
              </span>
            )}
          <span className={`font-num text-[12px] font-medium [overflow-wrap:anywhere] min-w-0 ${styles.secondary}`}>
              {room.campusSpot} · <span className="whitespace-nowrap">{(() => {
                const count = Math.max(room.memberNames.length, room.members?.length ?? 0, room.joined ? 1 : 0);
                return unlimited ? `${count}名` : `${count}/${room.maxMembers}名`;
              })()}</span>
              {openScheduleCount > 0 ? ` · 予定${openScheduleCount}` : ''}
            </span>
            {matchedTags.length > 0 && (
              <span className="text-[11px] font-semibold text-brand [overflow-wrap:anywhere]">
                #{matchedTags[0]}
              </span>
            )}
          </div>
    
          <div className="flex items-center gap-1.5 shrink-0">
            {room.joined && !isPreviewRow && !archived ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void hapticLight();
                  openRoomChat(room);
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full hover:opacity-85 transition-opacity smooth-tap"
              >
                <span className="crayon-green-badge px-3 py-1 kn-tag">トーク</span>
              </button>
            ) : (
              canShare && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestShareGroupInvite(room);
                  }}
                  aria-label="招待共有"
                  className={`w-[44px] h-[44px] -mr-2 rounded-full flex items-center justify-center smooth-tap ${styles.share}`}
                >
                  <AppIcon name="share" className="w-[30px] h-[30px] p-1 rounded-full bg-surface-subtle" />
                </button>
              )
            )}
          </div>
        </div>
    
        <div className="flex items-center justify-between gap-2 min-w-0">
          <ParticipantAvatarStrip
            memberNames={room.memberNames}
            members={room.members}
            myName={myName}
            myDoodleIdx={myDoodleIdx}
            myAvatarUrl={myAvatarUrl}
          />
          <span className={`text-[11px] text-right ml-auto leading-[1.35] [overflow-wrap:anywhere] min-w-0 ${styles.muted}`}>{room.scheduleLabel}</span>
        </div>
      </div>
    </article>
  );
}
