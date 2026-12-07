'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  CAMPUS_GROUP_CATEGORIES,
  MANNER_FEEDBACK_OPTIONS,
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  applyMannerFeedback,
  buildDefaultCampusGroups,
  formatArchiveStatus,
  formatLastConversationLabel,
  getCircleBadgeClass,
  isGroupAutoArchived,
  loadCampusGroups,
  loadClubExtrasMap,
  mergeClubExtras,
  rankCampusGroupsForStudent,
  saveCampusGroups,
  saveClubExtrasMap,
  validateCampusGroupDraft,
  type CampusGroupCategory,
  type CampusGroupGenderPolicy,
  type CampusGroupRoom,
  type CampusOpenChatMessage,
  type CircleBadgeConfig,
  type CircleBadgeTone,
  type ClubBoardPost,
  type ClubExtrasData,
  type ClubMeetupSchedule,
  type ClubMemberRole,
  type ClubPoll,
  type MannerFeedbackId,
} from '@/lib/campusGroups';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { ClubDetailView } from '@/components/koma/ClubDetailView';
import { ClubManagerModal } from '@/components/koma/ClubManagerModal';
import { ScheduleFormFields } from '@/components/koma/ScheduleFormFields';
import type { KomaProfile } from '@/types/komanavi';
import {
  campusGroupError,
  fetchCampusGroupMessages,
  fetchCampusGroups,
  updateCampusGroup,
  uploadGroupCoverImage,
} from '@/lib/campusGroupService';
import { supabase } from '@/lib/supabase';
import { hapticLight } from '@/lib/haptics';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar as resolveCampusMemberAvatar } from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { generateQaGroupMemberReply } from '@/lib/qaLiveSimulation';
import type { UniversityName } from '@/types/komanavi';

const GROUP_CATEGORY_SHORT_LABEL: Record<CampusGroupCategory, string> = {
  '勉強・試験': '勉強',
  '就活・ゼミ': '就活',
  'ごはん・カフェ': 'カフェ',
  '交流': '交流',
  'スポーツ・運動': '運動',
  '留学・語学': '語学',
  'プログラミング・制作': '制作',
  'ゲーム・エンタメ': 'ゲーム',
  '音楽・アート': '音楽',
  '趣味・サークル': '趣味',
  '空きコマ': '空き',
};

function GroupAvatarTile({
  memberNames,
  category,
  coverImageUrl,
  myName,
  myDoodleIdx,
  compact = false,
  showBadge = true,
}: {
  memberNames: string[];
  category: CampusGroupCategory;
  coverImageUrl?: string | null;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  compact?: boolean;
  showBadge?: boolean;
}) {
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => {
    setCoverFailed(false);
  }, [coverImageUrl]);

  // Never use a member's uploaded profile photo as a group's default cover thumbnail
  const avatars = memberNames
    .slice(0, 4)
    .map((m) => resolveCampusMemberAvatar(m, myName, myDoodleIdx, null));
  const badge = GROUP_CATEGORY_SHORT_LABEL[category] ?? 'グループ';
  const hasCover = Boolean(coverImageUrl && !coverFailed);

  const frameCls = compact
    ? 'relative w-9 h-9 rounded-xl bg-[#F4F4F5] border border-[#E6E6EA] overflow-hidden shrink-0 flex items-center justify-center'
    : 'relative w-16 h-16 rounded-[18px] bg-[#F4F4F5] border border-[#E6E6EA] overflow-hidden shrink-0 flex items-center justify-center';

  return (
    <div className={frameCls}>
      {hasCover && coverImageUrl ? (
        <Image
          src={coverImageUrl}
          alt={`${category} グループ代表画像`}
          fill
          sizes={compact ? '36px' : '64px'}
          className="object-cover"
          onError={() => setCoverFailed(true)}
        />
      ) : (
        <div className={`w-full h-full flex items-center justify-center ${compact ? 'p-0.5' : 'p-1.5'}`}>
          {avatars.length <= 1 ? (
            <UserAvatar
              doodleIdx={avatars[0]?.doodleIdx ?? myDoodleIdx}
              sizeClass={compact ? 'w-7 h-7' : 'w-11 h-11'}
            />
          ) : avatars.length === 2 ? (
            <div className="relative w-full h-full">
              <div className="absolute top-0.5 left-0.5 rounded-full ring-2 ring-[#F4F4F5]">
                <UserAvatar
                  doodleIdx={avatars[0].doodleIdx}
                  sizeClass={compact ? 'w-5 h-5' : 'w-8 h-8'}
                />
              </div>
              <div className="absolute bottom-0.5 right-0.5 rounded-full ring-2 ring-[#F4F4F5]">
                <UserAvatar
                  doodleIdx={avatars[1].doodleIdx}
                  sizeClass={compact ? 'w-5 h-5' : 'w-8 h-8'}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-0.5 place-items-center w-full h-full">
              {avatars.slice(0, 4).map((av, idx) => (
                <UserAvatar
                  key={idx}
                  doodleIdx={av.doodleIdx}
                  sizeClass={compact ? 'w-3.5 h-3.5' : 'w-6 h-6'}
                />
              ))}
            </div>
          )}
        </div>
      )}
      {showBadge && !compact && (
        <span className="absolute top-1 left-1 px-1.5 py-[1px] rounded-md bg-[#111111]/85 text-[#FFFFFF] text-[9px] font-bold leading-tight tracking-tight">
          {badge}
        </span>
      )}
    </div>
  );
}

function ParticipantAvatarStrip({
  memberNames,
  myName,
  myDoodleIdx,
  myAvatarUrl,
}: {
  memberNames: string[];
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
}) {
  if (memberNames.length === 0) return null;
  const shown = memberNames.slice(0, 5);
  const hasOverflow = memberNames.length >= 6;
  return (
    <div className="flex items-center gap-1 min-w-0" aria-label={`参加者 ${memberNames.length}名`}>
      {shown.map((m, idx) => {
        const av = resolveCampusMemberAvatar(m, myName, myDoodleIdx, myAvatarUrl);
        return (
          <div key={`${m}-${idx}`} className="shrink-0">
            <UserAvatar
              doodleIdx={av.doodleIdx}
              customPhotoUrl={av.photoUrl}
              sizeClass="w-5 h-5"
            />
          </div>
        );
      })}
      {hasOverflow && (
        <span
          className="text-[11px] font-bold text-[#71717A] tracking-[0.12em] pl-0.5 leading-none select-none shrink-0"
          aria-label={`ほか${memberNames.length - 5}名`}
        >
          ...
        </span>
      )}
    </div>
  );
}

export function getPastelMannerTempBadgeClass(_score: number): string {
  // Clean editorial monochrome ink typography across all activity levels (no loud blue/red badges)
  return 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]';
}

interface CampusGroupsAndOpenChatProps {
  uni: UniversityName;
  userId?: string | null;
  isMasterUser?: boolean;
  practice?: boolean;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  myFreeSlotLabels?: string[];
  myInterestTags?: string[];
  komaProfiles?: KomaProfile[];
  externalOpenCreateSignal?: number;
  externalOpenRoomId?: string | null;
  externalCloseModalsSignal?: number;
  onClearExternalRoomId?: () => void;
  onRegisterRefresh?: (fn: (() => Promise<void>) | null) => void;
  onShareGroupCard?: (room: CampusGroupRoom) => void;
  onToast?: (msg: string) => void;
}

