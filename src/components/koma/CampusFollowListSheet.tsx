'use client';

import React, { useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { UserAvatar } from '@/components/UserAvatar';
import {
  listCampusFollowsRemote,
  type CampusFollowUserItem,
  type FollowListKind,
} from '@/lib/campusFollowService';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

interface KnownFollowUserMeta {
  id: string;
  nickname: string;
  avatarUrl?: string | null;
  doodleIdx?: number;
  faculty?: string;
  grade?: string;
}

interface CampusFollowListSheetProps {
  open: boolean;
  targetUserId: string | null;
  targetName: string;
  initialKind: FollowListKind;
  currentUserId?: string | null;
  isGuest?: boolean;
  followingIds: Set<string>;
  knownUsers?: KnownFollowUserMeta[];
  onToggleFollow: (targetId: string) => Promise<void> | void;
  onClose: () => void;
}

export function CampusFollowListSheet({
  open,
  targetUserId,
  targetName,
  initialKind,
  currentUserId,
  isGuest = false,
  followingIds,
  knownUsers = [],
  onToggleFollow,
  onClose,
}: CampusFollowListSheetProps) {
  const [kind, setKind] = useState<FollowListKind>(initialKind);
  const [items, setItems] = useState<CampusFollowUserItem[]>([]);
  const [loading, setLoading] = useState(false);
  const sheet = useExpandableSheet({ onClose });

  useEffect(() => {
    if (open) setKind(initialKind);
  }, [open, initialKind]);

  useEffect(() => {
    if (!open || !targetUserId) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void listCampusFollowsRemote(targetUserId, kind, { isGuest })
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, targetUserId, kind, isGuest]);

  if (!open) return null;

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[75]')}>
        <div onClick={sheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[74dvh]')} max-w-[430px] mx-auto bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)]`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2.5 pb-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="w-9" />
              <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">
                {targetName}
              </h3>
              <button
                type="button"
                aria-label="閉じる"
                onClick={sheet.animateClose}
                className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-1 p-1 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
              {(
                [
                  { id: 'following' as const, label: 'フォロー中' },
                  { id: 'followers' as const, label: 'フォロワー' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={kind === tab.id}
                  onClick={() => setKind(tab.id)}
                  className={`py-1.5 rounded-[10px] text-[13px] font-bold transition-colors kn-press smooth-tap ${
                    kind === tab.id
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'text-[var(--kn-text-secondary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 safe-sheet-pb space-y-2 bg-[var(--kn-surface)]">
            {loading ? (
              <div className="py-1">
                <SkeletonLoader variant="followList" />
              </div>
            ) : items.length === 0 ? (
              <div className="py-12 text-center space-y-1">
                <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">
                  {kind === 'following' ? 'フォロー中のユーザーはいません' : 'フォロワーはまだいません'}
                </div>
              </div>
            ) : (
              items.map((person) => {
                const known = knownUsers.find((u) => u.id === person.id);
                const displayName = person.nickname.trim() || known?.nickname || '在学生';
                const displayAvatar = person.avatarUrl ?? known?.avatarUrl ?? undefined;
                const displayDoodle = person.doodleIdx ?? known?.doodleIdx ?? 0;
                const displayFaculty = person.faculty ?? known?.faculty;
                const displayGrade = person.grade ?? known?.grade;
                const isMe = Boolean(currentUserId && person.id === currentUserId);
                const isFollowing = followingIds.has(person.id) || person.isFollowingByMe;
                const meta = [displayFaculty, displayGrade].filter(Boolean).join(' · ');
                return (
                  <div
                    key={person.id}
                    className="flex items-center justify-between gap-3 py-2 border-b border-[var(--kn-border-subtle)] last:border-b-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar doodleIdx={displayDoodle} customPhotoUrl={displayAvatar} sizeClass="w-10 h-10 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">
                          {displayName}
                        </div>
                        {meta && (
                          <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                            {meta}
                          </div>
                        )}
                      </div>
                    </div>
                    {!isMe && (
                      <button
                        type="button"
                        onClick={() => void onToggleFollow(person.id)}
                        className={`px-3 py-1.5 kn-control text-[12px] font-bold whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap ${
                          isFollowing
                            ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)]'
                            : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                        }`}
                      >
                        {isFollowing ? 'フォロー中' : 'フォロー'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
