'use client';

import type React from 'react';
import { useEffect } from 'react';
import {
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  stripDemoPinsFromCampusData,
} from '@/data/seed';
import { getActiveSession, subscribeAuthState, subscribeRemoteUpdates } from '@/lib/komanaviService';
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
}

/** Handles Supabase Auth session bootstrap, auth state transitions, demo-seed stripping, and realtime sync. */
export function useSupabaseSessionSync({
  uni,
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
}: UseSupabaseSessionSyncOptions): void {
  useEffect(() => {
    uniRef.current = uni;
  }, [uni, uniRef]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthBootSettled(true);
      return;
    }
    let active = true;

    const applyAuthenticatedSession = (user: { id: string; email?: string | null }) => {
      setSessionUserId(user.id);
      if (user.email) setEmail(user.email);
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
          await syncFromSupabase(session.user.id, uniRef.current);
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
        void syncFromSupabase(session.user.id, uniRef.current);
      } else {
        setSessionUserId(null);
        setRemoteSynced(false);
        setRemotePlanIds({});
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [
    syncFromSupabase,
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
    if (!sessionUserId || !isSupabaseConfigured) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeRemoteUpdates(uni, () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void syncFromSupabase(sessionUserId, uni);
      }, 280);
    });
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  }, [sessionUserId, uni, syncFromSupabase]);
}
