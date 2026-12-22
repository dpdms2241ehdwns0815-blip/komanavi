'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import {
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  stripDemoPinsFromCampusData,
} from '@/data/seed';
import { getActiveSession, isSessionAdmin, subscribeAuthState, subscribeRemoteUpdates } from '@/lib/komanaviService';
import { clearPrivateChatMediaUrlCache } from '@/lib/media/mediaUploadClient';
import { clearRecentChatFiles } from '@/lib/recentChatFiles';
import { runAccountExitCleanup } from '@/lib/sessionCleanup';
import { isSupabaseConfigured } from '@/lib/supabase';
import { preserveMandatoryOfficialThread } from '@/lib/universityNoticeService';
import type {
  CampusMapData,
  CampusName,
  DmThread,
  FriendNote,
  KomaProfile,
  KomaThread,
  PlanCode,
  PostItem,
  UniversityName,
} from '@/types/komanavi';

interface UseSupabaseSessionSyncOptions {
  uni: UniversityName;
  isGuest?: boolean;
  sessionUserId: string | null;
  uniRef: React.MutableRefObject<UniversityName>;
  officialAccountVerifiedRef: React.MutableRefObject<boolean>;
  syncFromSupabase: (uid: string, uniName: UniversityName) => Promise<void>;
  setAuthBootSettled: React.Dispatch<React.SetStateAction<boolean>>;
  setSessionUserId: React.Dispatch<React.SetStateAction<string | null>>;
  setEmail: React.Dispatch<React.SetStateAction<string>>;
  setPosts: React.Dispatch<React.SetStateAction<PostItem[]>>;
  setFriendNotes: React.Dispatch<React.SetStateAction<FriendNote[]>>;
  setDmThreads: React.Dispatch<React.SetStateAction<DmThread[]>>;
  setKomaProfiles: React.Dispatch<React.SetStateAction<KomaProfile[]>>;
  setKomaThreads: React.Dispatch<React.SetStateAction<KomaThread[]>>;
  setCampusData: React.Dispatch<React.SetStateAction<Record<CampusName, CampusMapData>>>;
  setRemoteSynced: React.Dispatch<React.SetStateAction<boolean>>;
  setRemotePlanIds: React.Dispatch<React.SetStateAction<Partial<Record<PlanCode, string>>>>;
  setBlockedAuthors?: React.Dispatch<React.SetStateAction<string[]>>;
  setIsAdminUser?: (isAdmin: boolean) => void;
  /** Full user-state reset callback invoked on forced session expiration to prevent zombie shell re-persistence. */
  onSessionExpiredReset?: () => void;
}

