'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import {
  IS_DEMO_SEED_ENABLED,
  INITIAL_DM_THREADS,
  INITIAL_FRIEND_NOTES,
  INITIAL_KOMA_PROFILES,
  INITIAL_KOMA_THREADS,
  INITIAL_POSTS,
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  stripDemoPinsFromCampusData,
} from '@/data/seed';
import { mergeQaDemoById } from '@/data/seedCore';
import { getActiveSession, isSessionAdmin, subscribeAuthState, subscribeRemoteUpdates } from '@/lib/komanaviService';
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
  setIsAdminUser?: (isAdmin: boolean) => void;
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
  setIsAdminUser,
}: UseSupabaseSessionSyncOptions): void {
  useEffect(() => {
    uniRef.current = uni;
  }, [uni, uniRef]);

  const syncFromSupabaseRef = useRef(syncFromSupabase);
  syncFromSupabaseRef.current = syncFromSupabase;
  const setIsAdminUserRef = useRef(setIsAdminUser);
  setIsAdminUserRef.current = setIsAdminUser;

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthBootSettled(true);
      return;
    }
    let active = true;

    const applyAuthenticatedSession = (user: { id: string; email?: string | null; app_metadata?: Record<string, unknown> }) => {
      setSessionUserId(user.id);
      setIsAdminUserRef.current?.(isSessionAdmin(user));
      if (user.email) setEmail(user.email);
      if (IS_DEMO_SEED_ENABLED) {
        setPosts((prev) => mergeQaDemoById(prev, INITIAL_POSTS));
        setFriendNotes((prev) => mergeQaDemoById(prev, INITIAL_FRIEND_NOTES));
        setDmThreads((prev) =>
          preserveMandatoryOfficialThread({
            filteredThreads: mergeQaDemoById(prev, INITIAL_DM_THREADS),
            previousThreads: prev,
            uni: uniRef.current,
            officialVerified: officialAccountVerifiedRef.current,
          })
        );
        setKomaProfiles((prev) => mergeQaDemoById(prev, INITIAL_KOMA_PROFILES));
        setKomaThreads((prev) => mergeQaDemoById(prev, INITIAL_KOMA_THREADS));
        return;
      }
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

    void getActiveSession()
      .then(async (session) => {
        if (!active) return;
        if (session?.user) {
          applyAuthenticatedSession(session.user);
          await syncFromSupabaseRef.current(session.user.id, uniRef.current);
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
        void syncFromSupabaseRef.current(session.user.id, uniRef.current);
      } else {
        setSessionUserId(null);
        setIsAdminUserRef.current?.(false);
        setRemoteSynced(false);
        setRemotePlanIds((prev) => (Object.keys(prev).length === 0 ? prev : {}));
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
  ]);

  useEffect(() => {
    if (!sessionUserId || isGuest || !isSupabaseConfigured) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastResumeSyncAt = 0;

    const triggerDebouncedSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        lastResumeSyncAt = Date.now();
        void syncFromSupabaseRef.current(sessionUserId, uni);
      }, 280);
    };

    const triggerCatchupSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeSyncAt < 2500) return;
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
    }, 60_000);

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
