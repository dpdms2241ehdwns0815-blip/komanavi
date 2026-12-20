'use client';

import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { GROUP_DEFAULT_COVER } from './campusGroupCreationHandlers';
import {
  buildDefaultCampusGroups,
  isDemoCampusGroupId,
  loadCampusGroups,
  loadClubExtrasMap,
  saveCampusGroups,
  type CampusGroupRoom,
  type ClubExtrasData,
  type CampusOpenChatMessage,
} from '@/lib/campusGroups';
import {
  campusGroupError,
  fetchCampusGroupMessages,
  fetchCampusGroups,
} from '@/lib/campusGroupService';
import {
  loadCachedGroupRooms,
  mergeCachedMessageList,
  readCachedGroupMessagesSync,
  readCachedGroupRoomsSync,
  saveCachedGroupMessages,
  saveCachedGroupRooms,
} from '@/lib/localChatStore';
import { mergeQaDemoById } from '@/data/seedCore';
import {
  computeTypingDelayMs,
  pickQaGroupPulseMessage,
} from '@/lib/qaLiveSimulation';
import type { UniversityName } from '@/types/komanavi';

type RemoteGroupMessages = { groupId: string; messages: CampusOpenChatMessage[] } | null;

export type RemoteGroupMessagesSetter = Dispatch<SetStateAction<RemoteGroupMessages>>;

interface UseCampusGroupDataLifecycleProps {
  activeRoomId: string | null;
  canUseLocalDemoGroups: boolean;
  createOpen: boolean;
  externalCloseModalsSignal: number;
  externalOpenCreateSignal: number;
  groupMuteStorageKey: string;
  groupPinStorageKey: string;
  isRemoteGroupUuid: (groupId: string) => boolean;
  onConsumedCreate?: () => void;
  onRegisterRefresh?: (fn: (() => Promise<void>) | null) => void;
  onToast?: (message: string) => void;
  practice: boolean;
  readRemoteUserId: string | null | undefined;
  refreshKey: number;
  setActiveRoomId: Dispatch<SetStateAction<string | null>>;
  setChatDrawerOpen: Dispatch<SetStateAction<boolean>>;
  setChatError: Dispatch<SetStateAction<string | null>>;
  setChatSearchOpen: Dispatch<SetStateAction<boolean>>;
  setChatSearchQuery: Dispatch<SetStateAction<string>>;
  setChatToolModal: Dispatch<SetStateAction<'schedule' | 'lightning' | 'poll' | 'notice' | null>>;
  setClubExtrasMap: Dispatch<SetStateAction<Record<string, ClubExtrasData>>>;
  setCreateOpen: Dispatch<SetStateAction<boolean>>;
  setCreateStep: Dispatch<SetStateAction<1 | 2>>;
  setDetailRoomId: Dispatch<SetStateAction<string | null>>;
  setFormError: Dispatch<SetStateAction<string | null>>;
  setGroupError: Dispatch<SetStateAction<string | null>>;
  setLoaded: Dispatch<SetStateAction<boolean>>;
  setLocalGroups: Dispatch<SetStateAction<CampusGroupRoom[]>>;
  setLocalMutedGroupRoomIds: Dispatch<SetStateAction<string[]>>;
  setLocalPinnedGroupRoomIds: Dispatch<SetStateAction<string[]>>;
  setManagerRoomId: Dispatch<SetStateAction<string | null>>;
  setNewCoverImageUrl: Dispatch<SetStateAction<string | null>>;
  setPendingConfirm: Dispatch<SetStateAction<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>>;
  setQaTypingGroupPeers: Dispatch<SetStateAction<Record<string, string>>>;
  setRefreshKey: Dispatch<SetStateAction<number>>;
  setRemoteGroups: Dispatch<SetStateAction<CampusGroupRoom[]>>;
  setRemoteMessages: RemoteGroupMessagesSetter;
  setShowCoverSettings: Dispatch<SetStateAction<boolean>>;
  setShowMannerPicker: Dispatch<SetStateAction<boolean>>;
  uni: UniversityName;
}

