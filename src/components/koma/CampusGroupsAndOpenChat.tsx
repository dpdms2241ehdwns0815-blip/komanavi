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
  type ClubBoardPost,
  type ClubExtrasData,
  type ClubMeetupSchedule,
  type ClubMemberRole,
  type ClubPoll,
  type MannerFeedbackId,
} from '@/lib/campusGroups';
import { ClubDetailView } from '@/components/koma/ClubDetailView';
import { ClubJoinSetupModal, type ClubJoinProfileInput } from '@/components/koma/ClubJoinSetupModal';
import { ClubManagerModal } from '@/components/koma/ClubManagerModal';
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
import { getExpandableSheetFrameClass, useExpandableSheet } from '@/lib/useSwipeToClose';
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
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#FAFAFA] border border-dashed border-[#D4D4D8] rounded-xl text-[#71717A]">
              <span className={compact ? 'text-[8px] font-bold' : 'text-[9.5px] font-bold leading-tight text-center'}>
                {compact ? '写真' : '写真\n必須'}
              </span>
            </div>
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
  const [joinSetupRoomId, setJoinSetupRoomId] = useState<string | null>(null);
  const [managerRoomId, setManagerRoomId] = useState<string | null>(null);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatToolModal, setChatToolModal] = useState<'schedule' | 'lightning' | 'poll' | 'notice' | null>(null);
  const [toolSchTitle, setToolSchTitle] = useState('');
  const [toolSchMonth, setToolSchMonth] = useState('12月');
  const [toolSchDay, setToolSchDay] = useState('10');
  const [toolSchWeekday, setToolSchWeekday] = useState('木');
  const [toolSchTime, setToolSchTime] = useState('13:00〜14:30');
  const [toolSchLoc, setToolSchLoc] = useState('');
  const [toolSchMax, setToolSchMax] = useState(6);
  const [toolPollQ, setToolPollQ] = useState('');
  const [toolPollOpts, setToolPollOpts] = useState<string[]>(['図書館 2F', '生協カフェ', 'オンライン']);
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
      setJoinSetupRoomId(null);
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
  useOverlayLock(Boolean(joinSetupRoomId), () => setJoinSetupRoomId(null));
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
  const joinSetupRoom = joinSetupRoomId ? groups.find((g) => g.id === joinSetupRoomId) ?? null : null;
  const managerRoom = managerRoomId ? groups.find((g) => g.id === managerRoomId) ?? null : null;

  const updateClubExtras = (
    groupId: string,
    updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData
  ) => {
    const baseRoom = groups.find((g) => g.id === groupId);
    if (!baseRoom) return;
    setClubExtrasMap((prev) => {
      const current = prev[groupId] ?? {};
      const nextEntry = updater(current, baseRoom);
      const nextMap = { ...prev, [groupId]: nextEntry };
      if (!practice) saveClubExtrasMap(uni, nextMap);
      return nextMap;
    });
  };

  const isClubManager = (room: CampusGroupRoom | null): boolean => {
    if (!room) return false;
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
  const canShare = Boolean(onShareGroupCard && (remoteUserId || isMasterUser));

  const performRemoteAction = async (action: Parameters<typeof updateCampusGroup>[0], groupId: string,
    input: Parameters<typeof updateCampusGroup>[2], onSuccess: () => void) => {
    if (!remoteUserId || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setActionError(null);
    try {
      await updateCampusGroup(action, groupId, input);
      try {
        const [room] = await fetchCampusGroups(uni, remoteUserId, undefined, groupId);
        if (room) {
          setRemoteGroups((previous) => {
            const exists = previous.some((item) => item.id === groupId);
            if (action === 'create' || !exists) {
              return [room, ...previous.filter((item) => item.id !== groupId)];
            }
            return previous.map((item) => (item.id === groupId ? room : item));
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

  const applyJoinClubUpdates = (room: CampusGroupRoom, profile?: ClubJoinProfileInput) => {
    const nick = profile?.nickname.trim() || myName.trim() || 'あなた';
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
              intro: profile?.intro || undefined,
              preferredTime: profile?.preferredTime || 'いつでも',
              role: 'member' as ClubMemberRole,
              verifiedLabel: '在学メール認証済',
              attributeSummary: attrSummary,
              joinedAt: new Date().toISOString().slice(0, 10),
            },
          ];

      const nextBoards: ClubBoardPost[] = [...(prev.boardPosts ?? base.boardPosts ?? [])];
      if (profile?.greetingAnswer?.trim()) {
        nextBoards.unshift({
          id: `bp_${Date.now()}`,
          category: '参加あいさつ',
          authorName: nick,
          authorMeta: attrSummary || '在学生',
          timeLabel: 'たった今',
          questionPrompt: 'Q. 参加のきっかけ・やってみたい活動は？',
          body: profile.greetingAnswer.trim(),
          likes: 0,
          views: 1,
          comments: [],
        });
      }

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
        {
          id: `bot_${Date.now() + 1}`,
          senderName: 'マネージャーボット',
          senderMeta: '公式案内',
          text: `こんにちは！\n「${room.title}」へようこそ。\n\n掲示板で参加あいさつを残したり、チャット上部の「日程」「突発集合」からいつでも予定を立てられます！`,
          time: nowTime,
          msgType: 'bot_welcome',
          actionLabel: '参加あいさつを書く',
        },
      ];

      return {
        ...prev,
        members: nextMembers,
        boardPosts: nextBoards,
        extraMessages: welcomeMsgs,
        removedMemberNames: (prev.removedMemberNames ?? []).filter((n) => n !== memberTag && n !== nick),
        myClubProfile: {
          nickname: nick,
          intro: profile?.intro || '',
          preferredTime: profile?.preferredTime || 'いつでも',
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

  const handleJoinWithProfile = (room: CampusGroupRoom, profile: ClubJoinProfileInput) => {
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!unlimited && room.memberNames.length >= room.maxMembers) {
      onToast?.('このグループは定員に達しています');
      setJoinSetupRoomId(null);
      return;
    }

    if (room.joinApprovalRequired && !isClubManager(room)) {
      const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
      updateClubExtras(room.id, (prev, base) => ({
        ...prev,
        pendingRequests: [
          ...(prev.pendingRequests ?? base.pendingRequests ?? []),
          {
            id: `req_${Date.now()}`,
            name: profile.nickname,
            campusMeta: attrSummary || '在学生',
            intro: profile.intro,
            preferredTime: profile.preferredTime,
            greetingAnswer: profile.greetingAnswer,
            attributeSummary: attrSummary,
            requestedAt: 'たった今',
          },
        ],
      }));
      setJoinSetupRoomId(null);
      onToast?.('マネージャーに参加申請を送りました（承認後にトークへ入れます）');
      return;
    }

    if (remoteUserId) {
      void performRemoteAction('join', room.id, undefined, () => {
        applyJoinClubUpdates(room, profile);
        setJoinSetupRoomId(null);
        setDetailRoomId(null);
        setActiveRoomId(room.id);
        onToast?.(`「${room.title}」に参加しました`);
      });
      return;
    }

    applyJoinClubUpdates(room, profile);
    setJoinSetupRoomId(null);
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
        if (!remoteUserId) {
          persistLocalOnly(groups.map((g) => (g.id === room.id ? { ...g, archived: true } : g)));
        }
        updateClubExtras(room.id, (prev) => ({ ...prev, recruitmentClosed: true }));
        onToast?.('グループを運営終了にしました');
      },
    });
  };

  const requestShareGroupCard = (room: CampusGroupRoom) => {
    if (!onShareGroupCard || (!isMasterUser && !remoteGroups.some((group) => group.id === room.id))) return;
    setPendingConfirm({
      title: `「${room.title}」を招待共有しますか？`,
      message: 'このグループの招待カードを生成して共有できます。',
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
      setFormError('グループの代表画像を設定してください（必須）。');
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
    const finishCreate = (groupId: string) => {
      updateClubExtras(groupId, (prev) => ({
        ...prev,
        isPersistentClub: true,
        targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
        joinApprovalRequired: newApprovalRequired,
        establishedLabel: `${new Date().getFullYear()}年${new Date().getMonth() + 1}月 開設`,
      }));
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewSpot('');
      setNewSchedule('');
      setNewTargetCondition('');
      setNewUnlimited(false);
      setNewApprovalRequired(false);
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
      void performRemoteAction('create', id, payload, () => finishCreate(id));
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
              placeholder="検索（グループ・場所・キーワード）"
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
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-[14px] font-bold text-[#111111] leading-snug line-clamp-1">
                          {room.title}
                        </h3>
                        {room.recruitmentClosed ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#71717A] text-[10px] font-semibold shrink-0">
                            募集停止
                          </span>
                        ) : room.joined ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold shrink-0">
                            参加中
                          </span>
                        ) : isFull ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#71717A] text-[10px] font-semibold shrink-0">
                            満員
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold text-[#2563EB] shrink-0">
                            募集中
                          </span>
                        )}
                      </div>

                      <p className="text-[12px] text-[#52525B] leading-snug line-clamp-1 mt-0.5">
                        {room.description}
                      </p>

                      {/* Karrot-style Compact Single-Line Meta Row */}
                      <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] text-[#71717A]">
                        <span className="inline-flex items-center gap-0.5 min-w-0 max-w-[165px]">
                          <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                          <span className="truncate">{room.campusSpot}</span>
                        </span>
                        <span className="text-[#D4D4D8]">·</span>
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
                            <span className="text-[#D4D4D8]">·</span>
                            <span className="font-num text-[10.5px] font-semibold text-[#111111] shrink-0">
                              予定 {openScheduleCount}件
                            </span>
                          </>
                        )}
                        <span className="text-[#D4D4D8]">·</span>
                        <span className="font-num px-1.5 py-0.5 rounded-md bg-[#F4F4F5] text-[#52525B] text-[10.5px] font-bold shrink-0">
                          {formatLastConversationLabel(room)}
                        </span>
                      </div>

                      {(matchedTags.length > 0 || room.joinApprovalRequired) && (
                        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                          {matchedTags.length > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#2563EB] text-[10px] font-semibold">
                              #{matchedTags[0]}
                            </span>
                          )}
                          {room.joinApprovalRequired && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#52525B] text-[10px] font-semibold">
                              承認制
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Participant Small Avatars Row Below Cover/Thumbnail (Max 5 + '...' when 6+) */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ParticipantAvatarStrip
                        memberNames={room.memberNames}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                      />
                      <span className="font-num text-[10.5px] font-medium text-[#71717A] truncate">
                        {unlimited
                          ? `${room.memberNames.length}名参加中`
                          : `参加者 ${room.memberNames.length}/${room.maxMembers}名`}
                      </span>
                    </div>
                    <span className="text-[10.5px] font-medium text-[#71717A] shrink-0">
                      {formatArchiveStatus(room)}
                    </span>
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
                      {canShare && (isMasterUser || remoteGroups.some((group) => group.id === room.id)) && (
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
          <div ref={createSheet.overlayRef} className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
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
                      ユーザーが必ず設定した代表画像がグループ一覧に表示されます。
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
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col anim-slide">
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
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#111111] border-2 border-[#FFFFFF]" />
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
                    setToolSchLoc(activeRoom.campusSpot || 'キャンパス内');
                    setChatToolModal('schedule');
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] shrink-0 inline-flex items-center gap-1 disabled:opacity-40 smooth-tap"
                >
                  <AppIcon name="calendar" className="w-3 h-3" />
                  <span>日程を作る</span>
                </button>
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolSchTitle('');
                    setToolSchLoc(activeRoom.campusSpot || 'キャンパス内');
                    setToolSchTime('今日これから');
                    setChatToolModal('lightning');
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#111111] border border-[#111111] text-[11px] font-bold text-[#FFFFFF] shrink-0 inline-flex items-center gap-1 disabled:opacity-40 smooth-tap"
                >
                  <AppIcon name="zap" className="w-3 h-3" />
                  <span>突発集合</span>
                </button>
                <button
                  type="button"
                  disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)}
                  onClick={() => {
                    setToolPollQ('');
                    setToolPollOpts([activeRoom.campusSpot || '中央図書館', '生協カフェ', 'オンライン']);
                    setChatToolModal('poll');
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] shrink-0 inline-flex items-center gap-1 disabled:opacity-40 smooth-tap"
                >
                  <AppIcon name="clipboard" className="w-3 h-3" />
                  <span>投票</span>
                </button>
                {isClubManager(activeRoom) && (
                  <button
                    type="button"
                    onClick={() => {
                      setToolNoticeDraft(activeRoom.pinnedAnnouncement ?? '');
                      setChatToolModal('notice');
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] shrink-0 inline-flex items-center gap-1 smooth-tap"
                  >
                    <AppIcon name="bell" className="w-3 h-3" />
                    <span>お知らせ</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving || !activeRoom.joined || isGroupAutoArchived(activeRoom) || Boolean(activeRoom.safetyCheckedIn)}
                  onClick={() =>
                    setPendingConfirm({
                      title: '無事合流（安全チェックイン）を記録しますか？',
                      message: '参加メンバーへ安全チェックイン完了の通知がチャットに記録されます。',
                      confirmLabel: 'チェックインを記録',
                      onConfirm: () => {
                        setPendingConfirm(null);
                        handleSafetyCheckIn(activeRoom.id);
                      },
                    })
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 shrink-0 smooth-tap ${
                    activeRoom.safetyCheckedIn
                      ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#52525B]'
                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  <AppIcon name={activeRoom.safetyCheckedIn ? 'check' : 'shield'} className="w-3 h-3" />
                  <span>{activeRoom.safetyCheckedIn ? '安全済' : '安全チェック'}</span>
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
                const filteredMsgs = q
                  ? activeRoom.messages.filter(
                      (m) =>
                        m.text.toLowerCase().includes(q) ||
                        m.senderName.toLowerCase().includes(q)
                    )
                  : activeRoom.messages;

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

                  if (msg.msgType === 'bot_welcome') {
                    return (
                      <div key={msg.id} className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center shrink-0 mt-0.5">
                          <AppIcon name="sparkles" className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0 max-w-[85%] rounded-2xl rounded-tl-[4px] bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2.5 shadow-sm">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11.5px] font-bold text-[#111111]">
                              {msg.senderName}
                            </span>
                            <span className="font-num text-[10px] text-[#71717A]">{msg.time}</span>
                          </div>
                          <p className="text-[12.5px] text-[#3F3F46] leading-relaxed whitespace-pre-line">
                            {msg.text}
                          </p>
                          <button
                            type="button"
                            onClick={() => setDetailRoomId(activeRoom.id)}
                            className="w-full py-2 rounded-xl bg-[#F4F4F5] hover:bg-[#E4E4E7] text-[11.5px] font-bold text-[#111111] smooth-tap"
                          >
                            {msg.actionLabel || '参加あいさつ・グループ詳細を見る'}
                          </button>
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
                        <div className="flex items-end gap-1.5 max-w-[82%] flex-row-reverse">
                          <div className="px-3.5 py-2.5 rounded-2xl rounded-tr-[4px] bg-[#111111] text-[#FFFFFF] text-[13px] leading-relaxed shadow-sm">
                            {msg.text}
                          </div>
                          <span className="font-num text-[10px] text-[#71717A] shrink-0 pb-0.5">{msg.time}</span>
                        </div>
                      </div>
                    );
                  }
                  const senderMember = (activeRoom.members ?? []).find((m) => m.name === msg.senderName);
                  return (
                    <div key={msg.id} className="flex items-start gap-2.5">
                      <UserAvatar
                        doodleIdx={msgAv.doodleIdx}
                        customPhotoUrl={msgAv.photoUrl}
                        sizeClass="w-8 h-8 mt-0.5"
                      />
                      <div className="flex-1 min-w-0 flex flex-col items-start">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                          <span className="text-[11.5px] font-bold text-[#111111]">{msg.senderName}</span>
                          {senderMember?.role === 'manager' && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                              マネージャー
                            </span>
                          )}
                          {senderMember?.role === 'sub_manager' && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9px] font-bold">
                              副マネージャー
                            </span>
                          )}
                          {msg.senderMeta && (
                            <span className="text-[10.5px] text-[#71717A]">{msg.senderMeta}</span>
                          )}
                        </div>
                        <div className="flex items-end gap-1.5 max-w-[88%]">
                          <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-[4px] bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[13px] leading-relaxed shadow-sm">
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
                  onClick={() => setJoinSetupRoomId(activeRoom.id)}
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

            {/* Chat Room Slide-Over Drawer (☰): Club Detail, Manager Console, Schedules, Members, Leave */}
            {chatDrawerOpen && (
              <div className="absolute inset-0 z-20 flex justify-end">
                <div
                  onClick={() => setChatDrawerOpen(false)}
                  className="absolute inset-0 bg-[#111111]/35 anim-fade"
                />
                <aside className="relative z-10 w-[84%] max-w-[320px] h-full bg-[#FFFFFF] flex flex-col shadow-2xl border-l border-[#E4E4E7]">
                  <div className="px-4 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
                    <span className="text-[14px] font-bold text-[#111111]">グループメニュー</span>
                    <button
                      type="button"
                      onClick={() => setChatDrawerOpen(false)}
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
                        <span>グループ詳細・掲示板を開く</span>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[#71717A]" />
                      </button>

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
                        {canShare && (isMasterUser || currentRemoteRoomId) && (
                          <button
                            type="button"
                            onClick={() => requestShareGroupCard(activeRoom)}
                            className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-bold text-[#111111]"
                          >
                            招待リンク共有
                          </button>
                        )}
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
            )}

            {/* Chat Action Tool Bottom Sheet (Schedule / Lightning / Poll / Manager Notice) */}
            {chatToolModal && (
              <div className="absolute inset-0 z-30 flex items-end justify-center sm:p-4">
                <div
                  onClick={() => setChatToolModal(null)}
                  className="absolute inset-0 bg-[#111111]/40 anim-fade"
                />
                <div className="relative z-10 w-full max-w-[440px] rounded-t-[24px] sm:rounded-[24px] bg-[#FFFFFF] p-4 space-y-3 shadow-2xl border-t border-[#E4E4E7]">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[14.5px] font-bold text-[#111111]">
                      {chatToolModal === 'lightning'
                        ? '突発集合をトークに立てる'
                        : chatToolModal === 'schedule'
                          ? '新しい日程を作る'
                          : chatToolModal === 'poll'
                            ? 'グループ投票を作成'
                            : 'マネージャーお知らせを設定'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setChatToolModal(null)}
                      className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center"
                    >
                      <AppIcon name="close" className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {(chatToolModal === 'schedule' || chatToolModal === 'lightning') && (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        maxLength={40}
                        value={toolSchTitle}
                        onChange={(e) => setToolSchTitle(e.target.value)}
                        placeholder={
                          chatToolModal === 'lightning'
                            ? '例: 今からカフェで勉強しませんか？'
                            : '例: 木曜5限 図書館グループワーク'
                        }
                        className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12.5px] outline-none focus:border-[#111111]"
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={toolSchMonth}
                          onChange={(e) => setToolSchMonth(e.target.value)}
                          placeholder="12月"
                          className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-2 text-[12px] text-center"
                        />
                        <input
                          type="text"
                          value={toolSchDay}
                          onChange={(e) => setToolSchDay(e.target.value)}
                          placeholder="12"
                          className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-2 text-[12px] text-center"
                        />
                        <input
                          type="text"
                          value={toolSchWeekday}
                          onChange={(e) => setToolSchWeekday(e.target.value)}
                          placeholder="木"
                          className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-2 text-[12px] text-center"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={toolSchTime}
                          onChange={(e) => setToolSchTime(e.target.value)}
                          placeholder="時間（例: 16:30〜）"
                          className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px]"
                        />
                        <input
                          type="number"
                          min={3}
                          max={30}
                          value={toolSchMax}
                          onChange={(e) => setToolSchMax(Math.max(3, Number(e.target.value) || 4))}
                          className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] font-num"
                        />
                      </div>
                      <input
                        type="text"
                        value={toolSchLoc}
                        onChange={(e) => setToolSchLoc(e.target.value)}
                        placeholder="集合場所"
                        className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px]"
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
                        className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12.5px] outline-none focus:border-[#111111]"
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
                            placeholder={`選択肢 ${idx + 1}`}
                            className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px]"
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
                          });
                          setChatToolModal(null);
                        }}
                        className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                      >
                        お知らせを固定保存する
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </ModalPortal>
      )}

      {/* Karrot-Style Persistent Club Home / Detail View */}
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
            canShare={canShare && (isMasterUser || remoteGroups.some((g) => g.id === detailRoom.id))}
            onBack={() => setDetailRoomId(null)}
            onOpenChat={() => {
              setDetailRoomId(null);
              setActiveRoomId(detailRoom.id);
            }}
            onRequestJoin={() => setJoinSetupRoomId(detailRoom.id)}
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
            onCreateBoardPost={(input) => handleCreateBoardPost(detailRoom, input)}
            onToggleLikeBoardPost={(postId) => handleToggleLikeBoardPost(detailRoom, postId)}
            onAddBoardComment={(postId, body) => handleAddBoardComment(detailRoom, postId, body)}
          />
        </ModalPortal>
      )}

      {/* 2-Step Club Join Profile Setup Modal */}
      {joinSetupRoom && (
        <ClubJoinSetupModal
          room={joinSetupRoom}
          defaultName={myName.trim() || 'あなた'}
          myFaculty={myFaculty}
          myYear={myYear}
          myDoodleIdx={myDoodleIdx}
          myAvatarUrl={myAvatarUrl}
          saving={saving}
          onCancel={() => setJoinSetupRoomId(null)}
          onConfirmJoin={(profile) => handleJoinWithProfile(joinSetupRoom, profile)}
        />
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
