'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { markRemoteChatRoomRead } from '@/lib/komanaviService';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import {
  MonotonicRoomReadGuard,
  aggregateUnreadState,
  createReadWatermark,
  derivePendingKomaRequests,
  filterInboxNotifications,
  loadDmThreadPrefs,
  loadRoomReadWatermarks,
  saveRoomReadWatermarks,
  type DmThreadPrefs,
  type IncomingIcebreakerLike,
  type RoomReadWatermark,
} from '@/lib/unreadState';
import type {
  AppNotificationItem,
  DmThread,
  FriendNote,
  KomaProfile,
  KomaThread,
} from '@/types/komanavi';

const READ_NOTIF_IDS_STORAGE_KEY = 'komanavi_read_notif_ids_v1';

interface UseUnreadPreferencesParams {
  hydrated: boolean;
  sessionUserId: string | null;
  activeDmId: string | null;
  blockedAuthors: string[];
  dmThreads: DmThread[];
  friendNotes: FriendNote[];
  readNoteIds: string[];
  komaProfiles: KomaProfile[];
  komaThreads: KomaThread[];
  incomingIcebreakerRequests?: IncomingIcebreakerLike[];
  notifications: AppNotificationItem[];
  setDmThreads: React.Dispatch<React.SetStateAction<DmThread[]>>;
  setFriendNotes: React.Dispatch<React.SetStateAction<FriendNote[]>>;
  setReadNoteIds: React.Dispatch<React.SetStateAction<string[]>>;
  setKomaThreads: React.Dispatch<React.SetStateAction<KomaThread[]>>;
  setNotifications: React.Dispatch<React.SetStateAction<AppNotificationItem[]>>;
}

/**
 * Manages DM/Koma read watermarks, thread preferences (pinned/muted/deleted),
 * cached notification read IDs, and derived unread counters outside `page.tsx`.
 */