/** Handles Supabase Auth session bootstrap, auth state transitions, demo-seed stripping, and realtime sync. */
export function useSupabaseSessionSync({
  uni,
  isGuest = false,
  sessionUserId,
  uniRef,
  officialAccountVerifiedRef,
  syncFromSupabase,
  setAuthBootSettled,
  setSessionUserId,
  setEmail,
  setPosts,
  setFriendNotes,
  setDmThreads,
  setKomaProfiles,
  setKomaThreads,
  setCampusData,
  setRemoteSynced,
  setRemotePlanIds,
  setBlockedAuthors,
  setIsAdminUser,
  onSessionExpiredReset,
}: UseSupabaseSessionSyncOptions): void {
  useEffect(() => {
    uniRef.current = uni;
  }, [uni, uniRef]);

  const syncFromSupabaseRef = useRef(syncFromSupabase);
  syncFromSupabaseRef.current = syncFromSupabase;
  const setIsAdminUserRef = useRef(setIsAdminUser);
  setIsAdminUserRef.current = setIsAdminUser;
  const onSessionExpiredResetRef = useRef(onSessionExpiredReset);
  onSessionExpiredResetRef.current = onSessionExpiredReset;
  const prevAuthUserIdRef = useRef<string | null>(sessionUserId);
  const lastBootSyncRef = useRef<{ uid: string; at: number } | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthBootSettled(true);
      return;
    }
    let active = true;

    const clearSessionMediaOnSwitch = (nextUserId: string | null) => {
      const prevUid = prevAuthUserIdRef.current;
      if (prevUid && prevUid !== nextUserId) {
        clearPrivateChatMediaUrlCache();
        clearRecentChatFiles();
      }
      prevAuthUserIdRef.current = nextUserId;
    };

    const applyAuthenticatedSession = (user: { id: string; email?: string | null; app_metadata?: Record<string, unknown> }) => {
      clearSessionMediaOnSwitch(user.id);
      setSessionUserId(user.id);
      setIsAdminUserRef.current?.(isSessionAdmin(user));
      if (user.email) setEmail(user.email);
      // Authenticated sessions must never receive demo seed data, even in QA builds.
      setPosts(filterOutDemoPosts);
      setFriendNotes(filterOutDemoFriendNotes);
      setDmThreads((prev) =>
        preserveMandatoryOfficialThread({
          filteredThreads: filterOutDemoDmThreads(prev),
          previousThreads: prev,
          uni: uniRef.current,
          officialVerified: officialAccountVerifiedRef.current,
        })
      );
      setKomaProfiles(filterOutDemoKomaProfiles);
      setKomaThreads(filterOutDemoKomaThreads);
      setCampusData(stripDemoPinsFromCampusData);
    };

    const triggerBootSyncOnce = (uid: string) => {
      const now = Date.now();
      const prev = lastBootSyncRef.current;
      if (prev && prev.uid === uid && now - prev.at < 4_000) {
        return;
      }
      lastBootSyncRef.current = { uid, at: now };
      void syncFromSupabaseRef.current(uid, uniRef.current);
    };

    void getActiveSession()
      .then((session) => {
        if (!active) return;
        if (session?.user) {
          applyAuthenticatedSession(session.user);
          // Do not block splash dismissal on the full remote sync waterfall;
          // cached local state renders immediately while fresh data streams in.
          triggerBootSyncOnce(session.user.id);
        }
      })
      .catch(() => {
        // Boot completes gracefully with cached local state on offline/network error
      })
      .finally(() => {
        if (active) setAuthBootSettled(true);
      });

    const unsub = subscribeAuthState((session) => {
      if (!active) return;
      if (session?.user) {
        applyAuthenticatedSession(session.user);
        triggerBootSyncOnce(session.user.id);
      } else {
        const expiredUid = prevAuthUserIdRef.current;
        clearSessionMediaOnSwitch(null);
        setSessionUserId(null);
        setIsAdminUserRef.current?.(false);
        setRemoteSynced(false);
        setRemotePlanIds((prev) => (Object.keys(prev).length === 0 ? prev : {}));
        if (expiredUid) {
          void runAccountExitCleanup({
            prevUserId: expiredUid,
            reason: 'session_expired',
            onResetState: () => {
              if (onSessionExpiredResetRef.current) {
                onSessionExpiredResetRef.current();
                return;
              }
              setEmail('');
              setPosts([]);
              setFriendNotes([]);
              setDmThreads([]);
              setKomaProfiles([]);
              setKomaThreads([]);
              setBlockedAuthors?.([]);
            },
          });
        }
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [
    uniRef,
    officialAccountVerifiedRef,
    setAuthBootSettled,
    setSessionUserId,
    setEmail,
    setPosts,
    setFriendNotes,
    setDmThreads,
    setKomaProfiles,
    setKomaThreads,
    setCampusData,
    setRemoteSynced,
    setRemotePlanIds,
    setBlockedAuthors,
  ]);

  useEffect(() => {
    if (!sessionUserId || isGuest || !isSupabaseConfigured) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastResumeSyncAt = 0;

    const triggerDebouncedSync = (info?: { table?: string; eventType?: string; senderId?: string; roomId?: string }) => {
      // Skip redundant full 16-table workspace fetch for our own outgoing DM insert or read-watermark updates
      if (info?.table === 'messages' && info.senderId && info.senderId === sessionUserId) {
        return;
      }
      if (info?.table === 'chat_members' && info.eventType === 'UPDATE') {
        return;
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        lastResumeSyncAt = Date.now();
        void syncFromSupabaseRef.current(sessionUserId, uni);
      }, 280);
    };

    const triggerCatchupSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeSyncAt < 20_000) return;
      lastResumeSyncAt = now;
      void syncFromSupabaseRef.current(sessionUserId, uni);
    };

    const unsub = subscribeRemoteUpdates(uni, triggerDebouncedSync, sessionUserId);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerCatchupSync();
    };
    window.addEventListener('focus', triggerCatchupSync);
    window.addEventListener('online', triggerCatchupSync);
    document.addEventListener('visibilitychange', onVisibility);
    const catchupTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') triggerCatchupSync();
    }, 120_000);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.clearInterval(catchupTimer);
      window.removeEventListener('focus', triggerCatchupSync);
      window.removeEventListener('online', triggerCatchupSync);
      document.removeEventListener('visibilitychange', onVisibility);
      unsub();
    };
  }, [sessionUserId, isGuest, uni]);
}
