import { GroupAvatarTile } from './GroupAvatarTile';
import { AppIcon } from '@/components/AppIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';
import { formatLastConversationLabel, getCircleBadgeClass, isGroupAutoArchived, type CampusGroupRoom } from '@/lib/campusGroups';
import { hapticLight } from '@/lib/haptics';
import styles from './CampusGroupListItem.module.css';

interface CampusGroupListItemProps {
  room: CampusGroupRoom;
  showCategory?: boolean;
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

export function CampusGroupListItem({
  room, showCategory = false, matchedTags, isPreviewRow, mutedGroupRoomIds, unreadGroupIds, chatNowMs,
  myName, myDoodleIdx, myAvatarUrl, canShare, onToast, handleJoinAndOpen,
  openRoomChat, requestShareGroupInvite,
}: CampusGroupListItemProps) {
  const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
  const memberCount = Math.max(room.memberNames.length, room.members?.length ?? 0, room.joined ? 1 : 0);
  const remaining = unlimited ? null : Math.max(0, room.maxMembers - memberCount);
  const isFull = !unlimited && remaining === 0 && !room.joined;
  const isAlmostFull = !unlimited && !room.joined && !room.recruitmentClosed && remaining !== null && remaining > 0 && remaining <= 2;
  const archived = isGroupAutoArchived(room);
  const openScheduleCount = (room.schedules ?? []).filter((s) => s.status === 'open').length;
  const rawDescription = room.description?.trim() || room.aiSummaryHeadline?.trim() || '';
  const descriptionText = rawDescription.replace(/\s+/g, ' ').trim();
  const capacityLabel = unlimited ? `${memberCount}名` : `${memberCount}/${room.maxMembers}名`;
  const hasUnread =
    room.joined &&
    !mutedGroupRoomIds.includes(room.id) &&
    (unreadGroupIds instanceof Set
      ? unreadGroupIds.has(room.id)
      : Array.isArray(unreadGroupIds) && unreadGroupIds.includes(room.id));

  const spotText = room.campusSpot?.trim() || '';
  const scheduleText = room.scheduleLabel?.trim() || '';

  const previewAvatars = room.memberNames.slice(0, 3).map((name) =>
    resolveKomaMemberAvatar(name, myName, myDoodleIdx, myAvatarUrl, room.members)
  );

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
      className={`transition-colors cursor-pointer flex items-start gap-3.5 kn-press komanavi-list-item ${styles.item}`}
    >
      <GroupAvatarTile
        memberNames={room.memberNames}
        members={room.members}
        category={room.category}
        coverImageUrl={room.coverImageUrl}
        myName={myName}
        myDoodleIdx={myDoodleIdx}
        myAvatarUrl={myAvatarUrl}
        sizeClass="w-[58px] h-[58px] rounded-[16px] bg-[var(--kn-surface-subtle)] ring-1 ring-inset ring-black/[0.05]"
      />

      <div className="flex-1 min-w-0">
        {/* Row 0: Quiet category + approval eyebrow & right-aligned relative time */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 truncate text-[11px] font-semibold text-[var(--kn-text-muted)]">
            {showCategory && <span className="text-[var(--kn-badge-blue-ink)] truncate">{room.category}</span>}
            {showCategory && room.joinApprovalRequired && <span aria-hidden="true">·</span>}
            {room.joinApprovalRequired && <span className="shrink-0">承認制</span>}
            {!showCategory && !room.joinApprovalRequired && room.hostName && (
              <span className="truncate">{room.hostName}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {hasUnread && (
              <span className={`w-[6px] h-[6px] rounded-full shrink-0 ${styles.unread}`} aria-label="未読" />
            )}
            <span className={`font-num tabular-nums text-[11px] font-medium whitespace-nowrap ${styles.muted}`}>
              {formatLastConversationLabel(room, chatNowMs)}
            </span>
          </div>
        </div>

        {/* Row 1: Crisp editorial title (up to 2 lines) */}
        <h3 className="mt-0.5 min-w-0 text-[15px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)] leading-[1.38]">
          <button type="button" className={`max-w-full text-left line-clamp-2 [overflow-wrap:anywhere] ${styles.title}`}>
            {room.title}
          </button>
        </h3>

        {/* Row 2: Scannable 2-line description */}
        {descriptionText && (
          <p className="mt-1 text-[13px] text-[var(--kn-text-secondary)] leading-[1.48] line-clamp-2 [overflow-wrap:anywhere]">
            {descriptionText}
          </p>
        )}

        {/* Row 3: Location & Schedule */}
        {(spotText || scheduleText) && (
          <div className={`mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-[1.42] ${styles.muted}`}>
            {spotText && (
              <span className="inline-flex items-center gap-1 min-w-0">
                <AppIcon name="pinOutline" className="w-3.5 h-3.5 shrink-0 opacity-75" />
                <span className="break-words">{spotText}</span>
              </span>
            )}
            {spotText && scheduleText && (
              <span aria-hidden="true" className="opacity-45">·</span>
            )}
            {scheduleText && (
              <span className="break-words">{scheduleText}</span>
            )}
          </div>
        )}

        {/* Row 4: Status badge + overlapping member avatars + capacity + quiet action */}
        <div className="mt-2.5 flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
            {room.recruitmentClosed ? (
              <span className="inline-flex items-center px-2 py-[3px] rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-bold leading-none text-[var(--kn-text-muted)] shrink-0 whitespace-nowrap">
                募集停止
              </span>
            ) : room.joined ? (
              <span className="inline-flex items-center px-2 py-[3px] rounded-md bg-[var(--kn-badge-green-bg)] text-[11px] font-bold leading-none text-[var(--kn-badge-green-ink)] shrink-0 whitespace-nowrap">
                参加中
              </span>
            ) : archived ? (
              <span className="inline-flex items-center px-2 py-[3px] rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-bold leading-none text-[var(--kn-text-muted)] shrink-0 whitespace-nowrap">
                募集終了
              </span>
            ) : isFull ? (
              <span className="inline-flex items-center px-2 py-[3px] rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-bold leading-none text-[var(--kn-text-muted)] shrink-0 whitespace-nowrap">
                満員
              </span>
            ) : isAlmostFull ? (
              <span className="inline-flex items-center px-2 py-[3px] rounded-md bg-[var(--kn-badge-amber-bg)] text-[11px] font-bold leading-none text-[var(--kn-badge-amber-ink)] font-num tabular-nums shrink-0 whitespace-nowrap">
                あと{remaining}名
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-[3px] rounded-md bg-[var(--kn-badge-blue-bg)] text-[11px] font-bold leading-none text-[var(--kn-badge-blue-ink)] shrink-0 whitespace-nowrap">
                募集中
              </span>
            )}

            <div className="inline-flex items-center gap-1.5 shrink-0">
              {previewAvatars.length > 0 && (
                <div className="flex items-center -space-x-1.5 shrink-0" aria-hidden="true">
                  {previewAvatars.map((av, idx) => (
                    <span
                      key={idx}
                      className="rounded-full ring-[1.5px] ring-[var(--kn-surface)] inline-flex"
                    >
                      <UserAvatar
                        doodleIdx={av.doodleIdx}
                        customPhotoUrl={av.photoUrl}
                        sizeClass="w-[18px] h-[18px]"
                      />
                    </span>
                  ))}
                </div>
              )}
              <span className={`font-num tabular-nums text-[12px] font-semibold whitespace-nowrap ${styles.secondary}`}>
                {capacityLabel}
              </span>
            </div>

            {openScheduleCount > 0 && (
              <span className={`font-num text-[11px] font-semibold whitespace-nowrap ${styles.muted}`}>
                予定{openScheduleCount}件
              </span>
            )}

            {room.circleBadge?.label && (
              <span className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-[3px] rounded-md text-[11px] font-semibold leading-none shrink-0 whitespace-nowrap`}>
                {room.circleBadge.label}
              </span>
            )}

            {matchedTags.length > 0 && (
              <span className="text-[11px] font-semibold text-[var(--kn-link)] whitespace-nowrap">
                #{matchedTags[0]}
              </span>
            )}
          </div>

          <div className="flex items-center shrink-0">
            {room.joined && !isPreviewRow && !archived ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void hapticLight();
                  openRoomChat(room);
                }}
                className="inline-flex min-h-[36px] items-center justify-center px-3.5 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[12px] font-bold whitespace-nowrap hover:bg-[var(--kn-surface-hover)] transition-colors kn-press smooth-tap"
              >
                トーク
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
                  className={`w-9 h-9 min-w-[36px] min-h-[36px] -mr-1.5 rounded-full flex items-center justify-center transition-colors kn-press smooth-tap ${styles.share}`}
                >
                  <AppIcon name="share" className="w-[16px] h-[16px]" />
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