export function CampusGroupsAndOpenChat({
  uni,
  userId,
  isMasterUser = false,
  practice = false,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx = 0,
  myAvatarUrl = null,
  myFreeSlotLabels = [],
  myInterestTags = [],
  komaProfiles = [],
  externalOpenCreateSignal = 0,
  externalOpenRoomId = null,
  externalCloseModalsSignal = 0,
  onClearExternalRoomId,
  onRegisterRefresh,
  onShareGroupCard,
  onToast,
}: CampusGroupsAndOpenChatProps) {
  const remoteUserId = !practice && supabase ? userId : null;
  const canUseLocalDemoGroups = isMasterUser || (IS_DEMO_SEED_ENABLED && !remoteUserId);
  const [localGroups, setLocalGroups] = useState<CampusGroupRoom[]>(() => {
    if (practice) return buildDefaultCampusGroups(uni);
    if (canUseLocalDemoGroups) {
      const stored = loadCampusGroups(uni);
      return stored.length > 0 ? stored : buildDefaultCampusGroups(uni);
    }
    return [];
  });
  const [remoteGroups, setRemoteGroups] = useState<CampusGroupRoom[]>([]);
  const [remoteMessages, setRemoteMessages] = useState<{ groupId: string; messages: CampusOpenChatMessage[] } | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [catFilter, setCatFilter] = useState<'すべて' | CampusGroupCategory>('すべて');
  const [quickFilter, setQuickFilter] = useState<'all' | 'joined' | 'open'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  useEffect(() => {
    const scroller = rootRef.current?.closest('[data-campus-feed-scroll]');
    if (!scroller) return;
    let anchor = scroller.scrollTop;
    const onScroll = () => {
      const position = scroller.scrollTop;
      if (position <= 8) {
        setToolsHidden(false);
        anchor = position;
      } else if (Math.abs(position - anchor) >= 20) {
        setToolsHidden(position > anchor);
        anchor = position;
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [detailRoomId, setDetailRoomId] = useState<string | null>(null);
  const [managerRoomId, setManagerRoomId] = useState<string | null>(null);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [groupInviteOpen, setGroupInviteOpen] = useState(false);
  const [groupInviteQuery, setGroupInviteQuery] = useState('');
  const [groupInviteSelectedIds, setGroupInviteSelectedIds] = useState<string[]>([]);
  const chatDrawerAsideRef = useRef<HTMLElement | null>(null);
  const chatDrawerBackdropRef = useRef<HTMLDivElement | null>(null);
  const chatSwipeRef = useRef<{ x: number; y: number; dx: number; t0: number; active: boolean; dragging: boolean }>({
    x: 0,
    y: 0,
    dx: 0,
    t0: 0,
    active: false,
    dragging: false,
  });
  const drawerSwipeRef = useRef<{ x: number; y: number; dx: number; t0: number; active: boolean; dragging: boolean }>({
    x: 0,
    y: 0,
    dx: 0,
    t0: 0,
    active: false,
    dragging: false,
  });
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatToolModal, setChatToolModal] = useState<'schedule' | 'lightning' | 'poll' | 'notice' | null>(null);
  const [toolSchTitle, setToolSchTitle] = useState('');
  const [toolSchMonth, setToolSchMonth] = useState('12月');
  const [toolSchDay, setToolSchDay] = useState('10');
  const [toolSchWeekday, setToolSchWeekday] = useState('木');
  const [toolSchTime, setToolSchTime] = useState('13:00〜14:30（3限）');
  const [toolSchLoc, setToolSchLoc] = useState('');
  const [toolSchMax, setToolSchMax] = useState(6);
  const [toolPollQ, setToolPollQ] = useState('');
  const [toolPollOpts, setToolPollOpts] = useState<string[]>(['', '', '']);
  const [toolNoticeDraft, setToolNoticeDraft] = useState('');
  const [clubExtrasMap, setClubExtrasMap] = useState<Record<string, ClubExtrasData>>(() =>
    practice ? {} : loadClubExtrasMap(uni)
  );
  const [chatDraft, setChatDraft] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [showMannerPicker, setShowMannerPicker] = useState(false);
  const [showCoverSettings, setShowCoverSettings] = useState(false);
  const [newApprovalRequired, setNewApprovalRequired] = useState(false);
  const [newTargetCondition, setNewTargetCondition] = useState('');
  const [newCircleBadgeEnabled, setNewCircleBadgeEnabled] = useState(false);
  const [newCircleBadgeLabel, setNewCircleBadgeLabel] = useState('新歓中');
  const [newCircleBadgeTone, setNewCircleBadgeTone] = useState<CircleBadgeTone>('green');

  // Create form state (default mixed_3plus with capacity >= 3; 2-person mixed forbidden)
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState<CampusGroupCategory>('勉強・試験');
  const [newSpot, setNewSpot] = useState('');
  const [newSchedule, setNewSchedule] = useState('');
  const [newPolicy, setNewPolicy] = useState<CampusGroupGenderPolicy>('mixed_3plus');
  const [newMaxMembers, setNewMaxMembers] = useState<number>(6);
  const [newUnlimited, setNewUnlimited] = useState<boolean>(false);
  const [newCoverImageUrl, setNewCoverImageUrl] = useState<string | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [roomCoverUploading, setRoomCoverUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const catDrag = useHorizontalDragScroll();
  const subFilterDrag = useHorizontalDragScroll();
  const createSheet = useExpandableSheet({ onClose: () => setCreateOpen(false) });
  const chatToolSheet = useExpandableSheet({ onClose: () => setChatToolModal(null) });
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    if (practice) return;
    const stored = loadCampusGroups(uni);
    if (canUseLocalDemoGroups) {
      setLocalGroups(stored.length > 0 ? stored : buildDefaultCampusGroups(uni));
    } else {
      setLocalGroups(stored.map((group) => ({ ...group, archived: true, joined: false })));
    }
  }, [canUseLocalDemoGroups, practice, uni]);

  const manualRefreshGroups = async () => {
    if (!remoteUserId) {
      if (!practice) {
        const stored = loadCampusGroups(uni);
        if (canUseLocalDemoGroups) {
          setLocalGroups(stored.length > 0 ? stored : buildDefaultCampusGroups(uni));
        } else {
          setLocalGroups(stored.map((group) => ({ ...group, archived: true, joined: false })));
        }
      }
      return;
    }
    const controller = new AbortController();
    try {
      const incoming = await fetchCampusGroups(uni, remoteUserId, controller.signal);
      setRemoteGroups((previous) => {
        const outsideList = previous.find(
          (room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id)
        );
        return outsideList ? [...incoming, outsideList] : incoming;
      });
      setGroupError(null);
      if (activeRoomId && incoming.some((r) => r.id === activeRoomId)) {
        const msgs = await fetchCampusGroupMessages(activeRoomId, remoteUserId, controller.signal);
        setRemoteMessages({ groupId: activeRoomId, messages: msgs });
        setChatError(null);
      }
    } catch (error) {
      const msg = campusGroupError(error);
      setGroupError(msg);
      onToast?.(msg);
    } finally {
      setLoaded(true);
    }
  };

  const manualRefreshRef = useRef(manualRefreshGroups);
  manualRefreshRef.current = manualRefreshGroups;

  useEffect(() => {
    onRegisterRefresh?.(() => manualRefreshRef.current());
    return () => onRegisterRefresh?.(null);
  }, [onRegisterRefresh]);

  useEffect(() => {
    if (!remoteUserId) return;
    let request: AbortController | undefined;
    const refresh = async () => {
      if (document.hidden || request) return;
      const current = new AbortController();
      request = current;
      try {
        const incoming = await fetchCampusGroups(uni, remoteUserId, current.signal);
        if (current.signal.aborted) return;
        setRemoteGroups((previous) => {
          const outsideList = previous.find((room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id));
          return outsideList ? [...incoming, outsideList] : incoming;
        });
        setGroupError(null);
      } catch (error) {
        if (!current.signal.aborted) setGroupError(campusGroupError(error));
      } finally {
        request = undefined;
        if (!current.signal.aborted) setLoaded(true);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, activeRoomId ? 9_000 : 35_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [activeRoomId, refreshKey, remoteUserId, uni]);

  const currentRemoteRoomId = remoteGroups.some((group) => group.id === activeRoomId) ? activeRoomId : null;
  useEffect(() => {
    if (!remoteUserId || !currentRemoteRoomId) return;
    const controller = new AbortController();
    let loading = false;
    const refresh = async () => {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const messages = await fetchCampusGroupMessages(currentRemoteRoomId, remoteUserId, controller.signal);
        if (!controller.signal.aborted) {
          setRemoteMessages({ groupId: currentRemoteRoomId, messages });
          setChatError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) setChatError(campusGroupError(error));
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 6_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [currentRemoteRoomId, refreshKey, remoteUserId]);

  useEffect(() => {
    if (externalOpenCreateSignal > 0) {
      setFormError(null);
      setCreateOpen(true);
    }
  }, [externalOpenCreateSignal]);

  useEffect(() => {
    if (!practice) {
      setClubExtrasMap(loadClubExtrasMap(uni));
    }
  }, [practice, uni]);

  useEffect(() => {
    if (externalCloseModalsSignal > 0) {
      setCreateOpen(false);
      setActiveRoomId(null);
      setDetailRoomId(null);
      setManagerRoomId(null);
      setChatDrawerOpen(false);
      setChatToolModal(null);
      setShowCoverSettings(false);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  useEffect(() => {
    setShowCoverSettings(false);
    setShowMannerPicker(false);
    setChatSearchOpen(false);
    setChatSearchQuery('');
    setChatDrawerOpen(false);
    setChatToolModal(null);
  }, [activeRoomId]);

  useEffect(() => {
    if (!externalOpenRoomId) return;
    const localHit = localGroups.find((g) => g.id === externalOpenRoomId);
    if (localHit) {
      setDetailRoomId(localHit.id);
      onClearExternalRoomId?.();
      return;
    }
    if (!remoteUserId) {
      const previewHit = IS_DEMO_SEED_ENABLED
        ? buildDefaultCampusGroups(uni).find((g) => g.id === externalOpenRoomId)
        : undefined;
      if (previewHit) {
        if (canUseLocalDemoGroups) {
          setLocalGroups((prev) => (prev.some((g) => g.id === previewHit.id) ? prev : [previewHit, ...prev]));
          setDetailRoomId(previewHit.id);
        } else {
          onToast?.('大学アカウントにログインすると関連グループチャットに参加できます');
        }
      }
      onClearExternalRoomId?.();
      return;
    }
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(externalOpenRoomId)) {
      onToast?.('この関連グループチャットは現在表示できません');
      onClearExternalRoomId?.();
      return;
    }
    const controller = new AbortController();
    void fetchCampusGroups(uni, remoteUserId, controller.signal, externalOpenRoomId).then(([room]) => {
      if (controller.signal.aborted) return;
      if (!room) {
        onToast?.('この募集は見つかりませんでした。');
      } else {
        setRemoteGroups((previous) => previous.some((item) => item.id === room.id) ? previous : [...previous, room]);
        setDetailRoomId(room.id);
      }
      onClearExternalRoomId?.();
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        onToast?.(campusGroupError(error));
        onClearExternalRoomId?.();
      }
    });
    return () => controller.abort();
  }, [canUseLocalDemoGroups, externalOpenRoomId, localGroups, onClearExternalRoomId, onToast, remoteUserId, uni]);

  useOverlayLock(Boolean(managerRoomId), () => setManagerRoomId(null));
  useOverlayLock(Boolean(activeRoomId), () => setActiveRoomId(null));
  useOverlayLock(Boolean(detailRoomId), () => setDetailRoomId(null));
  useOverlayLock(createOpen, () => setCreateOpen(false));

  const persist = (next: CampusGroupRoom[]) => {
    setLocalGroups(next);
    if (!practice) {
      saveCampusGroups(uni, next);
    }
  };
  const groups = [...remoteGroups, ...localGroups].map((room) =>
    mergeClubExtras(room, clubExtrasMap[room.id])
  );
  const selectedRoom = activeRoomId ? groups.find((g) => g.id === activeRoomId) ?? null : null;
  const activeRoom = selectedRoom && remoteMessages?.groupId === selectedRoom.id
    ? mergeClubExtras({ ...selectedRoom, messages: remoteMessages.messages }, clubExtrasMap[selectedRoom.id])
    : selectedRoom;
  const detailRoom = detailRoomId ? groups.find((g) => g.id === detailRoomId) ?? null : null;
  const managerRoom = managerRoomId ? groups.find((g) => g.id === managerRoomId) ?? null : null;

  const updateClubExtras = (
    groupId: string,
    updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData
  ) => {
    const baseRoom = groups.find((g) => g.id === groupId);
    if (!baseRoom) return;
    const current = clubExtrasMap[groupId] ?? {};
    const nextEntry = updater(current, baseRoom);
    const isRemoteUuid = Boolean(remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(groupId));

    if (isRemoteUuid) {
      const { myClubProfile, interestedByMe, interestCount, ...sharedPatch } = nextEntry;
      const personalEntry: ClubExtrasData = {
        ...(myClubProfile !== undefined ? { myClubProfile } : {}),
        ...(interestedByMe !== undefined ? { interestedByMe } : {}),
        ...(interestCount !== undefined ? { interestCount } : {}),
      };
      setClubExtrasMap((prev) => {
        const nextMap = { ...prev, [groupId]: personalEntry };
        if (!practice) saveClubExtrasMap(uni, nextMap);
        return nextMap;
      });
      if (Object.keys(sharedPatch).length > 0) {
        setRemoteGroups((prev) =>
          prev.map((r) => (r.id === groupId ? mergeClubExtras(r, sharedPatch) : r))
        );
        void updateCampusGroup('update_extras', groupId, sharedPatch as Record<string, unknown>).catch(() => {
          // Non-fatal: periodic fetchCampusGroups reconciles remote state
        });
      }
      return;
    }

    setClubExtrasMap((prev) => {
      const nextMap = { ...prev, [groupId]: nextEntry };
      if (!practice) saveClubExtrasMap(uni, nextMap);
      return nextMap;
    });
  };

  const isClubManager = (room: CampusGroupRoom | null): boolean => {
    if (!room || !room.joined) return false;
    if (isMasterUser || room.isHost) return true;
    const myNick = (room.myClubProfile?.nickname || myName.trim()).trim();
    return (room.members ?? []).some(
      (m) => (m.role === 'manager' || m.role === 'sub_manager') && myNick && m.name === myNick
    );
  };

  const activeRoomKey = activeRoom?.id ?? null;
  const activeRoomMsgCount = activeRoom?.messages.length ?? 0;

  useEffect(() => {
    if (!activeRoomKey) return;
    chatEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [activeRoomKey, activeRoomMsgCount]);

  const filteredGroups =
    catFilter === 'すべて' ? groups : groups.filter((g) => g.category === catFilter);
  const rankedGroups = rankCampusGroupsForStudent(filteredGroups, myFreeSlotLabels, myInterestTags);
  const canShare = Boolean(onShareGroupCard);

  const performRemoteAction = async (
    action: Parameters<typeof updateCampusGroup>[0],
    groupId: string,
    input: Parameters<typeof updateCampusGroup>[2],
    onSuccess: () => void,
    initialExtras?: ClubExtrasData
  ) => {
    if (!remoteUserId || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setActionError(null);
    try {
      await updateCampusGroup(action, groupId, input);
      if (action === 'create' && initialExtras && Object.keys(initialExtras).length > 0) {
        try {
          await updateCampusGroup('update_extras', groupId, initialExtras as Record<string, unknown>);
        } catch {
          // Non-fatal fallback: client also mirrors shared extras locally below
        }
      }
      try {
        const [room] = await fetchCampusGroups(uni, remoteUserId, undefined, groupId);
        if (room) {
          const hydratedRoom = initialExtras ? mergeClubExtras(room, initialExtras) : room;
          setRemoteGroups((previous) => {
            const exists = previous.some((item) => item.id === groupId);
            if (action === 'create' || !exists) {
              return [hydratedRoom, ...previous.filter((item) => item.id !== groupId)];
            }
            return previous.map((item) => (item.id === groupId ? hydratedRoom : item));
          });
        }
        if (action === 'send' || action === 'check_in' || action === 'join') {
          const controller = new AbortController();
          const freshMessages = await fetchCampusGroupMessages(groupId, remoteUserId, controller.signal);
          setRemoteMessages({ groupId, messages: freshMessages });
          setChatError(null);
        }
      } catch (error) {
        setGroupError(campusGroupError(error));
      }
      onSuccess();
      setRefreshKey((key) => key + 1);
    } catch (error) {
      const message = campusGroupError(error);
      if (action === 'create') setFormError(message);
      else {
        setActionError(message);
        onToast?.(message);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSelectCreateCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setCoverUploading(true);
    try {
      const result = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setNewCoverImageUrl(result.url);
      onToast?.('代表画像を設定しました');
    } finally {
      setCoverUploading(false);
    }
  };

  const handleUpdateRoomCover = async (room: CampusGroupRoom, file: File | null) => {
    if (!isClubManager(room) || isGroupAutoArchived(room)) {
      onToast?.('代表画像の変更はマネージャーのみ行えます');
      return;
    }
    setRoomCoverUploading(true);
    try {
      let nextCoverUrl = '';
      if (file) {
        const uploaded = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
        if (!uploaded.ok) {
          setActionError(uploaded.error);
          onToast?.(uploaded.error);
          return;
        }
        nextCoverUrl = uploaded.url;
      }

      if (remoteUserId && currentRemoteRoomId === room.id) {
        await performRemoteAction(
          'update_cover',
          room.id,
          { cover_image_url: nextCoverUrl },
          () => {
            setShowCoverSettings(false);
            onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像をデフォルトに戻しました');
          }
        );
        return;
      }

      const next = groups.map((g) =>
        g.id === room.id ? { ...g, coverImageUrl: nextCoverUrl || null } : g
      );
      persistLocalOnly(next);
      setShowCoverSettings(false);
      onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像をデフォルトに戻しました');
    } finally {
      setRoomCoverUploading(false);
    }
  };

  const handleSafetyCheckIn = (roomId: string) => {
    if (remoteUserId) {
      void performRemoteAction('check_in', roomId, { message_id: crypto.randomUUID() }, () => onToast?.('安全チェックインを記録しました'));
      return;
    }
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            safetyCheckedIn: true,
            messages: [
              ...g.messages,
              {
                id: `safe_${Date.now()}`,
                senderName: '安全チェックイン',
                senderMeta: 'システム',
                text: `${myName.trim() || 'あなた'}さんが無事合流チェックインを完了しました。`,
                time: 'たった今',
              },
            ],
          }
        : g
    );
    persistLocalOnly(next);
    onToast?.('安全チェックインを記録しました');
  };

  const handleRateManner = (roomId: string, feedbackId: MannerFeedbackId) => {
    void hapticLight();
    const opt = MANNER_FEEDBACK_OPTIONS.find((o) => o.id === feedbackId);
    if (remoteUserId) {
      void performRemoteAction('rate', roomId, { feedback_code: feedbackId }, () => {
        setShowMannerPicker(false);
        onToast?.(`匿名フィードバック「${opt?.label || ''}」を反映しました`);
      });
      return;
    }
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            ratedByMe: true,
            hostTrustTemp: applyMannerFeedback(g.hostTrustTemp, feedbackId),
          }
        : g
    );
    persistLocalOnly(next);
    setShowMannerPicker(false);
    onToast?.(`匿名フィードバック「${opt?.label || ''}」を反映しました`);
  };

  const myDisplayTag = `${myName.trim() || 'あなた'}（${myFaculty ? myFaculty.slice(0, 3) : '在学生'}${myYear ? myYear.slice(0, 1) : ''}）`;
  const persistLocalOnly = (nextAll: CampusGroupRoom[]) => {
    persist(nextAll.filter((g) => !remoteGroups.some((rg) => rg.id === g.id)));
  };

  const applyJoinClubUpdates = (room: CampusGroupRoom) => {
    const nick = myName.trim() || 'あなた';
    const memberTag = `${nick}（${myFaculty ? myFaculty.slice(0, 3) : '在学生'}${myYear ? myYear.slice(0, 1) : ''}）`;
    const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
    const nowTime = 'たった今';

    updateClubExtras(room.id, (prev, base) => {
      const existingMembers = prev.members ?? base.members ?? [];
      const alreadyMem = existingMembers.some((m) => m.name === nick);
      const nextMembers = alreadyMem
        ? existingMembers
        : [
            ...existingMembers,
            {
              id: `mem_${Date.now()}`,
              name: nick,
              campusMeta: attrSummary || '在学生',
              preferredTime: 'いつでも',
              role: 'member' as ClubMemberRole,
              verifiedLabel: '在学メール認証済',
              attributeSummary: attrSummary,
              joinedAt: new Date().toISOString().slice(0, 10),
            },
          ];

      const welcomeMsgs: CampusOpenChatMessage[] = [
        ...(prev.extraMessages ?? []),
        {
          id: `sys_${Date.now()}`,
          senderName: 'システム',
          senderMeta: 'グループチャット',
          text: `${nick}さんがグループに参加しました。`,
          time: nowTime,
          msgType: 'system',
        },
      ];

      return {
        ...prev,
        members: nextMembers,
        extraMessages: welcomeMsgs,
        removedMemberNames: (prev.removedMemberNames ?? []).filter((n) => n !== memberTag && n !== nick),
        myClubProfile: {
          nickname: nick,
          intro: '',
          preferredTime: 'いつでも',
        },
      };
    });

    if (!remoteUserId) {
      const next = groups.map((g) =>
        g.id === room.id
          ? {
              ...g,
              joined: true,
              memberNames: g.memberNames.includes(memberTag)
                ? g.memberNames
                : [...g.memberNames, memberTag],
            }
          : g
      );
      persistLocalOnly(next);
    }
  };

  const handleDirectJoin = (room: CampusGroupRoom) => {
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!unlimited && room.memberNames.length >= room.maxMembers) {
      onToast?.('このグループは定員に達しています');
      return;
    }

    const nick = myName.trim() || 'あなた';
    if (room.joinApprovalRequired && !isClubManager(room)) {
      const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
      updateClubExtras(room.id, (prev, base) => ({
        ...prev,
        pendingRequests: [
          ...(prev.pendingRequests ?? base.pendingRequests ?? []),
          {
            id: `req_${Date.now()}`,
            name: nick,
            campusMeta: attrSummary || '在学生',
            intro: 'よろしくお願いします！',
            preferredTime: 'いつでも',
            attributeSummary: attrSummary,
            requestedAt: 'たった今',
          },
        ],
      }));
      onToast?.('参加申請を送信しました（承認後にチャットへ入れます）');
      return;
    }

    if (remoteUserId) {
      void performRemoteAction('join', room.id, undefined, () => {
        applyJoinClubUpdates(room);
        setDetailRoomId(null);
        setActiveRoomId(room.id);
        onToast?.(`「${room.title}」に参加しました`);
      });
      return;
    }

    applyJoinClubUpdates(room);
    setDetailRoomId(null);
    setActiveRoomId(room.id);
    onToast?.(`「${room.title}」に参加しました`);
  };

  const handleJoinAndOpen = (room: CampusGroupRoom) => {
    if (catDrag.didDrag()) return;
    setDetailRoomId(room.id);
  };

  const handleToggleClubInterest = (room: CampusGroupRoom) => {
    void hapticLight();
    updateClubExtras(room.id, (prev, base) => {
      const curInterested = prev.interestedByMe ?? base.interestedByMe ?? false;
      const curCount = prev.interestCount ?? base.interestCount ?? Math.max(2, base.memberNames.length);
      return {
        ...prev,
        interestedByMe: !curInterested,
        interestCount: Math.max(0, curCount + (curInterested ? -1 : 1)),
      };
    });
  };

  const handleCreateScheduleOrLightning = (
    room: CampusGroupRoom,
    input: {
      title: string;
      dateMonth: string;
      dateDay: string;
      dateWeekday: string;
      timeLabel: string;
      location: string;
      maxParticipants: number;
      kind: 'schedule' | 'lightning';
    },
    announceInChat = true
  ) => {
    const creator = room.myClubProfile?.nickname || myName.trim() || 'あなた';
    const schId = `sch_${Date.now()}`;
    const newSch: ClubMeetupSchedule = {
      id: schId,
      title: input.title,
      dateMonth: input.dateMonth,
      dateDay: input.dateDay,
      dateWeekday: input.dateWeekday,
      timeLabel: input.timeLabel,
      location: input.location,
      maxParticipants: Math.max(3, input.maxParticipants),
      participants: [creator],
      creatorName: creator,
      kind: input.kind,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      schedules: [newSch, ...(prev.schedules ?? base.schedules ?? [])],
      extraMessages: announceInChat
        ? [
            ...(prev.extraMessages ?? []),
            {
              id: `msg_sch_${Date.now()}`,
              senderName: creator,
              senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
              text:
                input.kind === 'lightning'
                  ? `突発集合「${input.title}」を立てました！（${input.location} / ${input.timeLabel}）`
                  : `新しい予定「${input.title}」を作成しました！（${input.dateMonth}${input.dateDay}日(${input.dateWeekday}) ${input.timeLabel}）`,
              time: 'たった今',
              msgType: input.kind === 'lightning' ? 'lightning_card' : 'schedule_card',
              refId: schId,
            },
          ]
        : prev.extraMessages,
    }));
    onToast?.(input.kind === 'lightning' ? '突発集合をトークに共有しました' : '新しい日程を作成しました');
  };

  const handleToggleJoinSchedule = (room: CampusGroupRoom, scheduleId: string) => {
    void hapticLight();
    const myNick = (room.myClubProfile?.nickname || myName.trim() || 'あなた').trim();
    updateClubExtras(room.id, (prev, base) => {
      const list = prev.schedules ?? base.schedules ?? [];
      return {
        ...prev,
        schedules: list.map((s) => {
          if (s.id !== scheduleId || s.status === 'ended') return s;
          const joined = s.participants.includes(myNick);
          if (!joined && s.participants.length >= s.maxParticipants) return s;
          return {
            ...s,
            participants: joined
              ? s.participants.filter((p) => p !== myNick)
              : [...s.participants, myNick],
          };
        }),
      };
    });
  };

  const handleToggleEndSchedule = (room: CampusGroupRoom, scheduleId: string) => {
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      schedules: (prev.schedules ?? base.schedules ?? []).map((s) =>
        s.id === scheduleId ? { ...s, status: s.status === 'ended' ? 'open' : 'ended' } : s
      ),
    }));
  };

  const handleCreatePoll = (room: CampusGroupRoom, question: string, optionLabels: string[]) => {
    const cleanQ = question.trim();
    const opts = optionLabels.map((o) => o.trim()).filter(Boolean).slice(0, 5);
    if (!cleanQ || opts.length < 2) return;
    const creator = room.myClubProfile?.nickname || myName.trim() || 'あなた';
    const pollId = `poll_${Date.now()}`;
    const poll: ClubPoll = {
      id: pollId,
      question: cleanQ,
      creatorName: creator,
      options: opts.map((label, idx) => ({ id: `opt_${idx}_${Date.now()}`, label, voters: [] })),
      createdAt: new Date().toISOString(),
    };
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      polls: [poll, ...(prev.polls ?? base.polls ?? [])],
      extraMessages: [
        ...(prev.extraMessages ?? []),
        {
          id: `msg_poll_${Date.now()}`,
          senderName: creator,
          senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `投票を作成しました：「${cleanQ}」`,
          time: 'たった今',
          msgType: 'poll_card',
          refId: pollId,
        },
      ],
    }));
    onToast?.('投票をトークルームに送信しました');
  };

  const handleVotePoll = (room: CampusGroupRoom, pollId: string, optionId: string) => {
    void hapticLight();
    const voter = (room.myClubProfile?.nickname || myName.trim() || 'あなた').trim();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      polls: (prev.polls ?? base.polls ?? []).map((p) => {
        if (p.id !== pollId || p.closed) return p;
        return {
          ...p,
          options: p.options.map((opt) => {
            const withoutMe = opt.voters.filter((v) => v !== voter);
            if (opt.id === optionId && !opt.voters.includes(voter)) {
              return { ...opt, voters: [...withoutMe, voter] };
            }
            return { ...opt, voters: withoutMe };
          }),
        };
      }),
    }));
  };

  const handleCreateBoardPost = (
    room: CampusGroupRoom,
    input: { category: '自由掲示板' | '参加あいさつ'; body: string; questionPrompt?: string }
  ) => {
    const author = room.myClubProfile?.nickname || myName.trim() || 'あなた';
    const meta = [myFaculty || '在学生', myYear].filter(Boolean).join(' ');
    const post: ClubBoardPost = {
      id: `bp_${Date.now()}`,
      category: input.category,
      authorName: author,
      authorMeta: meta,
      timeLabel: 'たった今',
      questionPrompt: input.questionPrompt,
      body: input.body,
      likes: 0,
      views: 1,
      comments: [],
    };
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      boardPosts: [post, ...(prev.boardPosts ?? base.boardPosts ?? [])],
    }));
    onToast?.('掲示板に投稿しました');
  };

  const handleToggleLikeBoardPost = (room: CampusGroupRoom, postId: string) => {
    void hapticLight();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      boardPosts: (prev.boardPosts ?? base.boardPosts ?? []).map((p) => {
        if (p.id !== postId) return p;
        const nextLiked = !p.likedByMe;
        return { ...p, likedByMe: nextLiked, likes: Math.max(0, p.likes + (nextLiked ? 1 : -1)) };
      }),
    }));
  };

  const handleAddBoardComment = (room: CampusGroupRoom, postId: string, body: string) => {
    const author = room.myClubProfile?.nickname || myName.trim() || 'あなた';
    const meta = [myFaculty || '在学生', myYear].filter(Boolean).join(' ');
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      boardPosts: (prev.boardPosts ?? base.boardPosts ?? []).map((p) =>
        p.id === postId
          ? {
              ...p,
              comments: [
                ...p.comments,
                { id: `bc_${Date.now()}`, authorName: author, authorMeta: meta, body, timeLabel: 'たった今' },
              ],
            }
          : p
      ),
    }));
  };

  const handleSaveManagerSettings = (
    room: CampusGroupRoom,
    patch: {
      title: string;
      description: string;
      campusSpot: string;
      targetConditionLabel: string;
      maxMembers: number;
      isUnlimited: boolean;
      joinApprovalRequired: boolean;
      recruitmentClosed: boolean;
      pinnedAnnouncement: string | null;
      circleBadge: CircleBadgeConfig | null;
    }
  ) => {
    const prevNotice = room.pinnedAnnouncement ?? null;
    updateClubExtras(room.id, (prev) => ({
      ...prev,
      titleOverride: patch.title,
      descriptionOverride: patch.description,
      campusSpotOverride: patch.campusSpot,
      targetConditionLabel: patch.targetConditionLabel,
      maxMembersOverride: patch.maxMembers,
      isUnlimitedOverride: patch.isUnlimited,
      joinApprovalRequired: patch.joinApprovalRequired,
      recruitmentClosed: patch.recruitmentClosed,
      pinnedAnnouncement: patch.pinnedAnnouncement,
      circleBadge: patch.circleBadge,
      extraMessages:
        patch.pinnedAnnouncement && patch.pinnedAnnouncement !== prevNotice
          ? [
              ...(prev.extraMessages ?? []),
              {
                id: `notice_${Date.now()}`,
                senderName: 'マネージャーお知らせ',
                senderMeta: room.hostName,
                text: patch.pinnedAnnouncement,
                time: 'たった今',
                msgType: 'notice_card',
              },
            ]
          : prev.extraMessages,
    }));
    onToast?.('グループ設定を保存しました');
  };

  const handleChangeMemberRole = (room: CampusGroupRoom, memberId: string, role: ClubMemberRole) => {
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      members: (prev.members ?? base.members ?? []).map((m) =>
        m.id === memberId ? { ...m, role } : m
      ),
    }));
    onToast?.(role === 'sub_manager' ? '副マネージャーに任命しました' : '通常メンバーに変更しました');
  };

  const handleRemoveMember = (room: CampusGroupRoom, memberId: string) => {
    const target = (room.members ?? []).find((m) => m.id === memberId);
    if (!target || target.role === 'manager') return;
    setPendingConfirm({
      title: `${target.name}さんをグループから退出させますか？`,
      message: 'マネージャー権限による退会処理を実行します。',
      confirmLabel: '退出させる',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        updateClubExtras(room.id, (prev, base) => ({
          ...prev,
          members: (prev.members ?? base.members ?? []).filter((m) => m.id !== memberId),
          removedMemberNames: Array.from(new Set([...(prev.removedMemberNames ?? []), target.name])),
          extraMessages: [
            ...(prev.extraMessages ?? []),
            {
              id: `sys_rem_${Date.now()}`,
              senderName: 'システム',
              senderMeta: 'マネージャー管理',
              text: `${target.name}さんがグループ管理により退出しました。`,
              time: 'たった今',
              msgType: 'system',
            },
          ],
        }));
        onToast?.(`${target.name}さんを退出させました`);
      },
    });
  };

  const handleApproveJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    const req = (room.pendingRequests ?? []).find((r) => r.id === reqId);
    if (!req) return;
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
      members: [
        ...(prev.members ?? base.members ?? []),
        {
          id: `mem_${Date.now()}`,
          name: req.name,
          campusMeta: req.campusMeta,
          intro: req.intro || undefined,
          preferredTime: req.preferredTime,
          role: 'member',
          verifiedLabel: '在学メール認証済',
          attributeSummary: req.attributeSummary,
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      extraMessages: [
        ...(prev.extraMessages ?? []),
        {
          id: `sys_app_${Date.now()}`,
          senderName: 'システム',
          senderMeta: '承認完了',
          text: `${req.name}さんの参加申請が承認されました！`,
          time: 'たった今',
          msgType: 'system',
        },
      ],
    }));
    onToast?.(`${req.name}さんの参加を承認しました`);
  };

  const handleRejectJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
    }));
    onToast?.('参加申請を却下しました');
  };

  const handleArchiveClub = (room: CampusGroupRoom) => {
    setPendingConfirm({
      title: `「${room.title}」を運営終了にしますか？`,
      message: 'アーカイブ後は閲覧専用になり、新規メッセージや日程作成ができなくなります。',
      confirmLabel: '運営終了にする',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        setManagerRoomId(null);
        setActiveRoomId(null);
        setDetailRoomId(null);
        if (remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(room.id)) {
          setRemoteGroups((prev) =>
            prev.map((g) => (g.id === room.id ? { ...g, archived: true, recruitmentClosed: true } : g))
          );
          void updateCampusGroup('archive', room.id).catch(() => {});
        } else if (!remoteUserId) {
          persistLocalOnly(groups.map((g) => (g.id === room.id ? { ...g, archived: true } : g)));
        }
        updateClubExtras(room.id, (prev) => ({ ...prev, recruitmentClosed: true }));
        onToast?.('グループを運営終了にしました');
      },
    });
  };

  const copyGroupInviteLink = async (room: CampusGroupRoom) => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}?group=${encodeURIComponent(room.id)}`
        : `?group=${encodeURIComponent(room.id)}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        onToast?.(`「${room.title}」の招待リンクをコピーしました`);
        return;
      }
    } catch {
      // Fallback below
    }
    onToast?.(`招待URL: ${shareUrl}`);
  };

  const requestShareGroupCard = (room: CampusGroupRoom) => {
    if (!onShareGroupCard) {
      void copyGroupInviteLink(room);
      return;
    }
    setPendingConfirm({
      title: `「${room.title}」を招待共有しますか？`,
      message: 'このグループの招待カード・招待リンクを生成して友だちへ共有できます。',
      confirmLabel: '共有カードを作る',
      onConfirm: () => {
        setPendingConfirm(null);
        onShareGroupCard(room);
      },
    });
  };

  const handleLeaveRoom = (roomId: string) => {
    if (remoteUserId) {
      void performRemoteAction('leave', roomId, undefined, () => {
        setActiveRoomId(null);
        setDetailRoomId(null);
        onToast?.('グループから退出しました');
      });
      return;
    }
    const targetRoom = groups.find((g) => g.id === roomId);
    const nick = targetRoom?.myClubProfile?.nickname || myName.trim() || 'あなた';
    updateClubExtras(roomId, (prev, base) => ({
      ...prev,
      members: (prev.members ?? base.members ?? []).filter((m) => m.name !== nick),
    }));
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            joined: false,
            memberNames: g.memberNames.filter((m) => m !== myDisplayTag && !m.startsWith(`${nick}（`)),
          }
        : g
    );
    persistLocalOnly(next);
    setActiveRoomId(null);
    setDetailRoomId(null);
    onToast?.('グループから退出しました');
  };

  const handleSendOpenChat = () => {
    if (!activeRoom?.joined || isGroupAutoArchived(activeRoom)) return;
    const clean = chatDraft.trim();
    if (!clean) return;
    const safety = detectCommunitySafetyViolation(clean);
    if (!safety.ok && safety.severity === 'block') {
      onToast?.(safety.message || '利用規約に反する表現のため送信できません');
      return;
    }
    if (remoteUserId) {
      void performRemoteAction('send', activeRoom.id, { body: clean, message_id: crypto.randomUUID() }, () => {
        setChatDraft((current) => current.trim() === clean ? '' : current);
      });
      return;
    }
    const sender = activeRoom.myClubProfile?.nickname || myName.trim() || 'あなた';
    const next = groups.map((g) =>
      g.id === activeRoom.id
        ? {
            ...g,
            joined: true,
            messages: [
              ...g.messages,
              {
                id: `msg_${Date.now()}`,
                senderName: sender,
                senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
                text: clean,
                time: 'たった今',
                createdAtIso: new Date().toISOString(),
                isMe: true,
              },
            ],
          }
        : g
    );
    const targetRoomId = activeRoom.id;
    const roomMembers = activeRoom.members ?? activeRoom.memberNames.map((n) => ({ name: n.replace(/（.*$/, '').trim(), campusMeta: '在学生' }));
    persistLocalOnly(next);
    setChatDraft('');
    if (IS_DEMO_SEED_ENABLED && !practice) {
      window.setTimeout(() => {
        const sim = generateQaGroupMemberReply(roomMembers, sender, clean);
        setLocalGroups((prev) => {
          const updated = prev.map((g) =>
            g.id === targetRoomId
              ? {
                  ...g,
                  messages: [
                    ...g.messages,
                    {
                      id: `msg_qa_${Date.now()}`,
                      senderName: sim.senderName || 'はるか',
                      senderMeta: sim.senderMeta || '在学生',
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
                }
              : g
          );
          if (!practice) saveCampusGroups(uni, updated);
          return updated;
        });
      }, 1500);
    }
  };

  const handleCreateGroup = () => {
    setFormError(null);
    if (!newCoverImageUrl) {
      setFormError('グループの代表画像を設定してください（必須）。写真がない場合は「テーマカバーを使用」も選べます。');
      return;
    }
    const effectiveMax = newUnlimited ? 0 : newMaxMembers;
    const check = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: newSchedule.trim() || '随時・空きコマ',
      genderPolicy: newPolicy,
      maxMembers: effectiveMax,
      isUnlimited: newUnlimited,
    });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    if (!practice && !remoteUserId && !canUseLocalDemoGroups) {
      setFormError('グループを作成するには大学アカウントでログインしてください。');
      return;
    }
    const cleanBadgeLabel = newCircleBadgeLabel.trim().slice(0, 14);
    const nextCircleBadge: CircleBadgeConfig | null =
      newCircleBadgeEnabled && cleanBadgeLabel
        ? { label: cleanBadgeLabel, tone: newCircleBadgeTone }
        : null;
    const initialExtras: ClubExtrasData = {
      isPersistentClub: true,
      targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
      joinApprovalRequired: newApprovalRequired,
      circleBadge: nextCircleBadge,
      establishedLabel: `${new Date().getFullYear()}年${new Date().getMonth() + 1}月 開設`,
    };
    const finishCreate = (groupId: string, skipRemoteExtras = false) => {
      if (!skipRemoteExtras) {
        updateClubExtras(groupId, (prev) => ({
          ...prev,
          ...initialExtras,
        }));
      }
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewSpot('');
      setNewSchedule('');
      setNewTargetCondition('');
      setNewUnlimited(false);
      setNewApprovalRequired(false);
      setNewCircleBadgeEnabled(false);
      setNewCircleBadgeLabel('新歓中');
      setNewCircleBadgeTone('green');
      setNewCoverImageUrl(null);
      setDetailRoomId(groupId);
      onToast?.(newUnlimited ? '定員無制限のグループを作成しました' : 'グループを作成しました');
    };
    if (remoteUserId) {
      const id = crypto.randomUUID();
      const payload: Record<string, string | number> = {
        category: newCat,
        title: newTitle.trim(),
        description: newDesc.trim(),
        campus_spot: newSpot.trim() || 'キャンパス内',
        schedule_label: newSchedule.trim() || '随時・空きコマ',
        gender_policy: newPolicy,
        max_members: effectiveMax,
      };
      if (newCoverImageUrl) {
        payload.cover_image_url = newCoverImageUrl;
      }
      void performRemoteAction('create', id, payload, () => finishCreate(id, true), initialExtras);
      return;
    }

    const hostNick = myName.trim() || 'あなた';
    const created: CampusGroupRoom = {
      id: `cg_${Date.now()}`,
      universityName: uni,
      category: newCat,
      title: newTitle.trim(),
      description: newDesc.trim(),
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: newSchedule.trim() || '随時・空きコマ',
      genderPolicy: newPolicy,
      minMembers: newPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2,
      maxMembers: newUnlimited
        ? 0
        : newPolicy === 'mixed_3plus'
          ? Math.max(MIN_MIXED_GENDER_GROUP_MEMBERS, newMaxMembers)
          : newMaxMembers,
      isUnlimited: newUnlimited,
      coverImageUrl: newCoverImageUrl,
      memberNames: [myDisplayTag],
      hostName: hostNick,
      hostTrustTemp: 75,
      joined: true,
      autoArchiveHours: 0,
      isPersistentClub: true,
      targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
      joinApprovalRequired: newApprovalRequired,
      circleBadge: nextCircleBadge,
      isHost: true,
      members: [
        {
          id: `mem_host_${Date.now()}`,
          name: hostNick,
          campusMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim() || '在学生',
          role: 'manager',
          verifiedLabel: '在学メール認証済',
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: `init_${Date.now()}`,
          senderName: hostNick,
          senderMeta: `マネージャー · ${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `「${newTitle.trim()}」のグループを作成しました！日程や掲示板で自由に集合予定を立てましょう。`,
          time: 'たった今',
          createdAtIso: new Date().toISOString(),
          isMe: true,
        },
      ],
      createdAt: new Date().toISOString(),
    };
    persistLocalOnly([created, ...groups]);
    finishCreate(created.id);
  };

  const isGuestPreview = IS_DEMO_SEED_ENABLED && !practice && !remoteUserId && !canUseLocalDemoGroups;
  const previewGroups = isGuestPreview
    ? rankCampusGroupsForStudent(
        buildDefaultCampusGroups(uni).filter((g) => catFilter === 'すべて' || g.category === catFilter),
        myFreeSlotLabels,
        myInterestTags
      )
    : [];
  const baseVisibleGroups = isGuestPreview && rankedGroups.length === 0 ? previewGroups : rankedGroups;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleGroups = baseVisibleGroups.filter(({ group: room }) => {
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
  const joinedRooms = groups.filter((g) => g.joined);

  return (
    <div ref={rootRef} className="bg-[#F5F5F7] min-h-full pb-8">
      {/* Sticky Scroll-Collapsible Top Bar (Matches Feed Swipe Collapse: Kakao Search + Karrot Underline Tabs + Quick Filter Pills) */}
      <div
        className={`sticky top-0 z-30 bg-[#FFFFFF] border-b border-[#EFEFEF] transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${
          toolsHidden ? '-translate-y-full' : ''
        }`}
      >
        {/* Row 1: Search Input + Primary Create CTA */}
        <div className="px-4 pt-2.5 pb-2 flex items-center gap-2">
          <div className="flex-1 min-w-0 relative flex items-center">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="グループ・場所検索"
              className="w-full pl-8 pr-7 py-1.5 rounded-full bg-[#F4F4F5] border border-transparent focus:bg-[#FFFFFF] focus:border-[#D4D4D8] text-[11.5px] text-[#111111] placeholder:text-[#8E8E93] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索クリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 w-4 h-4 rounded-full bg-[#E4E4E7] text-[#111111] text-[9px] flex items-center justify-center"
              >
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            data-tutorial-target="tutorial-koma-create-group"
            disabled={!practice && !remoteUserId && !canUseLocalDemoGroups}
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
            className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-35 shadow-sm smooth-tap"
          >
            ＋ グループを作成
          </button>
        </div>

        {/* Row 2: Karrot-style Editorial Underline Category Tabs (Swipeable) */}
        <div
          {...catDrag.handlers}
          className="px-4 border-b border-[#F4F4F5] flex items-center gap-4 overflow-x-auto no-scrollbar touch-pan-x select-none cursor-grab active:cursor-grabbing"
        >
          {(['すべて', ...CAMPUS_GROUP_CATEGORIES] as const).map((cat) => {
            const active = catFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`relative py-2 text-[12px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                  active
                    ? 'font-bold text-[#111111]'
                    : 'font-medium text-[#71717A] hover:text-[#111111]'
                }`}
              >
                {cat}
                {active && (
                  <span className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-[#111111]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Row 3: Kakao × Karrot Compact Sub-Filter Pills */}
        <div
          {...subFilterDrag.handlers}
          className="px-4 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x select-none cursor-grab active:cursor-grabbing"
        >
          {(
            [
              { id: 'all', label: 'おすすめ' },
              { id: 'open', label: '募集中のみ' },
              { id: 'joined', label: `参加中${joinedRooms.length > 0 ? ` (${joinedRooms.length})` : ''}` },
            ] as const
          ).map((item) => {
            const active = quickFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setQuickFilter(item.id)}
                className={`px-3 py-1 rounded-full text-[11px] border whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                  active
                    ? 'bg-[#111111] border-[#111111] font-bold text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#E4E4E7] font-medium text-[#52525B] hover:border-[#D4D4D8] hover:text-[#111111]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Status & Error Banners */}
      {actionError && !activeRoom && <p role="alert" className="px-4 pt-2.5 text-xs text-red-700">{actionError}</p>}
      {groupError ? (
        <div role="status" className="mx-3 mt-3 px-3.5 py-2.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2 text-xs text-[#52525B]">
          <p>{groupError}</p>
          <button type="button" onClick={() => setRefreshKey((key) => key + 1)} className="font-bold text-[#2563EB] underline shrink-0">再試行</button>
        </div>
      ) : null}

      {/* Joined Group Chats Quick Access Strip */}
      {joinedRooms.length > 0 && !normalizedQuery && quickFilter === 'all' && (
        <div className="mx-3 mt-3 px-3.5 py-3 rounded-[20px] bg-[#FFFFFF] border border-[#EBEBEF] shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-bold text-[#111111]">参加中のグループチャット</span>
            <span className="font-num text-[10.5px] font-bold text-[#2563EB]">{joinedRooms.length}件</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-x">
            {joinedRooms.map((room) => (
              <button
                key={`joined-${room.id}`}
                type="button"
                onClick={() => {
                  void hapticLight();
                  setActiveRoomId(room.id);
                }}
                className="pl-1.5 pr-3 py-1 rounded-full bg-[#F4F4F5] hover:bg-[#EAEAEF] active:scale-[0.98] border border-[#E6E6EA] flex items-center gap-2 shrink-0 max-w-[210px] transition-transform smooth-tap"
              >
                <GroupAvatarTile
                  memberNames={room.memberNames}
                  category={room.category}
                  coverImageUrl={room.coverImageUrl}
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  compact
                  showBadge={false}
                />
                <span className="text-[11.5px] font-semibold text-[#111111] truncate">{room.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main KakaoTalk × Karrot Grouped Section Container */}
      <div className="mx-3 mt-3 rounded-[22px] bg-[#FFFFFF] border border-[#EBEBEF] shadow-sm overflow-hidden">
        <div className="px-4 pt-3.5 pb-2.5 border-b border-[#F4F4F5] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[13px] font-bold text-[#111111] tracking-tight truncate">
              {catFilter === 'すべて' ? 'グループチャット' : catFilter}
            </h2>
            <span className="font-num text-[11.5px] font-bold text-[#2563EB]">
              {visibleGroups.length}
            </span>
          </div>
          <span className="text-[10.5px] text-[#71717A] truncate">
            {isGuestPreview ? 'ログイン後に参加可' : '最近の会話・おすすめ順'}
          </span>
        </div>

        {remoteUserId && !loaded ? (
          <div role="status" aria-label="グループを読み込み中" className="divide-y divide-[#F1F1F3]">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="px-4 py-4 flex items-start gap-3 animate-pulse">
                <div className="w-16 h-16 rounded-[18px] bg-[#F4F4F5] shrink-0" />
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-3.5 w-3/4 rounded-full bg-[#F4F4F5]" />
                  <div className="h-3 w-full rounded-full bg-[#F4F4F5]" />
                  <div className="h-2.5 w-1/2 rounded-full bg-[#F4F4F5]" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-[#F4F4F5] mx-auto flex items-center justify-center text-[#71717A]">
              <AppIcon name="users" className="w-5 h-5" />
            </div>
            <div className="text-[13px] font-bold text-[#111111]">該当するグループがありません</div>
            <p className="text-[11px] text-[#71717A] leading-relaxed">
              検索やフィルターを変えるか、右上の「＋ グループを作成」から新しく立ち上げられます。
            </p>
            {(normalizedQuery || quickFilter !== 'all' || catFilter !== 'すべて') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setQuickFilter('all');
                  setCatFilter('すべて');
                }}
                className="mt-1 py-1 text-[11.5px] font-bold text-[#2563EB] hover:underline smooth-tap"
              >
                フィルターをリセット
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#F1F1F3]">
            {visibleGroups.map(({ group: room, matchedTags }) => {
              const isPreviewRow = isGuestPreview && rankedGroups.length === 0;
              const lastMsg = room.messages[room.messages.length - 1];
              const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
              const isFull = !unlimited && room.memberNames.length >= room.maxMembers && !room.joined;
              const archived = isGroupAutoArchived(room);
              const openScheduleCount = (room.schedules ?? []).filter((s) => s.status === 'open').length;
              const lastMsgAv =
                lastMsg && lastMsg.senderName !== 'システム' && lastMsg.senderName !== '安全チェックイン' && lastMsg.senderName !== 'マネージャーボット'
                  ? resolveCampusMemberAvatar(
                      lastMsg.senderName,
                      myName,
                      myDoodleIdx,
                      lastMsg.isMe ? myAvatarUrl : null
                    )
                  : null;
              return (
                <article
                  key={room.id}
                  onClick={() => {
                    void hapticLight();
                    if (isPreviewRow) {
                      onToast?.('大学アカウントにログインするとグループに参加できます');
                      return;
                    }
                    handleJoinAndOpen(room);
                  }}
                  className="px-4 py-4 bg-[#FFFFFF] hover:bg-[#FAFAFA] active:scale-[0.992] transition-colors cursor-pointer space-y-2.5 smooth-tap komanavi-list-item"
                >
                  {/* Signature Row: Left Cover/Collage Thumbnail + Dense Scannable Info */}
                  <div className="flex items-start gap-3">
                    <div className="flex flex-col items-start gap-1.5 shrink-0">
                      <GroupAvatarTile
                        memberNames={room.memberNames}
                        category={room.category}
                        coverImageUrl={room.coverImageUrl}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      {/* Row 1: Status Pill + Last Activity Timestamp (keeps title full-width) */}
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {room.recruitmentClosed ? (
                            <span className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0">
                              募集停止
                            </span>
                          ) : room.joined ? (
                            <span className="crayon-green-badge px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0">
                              参加中
                            </span>
                          ) : isFull ? (
                            <span className="crayon-pink-badge px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0">
                              満員
                            </span>
                          ) : (
                            <span className="crayon-blue-badge px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0">
                              募集中
                            </span>
                          )}
                          {room.joinApprovalRequired && (
                            <span className="crayon-yellow-badge px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold shrink-0">
                              承認制
                            </span>
                          )}
                          {room.circleBadge?.label && (
                            <span className={`${getCircleBadgeClass(room.circleBadge.tone)} px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 truncate max-w-[96px]`}>
                              {room.circleBadge.label}
                            </span>
                          )}
                        </div>
                        <span className="font-num text-[10.5px] font-medium text-[#71717A] shrink-0">
                          {formatLastConversationLabel(room)}
                        </span>
                      </div>

                      {/* Row 2: Full-width Title (1 line if short, up to 2 lines if long) */}
                      <h3 className="mt-1 text-[14px] font-bold text-[#111111] leading-[1.38] line-clamp-2 break-words">
                        {room.title}
                      </h3>

                      <p className="text-[12px] text-[#52525B] leading-[1.45] truncate mt-1">
                        {room.description}
                      </p>

                      {/* Compact Single-Line Meta Row */}
                      <div className="mt-1.5 flex items-center gap-x-1.5 text-[11px] text-[#71717A] min-w-0">
                        <span className="inline-flex items-center gap-0.5 min-w-0 truncate">
                          <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                          <span className="truncate">{room.campusSpot}</span>
                        </span>
                        <span className="text-[#D4D4D8] shrink-0">·</span>
                        <span className="font-num font-semibold text-[#52525B] inline-flex items-center gap-0.5 shrink-0">
                          <AppIcon name="users" className="w-3 h-3 text-[#71717A]" />
                          <span>
                            {unlimited
                              ? `${room.memberNames.length}名`
                              : `${room.memberNames.length}/${room.maxMembers}名`}
                          </span>
                        </span>
                        {openScheduleCount > 0 && (
                          <>
                            <span className="text-[#D4D4D8] shrink-0">·</span>
                            <span className="font-num text-[10.5px] font-semibold text-[#111111] shrink-0">
                              予定 {openScheduleCount}件
                            </span>
                          </>
                        )}
                      </div>

                      {matchedTags.length > 0 && (
                        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10.5px] font-semibold text-[#2563EB]">
                            #{matchedTags[0]}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Participant Small Avatars Row */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <ParticipantAvatarStrip
                      memberNames={room.memberNames}
                      myName={myName}
                      myDoodleIdx={myDoodleIdx}
                      myAvatarUrl={myAvatarUrl}
                    />
                  </div>

                  {/* Live Last-Message Preview Strip with Real Avatar */}
                  {lastMsg && (
                    <div className="px-3 py-1.5 rounded-xl bg-[#F4F5F7] text-[11.5px] text-[#3F3F46] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {lastMsgAv ? (
                          <UserAvatar
                            doodleIdx={lastMsgAv.doodleIdx}
                            customPhotoUrl={lastMsgAv.photoUrl}
                            sizeClass="w-5 h-5"
                          />
                        ) : (
                          <span className="w-5 h-5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center shrink-0">
                            <AppIcon name="message" className="w-3 h-3 text-[#71717A]" />
                          </span>
                        )}
                        <span className="truncate">
                          <strong className="font-semibold text-[#111111]">{lastMsg.senderName} </strong>
                          {lastMsg.text}
                        </span>
                      </div>
                      <span
                        className={`font-num text-[10px] shrink-0 ${
                          lastMsg.time === 'たった今' ? 'text-[#2563EB] font-bold' : 'text-[#71717A]'
                        }`}
                      >
                        {lastMsg.time}
                      </span>
                    </div>
                  )}

                  {/* Footer: Schedule + Crisp Action CTA */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] text-[#71717A]">
                      <AppIcon name="clock" className="w-3 h-3 shrink-0" />
                      <span className="truncate">{room.scheduleLabel}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canShare && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            requestShareGroupCard(room);
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#F4F4F5] text-[10.5px] font-semibold text-[#52525B] hover:text-[#111111]"
                        >
                          招待共有
                        </button>
                      )}
                      {room.joined && !isPreviewRow && !archived ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void hapticLight();
                            setActiveRoomId(room.id);
                          }}
                          className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold inline-flex items-center gap-0.5 smooth-tap"
                        >
                          <span>トーク</span>
                          <AppIcon name="chevronRight" className="w-3 h-3" />
                        </button>
                      ) : (
                        <span
                          className={`px-3 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-0.5 ${
                            isFull || room.recruitmentClosed
                              ? 'bg-[#F4F4F5] text-[#A1A1AA]'
                              : 'bg-[#F4F4F5] text-[#111111] hover:bg-[#E4E4E7]'
                          }`}
                        >
                          <span>
                            {isPreviewRow
                              ? 'ログイン'
                              : archived
                                ? 'アーカイブ'
                                : room.recruitmentClosed
                                  ? '募集停止'
                                  : isFull
                                    ? '満員'
                                    : '詳細を見る'}
                          </span>
                          {!isFull && !room.recruitmentClosed && <AppIcon name="chevronRight" className="w-3 h-3" />}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Group Modal (Strict 3+ rule for mixed-gender) */}
      {createOpen && (
        <ModalPortal>
          <div ref={createSheet.overlayRef} className={getExpandableSheetOverlayClass(createSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setCreateOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div
              ref={createSheet.sheetRef}
              {...createSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(createSheet.isFullscreen, createSheet.hasSheetInteracted, 'max-h-[88dvh]')}
            >
              <div
                ref={createSheet.headerDragZoneRef}
                {...createSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={createSheet.grabberProps} isFullscreen={createSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[14.5px] font-bold text-[#111111]">グループを作成</h3>
                    <p className="text-[10px] text-[#71717A]">メンバー同士で日程や集合を自由に立てられるグループを作成します</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={createSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3">
                {/* Required Representative Cover Image Picker */}
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center gap-3">
                  <GroupAvatarTile
                    memberNames={[myDisplayTag]}
                    category={newCat}
                    coverImageUrl={newCoverImageUrl}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                  />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11.5px] font-bold text-[#111111]">グループ代表画像</span>
                      <span className="px-1.5 py-0.2 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">必須</span>
                    </div>
                    <p className="text-[10.5px] text-[#71717A] leading-snug">
                      写真をアップロードするか、テーマカバーをワンタップ設定できます。
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <label className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] cursor-pointer inline-flex items-center gap-1 smooth-tap">
                        <AppIcon name="camera" className="w-3 h-3" />
                        <span>{coverUploading ? 'アップロード中...' : newCoverImageUrl ? '画像を変更' : '画像を設定'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={coverUploading}
                          onChange={(e) => void handleSelectCreateCover(e)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const badge = GROUP_CATEGORY_SHORT_LABEL[newCat] ?? '交流';
                          const titleLabel = (newTitle.trim() || badge).slice(0, 10);
                          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#DBEAFE"/><stop offset="50%" stop-color="#EDE9FE"/><stop offset="100%" stop-color="#FEF3C7"/></linearGradient></defs><rect width="320" height="320" rx="48" fill="url(#g)"/><circle cx="240" cy="80" r="44" fill="#FFFFFF" fill-opacity="0.55"/><circle cx="76" cy="244" r="34" fill="#FFFFFF" fill-opacity="0.45"/><text x="160" y="152" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="36" fill="#1E293B">${badge}</text><text x="160" y="196" text-anchor="middle" font-family="sans-serif" font-weight="600" font-size="18" fill="#475569">${titleLabel.replace(/[<>&"']/g, '')}</text></svg>`;
                          setNewCoverImageUrl(`data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`);
                          setFormError(null);
                          onToast?.('テーマカバーを設定しました');
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] hover:border-[#111111] text-[10.5px] font-bold text-[#111111] smooth-tap"
                      >
                        テーマカバーを使用
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">カテゴリー</label>
                  <div className="flex flex-wrap gap-1.5">
                    {CAMPUS_GROUP_CATEGORIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewCat(c)}
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border ${
                          newCat === c
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">グループ名（4〜48字）</label>
                  <input
                    type="text"
                    maxLength={48}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="例: 放課後TOEIC・英語スピーキング会"
                    className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">活動紹介・参加ルール（8〜260字）</label>
                  <textarea
                    rows={3}
                    maxLength={260}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="活動内容や雰囲気、メンバーへの歓迎メッセージを書いてください（恋愛・勧誘目的は禁止）"
                    className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#111111]">活動エリア・キャンパス</label>
                    <input
                      type="text"
                      value={newSpot}
                      onChange={(e) => setNewSpot(e.target.value)}
                      placeholder="例: 中央図書館・ラウンジ"
                      className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#111111]">主な活動時間帯</label>
                    <input
                      type="text"
                      value={newSchedule}
                      onChange={(e) => setNewSchedule(e.target.value)}
                      placeholder={myFreeSlotLabels[0] ? `例: ${myFreeSlotLabels[0]} 空きコマ` : '例: 平日 昼休み・空きコマ'}
                      className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#111111]">対象・参加目安</label>
                    <input
                      type="text"
                      maxLength={40}
                      value={newTargetCondition}
                      onChange={(e) => setNewTargetCondition(e.target.value)}
                      placeholder="例: 全学部 · 1〜4回生歓迎"
                      className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-[#111111]">参加方式</div>
                      <div className="text-[10px] text-[#71717A]">
                        {newApprovalRequired ? 'マネージャー承認後に入室できます' : 'プロフィール入力で即参加できます'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewApprovalRequired((v) => !v)}
                      className={`px-3 py-1 rounded-full text-[10.5px] font-bold border shrink-0 smooth-tap ${
                        newApprovalRequired
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      {newApprovalRequired ? '承認制 ON' : '即参加 OK'}
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#111111]">参加構成</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNewPolicy('mixed_3plus');
                        if (newMaxMembers < 3) setNewMaxMembers(3);
                      }}
                      className={`py-2 px-2 rounded-xl text-[10.5px] font-bold border ${
                        newPolicy === 'mixed_3plus'
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      男女混合
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewPolicy('same_gender')}
                      className={`py-2 px-2 rounded-xl text-[10.5px] font-bold border ${
                        newPolicy === 'same_gender'
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      同性限定
                    </button>
                  </div>
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#52525B]">
                        募集定員（無制限可）
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewUnlimited((v) => !v)}
                        className={`px-3 py-1 rounded-full text-[10.5px] font-bold border smooth-tap ${
                          newUnlimited
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                        }`}
                      >
                        {newUnlimited ? '無制限 ON' : '無制限にする'}
                      </button>
                    </div>
                    {!newUnlimited && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1 flex-wrap flex-1">
                          {[3, 5, 10, 20].map((cap) => (
                            <button
                              key={cap}
                              type="button"
                              onClick={() => setNewMaxMembers(cap)}
                              className={`px-2 py-1 rounded-lg font-num text-[10.5px] font-bold border ${
                                newMaxMembers === cap
                                  ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                  : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                              }`}
                            >
                              {cap}名
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={newPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2}
                            value={newMaxMembers}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              setNewMaxMembers(Number.isFinite(parsed) ? parsed : MIN_MIXED_GENDER_GROUP_MEMBERS);
                            }}
                            aria-label="募集人数を直接入力"
                            className="w-16 bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-lg px-2 py-1 font-num text-[11px] font-bold text-center outline-none"
                          />
                          <span className="text-[11px] font-semibold text-[#52525B]">名</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <CircleBadgePicker
                  enabled={newCircleBadgeEnabled}
                  onToggleEnabled={setNewCircleBadgeEnabled}
                  label={newCircleBadgeLabel}
                  onChangeLabel={setNewCircleBadgeLabel}
                  tone={newCircleBadgeTone}
                  onChangeTone={setNewCircleBadgeTone}
                />

                {formError && (
                  <div className="px-3 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-semibold text-[#B91C1C]">
                    {formError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCreateGroup}
                  disabled={saving || coverUploading}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold disabled:opacity-45 smooth-tap"
                >
                  {saving ? '保存中…' : coverUploading ? '画像をアップロード中…' : practice ? '練習用チャットを作成' : 'グループチャットを公開する'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Karrot-Style Persistent Club Group Chat Modal */}
      {activeRoom && (
        <ModalPortal>
          <div
            data-no-chapter-swipe="strict"
            onTouchStart={(e) => {
              if (chatDrawerOpen || chatToolModal) return;
              const t = e.touches[0];
              if (!t) return;
              chatSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
            }}
            onTouchMove={(e) => {
              const sw = chatSwipeRef.current;
              if (!sw.active || chatDrawerOpen || chatToolModal) return;
              const t = e.touches[0];
              if (!t) return;
              const dx = t.clientX - sw.x;
              const dy = t.clientY - sw.y;
              if (!sw.dragging) {
                if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                  sw.dragging = true;
                  sw.t0 = Date.now();
                } else {
                  sw.active = false;
                  return;
                }
              }
              sw.dx = Math.min(0, dx);
              const aside = chatDrawerAsideRef.current;
              const backdrop = chatDrawerBackdropRef.current;
              if (aside) {
                const w = aside.offsetWidth || 300;
                const pct = Math.max(0, Math.min(100, 100 + (sw.dx / w) * 100));
                aside.style.transition = 'none';
                aside.style.transform = `translate3d(${pct}%, 0, 0)`;
              }
              if (backdrop) {
                const w = chatDrawerAsideRef.current?.offsetWidth || 300;
                backdrop.style.transition = 'none';
                backdrop.style.opacity = String(Math.min(1, Math.abs(sw.dx) / w));
              }
            }}
            onTouchEnd={(e) => {
              const sw = chatSwipeRef.current;
              if (!sw.active) return;
              const wasDragging = sw.dragging;
              sw.active = false;
              sw.dragging = false;
              const t = e.changedTouches[0];
              const dx = t ? t.clientX - sw.x : sw.dx;
              const dy = t ? t.clientY - sw.y : 0;
              const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
              const fastFlick = dx < -24 && velocity >= 0.32;
              const aside = chatDrawerAsideRef.current;
              const backdrop = chatDrawerBackdropRef.current;
              if (aside) {
                aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                aside.style.transform = '';
              }
              if (backdrop) {
                backdrop.style.transition = '';
                backdrop.style.opacity = '';
              }
              if ((wasDragging && (dx < -44 || fastFlick)) || (!wasDragging && dx < -44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
                void hapticLight();
                setChatDrawerOpen(true);
              }
            }}
            onTouchCancel={() => {
              chatSwipeRef.current.active = false;
              chatSwipeRef.current.dragging = false;
              if (chatDrawerAsideRef.current) {
                chatDrawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                chatDrawerAsideRef.current.style.transform = '';
              }
              if (chatDrawerBackdropRef.current) {
                chatDrawerBackdropRef.current.style.transition = '';
                chatDrawerBackdropRef.current.style.opacity = '';
              }
            }}
            className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col anim-slide overflow-hidden"
          >
            {/* Header with Club Detail Link + Search + Manager/Menu Drawer */}
            <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0 bg-[#FFFFFF]">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  aria-label="一覧に戻る"
                  onClick={() => {
                    setActiveRoomId(null);
                    setChatDrawerOpen(false);
                    setChatSearchOpen(false);
                    setChatSearchQuery('');
                    setChatToolModal(null);
                  }}
                  className="w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] flex items-center justify-center shrink-0 smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRoomId(activeRoom.id)}
                  className="flex items-center gap-2.5 min-w-0 text-left smooth-tap"
                >
                  <GroupAvatarTile
                    memberNames={activeRoom.memberNames}
                    category={activeRoom.category}
                    coverImageUrl={activeRoom.coverImageUrl}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                    compact
                    showBadge={false}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-bold text-[#111111] truncate">{activeRoom.title}</span>
                      <span className="font-num text-[11px] font-bold text-[#2563EB] shrink-0">
                        {activeRoom.isUnlimited || activeRoom.maxMembers === 0
                          ? `${activeRoom.memberNames.length}名`
                          : `${activeRoom.memberNames.length}/${activeRoom.maxMembers}名`}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[#71717A] truncate flex items-center gap-1 mt-0.5">
                      <span>グループ詳細へ</span>
                      <AppIcon name="chevronRight" className="w-3 h-3 shrink-0" />
                    </div>
                  </div>
                </button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label="トーク内検索"
                  onClick={() => {
                    setChatSearchOpen((v) => !v);
                    if (chatSearchOpen) setChatSearchQuery('');
                  }}
                  className={`w-8 h-8 rounded-full border flex items-center justify-center smooth-tap ${
                    chatSearchOpen
                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                      : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  <AppIcon name="search" className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="グループメニュー"
                  onClick={() => setChatDrawerOpen(true)}
                  className="relative w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] flex items-center justify-center smooth-tap"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4 h-4">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                  {isClubManager(activeRoom) && (activeRoom.pendingRequests?.length ?? 0) > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#EF4444] border-2 border-[#FFFFFF]" />
                  )}
                </button>
              </div>
            </div>

            {/* Inline Chat Message Search Bar */}
            {chatSearchOpen && (
              <div className="px-4 py-2 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center gap-2 shrink-0 anim-fade">
                <AppIcon name="search" className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="トーク内のメッセージを検索..."
                  className="flex-1 bg-transparent text-[12px] text-[#111111] placeholder:text-[#8E8E93] outline-none"
                />
                {chatSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setChatSearchQuery('')}
                    className="text-[11px] font-bold text-[#71717A]"
                  >
                    クリア
                  </button>
                )}
              </div>
            )}

            {/* Top Action Strip: 日程 · 突発集合 · 投票 · お知らせ · 安全チェック */}
            <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] space-y-2 shrink-0">
              {activeRoom.pinnedAnnouncement && (
                <button
                  type="button"
                  onClick={() => {
                    if (isClubManager(activeRoom)) {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    } else {
                      setDetailRoomId(activeRoom.id);
                    }
                  }}
                  className="w-full px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center gap-2 text-left smooth-tap"
                >
                  <AppIcon name="bell" className="w-3.5 h-3.5 text-[#111111] shrink-0" />
                  <span className="text-[11px] font-semibold text-[#111111] truncate flex-1">
                    {activeRoom.pinnedAnnouncement}
                  </span>
                  <AppIcon name="chevronRight" className="w-3 h-3 text-[#71717A] shrink-0" />
                </button>
              )}

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolSchTitle('');
                    setToolSchLoc('');
                    setChatToolModal('schedule');
                  }}
                  className="px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] shrink-0 inline-flex items-center gap-1 disabled:opacity-40 smooth-tap"
                >
                  <AppIcon name="calendar" className="w-3 h-3" />
                  <span>日程</span>
                </button>
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolPollQ('');
                    setToolPollOpts(['', '', '']);
                    setChatToolModal('poll');
                  }}
                  className="px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] shrink-0 inline-flex items-center gap-1 disabled:opacity-40 smooth-tap"
                >
                  <AppIcon name="clipboard" className="w-3 h-3" />
                  <span>投票</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                    setChatToolModal('notice');
                  }}
                  className="px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] shrink-0 inline-flex items-center gap-1 smooth-tap"
                >
                  <AppIcon name="bell" className="w-3 h-3" />
                  <span>お知らせ</span>
                </button>
              </div>
            </div>

            {/* Message Canvas */}
            <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3.5 bg-[#EFF1F5]">
              <div className="flex justify-center">
                <span className="px-3 py-1 rounded-full bg-[#111111]/[0.07] text-[10.5px] font-semibold text-[#52525B]">
                  グループ · メンバー同士で日程や投票を作成できます
                </span>
              </div>
              {(() => {
                const q = chatSearchQuery.trim().toLowerCase();
                const baseMsgs = activeRoom.messages.filter((m) => m.msgType !== 'bot_welcome');
                const filteredMsgs = q
                  ? baseMsgs.filter(
                      (m) =>
                        m.text.toLowerCase().includes(q) ||
                        m.senderName.toLowerCase().includes(q)
                    )
                  : baseMsgs;

                if (filteredMsgs.length === 0) {
                  return (
                    <div className="py-10 text-center text-[12px] text-[#71717A]">
                      {q ? `「${chatSearchQuery}」に一致するメッセージはありません` : 'まだメッセージがありません'}
                    </div>
                  );
                }

                return filteredMsgs.map((msg) => {
                  const isSystemNotice =
                    msg.msgType === 'system' ||
                    msg.senderName === 'システム' ||
                    msg.senderName === '安全チェックイン';
                  if (isSystemNotice) {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <div className="max-w-[90%] px-3.5 py-1.5 rounded-full bg-[#111111]/[0.08] text-[11px] font-medium text-[#3F3F46] text-center">
                          {msg.text}
                        </div>
                      </div>
                    );
                  }

                  if ((msg.msgType === 'schedule_card' || msg.msgType === 'lightning_card') && msg.refId) {
                    const sch = (activeRoom.schedules ?? []).find((s) => s.id === msg.refId);
                    if (sch) {
                      const myNick = (activeRoom.myClubProfile?.nickname || myName.trim() || 'あなた').trim();
                      const joinedSch = sch.participants.includes(myNick);
                      const ended = sch.status === 'ended';
                      const full = !joinedSch && sch.participants.length >= sch.maxParticipants;
                      return (
                        <div key={msg.id} className="flex justify-center">
                          <div className="w-full max-w-[330px] rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold">
                                <AppIcon name={sch.kind === 'lightning' ? 'zap' : 'calendar'} className="w-3 h-3" />
                                <span>{sch.kind === 'lightning' ? '突発集合' : 'グループ日程'}</span>
                              </span>
                              <span className="font-num text-[10px] text-[#71717A]">{msg.time}</span>
                            </div>
                            <div>
                              <div className="text-[13.5px] font-bold text-[#111111]">{sch.title}</div>
                              <div className="text-[11.5px] text-[#52525B] mt-1 flex items-center gap-2 flex-wrap">
                                <span>{sch.dateMonth}{sch.dateDay}日({sch.dateWeekday}) {sch.timeLabel}</span>
                                <span>·</span>
                                <span>{sch.location}</span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F4F4F5]">
                              <span className="font-num text-[11px] font-semibold text-[#52525B]">
                                参加 {sch.participants.length}/{sch.maxParticipants}名
                              </span>
                              <button
                                type="button"
                                disabled={ended || full || !activeRoom.joined}
                                onClick={() => handleToggleJoinSchedule(activeRoom, sch.id)}
                                className={`px-3.5 py-1.5 rounded-xl text-[11.5px] font-bold transition-colors smooth-tap ${
                                  ended
                                    ? 'bg-[#F4F4F5] text-[#A1A1AA]'
                                    : joinedSch
                                      ? 'bg-[#FFFFFF] border border-[#111111] text-[#111111]'
                                      : full
                                        ? 'bg-[#F4F4F5] text-[#A1A1AA]'
                                        : 'bg-[#111111] text-[#FFFFFF]'
                                }`}
                              >
                                {ended ? '終了' : joinedSch ? '参加中 ✓' : full ? '満員' : '参加する'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }
                  }

                  if (msg.msgType === 'poll_card' && msg.refId) {
                    const poll = (activeRoom.polls ?? []).find((p) => p.id === msg.refId);
                    if (poll) {
                      const voter = (activeRoom.myClubProfile?.nickname || myName.trim() || 'あなた').trim();
                      const totalVotes = poll.options.reduce((acc, o) => acc + o.voters.length, 0);
                      return (
                        <div key={msg.id} className="flex justify-center">
                          <div className="w-full max-w-[330px] rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#111111] text-[10px] font-bold">
                                <AppIcon name="clipboard" className="w-3 h-3" />
                                <span>グループ投票 · {poll.creatorName}</span>
                              </span>
                              <span className="font-num text-[10px] text-[#71717A]">{totalVotes}票</span>
                            </div>
                            <div className="text-[13px] font-bold text-[#111111]">{poll.question}</div>
                            <div className="space-y-1.5">
                              {poll.options.map((opt) => {
                                const voted = opt.voters.includes(voter);
                                const ratio = totalVotes > 0 ? Math.round((opt.voters.length / totalVotes) * 100) : 0;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    disabled={!activeRoom.joined}
                                    onClick={() => handleVotePoll(activeRoom, poll.id, opt.id)}
                                    className={`relative w-full text-left px-3 py-2 rounded-xl border overflow-hidden transition-colors smooth-tap ${
                                      voted
                                        ? 'border-[#111111] bg-[#FAFAFA]'
                                        : 'border-[#E4E4E7] bg-[#FFFFFF]'
                                    }`}
                                  >
                                    <div
                                      className="absolute inset-y-0 left-0 bg-[#111111]/[0.06] transition-[width] duration-200"
                                      style={{ width: `${ratio}%` }}
                                    />
                                    <div className="relative flex items-center justify-between gap-2 text-[12px]">
                                      <span className={`font-semibold ${voted ? 'text-[#111111]' : 'text-[#3F3F46]'}`}>
                                        {voted ? `✓ ${opt.label}` : opt.label}
                                      </span>
                                      <span className="font-num text-[11px] font-bold text-[#52525B]">
                                        {opt.voters.length}票
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    }
                  }

                  if (msg.msgType === 'notice_card') {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <div className="w-full max-w-[330px] rounded-2xl bg-[#FFFFFF] border border-[#111111] p-3.5 space-y-1.5 shadow-sm">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#111111]">
                            <AppIcon name="bell" className="w-3.5 h-3.5" />
                            <span>マネージャーお知らせ</span>
                          </div>
                          <p className="text-[12.5px] text-[#111111] leading-relaxed whitespace-pre-line">
                            {msg.text}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const msgAv = resolveCampusMemberAvatar(
                    msg.senderName,
                    myName,
                    myDoodleIdx,
                    msg.isMe ? myAvatarUrl : null
                  );
                  if (msg.isMe) {
                    return (
                      <div key={msg.id} className="flex flex-col items-end">
                        <div className="flex items-end gap-1.5 max-w-[78%] min-w-0 flex-row-reverse">
                          <div className="min-w-0 max-w-full px-3.5 py-2.5 rounded-2xl rounded-tr-[4px] bg-[#111111] text-[#FFFFFF] text-[13px] leading-relaxed shadow-sm break-words whitespace-pre-wrap">
                            {msg.text}
                          </div>
                          <span className="font-num text-[10px] text-[#71717A] shrink-0 pb-0.5">{msg.time}</span>
                        </div>
                      </div>
                    );
                  }
                  const senderMember = (activeRoom.members ?? []).find((m) => m.name === msg.senderName);
                  const cleanedSenderMeta = msg.senderMeta
                    ? msg.senderMeta.replace(/^(マネージャー|副マネージャー)\s*·\s*/, '').trim()
                    : '';
                  return (
                    <div key={msg.id} className="flex items-start gap-2.5 min-w-0">
                      <UserAvatar
                        doodleIdx={msgAv.doodleIdx}
                        customPhotoUrl={msgAv.photoUrl}
                        sizeClass="w-8 h-8 mt-0.5"
                      />
                      <div className="flex-1 min-w-0 flex flex-col items-start">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap min-w-0">
                          <span className="text-[11.5px] font-bold text-[#111111] truncate max-w-[140px]">
                            {msg.senderName}
                          </span>
                          {senderMember?.role === 'manager' && (
                            <span className="crayon-amber-badge px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0">
                              マネージャー
                            </span>
                          )}
                          {senderMember?.role === 'sub_manager' && (
                            <span className="crayon-blue-badge px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0">
                              副マネージャー
                            </span>
                          )}
                          {cleanedSenderMeta && (
                            <span className="text-[10.5px] text-[#71717A] truncate">{cleanedSenderMeta}</span>
                          )}
                        </div>
                        <div className="flex items-end gap-1.5 max-w-[78%] min-w-0">
                          <div className="min-w-0 max-w-full px-3.5 py-2.5 rounded-2xl rounded-tl-[4px] bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[13px] leading-relaxed shadow-sm break-words whitespace-pre-wrap">
                            {msg.text}
                          </div>
                          <span className="font-num text-[10px] text-[#71717A] shrink-0 pb-0.5">{msg.time}</span>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
              <div ref={chatEndRef} />
            </div>

            {/* Bottom Composer */}
            <div className="p-3 border-t border-[#E4E4E7] bg-[#FFFFFF] space-y-2 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
              {(actionError || chatError) && currentRemoteRoomId && (
                <p role="status" className="text-[11px] font-medium text-[#52525B] px-1">
                  {actionError || chatError}
                </p>
              )}
              {isGroupAutoArchived(activeRoom) ? (
                <div className="w-full py-2 text-center text-xs font-semibold text-[#71717A] bg-[#FAFAFA] rounded-full border border-[#E4E4E7]">
                  アーカイブ済み（閲覧専用）
                </div>
              ) : !activeRoom.joined ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleDirectJoin(activeRoom)}
                  className="w-full py-2.5 rounded-full bg-[#111111] text-white text-xs font-bold shadow-sm"
                >
                  グループに参加してチャットを開く
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <UserAvatar
                    doodleIdx={myDoodleIdx}
                    customPhotoUrl={myAvatarUrl}
                    sizeClass="w-8 h-8"
                  />
                  <input
                    type="text"
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleSendOpenChat();
                      }
                    }}
                    placeholder="メッセージを入力..."
                    className="flex-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] px-4 py-2 text-xs text-[#111111] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSendOpenChat}
                    disabled={saving || !chatDraft.trim()}
                    className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-xs font-bold shrink-0 disabled:opacity-40 smooth-tap"
                  >
                    送信
                  </button>
                </div>
              )}
            </div>

            {/* Chat Room Slide-Over Drawer (☰ / Swipe): Always mounted inside activeRoom for 120fps GPU slide */}
            <div
              aria-hidden={!chatDrawerOpen}
              className={`absolute inset-0 z-20 flex justify-end transition-opacity duration-300 ${
                chatDrawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <div
                ref={chatDrawerBackdropRef}
                onClick={() => {
                  setChatDrawerOpen(false);
                  setGroupInviteOpen(false);
                }}
                className="absolute inset-0 bg-[#111111]/35 transition-opacity duration-300"
              />
              <aside
                ref={chatDrawerAsideRef}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) {
                    drawerSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
                  }
                }}
                onTouchMove={(e) => {
                  const sw = drawerSwipeRef.current;
                  if (!sw.active) return;
                  const t = e.touches[0];
                  if (!t) return;
                  const dx = t.clientX - sw.x;
                  const dy = t.clientY - sw.y;
                  if (!sw.dragging) {
                    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                    if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                      sw.dragging = true;
                      sw.t0 = Date.now();
                    } else {
                      sw.active = false;
                      return;
                    }
                  }
                  sw.dx = Math.max(0, dx);
                  const aside = chatDrawerAsideRef.current;
                  const backdrop = chatDrawerBackdropRef.current;
                  if (aside) {
                    aside.style.transition = 'none';
                    aside.style.transform = `translate3d(${sw.dx}px, 0, 0)`;
                  }
                  if (backdrop) {
                    const w = aside?.offsetWidth || 300;
                    backdrop.style.transition = 'none';
                    backdrop.style.opacity = String(Math.max(0, 1 - sw.dx / w));
                  }
                }}
                onTouchEnd={(e) => {
                  const sw = drawerSwipeRef.current;
                  if (!sw.active) return;
                  const wasDragging = sw.dragging;
                  sw.active = false;
                  sw.dragging = false;
                  const t = e.changedTouches[0];
                  const dx = t ? t.clientX - sw.x : sw.dx;
                  const dy = t ? t.clientY - sw.y : 0;
                  const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
                  const fastFlick = dx > 24 && velocity >= 0.32;
                  const aside = chatDrawerAsideRef.current;
                  const backdrop = chatDrawerBackdropRef.current;
                  if (aside) {
                    aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                    aside.style.transform = '';
                  }
                  if (backdrop) {
                    backdrop.style.transition = '';
                    backdrop.style.opacity = '';
                  }
                  if ((wasDragging && (dx > 44 || fastFlick)) || (!wasDragging && dx > 44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
                    setChatDrawerOpen(false);
                    setGroupInviteOpen(false);
                  }
                }}
                onTouchCancel={() => {
                  drawerSwipeRef.current.active = false;
                  drawerSwipeRef.current.dragging = false;
                  if (chatDrawerAsideRef.current) {
                    chatDrawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                    chatDrawerAsideRef.current.style.transform = '';
                  }
                  if (chatDrawerBackdropRef.current) {
                    chatDrawerBackdropRef.current.style.transition = '';
                    chatDrawerBackdropRef.current.style.opacity = '';
                  }
                }}
                style={{
                  transform: chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
                  transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
                className="relative z-10 w-[84%] max-w-[320px] h-full bg-[#FFFFFF] flex flex-col shadow-2xl border-l border-[#E4E4E7]"
              >
                <div className="px-4 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[14px] font-bold text-[#111111]">グループメニュー</span>
                  <button
                    type="button"
                    onClick={() => {
                      setChatDrawerOpen(false);
                      setGroupInviteOpen(false);
                    }}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center"
                  >
                    <AppIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-5">
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setChatDrawerOpen(false);
                        setDetailRoomId(activeRoom.id);
                      }}
                      className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                    >
                      <span>グループ詳細を開く</span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#71717A]" />
                    </button>

                    {activeRoom.joined && !isGroupAutoArchived(activeRoom) && (
                      <button
                        type="button"
                        onClick={() => {
                          setGroupInviteQuery('');
                          setGroupInviteSelectedIds([]);
                          setGroupInviteOpen((v) => !v);
                        }}
                        className="w-full py-2.5 px-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12.5px] font-bold text-[#111111] flex items-center justify-between smooth-tap"
                      >
                        <span>＋ 友だちをグループに招待</span>
                        <AppIcon name={groupInviteOpen ? 'chevronDown' : 'chevronRight'} className="w-4 h-4 text-[#71717A]" />
                      </button>
                    )}

                    {groupInviteOpen && (() => {
                      const existingNames = new Set((activeRoom.members ?? []).map((m) => m.name));
                      const qInv = groupInviteQuery.trim().toLowerCase();
                      const invCandidates = komaProfiles.filter(
                        (p) =>
                          !existingNames.has(p.name) &&
                          (!qInv || p.name.toLowerCase().includes(qInv) || p.sub.toLowerCase().includes(qInv))
                      );
                      const selectedInv = komaProfiles.filter((p) => groupInviteSelectedIds.includes(p.id));
                      return (
                        <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2 anim-fade">
                          <div className="relative flex items-center">
                            <AppIcon name="search" className="w-3 h-3 text-[#71717A] absolute left-2.5 pointer-events-none" />
                            <input
                              type="text"
                              value={groupInviteQuery}
                              onChange={(e) => setGroupInviteQuery(e.target.value)}
                              placeholder="友だちを検索..."
                              className="w-full rounded-full bg-[#FFFFFF] border border-[#E4E4E7] pl-7 pr-3 py-1.5 text-[11.5px] outline-none focus:border-[#111111]"
                            />
                          </div>
                          {selectedInv.length > 0 && (
                            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                              {selectedInv.map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() =>
                                    setGroupInviteSelectedIds((prev) => prev.filter((id) => id !== s.id))
                                  }
                                  className="inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-semibold shrink-0"
                                >
                                  <UserAvatar doodleIdx={s.doodleIdx} sizeClass="w-4 h-4" />
                                  <span className="truncate max-w-[68px]">{s.name}</span>
                                  <span>✕</span>
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="max-h-[45dvh] overflow-y-auto divide-y divide-[#EFEFEF] rounded-xl border border-[#E4E4E7] bg-[#FFFFFF]">
                            {invCandidates.length === 0 ? (
                              <div className="py-4 text-center text-[11px] text-[#71717A]">
                                招待できるメンバーが見つかりません
                              </div>
                            ) : (
                              invCandidates.slice(0, 15).map((cand) => {
                                const checked = groupInviteSelectedIds.includes(cand.id);
                                return (
                                  <button
                                    key={cand.id}
                                    type="button"
                                    onClick={() =>
                                      setGroupInviteSelectedIds((prev) =>
                                        prev.includes(cand.id)
                                          ? prev.filter((id) => id !== cand.id)
                                          : [...prev, cand.id]
                                      )
                                    }
                                    className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#FAFAFA]"
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <UserAvatar doodleIdx={cand.doodleIdx} sizeClass="w-7 h-7" />
                                      <div className="min-w-0">
                                        <div className="text-[11.5px] font-bold text-[#111111] truncate">{cand.name}</div>
                                        <div className="text-[9.5px] text-[#71717A] truncate">{cand.sub}</div>
                                      </div>
                                    </div>
                                    <span
                                      className={`w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                        checked
                                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                          : 'bg-[#FFFFFF] border-[#D4D4D8] text-transparent'
                                      }`}
                                    >
                                      ✓
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={selectedInv.length === 0}
                            onClick={() => {
                              if (selectedInv.length === 0) return;
                              const inviter = myName.trim() || 'あなた';
                              const invitedLabels = selectedInv.map((s) => `${s.name}さん`).join('・');
                              updateClubExtras(activeRoom.id, (prev, base) => {
                                const existing = prev.members ?? base.members ?? [];
                                const added = selectedInv.map((s, idx) => ({
                                  id: `mem_inv_${Date.now()}_${idx}`,
                                  name: s.name,
                                  campusMeta: s.sub || '在学生',
                                  preferredTime: 'いつでも',
                                  role: 'member' as ClubMemberRole,
                                  verifiedLabel: '友だち招待',
                                  joinedAt: new Date().toISOString().slice(0, 10),
                                }));
                                return {
                                  ...prev,
                                  members: [...existing, ...added],
                                  extraMessages: [
                                    ...(prev.extraMessages ?? []),
                                    {
                                      id: `sys_inv_${Date.now()}`,
                                      senderName: 'システム',
                                      senderMeta: 'グループ招待',
                                      text: `${inviter}さんが${invitedLabels}をグループに招待しました。`,
                                      time: 'たった今',
                                      msgType: 'system',
                                    },
                                  ],
                                };
                              });
                              setGroupInviteSelectedIds([]);
                              setGroupInviteOpen(false);
                              onToast?.(`${selectedInv.length}名をグループに招待しました`);
                            }}
                            className="w-full py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold disabled:opacity-40 smooth-tap"
                          >
                            {selectedInv.length > 0
                              ? `${selectedInv.length}名をグループに招待`
                              : '招待する友だちを選択'}
                          </button>
                        </div>
                      );
                    })()}

                    {isClubManager(activeRoom) && (
                      <button
                        type="button"
                        onClick={() => {
                          setChatDrawerOpen(false);
                          setManagerRoomId(activeRoom.id);
                        }}
                        className="w-full py-2.5 px-3.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold flex items-center justify-between smooth-tap"
                      >
                        <span>マネージャー管理コンソール</span>
                        {(activeRoom.pendingRequests?.length ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FFFFFF] text-[#111111] font-num text-[10px] font-bold">
                            申請 {activeRoom.pendingRequests?.length}
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Quick Manager Cover / Rating Tools */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-[#71717A]">活動・設定ショートカット</div>
                    <div className="flex flex-wrap gap-1.5">
                      {!activeRoom.isHost && activeRoom.joined && (
                        <button
                          type="button"
                          disabled={Boolean(activeRoom.ratedByMe)}
                          onClick={() => setShowMannerPicker((v) => !v)}
                          className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] disabled:opacity-45"
                        >
                          {activeRoom.ratedByMe
                            ? 'マナー評価済'
                            : 'マナー・雰囲気を評価'}
                        </button>
                      )}
                      {isClubManager(activeRoom) && !isGroupAutoArchived(activeRoom) && (
                        <label className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] cursor-pointer">
                          {roomCoverUploading ? '変更中...' : '代表画像を変更'}
                          <input
                            type="file"
                            accept="image/*"
                            disabled={roomCoverUploading || saving}
                            onChange={(e) => {
                              const f = e.target.files?.[0] ?? null;
                              e.target.value = '';
                              if (f) void handleUpdateRoomCover(activeRoom, f);
                            }}
                            className="hidden"
                          />
                        </label>
                      )}
                      {canShare && (
                        <button
                          type="button"
                          onClick={() => requestShareGroupCard(activeRoom)}
                          className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-bold text-[#111111]"
                        >
                          招待リンク共有
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void copyGroupInviteLink(activeRoom)}
                        className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-bold text-[#111111]"
                      >
                        招待URLコピー
                      </button>
                    </div>

                    {showMannerPicker && !activeRoom.ratedByMe && (
                      <div className="pt-1.5 flex flex-wrap gap-1.5 anim-fade">
                        {MANNER_FEEDBACK_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleRateManner(activeRoom.id, opt.id)}
                            className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border ${
                              opt.positive
                                ? 'bg-[#FFFFFF] border-[#111111] text-[#111111]'
                                : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Schedules Snapshot */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-bold text-[#111111]">今後の予定</span>
                      <span className="font-num text-[11px] text-[#71717A]">
                        {(activeRoom.schedules ?? []).filter((s) => s.status === 'open').length}件
                      </span>
                    </div>
                    {(activeRoom.schedules ?? []).filter((s) => s.status === 'open').length === 0 ? (
                      <p className="text-[11px] text-[#71717A]">現在募集中の予定はありません。</p>
                    ) : (
                      <div className="space-y-1.5">
                        {(activeRoom.schedules ?? [])
                          .filter((s) => s.status === 'open')
                          .slice(0, 3)
                          .map((s) => (
                            <div key={s.id} className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px]">
                              <div className="font-bold text-[#111111] truncate">{s.title}</div>
                              <div className="text-[#71717A] mt-0.5">
                                {s.dateMonth}{s.dateDay}日({s.dateWeekday}) {s.timeLabel} · {s.participants.length}/{s.maxParticipants}名
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Member List Snapshot */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-bold text-[#111111]">参加メンバー</span>
                      <span className="font-num text-[11px] text-[#71717A]">
                        {activeRoom.members?.length ?? activeRoom.memberNames.length}名
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {(activeRoom.members && activeRoom.members.length > 0
                        ? activeRoom.members
                        : activeRoom.memberNames.map((n, i) => ({
                            id: `fallback_${i}`,
                            name: n,
                            campusMeta: '在学生',
                            role: (i === 0 ? 'manager' : 'member') as ClubMemberRole,
                          }))
                      ).map((mem) => {
                        const av = resolveCampusMemberAvatar(mem.name, myName, myDoodleIdx, myAvatarUrl);
                        return (
                          <div key={mem.id} className="flex items-center gap-2.5 py-1">
                            <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-8 h-8" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[12px] font-bold text-[#111111] truncate">{mem.name}</span>
                                {mem.role === 'manager' && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold shrink-0">
                                    マネージャー
                                  </span>
                                )}
                                {mem.role === 'sub_manager' && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9px] font-bold shrink-0">
                                    副
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-[#71717A] truncate">{mem.campusMeta}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {activeRoom.joined && (
                  <div className="p-4 border-t border-[#E4E4E7] shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setChatDrawerOpen(false);
                        setPendingConfirm({
                          title: 'グループから退出しますか？',
                          message: `「${activeRoom.title}」のメンバーから抜けます。後から再参加も可能です。`,
                          confirmLabel: '退出する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            handleLeaveRoom(activeRoom.id);
                          },
                        });
                      }}
                      className="w-full py-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#B91C1C] hover:bg-[#FEF2F2] smooth-tap"
                    >
                      グループを退出する
                    </button>
                  </div>
                )}
              </aside>
            </div>

            {/* Chat Action Tool Bottom Sheet (Schedule / Lightning / Poll / Manager Notice) */}
            {chatToolModal && (
              <div ref={chatToolSheet.overlayRef} className={getExpandableSheetOverlayClass(chatToolSheet.isFullscreen, 'z-30')}>
                <div
                  onClick={() => setChatToolModal(null)}
                  className="absolute inset-0 bg-[#111111]/40 anim-fade"
                />
                <div
                  ref={chatToolSheet.sheetRef}
                  {...chatToolSheet.bodyHandlers}
                  className={`${getExpandableSheetFrameClass(chatToolSheet.isFullscreen, chatToolSheet.hasSheetInteracted, 'max-h-[86dvh]')} shadow-2xl`}
                >
                  <div
                    ref={chatToolSheet.headerDragZoneRef}
                    {...chatToolSheet.headerHandlers}
                    className="px-4 pt-2.5 pb-2.5 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
                  >
                    <SheetGrabberBar grabberProps={chatToolSheet.grabberProps} isFullscreen={chatToolSheet.isFullscreen} />
                    <div className="flex items-center justify-between">
                      <h4 className="text-[14.5px] font-bold text-[#111111]">
                        {chatToolModal === 'lightning'
                          ? '突発集合をトークに立てる'
                          : chatToolModal === 'schedule'
                            ? '新しい日程を作る'
                            : chatToolModal === 'poll'
                              ? 'グループ投票を作成'
                              : isClubManager(activeRoom)
                                ? 'マネージャーお知らせを設定'
                                : 'グループのお知らせ'}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setChatToolModal(null)}
                        className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center"
                      >
                        <AppIcon name="close" className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div ref={chatToolSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-3">

                  {(chatToolModal === 'schedule' || chatToolModal === 'lightning') && (
                    <div className="space-y-3">
                      <ScheduleFormFields
                        title={toolSchTitle}
                        onChangeTitle={setToolSchTitle}
                        titlePlaceholder={
                          chatToolModal === 'lightning'
                            ? '例: 今からカフェで勉強しませんか？'
                            : '例: 木曜5限 図書館グループワーク'
                        }
                        dateMonth={toolSchMonth}
                        onChangeDateMonth={setToolSchMonth}
                        dateDay={toolSchDay}
                        onChangeDateDay={setToolSchDay}
                        dateWeekday={toolSchWeekday}
                        onChangeDateWeekday={setToolSchWeekday}
                        timeLabel={toolSchTime}
                        onChangeTimeLabel={setToolSchTime}
                        maxParticipants={toolSchMax}
                        onChangeMaxParticipants={setToolSchMax}
                        location={toolSchLoc}
                        onChangeLocation={setToolSchLoc}
                      />
                      <button
                        type="button"
                        disabled={!toolSchTitle.trim()}
                        onClick={() => {
                          handleCreateScheduleOrLightning(
                            activeRoom,
                            {
                              title: toolSchTitle.trim(),
                              dateMonth: toolSchMonth,
                              dateDay: toolSchDay,
                              dateWeekday: toolSchWeekday,
                              timeLabel: toolSchTime.trim() || '時間相談',
                              location: toolSchLoc.trim() || activeRoom.campusSpot,
                              maxParticipants: toolSchMax,
                              kind: chatToolModal === 'lightning' ? 'lightning' : 'schedule',
                            },
                            true
                          );
                          setChatToolModal(null);
                        }}
                        className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold disabled:opacity-40 smooth-tap"
                      >
                        トークに投稿して募集する
                      </button>
                    </div>
                  )}

                  {chatToolModal === 'poll' && (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        maxLength={60}
                        value={toolPollQ}
                        onChange={(e) => setToolPollQ(e.target.value)}
                        placeholder="投票の質問（例: 来週の勉強会、何曜がいいですか？）"
                        className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12.5px] placeholder:text-[#A1A1AA] outline-none focus:border-[#111111]"
                      />
                      <div className="space-y-1.5">
                        {toolPollOpts.map((opt, idx) => (
                          <input
                            key={idx}
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setToolPollOpts((prev) =>
                                prev.map((v, i) => (i === idx ? e.target.value : v))
                              )
                            }
                            placeholder={
                              idx === 0
                                ? '選択肢 1（例: 中央図書館 2F）'
                                : idx === 1
                                  ? '選択肢 2（例: 生協カフェ）'
                                  : idx === 2
                                    ? '選択肢 3（例: オンライン）'
                                    : `選択肢 ${idx + 1}`
                            }
                            className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] placeholder:text-[#A1A1AA]"
                          />
                        ))}
                        {toolPollOpts.length < 5 && (
                          <button
                            type="button"
                            onClick={() => setToolPollOpts((prev) => [...prev, ''])}
                            className="text-[11px] font-bold text-[#111111] hover:underline"
                          >
                            ＋ 選択肢を追加
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!toolPollQ.trim() || toolPollOpts.filter((o) => o.trim()).length < 2}
                        onClick={() => {
                          handleCreatePoll(activeRoom, toolPollQ, toolPollOpts);
                          setChatToolModal(null);
                        }}
                        className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold disabled:opacity-40 smooth-tap"
                      >
                        投票をトークに送信
                      </button>
                    </div>
                  )}

                  {chatToolModal === 'notice' && (
                    isClubManager(activeRoom) ? (
                      <div className="space-y-2.5">
                        <textarea
                          rows={3}
                          maxLength={220}
                          value={toolNoticeDraft}
                          onChange={(e) => setToolNoticeDraft(e.target.value)}
                          placeholder="トーク上部に固定するマネージャーお知らせを入力..."
                          className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] p-3 text-[12.5px] outline-none focus:border-[#111111] resize-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            handleSaveManagerSettings(activeRoom, {
                              title: activeRoom.title,
                              description: activeRoom.description,
                              campusSpot: activeRoom.campusSpot,
                              targetConditionLabel: activeRoom.targetConditionLabel || '全学部歓迎',
                              maxMembers: activeRoom.maxMembers,
                              isUnlimited: Boolean(activeRoom.isUnlimited || activeRoom.maxMembers === 0),
                              joinApprovalRequired: Boolean(activeRoom.joinApprovalRequired),
                              recruitmentClosed: Boolean(activeRoom.recruitmentClosed),
                              pinnedAnnouncement: toolNoticeDraft.trim() || null,
                              circleBadge: activeRoom.circleBadge ?? null,
                            });
                            setChatToolModal(null);
                          }}
                          className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                        >
                          お知らせを固定保存する
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="p-3.5 rounded-xl bg-[#F4F4F5] text-[12.5px] text-[#111111] leading-relaxed whitespace-pre-wrap break-words">
                          {activeRoom.pinnedAnnouncement?.trim() || '現在、固定されたお知らせはありません。'}
                        </div>
                        <button
                          type="button"
                          onClick={() => setChatToolModal(null)}
                          className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                        >
                          閉じる
                        </button>
                      </div>
                    )
                  )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </ModalPortal>
      )}

      {/* Slim 3-Section Club Home / Detail View */}
      {detailRoom && (
        <ModalPortal>
          <ClubDetailView
            room={detailRoom}
            myName={myName}
            myFaculty={myFaculty}
            myYear={myYear}
            myDoodleIdx={myDoodleIdx}
            myAvatarUrl={myAvatarUrl}
            isManager={isClubManager(detailRoom)}
            hasPendingRequest={(detailRoom.pendingRequests ?? []).some(
              (r) => r.name === (myName.trim() || 'あなた')
            )}
            canShare={canShare}
            onBack={() => setDetailRoomId(null)}
            onOpenChat={() => {
              setDetailRoomId(null);
              setActiveRoomId(detailRoom.id);
            }}
            onRequestJoin={() => handleDirectJoin(detailRoom)}
            onLeaveClub={() =>
              setPendingConfirm({
                title: 'グループから退出しますか？',
                message: `「${detailRoom.title}」から退出します。後から再参加も可能です。`,
                confirmLabel: '退出する',
                danger: true,
                onConfirm: () => {
                  setPendingConfirm(null);
                  handleLeaveRoom(detailRoom.id);
                },
              })
            }
            onOpenManager={() => setManagerRoomId(detailRoom.id)}
            onToggleInterest={() => handleToggleClubInterest(detailRoom)}
            onShareClub={() => requestShareGroupCard(detailRoom)}
            onCreateSchedule={(input) => handleCreateScheduleOrLightning(detailRoom, input, true)}
            onToggleJoinSchedule={(scheduleId) => handleToggleJoinSchedule(detailRoom, scheduleId)}
            onToggleEndSchedule={(scheduleId) => handleToggleEndSchedule(detailRoom, scheduleId)}
            onRefresh={manualRefreshGroups}
          />
        </ModalPortal>
      )}

      {/* Manager Control Console Modal */}
      {managerRoom && (
        <ClubManagerModal
          room={managerRoom}
          myName={myName}
          myDoodleIdx={myDoodleIdx}
          myAvatarUrl={myAvatarUrl}
          saving={saving}
          coverUploading={roomCoverUploading}
          onClose={() => setManagerRoomId(null)}
          onSaveSettings={(patch) => handleSaveManagerSettings(managerRoom, patch)}
          onUpdateCoverFile={(file) => void handleUpdateRoomCover(managerRoom, file)}
          onChangeMemberRole={(memberId, role) => handleChangeMemberRole(managerRoom, memberId, role)}
          onRemoveMember={(memberId) => handleRemoveMember(managerRoom, memberId)}
          onApproveJoinRequest={(reqId) => handleApproveJoinRequest(managerRoom, reqId)}
          onRejectJoinRequest={(reqId) => handleRejectJoinRequest(managerRoom, reqId)}
          onArchiveClub={() => handleArchiveClub(managerRoom)}
        />
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}
    </div>
  );
}
