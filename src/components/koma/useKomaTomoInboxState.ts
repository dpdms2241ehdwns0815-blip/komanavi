'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useExpandableSheet } from '@/lib/useSwipeToClose';
import { usePullToRefresh } from '@/lib/usePullToRefresh';
import { consumeOverlayReturnAction, useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import {
  fetchKomatomoUnlockStatus,
  type KomatomoUnlockStatus,
} from '@/lib/komatomoUnlockService';
import {
  fetchKomaRequestCooldownTimestamps,
  fetchKomaRequestStatuses,
  upsertKomaRequestStatus,
} from '@/lib/liveSocialService';
import {
  getKomaRequestBlockStatus,
  loadKomaRequestCooldowns,
  recordKomaRequestRejected,
  saveKomaRequestCooldowns,
  type KomaRequestCooldownMap,
} from '@/lib/komaRequestCooldown';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { setActiveForegroundKomaThread } from '@/lib/pushNavigation';
import { derivePendingKomaRequests, type IncomingIcebreakerLike } from '@/lib/unreadState';
import { updateIcebreakerRequestStatus } from '@/lib/campusFeedService';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import type { KomaIncomingTalkRequest } from '@/components/koma/KomaInboxModal';
import type { KomaPhotoItem, KomaProfile, KomaThread, UniversityName } from '@/types/komanavi';

type InboxCommunityTab = 'groups' | 'feed' | 'talk' | 'my';

interface InboxChapterProps {
  userId?: string | null;
  uni: UniversityName;
  profiles: KomaProfile[];
  threads: KomaThread[];
  incomingIcebreakerRequests?: IncomingIcebreakerLike[];
  blockedUserIds?: string[];
  onRespondIcebreakerRequest?: (requestId: string, decision: 'accepted' | 'declined') => void;
  onStartChat: (
    profileId: string,
    peerFallback?: {
      name: string;
      sub?: string;
      doodleIdx?: number;
      avatarUrl?: string | null;
      initialMessage?: string;
      receivedRequest?: string;
      onRemoteThreadReady?: (remoteThreadId: string) => void;
    }
  ) => string;
  onMarkThreadRead: (kthId: string) => void;
  onBlockProfile?: (profileId: string, name: string) => Promise<void> | void;
  onToast?: (msg: string) => void;
  onRefresh?: () => Promise<void>;
}

interface UseKomaTomoInboxStateArgs {
  props: InboxChapterProps;
  deletedKthIds: string[];
  mutedKthIds: string[];
  persistKomaThreadPrefs: (next: { pinned?: string[]; muted?: string[]; deleted?: string[] }) => void;
  komaMainView: 'groups' | 'feed';
  setUnlockStatus: Dispatch<SetStateAction<KomatomoUnlockStatus>>;
  setUnlockLoaded: Dispatch<SetStateAction<boolean>>;
  searchTab: InboxCommunityTab | null;
  setSearchTab: Dispatch<SetStateAction<InboxCommunityTab | null>>;
  quickActionOpen: boolean;
  sheetProfileId: string | null;
  setSheetProfileId: Dispatch<SetStateAction<string | null>>;
  myEditOpen: boolean;
  closeMyEdit: () => void;
  msgLikeTarget: KomaProfile | null;
  setMsgLikeTarget: Dispatch<SetStateAction<KomaProfile | null>>;
}

export function useKomaTomoInboxState({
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
}: UseKomaTomoInboxStateArgs) {
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxTab, setInboxTab] = useState<'threads' | 'requests'>('threads');
  const [komaNotifOpen, setKomaNotifOpen] = useState(false);
  const [respondedRequestIds, setRespondedRequestIds] = useState<Record<string, 'accepted' | 'declined'>>(() =>
    readCachedJson<Record<string, 'accepted' | 'declined'>>(`komanavi_koma_req_status_${props.userId ?? 'anon'}`, {})
  );
  const readNotifStorageKey = `komanavi_koma_notif_read_v1_${props.userId ?? 'anon'}`;
  const deletedNotifStorageKey = `komanavi_koma_notif_deleted_v1_${props.userId ?? 'anon'}`;
  const seenRequestStorageKey = `komanavi_koma_req_seen_v1_${props.userId ?? 'anon'}`;
  const loadStoredIds = (key: string): string[] => {
    const parsed = readCachedJson<unknown[]>(key, []);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  };
  const [readKomaNotifIds, setReadKomaNotifIdsRaw] = useState<string[]>(() => loadStoredIds(readNotifStorageKey));
  const [deletedKomaNotifIds, setDeletedKomaNotifIdsRaw] = useState<string[]>(() => loadStoredIds(deletedNotifStorageKey));
  const [seenRequestIds, setSeenRequestIdsRaw] = useState<string[]>(() => loadStoredIds(seenRequestStorageKey));
  const persistIds = (key: string, ids: string[]) => {
    writeCachedJson(key, ids.slice(-200));
  };
  const setReadKomaNotifIds = (updater: string[] | ((prev: string[]) => string[])) => {
    setReadKomaNotifIdsRaw((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistIds(readNotifStorageKey, next);
      return next;
    });
  };
  const setDeletedKomaNotifIds = (updater: string[] | ((prev: string[]) => string[])) => {
    setDeletedKomaNotifIdsRaw((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistIds(deletedNotifStorageKey, next);
      return next;
    });
  };
  const markRequestsSeen = (ids: string[]) => {
    if (ids.every((id) => seenRequestIds.includes(id))) return;
    const next = Array.from(new Set([...seenRequestIds, ...ids]));
    setSeenRequestIdsRaw(next);
    persistIds(seenRequestStorageKey, next);
    window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
  };
  const [activeKthId, setActiveKthId] = useState<string | null>(null);
  useEffect(() => {
    setActiveForegroundKomaThread(activeKthId);
    return () => setActiveForegroundKomaThread(null);
  }, [activeKthId]);
  const [viewer, setViewer] = useState<{ kthId: string; scene: KomaPhotoItem['scene'] } | null>(null);

  const myEditSheet = useExpandableSheet({ onClose: closeMyEdit });
  const msgLikeSheet = useExpandableSheet({ onClose: () => setMsgLikeTarget(null) });
  const komaScrollRef = useRef<HTMLDivElement>(null);
  const groupsRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const feedRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const komaPull = usePullToRefresh({
    getScrollTop: () => komaScrollRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      const unlockTask = fetchKomatomoUnlockStatus(props.uni, { forceRefresh: true }).then((next) => {
        setUnlockStatus(next);
        setUnlockLoaded(true);
      });
      await Promise.all([
        unlockTask,
        props.onRefresh?.(),
        komaMainView === 'groups' ? groupsRefreshRef.current?.() : feedRefreshRef.current?.(),
      ]);
    },
  });

  useOverlayLock(inboxOpen && !activeKthId, () => setInboxOpen(false));
  useOverlayLock(Boolean(searchTab) && !quickActionOpen && !inboxOpen, () => setSearchTab(null));
  useOverlayLock(Boolean(activeKthId), () => {
    setActiveKthId(null);
    consumeOverlayReturnAction('koma-dm');
  });
  useOverlayLock(Boolean(sheetProfileId), () => setSheetProfileId(null));
  useOverlayLock(myEditOpen, closeMyEdit);
  useOverlayLock(Boolean(msgLikeTarget), () => setMsgLikeTarget(null));
  useOverlayLock(Boolean(viewer), () => setViewer(null));
  useSystemBarOverride(
    Boolean(viewer),
    { topColor: '#191F28', bottomColor: '#191F28', dark: true },
    { topColor: '#191F28', bottomColor: '#191F28', dark: true }
  );
  const blockedSet = useMemo(() => new Set(props.blockedUserIds ?? []), [props.blockedUserIds]);
  const unreadCount = props.threads.filter(
    (t) => t.unread && !blockedSet.has(t.profileId) && !mutedKthIds.includes(t.id) && !deletedKthIds.includes(t.id)
  ).length;

  const cooldownScope = props.userId ?? 'local';
  const [komaCooldowns, setKomaCooldowns] = useState<KomaRequestCooldownMap>(() =>
    loadKomaRequestCooldowns(cooldownScope)
  );
  useEffect(() => {
    setKomaCooldowns(loadKomaRequestCooldowns(cooldownScope));
  }, [cooldownScope]);

  const incomingRequests = useMemo<KomaIncomingTalkRequest[]>(
    () =>
      derivePendingKomaRequests({
        profiles: props.profiles,
        threads: props.threads,
        incomingIcebreakers: props.incomingIcebreakerRequests,
        deletedThreadIds: deletedKthIds,
        blockedIds: props.blockedUserIds,
        respondedRequestIds,
        allowDemoFallback: IS_DEMO_SEED_ENABLED,
      }),
    [props.profiles, props.threads, props.incomingIcebreakerRequests, deletedKthIds, props.blockedUserIds, respondedRequestIds]
  );

  useEffect(() => {
    const uid = props.userId;
    if (!uid || !/^[0-9a-f-]{36}$/i.test(uid)) return;
    let cancelled = false;
    void fetchKomaRequestStatuses(uid).then((remote) => {
      if (cancelled || Object.keys(remote).length === 0) return;
      setRespondedRequestIds((prev) => {
        const next = { ...remote, ...prev };
        if (typeof window !== 'undefined') {
          writeCachedJson(`komanavi_koma_req_status_${uid}`, next);
          window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
        }
        return next;
      });
    });
    void fetchKomaRequestCooldownTimestamps(uid).then((remoteTimes) => {
      if (cancelled || Object.keys(remoteTimes).length === 0) return;
      setKomaCooldowns((prev) => {
        let changed = false;
        const next: KomaRequestCooldownMap = { ...prev };
        for (const [peerId, info] of Object.entries(remoteTimes)) {
          if (info.declinedAtMs && !next[peerId]?.rejectedAtMs) {
            next[peerId] = { ...(next[peerId] ?? {}), rejectedAtMs: info.declinedAtMs };
            changed = true;
          }
        }
        if (!changed) return prev;
        saveKomaRequestCooldowns(cooldownScope, next);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [props.userId, cooldownScope]);

  const markRequestStatus = (profileId: string, decision: 'accepted' | 'declined'): Promise<void> => {
    const remotePromise =
      props.userId && /^[0-9a-f-]{36}$/i.test(props.userId)
        ? upsertKomaRequestStatus(props.userId, profileId, decision)
        : Promise.resolve();
    setRespondedRequestIds((prev) => {
      const next = { ...prev, [profileId]: decision };
      if (typeof window !== 'undefined') {
        writeCachedJson(`komanavi_koma_req_status_${props.userId ?? 'anon'}`, next);
        window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
      }
      return next;
    });
    return remotePromise;
  };

  const handleAcceptIncomingRequest = (req: KomaIncomingTalkRequest) => {
    const icePromise = req.icebreakerId
      ? updateIcebreakerRequestStatus(req.icebreakerId, 'accepted')
      : Promise.resolve(true);
    if (req.icebreakerId) {
      props.onRespondIcebreakerRequest?.(req.icebreakerId, 'accepted');
    }
    const statusWritePromise = Promise.all([
      markRequestStatus(req.profile.id, 'accepted'),
      icePromise,
    ]).then(() => undefined);
    let matchPushSent = false;
    const triggerMatchPush = (remoteThreadId?: string) => {
      if (matchPushSent) return;
      if (!props.userId || !/^[0-9a-f-]{36}$/i.test(req.profile.id)) return;
      matchPushSent = true;
      void statusWritePromise.finally(() => {
        void dispatchSocialPushEvent({
          eventType: 'koma_match',
          targetUserId: req.profile.id,
          threadId: remoteThreadId && /^[0-9a-f-]{36}$/i.test(remoteThreadId) ? remoteThreadId : undefined,
        });
      });
    };
    const kthId = props.onStartChat(req.profile.id, {
      name: req.profile.name,
      sub: `${props.uni} ${req.profile.faculty}`,
      doodleIdx: 0,
      receivedRequest: req.message.trim(),
      onRemoteThreadReady: (remoteThreadId) => {
        triggerMatchPush(remoteThreadId);
      },
    });
    if (deletedKthIds.includes(kthId)) {
      persistKomaThreadPrefs({ deleted: deletedKthIds.filter((id) => id !== kthId) });
    }
    props.onMarkThreadRead(kthId);
    setInboxTab('threads');
    setActiveKthId(kthId);
    if (/^[0-9a-f-]{36}$/i.test(kthId)) {
      triggerMatchPush(kthId);
    }
    void hapticSuccess();
  };

  const handleDeclineIncomingRequest = (req: KomaIncomingTalkRequest) => {
    if (req.icebreakerId) {
      void updateIcebreakerRequestStatus(req.icebreakerId, 'declined');
      props.onRespondIcebreakerRequest?.(req.icebreakerId, 'declined');
    }
    markRequestStatus(req.profile.id, 'declined');
    setKomaCooldowns(recordKomaRequestRejected(cooldownScope, req.profile.id));
    void hapticLight();
  };

  const handleBlockFromRequest = async (req: KomaIncomingTalkRequest) => {
    if (!props.onBlockProfile || !props.userId) {
      props.onToast?.('ログイン状態を確認できません。再ログインしてください');
      return;
    }
    try {
      await props.onBlockProfile(req.profile.id, req.profile.name);
      if (req.icebreakerId) {
        await updateIcebreakerRequestStatus(req.icebreakerId, 'declined');
        props.onRespondIcebreakerRequest?.(req.icebreakerId, 'declined');
      }
      await markRequestStatus(req.profile.id, 'declined');
    } catch {
      props.onToast?.('ブロックできませんでした。もう一度試してください');
    }
  };


  return {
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
  };
}
