"use client";

import React, { useEffect, useRef, useState } from "react";
import type { CampusGroupRoom } from "@/lib/campusGroups";
import type { ViralCardInput } from "@/lib/viralCardRenderer";
import { FIRST_RELEASE_FEATURE_FLAGS } from "@/config/appMode";
import type { CommunityTab } from "@/components/koma/useKomaTomoCommunityNavigation";
import { useKomaTomoInboxState } from "@/components/koma/useKomaTomoInboxState";
import { useKomaTomoProfileEditor } from "@/components/koma/useKomaTomoProfileEditor";
import { useOverlayLock } from "@/lib/overlayNavigation";
import { readCachedJson, readCachedString, writeCachedJson, writeCachedString } from "@/lib/localJsonCache";
import type { KomatomoUnlockStatus } from "@/lib/komatomoUnlockService";
import type { KomaTomoChapterProps } from "@/components/KomaTomoChapter";
import type { KomaProfile } from "@/types/komanavi";

type ChapterCommunityStateOptions = {
  deletedKthIds: string[];
  mutedKthIds: string[];
  persistKomaThreadPrefs: (next: { pinned?: string[]; muted?: string[]; deleted?: string[] }) => void;
  setUnlockStatus: React.Dispatch<React.SetStateAction<KomatomoUnlockStatus>>;
  setUnlockLoaded: React.Dispatch<React.SetStateAction<boolean>>;
};