export function useUnreadPreferencesState({
  hydrated,
  sessionUserId,
  activeDmId,
  blockedAuthors,
  dmThreads,
  friendNotes,
  readNoteIds,
  komaProfiles,
  komaThreads,
  incomingIcebreakerRequests = [],
  notifications,
  setDmThreads,
  setFriendNotes,
  setReadNoteIds,
  setKomaThreads,
  setNotifications,
}: UseUnreadPreferencesParams) {
  const unreadUserScope = (sessionUserId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const dmWmStorageKey = `komanavi_dm_watermarks_v1_${unreadUserScope}`;
  const komaWmStorageKey = `komanavi_koma_watermarks_v1_${unreadUserScope}`;
  const deletedNotifStorageKey = `komanavi_deleted_notif_ids_v1_${unreadUserScope}`;

  const [dmWatermarks, setDmWatermarks] = useState<Record<string, RoomReadWatermark>>({});
  const [komaWatermarks, setKomaWatermarks] = useState<Record<string, RoomReadWatermark>>({});
  const [dmPrefs, setDmPrefs] = useState<DmThreadPrefs>({ pinned: [], muted: [], deleted: [] });
  const [komaPrefs, setKomaPrefs] = useState<DmThreadPrefs>({ pinned: [], muted: [], deleted: [] });
  const [seenKomaRequests, setSeenKomaRequests] = useState<string[]>([]);
  const [komaRespondedRequests, setKomaRespondedRequests] = useState<Record<string, 'accepted' | 'declined'>>({});
  const [deletedNotificationIds, setDeletedNotificationIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    const parsed = readCachedJson<unknown[]>(`komanavi_deleted_notif_ids_v1_${unreadUserScope}`, []);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  });

  const dmReadGuardRef = useRef(new MonotonicRoomReadGuard());
  const komaReadGuardRef = useRef(new MonotonicRoomReadGuard());
  const dmWatermarksRef = useRef(dmWatermarks);
  const komaWatermarksRef = useRef(komaWatermarks);
  const dmPrefsRef = useRef(dmPrefs);
  const komaPrefsRef = useRef(komaPrefs);
  const blockedAuthorsRef = useRef(blockedAuthors);
  const activeDmIdRef = useRef(activeDmId);
  const dmThreadsRef = useRef(dmThreads);
  const komaThreadsRef = useRef(komaThreads);
  const friendNotesRef = useRef(friendNotes);

  useEffect(() => { dmWatermarksRef.current = dmWatermarks; }, [dmWatermarks]);
  useEffect(() => { komaWatermarksRef.current = komaWatermarks; }, [komaWatermarks]);
  useEffect(() => { dmPrefsRef.current = dmPrefs; }, [dmPrefs]);
  useEffect(() => { komaPrefsRef.current = komaPrefs; }, [komaPrefs]);
  useEffect(() => { blockedAuthorsRef.current = blockedAuthors; }, [blockedAuthors]);
  useEffect(() => { activeDmIdRef.current = activeDmId; }, [activeDmId]);
  useEffect(() => { dmThreadsRef.current = dmThreads; }, [dmThreads]);
  useEffect(() => { komaThreadsRef.current = komaThreads; }, [komaThreads]);
  useEffect(() => { friendNotesRef.current = friendNotes; }, [friendNotes]);

  const reloadLocalReadPreferences = useCallback(() => {
    setDmPrefs(loadDmThreadPrefs(sessionUserId));
    setDmWatermarks(loadRoomReadWatermarks(dmWmStorageKey));
    setKomaWatermarks(loadRoomReadWatermarks(komaWmStorageKey));

    if (typeof window !== 'undefined') {
      const parsedKoma = readCachedJson<Partial<DmThreadPrefs>>('komanavi_koma_thread_prefs_v2_' + (sessionUserId ?? 'anon'), readCachedJson('komanavi_koma_thread_prefs_v1', {}));
      if (parsedKoma && typeof parsedKoma === 'object') {
        setKomaPrefs({
          pinned: Array.isArray(parsedKoma.pinned) ? parsedKoma.pinned : [],
          muted: Array.isArray(parsedKoma.muted) ? parsedKoma.muted : [],
          deleted: Array.isArray(parsedKoma.deleted) ? parsedKoma.deleted : [],
        });
      }
      const seen = readCachedJson<string[]>(`komanavi_koma_req_seen_v1_${sessionUserId ?? 'anon'}`, []);
      setSeenKomaRequests(Array.isArray(seen) ? seen : []);
      const reqStatus = readCachedJson<Record<string, 'accepted' | 'declined'>>(
        `komanavi_koma_req_status_${sessionUserId ?? 'anon'}`,
        {}
      );
      setKomaRespondedRequests(reqStatus && typeof reqStatus === 'object' ? reqStatus : {});
      const deletedNotifs = readCachedJson<unknown[]>(deletedNotifStorageKey, []);
      setDeletedNotificationIds(
        Array.isArray(deletedNotifs) ? deletedNotifs.filter((x): x is string => typeof x === 'string') : []
      );
    }
  }, [sessionUserId, dmWmStorageKey, komaWmStorageKey, deletedNotifStorageKey]);

  useEffect(() => {
    reloadLocalReadPreferences();
    if (typeof window === 'undefined') return;
    const onPrefsChanged = () => reloadLocalReadPreferences();
    window.addEventListener('komanavi-dm-prefs-changed', onPrefsChanged);
    window.addEventListener('komanavi-koma-prefs-changed', onPrefsChanged);
    return () => {
      window.removeEventListener('komanavi-dm-prefs-changed', onPrefsChanged);
      window.removeEventListener('komanavi-koma-prefs-changed', onPrefsChanged);
    };
  }, [reloadLocalReadPreferences]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ids = readCachedJson<unknown[]>(READ_NOTIF_IDS_STORAGE_KEY, []);
    if (Array.isArray(ids) && ids.length > 0) {
      const readIds = new Set(ids.filter((x): x is string => typeof x === 'string'));
      setNotifications((prev) => prev.map((n) => (readIds.has(n.id) ? { ...n, read: true } : n)));
    }
  }, [setNotifications]);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    const prevIds = readCachedJson<unknown[]>(READ_NOTIF_IDS_STORAGE_KEY, []);
    const merged = new Set<string>(
      Array.isArray(prevIds) ? prevIds.filter((x): x is string => typeof x === 'string') : []
    );
    notifications.forEach((n) => {
      if (n.read) merged.add(n.id);
    });
    writeCachedJson(READ_NOTIF_IDS_STORAGE_KEY, Array.from(merged).slice(-200), { debounceMs: 250 });
  }, [notifications, hydrated]);

  const markDmThreadRead = useCallback(
    (threadId: string) => {
      if (!threadId) return;
      dmReadGuardRef.current.beginRead(threadId);
      const matchedIds = friendNotesRef.current
        .filter((n) => n.threadId === threadId && n.unread)
        .map((n) => n.id);
      if (matchedIds.length > 0) {
        setReadNoteIds((prevIds) => Array.from(new Set([...prevIds, ...matchedIds])));
        setFriendNotes((prevNotes) =>
          prevNotes.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n))
        );
      }
      const target = dmThreadsRef.current.find((t) => t.id === threadId);
      const nextWatermarks = createReadWatermark(
        dmWatermarksRef.current,
        target ?? { id: threadId, messages: [] }
      );
      dmWatermarksRef.current = nextWatermarks;
      saveRoomReadWatermarks(dmWmStorageKey, nextWatermarks);
      setDmWatermarks(nextWatermarks);
      setDmThreads((prev) =>
        prev.some((t) => t.id === threadId && t.unread)
          ? prev.map((t) => (t.id === threadId ? { ...t, unread: false } : t))
          : prev
      );
      const remoteReadAtIso = new Date(nextWatermarks[threadId]?.lastReadAtMs ?? Date.now()).toISOString();
      if (
        sessionUserId &&
        /^[0-9a-f-]{36}$/i.test(sessionUserId) &&
        /^[0-9a-f-]{36}$/i.test(threadId)
      ) {
        void markRemoteChatRoomRead(threadId, sessionUserId, remoteReadAtIso);
      }
    },
    [dmWmStorageKey, sessionUserId, setDmThreads, setFriendNotes, setReadNoteIds]
  );

  const markKomaThreadRead = useCallback(
    (kthId: string) => {
      if (!kthId) return;
      komaReadGuardRef.current.beginRead(kthId);
      const target = komaThreadsRef.current.find((t) => t.id === kthId);
      const nextWatermarks = createReadWatermark(
        komaWatermarksRef.current,
        target ?? { id: kthId, messages: [] }
      );
      komaWatermarksRef.current = nextWatermarks;
      saveRoomReadWatermarks(komaWmStorageKey, nextWatermarks);
      setKomaWatermarks(nextWatermarks);
      setKomaThreads((prev) =>
        prev.some((t) => t.id === kthId && t.unread)
          ? prev.map((t) => (t.id === kthId ? { ...t, unread: false } : t))
          : prev
      );
    },
    [komaWmStorageKey, setKomaThreads]
  );

  const pendingKomaRequestIds = useMemo(
    () =>
      derivePendingKomaRequests({
        profiles: komaProfiles,
        threads: komaThreads,
        incomingIcebreakers: incomingIcebreakerRequests,
        deletedThreadIds: komaPrefs.deleted,
        blockedIds: blockedAuthors,
        respondedRequestIds: komaRespondedRequests,
        allowDemoFallback: IS_DEMO_SEED_ENABLED,
      }).filter((r) => !seenKomaRequests.includes(r.id)).map((r) => r.id),
    [komaProfiles, komaThreads, incomingIcebreakerRequests, komaPrefs.deleted, blockedAuthors, komaRespondedRequests, seenKomaRequests]
  );

  const visibleNotifications = useMemo(
    () => filterInboxNotifications(notifications, deletedNotificationIds),
    [notifications, deletedNotificationIds]
  );

  const dismissNotifications = useCallback(
    (itemsToDelete: AppNotificationItem[]) => {
      if (itemsToDelete.length === 0) return;
      const keysToAdd: string[] = [];
      itemsToDelete.forEach((item) => {
        if (item.id) keysToAdd.push(item.id);
        if (item.sourceRef) keysToAdd.push(item.sourceRef);
      });
      const removeSet = new Set(keysToAdd);
      setDeletedNotificationIds((prev) => {
        const next = Array.from(new Set([...prev, ...keysToAdd])).slice(-300);
        if (typeof window !== 'undefined') {
          writeCachedJson(deletedNotifStorageKey, next, { debounceMs: 120 });
        }
        return next;
      });
      setNotifications((prev) =>
        prev.filter((n) => !removeSet.has(n.id) && !(n.sourceRef && removeSet.has(n.sourceRef)))
      );
    },
    [deletedNotifStorageKey, setNotifications]
  );

  const unreadSummary = useMemo(
    () =>
      aggregateUnreadState({
        dmThreads,
        friendNotes,
        readNoteIds,
        dmPrefs,
        dmWatermarks,
        activeDmId,
        blockedAuthorLabels: blockedAuthors,
        komaThreads,
        komaWatermarks,
        komaPrefs,
        unseenKomaRequestIds: pendingKomaRequestIds,
        notifications: visibleNotifications,
        deletedNotificationIds,
        currentUserId: sessionUserId,
      }),
    [
      dmThreads,
      friendNotes,
      readNoteIds,
      dmPrefs,
      dmWatermarks,
      activeDmId,
      blockedAuthors,
      komaThreads,
      komaWatermarks,
      komaPrefs,
      pendingKomaRequestIds,
      visibleNotifications,
      deletedNotificationIds,
      sessionUserId,
    ]
  );

  return {
    dmWmStorageKey,
    komaWmStorageKey,
    dmWatermarks,
    komaWatermarks,
    dmPrefs,
    komaPrefs,
    komaRespondedRequests,
    dmReadGuardRef,
    komaReadGuardRef,
    dmWatermarksRef,
    komaWatermarksRef,
    dmPrefsRef,
    komaPrefsRef,
    blockedAuthorsRef,
    activeDmIdRef,
    reloadLocalReadPreferences,
    markDmThreadRead,
    markKomaThreadRead,
    pendingKomaRequestIds,
    visibleNotifications,
    dismissNotifications,
    unreadSummary,
  };
}