export function useCampusGroupDataLifecycle({
  activeRoomId,
  canUseLocalDemoGroups,
  createOpen,
  externalCloseModalsSignal,
  externalOpenCreateSignal,
  groupMuteStorageKey,
  groupPinStorageKey,
  isRemoteGroupUuid,
  onConsumedCreate,
  onRegisterRefresh,
  onToast,
  practice,
  readRemoteUserId,
  refreshKey,
  setActiveRoomId,
  setChatDrawerOpen,
  setChatError,
  setChatSearchOpen,
  setChatSearchQuery,
  setChatToolModal,
  setClubExtrasMap,
  setCreateOpen,
  setCreateStep,
  setDetailRoomId,
  setFormError,
  setGroupError,
  setLoaded,
  setLocalGroups,
  setLocalMutedGroupRoomIds,
  setLocalPinnedGroupRoomIds,
  setManagerRoomId,
  setNewCoverImageUrl,
  setPendingConfirm,
  setQaTypingGroupPeers,
  setRefreshKey,
  setRemoteGroups,
  setRemoteMessages,
  setShowCoverSettings,
  setShowMannerPicker,
  uni,
}: UseCampusGroupDataLifecycleProps) {
  useEffect(() => {
    if (practice) return;
    const stored = loadCampusGroups(uni, canUseLocalDemoGroups);
    if (canUseLocalDemoGroups) {
      setLocalGroups(mergeQaDemoById(stored, buildDefaultCampusGroups(uni)));
    } else {
      setLocalGroups(stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost)));
    }
  }, [canUseLocalDemoGroups, practice, setLocalGroups, uni]);

  useEffect(() => {
    if (!canUseLocalDemoGroups || practice || typeof window === 'undefined') return;
    const timers: number[] = [];
    const onGroupPulse = (ev: Event) => {
      const detail = (ev as CustomEvent<{ stepSeed?: number }>).detail;
      const stepSeed = typeof detail?.stepSeed === 'number' ? detail.stepSeed : Math.floor(Math.random() * 100);
      setLocalGroups((prev) => {
        const candidates = prev.filter((g) => !isRemoteGroupUuid(g.id) && !g.archived);
        if (candidates.length === 0) return prev;
        const picked =
          (activeRoomId ? candidates.find((g) => g.id === activeRoomId) : null) ??
          candidates[stepSeed % candidates.length];
        const roomMembers =
          picked.members && picked.members.length > 0
            ? picked.members.map((m) => ({ name: m.name, campusMeta: m.campusMeta }))
            : picked.memberNames.map((n) => ({ name: n.replace(/（.*$/, '').trim(), campusMeta: '在学生' }));
        const lastSender = picked.messages[picked.messages.length - 1]?.senderName;
        const sim = pickQaGroupPulseMessage(picked.title, roomMembers, stepSeed, lastSender ? [lastSender] : []);
        const senderLabel = sim.senderName || 'はるか';
        if (picked.id === activeRoomId) {
          setQaTypingGroupPeers((tPrev) => ({ ...tPrev, [picked.id]: senderLabel }));
          const typingMs = computeTypingDelayMs(sim.text);
          const deliverTimer = window.setTimeout(() => {
            setQaTypingGroupPeers((tPrev) => {
              const next = { ...tPrev };
              delete next[picked.id];
              return next;
            });
            setLocalGroups((latest) => {
              const updated = latest.map((g) =>
                g.id === picked.id
                  ? {
                      ...g,
                      messages: [
                        ...g.messages,
                        {
                          id: `msg_qa_pulse_${Date.now()}`,
                          senderName: senderLabel,
                          senderMeta: sim.senderMeta || '在学生',
                          text: sim.text,
                          time: 'たった今',
                          createdAtIso: new Date().toISOString(),
                        },
                      ],
                    }
                  : g
              );
              saveCampusGroups(uni, updated, canUseLocalDemoGroups);
              return updated;
            });
          }, typingMs);
          timers.push(deliverTimer);
          return prev;
        }
        const updated = prev.map((g) =>
          g.id === picked.id
            ? {
                ...g,
                messages: [
                  ...g.messages,
                  {
                    id: `msg_qa_pulse_${Date.now()}`,
                    senderName: senderLabel,
                    senderMeta: sim.senderMeta || '在学生',
                    text: sim.text,
                    time: 'たった今',
                    createdAtIso: new Date().toISOString(),
                  },
                ],
              }
            : g
        );
        saveCampusGroups(uni, updated, canUseLocalDemoGroups);
        return updated;
      });
    };
    window.addEventListener('komanavi-qa-group-pulse', onGroupPulse as EventListener);
    return () => {
      window.removeEventListener('komanavi-qa-group-pulse', onGroupPulse as EventListener);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [activeRoomId, canUseLocalDemoGroups, isRemoteGroupUuid, practice, setLocalGroups, setQaTypingGroupPeers, uni]);

  const manualRefreshGroups = async () => {
    if (!readRemoteUserId) {
      if (!practice) {
        const stored = loadCampusGroups(uni, canUseLocalDemoGroups);
        if (canUseLocalDemoGroups) {
          setLocalGroups(mergeQaDemoById(stored, buildDefaultCampusGroups(uni)));
        } else {
          setLocalGroups(stored.filter((group) => !isDemoCampusGroupId(group.id) && (group.joined || group.isHost)));
        }
      }
      return;
    }
    const controller = new AbortController();
    try {
      const incoming = await fetchCampusGroups(uni, readRemoteUserId, controller.signal);
      setRemoteGroups((previous) => {
        const outsideList = previous.find(
          (room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id)
        );
        const nextRooms = outsideList ? [...incoming, outsideList] : incoming;
        saveCachedGroupRooms(readRemoteUserId, uni, nextRooms);
        return nextRooms;
      });
      setGroupError(null);
      if (activeRoomId && incoming.some((r) => r.id === activeRoomId && r.joined)) {
        const msgs = await fetchCampusGroupMessages(activeRoomId, readRemoteUserId, controller.signal);
        setRemoteMessages((prev) => {
          const cached = prev?.groupId === activeRoomId ? prev.messages : readCachedGroupMessagesSync(readRemoteUserId, activeRoomId);
          const merged = mergeCachedMessageList(cached, msgs);
          saveCachedGroupMessages(readRemoteUserId, activeRoomId, merged);
          return { groupId: activeRoomId, messages: merged };
        });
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
    if (!readRemoteUserId) return;
    let cancelled = false;
    const syncCached = readCachedGroupRoomsSync(readRemoteUserId, uni);
    if (syncCached.length > 0) {
      setRemoteGroups((prev) => (prev.length > 0 ? prev : syncCached));
      setLoaded(true);
    }
    void loadCachedGroupRooms(readRemoteUserId, uni).then((cachedRooms) => {
      if (cancelled || cachedRooms.length === 0) return;
      setRemoteGroups((prev) => (prev.length > 0 ? prev : cachedRooms));
      setLoaded(true);
    });
    let request: AbortController | undefined;
    const refresh = async () => {
      if (document.hidden || request) return;
      const current = new AbortController();
      request = current;
      try {
        const incoming = await fetchCampusGroups(uni, readRemoteUserId, current.signal);
        if (current.signal.aborted) return;
        setRemoteGroups((previous) => {
          const outsideList = previous.find((room) => room.id === activeRoomId && !incoming.some((item) => item.id === room.id));
          const nextRooms = outsideList ? [...incoming, outsideList] : incoming;
          saveCachedGroupRooms(readRemoteUserId, uni, nextRooms);
          return nextRooms;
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
      cancelled = true;
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [
    activeRoomId,
    refreshKey,
    readRemoteUserId,
    setGroupError,
    setLoaded,
    setRemoteGroups,
    uni,
  ]);

  useEffect(() => {
    if (!createOpen) {
      setCreateStep(1);
    }
  }, [createOpen, setCreateStep]);

  useEffect(() => {
    if (externalOpenCreateSignal > 0) {
      setFormError(null);
      setActiveRoomId(null);
      setDetailRoomId(null);
      setManagerRoomId(null);
      setCreateStep(1);
      setNewCoverImageUrl((prev) => prev || GROUP_DEFAULT_COVER);
      setCreateOpen(true);
      onConsumedCreate?.();
    }
  }, [
    externalOpenCreateSignal,
    onConsumedCreate,
    setActiveRoomId,
    setCreateOpen,
    setCreateStep,
    setDetailRoomId,
    setFormError,
    setManagerRoomId,
    setNewCoverImageUrl,
  ]);

  useEffect(() => {
    setClubExtrasMap(loadClubExtrasMap(uni));
  }, [setClubExtrasMap, uni]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(groupMuteStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      setLocalMutedGroupRoomIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setLocalMutedGroupRoomIds([]);
    }
  }, [groupMuteStorageKey, setLocalMutedGroupRoomIds]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(groupPinStorageKey);
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      setLocalPinnedGroupRoomIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setLocalPinnedGroupRoomIds([]);
    }
  }, [groupPinStorageKey, setLocalPinnedGroupRoomIds]);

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
  }, [
    externalCloseModalsSignal,
    setActiveRoomId,
    setChatDrawerOpen,
    setChatToolModal,
    setCreateOpen,
    setDetailRoomId,
    setManagerRoomId,
    setPendingConfirm,
    setShowCoverSettings,
  ]);

  useEffect(() => {
    setShowCoverSettings(false);
    setShowMannerPicker(false);
    setChatSearchOpen(false);
    setChatSearchQuery('');
    setChatDrawerOpen(false);
    setChatToolModal(null);
  }, [
    activeRoomId,
    setChatDrawerOpen,
    setChatSearchOpen,
    setChatSearchQuery,
    setChatToolModal,
    setShowCoverSettings,
    setShowMannerPicker,
  ]);

  return { manualRefreshGroups };
}