export function useKomaTomoChapterCommunityState(
  props: KomaTomoChapterProps,
  { deletedKthIds, mutedKthIds, persistKomaThreadPrefs, setUnlockStatus, setUnlockLoaded }: ChapterCommunityStateOptions
) {
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [komaMainView, setKomaMainView] = useState<'groups' | 'feed'>('groups');
  const [subtabAnimClass, setSubtabAnimClass] = useState<string>('');
  const switchKomaMainView = (next: 'groups' | 'feed') => {
    if (next === 'feed' && !FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) return;
    if (next === komaMainView && !inboxOpen) return;
    setSubtabAnimClass(next === 'feed' && !inboxOpen ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    if (next === 'feed') setOpenMyIgProfileSeq(0);
    setKomaMainView(next);
  };
  const [openMyIgProfileSeq, setOpenMyIgProfileSeq] = useState(0);
  const [openComposerSeq, setOpenComposerSeq] = useState(0);
  const [openCreateGroupSeq, setOpenCreateGroupSeq] = useState(0);
  const [openLinkedGroupId, setOpenLinkedGroupId] = useState<string | null>(null);
  const [openLinkedGroupMode, setOpenLinkedGroupMode] = useState<'chat' | 'detail' | undefined>(undefined);
  const [joinedGroupRooms, setJoinedGroupRooms] = useState<CampusGroupRoom[]>([]);
  const groupMuteStorageKey = `komanavi_group_chat_mutes_v1_${props.uni}_${props.userId || 'guest'}`;
  const groupPinStorageKey = `komanavi_group_chat_pins_v1_${props.uni}_${props.userId || 'guest'}`;
  const groupReadStorageKey = `komanavi_group_chat_reads_v1_${props.uni}_${props.userId || 'guest'}`;
  const [mutedGroupRoomIds, setMutedGroupRoomIds] = useState<string[]>(() =>
    readCachedJson<string[]>(groupMuteStorageKey, [])
  );
  const [pinnedGroupRoomIds, setPinnedGroupRoomIds] = useState<string[]>(() =>
    readCachedJson<string[]>(groupPinStorageKey, [])
  );
  const [groupReadAtMap, setGroupReadAtMap] = useState<Record<string, string>>(() =>
    readCachedJson<Record<string, string>>(groupReadStorageKey, {})
  );
  useEffect(() => {
    setMutedGroupRoomIds(readCachedJson<string[]>(groupMuteStorageKey, []));
  }, [groupMuteStorageKey]);
  useEffect(() => {
    setPinnedGroupRoomIds(readCachedJson<string[]>(groupPinStorageKey, []));
  }, [groupPinStorageKey]);
  useEffect(() => {
    setGroupReadAtMap(readCachedJson<Record<string, string>>(groupReadStorageKey, {}));
  }, [groupReadStorageKey]);
  const markGroupRoomRead = React.useCallback(
    (roomId: string, latestIso?: string) => {
      const nextIso = latestIso || new Date().toISOString();
      setGroupReadAtMap((prev) => {
        const curMs = prev[roomId] ? Date.parse(prev[roomId]) : 0;
        const nextMs = Date.parse(nextIso);
        if (!Number.isFinite(nextMs) || (Number.isFinite(curMs) && curMs >= nextMs)) return prev;
        const next = { ...prev, [roomId]: nextIso };
        writeCachedJson(groupReadStorageKey, next);
        return next;
      });
    },
    [groupReadStorageKey]
  );
  const unreadGroupIds = React.useMemo(() => {
    const set = new Set<string>();
    for (const room of joinedGroupRooms) {
      if (!room.joined) continue;
      const last = room.messages[room.messages.length - 1];
      if (!last || last.isMe || last.msgType === 'system' || !last.createdAtIso) continue;
      const msgMs = Date.parse(last.createdAtIso);
      if (!Number.isFinite(msgMs)) continue;
      const readMs = groupReadAtMap[room.id] ? Date.parse(groupReadAtMap[room.id]) : 0;
      if (!Number.isFinite(readMs) || msgMs > readMs) {
        set.add(room.id);
      }
    }
    return set;
  }, [groupReadAtMap, joinedGroupRooms]);
  const hasUnreadGroups = React.useMemo(
    () => Array.from(unreadGroupIds).some((id) => !mutedGroupRoomIds.includes(id)),
    [mutedGroupRoomIds, unreadGroupIds]
  );
  const toggleGroupRoomPin = (roomId: string) => {
    const nextPinned = pinnedGroupRoomIds.includes(roomId)
      ? pinnedGroupRoomIds.filter((id) => id !== roomId)
      : [...pinnedGroupRoomIds, roomId];
    setPinnedGroupRoomIds(nextPinned);
    writeCachedJson(groupPinStorageKey, nextPinned);
  };
  const toggleGroupRoomMute = (roomId: string) => {
    const nextMuted = mutedGroupRoomIds.includes(roomId)
      ? mutedGroupRoomIds.filter((id) => id !== roomId)
      : [...mutedGroupRoomIds, roomId];
    setMutedGroupRoomIds(nextMuted);
    writeCachedJson(groupMuteStorageKey, nextMuted);
  };
  const [feedExternalPostId, setFeedExternalPostId] = useState<string | null>(null);
  const [pendingShareFeedGroup, setPendingShareFeedGroup] = useState<{ id: string; title: string; category: string } | null>(null);
  const [searchTab, setSearchTab] = useState<CommunityTab | null>(null);
  const [menuPage, setMenuPage] = useState<'mates' | 'blocked' | null>(null);
  const [savedSignal, setSavedSignal] = useState(0);
  const menuOrigin = useRef<(() => void) | undefined>(undefined);
  const menuOriginTabRef = useRef<CommunityTab | null>(null);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [quickDrawerMounted, setQuickDrawerMounted] = useState(false);
  const [quickDrawerVisible, setQuickDrawerVisible] = useState(false);
  const [quickDrawerDragX, setQuickDrawerDragX] = useState(0);
  const [quickDrawerDragging, setQuickDrawerDragging] = useState(false);
  const quickDrawerDragRef = useRef<{ x: number; y: number; t: number; locked: 'x' | 'y' | null } | null>(null);
  const [viralShareInput, setViralShareInput] = useState<ViralCardInput | null>(null);

  const { externalOpenGroupId, onClearExternalOpenGroupId } = props;
  useEffect(() => {
    if (externalOpenGroupId) {
      setKomaMainView('groups');
      setOpenLinkedGroupMode(props.externalOpenGroupMode);
      setOpenLinkedGroupId(externalOpenGroupId);
      onClearExternalOpenGroupId?.();
    }
  }, [externalOpenGroupId, onClearExternalOpenGroupId, props.externalOpenGroupMode]);

  useOverlayLock(quickActionOpen, () => {
    if (menuPage) setMenuPage(null);
    else setQuickActionOpen(false);
  });
  useEffect(() => {
    if (quickActionOpen) {
      setQuickDrawerMounted(true);
      setQuickDrawerDragX(0);
      setQuickDrawerDragging(false);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setQuickDrawerVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
      };
    }
    setQuickDrawerVisible(false);
    setQuickDrawerDragging(false);
    setQuickDrawerDragX(0);
    const closeTimer = window.setTimeout(() => {
      setQuickDrawerMounted(false);
      setMenuPage(null);
    }, 270);
    return () => window.clearTimeout(closeTimer);
  }, [quickActionOpen]);

  const [photoIndices, setPhotoIndices] = useState<Record<string, number>>({});
  const [sheetProfileId, setSheetProfileId] = useState<string | null>(null);
  const [msgLikeTarget, setMsgLikeTarget] = useState<KomaProfile | null>(null);
  const [msgLikeDraft, setMsgLikeDraft] = useState('');
  const [komaTourActive, setKomaTourActive] = useState(false);
  const [komaTourStepIdx, setKomaTourStepIdx] = useState(0);
  const [komaTourCompletedIds, setKomaTourCompletedIds] = useState<string[]>([]);
  const [komaTourCloseModalsSeq, setKomaTourCloseModalsSeq] = useState(0);
  const [komaTourPending, setKomaTourPending] = useState(false);
  const komaTourStartedRef = React.useRef(false);
  const komaTourSeenKey = `komanavi_koma_tour_seen_v1_${props.userId || 'local'}`;

  const requestFirstKomaTour = () => {
    if (komaTourStartedRef.current) return;
    if (readCachedString(komaTourSeenKey, '')) return;
    setKomaTourPending(true);
  };

  const profileEditor = useKomaTomoProfileEditor(props, komaTourActive);
  const {
    myEditOpen,
    setMyEditOpen,
    showAllFocusAreas,
    setShowAllFocusAreas,
    birthplaceCustomizedRef,
    gatePhotos,
    setGatePhotos,
    draftSpecs,
    setDraftSpecs,
    draftKonomi,
    setDraftKonomi,
    draftPhotos,
    setDraftPhotos,
    draftPurpose,
    setDraftPurpose,
    draftShowFaculty,
    setDraftShowFaculty,
    draftShowGrade,
    setDraftShowGrade,
    draftNickname,
    setDraftNickname,
    newPrivateCardDraft,
    setNewPrivateCardDraft,
    draftQa,
    setDraftQa,
    wizardStep,
    setWizardStep,
    wizardError,
    setWizardError,
    prefRegion,
    setPrefRegion,
    voiceIntro,
    voiceCapture,
    setVoiceCapture,
    voiceError,
    setVoiceError,
    playingVoiceProfId,
    stopVoicePlayback,
    closeMyEdit,
    toggleKomaVoiceRecord,
    toggleProfileVoicePlay,
    recordButtonLabel,
  } = profileEditor;
  const {
    inboxOpen,
    setInboxOpen,
    inboxTab,
    setInboxTab,
    komaNotifOpen,
    setKomaNotifOpen,
    readKomaNotifIds,
    setReadKomaNotifIds,
    deletedKomaNotifIds,
    setDeletedKomaNotifIds,
    seenRequestIds,
    markRequestsSeen,
    activeKthId,
    setActiveKthId,
    viewer,
    setViewer,
    myEditSheet,
    msgLikeSheet,
    komaScrollRef,
    groupsRefreshRef,
    feedRefreshRef,
    komaPull,
    blockedSet,
    unreadCount,
    cooldownScope,
    komaCooldowns,
    setKomaCooldowns,
    incomingRequests,
    respondedRequestIds,
    handleAcceptIncomingRequest,
    handleBlockFromRequest,
    handleDeclineIncomingRequest,
  } = useKomaTomoInboxState({
    props,
    deletedKthIds,
    mutedKthIds,
    persistKomaThreadPrefs,
    komaMainView,
    setUnlockStatus,
    setUnlockLoaded,
    searchTab,
    setSearchTab,
    quickActionOpen,
    sheetProfileId,
    setSheetProfileId,
    myEditOpen,
    closeMyEdit,
    msgLikeTarget,
    setMsgLikeTarget,
  });



  return {
    pendingConfirm, setPendingConfirm,
    komaMainView, setKomaMainView, subtabAnimClass, switchKomaMainView,
    openMyIgProfileSeq, setOpenMyIgProfileSeq, openComposerSeq, setOpenComposerSeq,
    openCreateGroupSeq, setOpenCreateGroupSeq, openLinkedGroupId, setOpenLinkedGroupId,
    openLinkedGroupMode, setOpenLinkedGroupMode, joinedGroupRooms, setJoinedGroupRooms,
    mutedGroupRoomIds, pinnedGroupRoomIds, markGroupRoomRead, unreadGroupIds, hasUnreadGroups,
    toggleGroupRoomPin, toggleGroupRoomMute, feedExternalPostId, setFeedExternalPostId,
    pendingShareFeedGroup, setPendingShareFeedGroup, searchTab, setSearchTab, menuPage, setMenuPage,
    savedSignal, setSavedSignal, menuOrigin, menuOriginTabRef, quickActionOpen, setQuickActionOpen,
    quickDrawerMounted, quickDrawerVisible, quickDrawerDragX, setQuickDrawerDragX,
    quickDrawerDragging, setQuickDrawerDragging, quickDrawerDragRef, viralShareInput, setViralShareInput,
    photoIndices, setPhotoIndices, sheetProfileId, setSheetProfileId, msgLikeTarget, setMsgLikeTarget,
    msgLikeDraft, setMsgLikeDraft, komaTourActive, setKomaTourActive, komaTourStepIdx, setKomaTourStepIdx,
    komaTourCompletedIds, setKomaTourCompletedIds, komaTourCloseModalsSeq, setKomaTourCloseModalsSeq,
    komaTourPending, setKomaTourPending, komaTourStartedRef, komaTourSeenKey,
    requestFirstKomaTour, profileEditor,
    inboxState: {
      inboxOpen, setInboxOpen, inboxTab, setInboxTab, komaNotifOpen, setKomaNotifOpen,
      readKomaNotifIds, setReadKomaNotifIds, deletedKomaNotifIds, setDeletedKomaNotifIds,
      seenRequestIds, markRequestsSeen, activeKthId, setActiveKthId, viewer, setViewer,
      myEditSheet, msgLikeSheet, komaScrollRef, groupsRefreshRef, feedRefreshRef, komaPull, blockedSet,
      unreadCount, cooldownScope, komaCooldowns, setKomaCooldowns, incomingRequests, respondedRequestIds,
      handleAcceptIncomingRequest, handleBlockFromRequest, handleDeclineIncomingRequest,
    },
  };
}
