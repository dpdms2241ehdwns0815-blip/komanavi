'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import {
  MonotonicRoomReadGuard,
  aggregateUnreadState,
  createReadWatermark,
  derivePendingKomaRequests,
  loadDmThreadPrefs,
  loadRoomReadWatermarks,
  saveRoomReadWatermarks,
  type DmThreadPrefs,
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

  const [dmWatermarks, setDmWatermarks] = useState<Record<string, RoomReadWatermark>>({});
  const [komaWatermarks, setKomaWatermarks] = useState<Record<string, RoomReadWatermark>>({});
  const [dmPrefs, setDmPrefs] = useState<DmThreadPrefs>({ pinned: [], muted: [], deleted: [] });
  const [komaPrefs, setKomaPrefs] = useState<DmThreadPrefs>({ pinned: [], muted: [], deleted: [] });
  const [seenKomaRequests, setSeenKomaRequests] = useState<string[]>([]);
  const [komaRespondedRequests, setKomaRespondedRequests] = useState<Record<string, 'accepted' | 'declined'>>({});

  const dmReadGuardRef = useRef(new MonotonicRoomReadGuard());
  const komaReadGuardRef = useRef(new MonotonicRoomReadGuard());
  const dmWatermarksRef = useRef(dmWatermarks);
  const komaWatermarksRef = useRef(komaWatermarks);
  const dmPrefsRef = useRef(dmPrefs);
  const komaPrefsRef = useRef(komaPrefs);
  const blockedAuthorsRef = useRef(blockedAuthors);
  const activeDmIdRef = useRef(activeDmId);

  useEffect(() => { dmWatermarksRef.current = dmWatermarks; }, [dmWatermarks]);
  useEffect(() => { komaWatermarksRef.current = komaWatermarks; }, [komaWatermarks]);
  useEffect(() => { dmPrefsRef.current = dmPrefs; }, [dmPrefs]);
  useEffect(() => { komaPrefsRef.current = komaPrefs; }, [komaPrefs]);
  useEffect(() => { blockedAuthorsRef.current = blockedAuthors; }, [blockedAuthors]);
  useEffect(() => { activeDmIdRef.current = activeDmId; }, [activeDmId]);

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
    }
  }, [sessionUserId, dmWmStorageKey, komaWmStorageKey]);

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
      setFriendNotes((prevNotes) => {
        const matchedIds = prevNotes.filter((n) => n.threadId === threadId && n.unread).map((n) => n.id);
        if (matchedIds.length === 0) return prevNotes;
        setReadNoteIds((prevIds) => Array.from(new Set([...prevIds, ...matchedIds])));
        return prevNotes.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n));
      });
      setDmThreads((prev) => {
        const target = prev.find((t) => t.id === threadId);
        setDmWatermarks((prevWm) => {
          const nextWm = createReadWatermark(prevWm, target ?? { id: threadId, messages: [] });
          saveRoomReadWatermarks(dmWmStorageKey, nextWm);
          return nextWm;
        });
        return prev.some((t) => t.id === threadId && t.unread)
          ? prev.map((t) => (t.id === threadId ? { ...t, unread: false } : t))
          : prev;
      });
    },
    [dmWmStorageKey, setDmThreads, setFriendNotes, setReadNoteIds]
  );

  const markKomaThreadRead = useCallback(
    (kthId: string) => {
      if (!kthId) return;
      komaReadGuardRef.current.beginRead(kthId);
      setKomaThreads((prev) => {
        const target = prev.find((t) => t.id === kthId);
        setKomaWatermarks((prevWm) => {
          const nextWm = createReadWatermark(prevWm, target ?? { id: kthId, messages: [] });
          saveRoomReadWatermarks(komaWmStorageKey, nextWm);
          return nextWm;
        });
        return prev.some((t) => t.id === kthId && t.unread)
          ? prev.map((t) => (t.id === kthId ? { ...t, unread: false } : t))
          : prev;
      });
    },
    [komaWmStorageKey, setKomaThreads]
  );

  const pendingKomaRequestIds = useMemo(
    () =>
      derivePendingKomaRequests({
        profiles: komaProfiles,
        threads: komaThreads,
        deletedThreadIds: komaPrefs.deleted,
        blockedIds: blockedAuthors,
        respondedRequestIds: komaRespondedRequests,
        allowDemoFallback: IS_DEMO_SEED_ENABLED,
      }).filter((r) => !seenKomaRequests.includes(r.id)).map((r) => r.id),
    [komaProfiles, komaThreads, komaPrefs.deleted, blockedAuthors, komaRespondedRequests, seenKomaRequests]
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
        notifications,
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
      notifications,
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
    unreadSummary,
  };
}
