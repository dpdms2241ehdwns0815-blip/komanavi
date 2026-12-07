'use client';

import type React from 'react';
import { useEffect } from 'react';
import { getUniversityId } from '@/lib/komanaviService';
import {
  fetchBlockedAuthorsRemote,
  fetchLiveBoardPosts,
  fetchLiveFriendNotes,
  fetchLiveKomaProfiles,
  fetchLiveKomaThreads,
  subscribeUniversityRealtime,
} from '@/lib/liveSocialService';
import { isSupabaseConfigured } from '@/lib/supabase';
import { reconcileThreadReadState, type DmThreadPrefs, type RoomReadWatermark } from '@/lib/unreadState';
import type { FriendNote, KomaProfile, KomaThread, PostItem, UniversityName } from '@/types/komanavi';

interface UseUniversityLiveSocialOptions {
  uni: UniversityName;
  onboarded: boolean;
  sessionUserId: string | null;
  email: string;
  komaWatermarksRef: React.MutableRefObject<Record<string, RoomReadWatermark>>;
  komaPrefsRef: React.MutableRefObject<DmThreadPrefs>;
  blockedAuthorsRef: React.MutableRefObject<string[]>;
  setPosts: React.Dispatch<React.SetStateAction<PostItem[]>>;
  setKomaProfiles: React.Dispatch<React.SetStateAction<KomaProfile[]>>;
  setFriendNotes: React.Dispatch<React.SetStateAction<FriendNote[]>>;
  setKomaThreads: React.Dispatch<React.SetStateAction<KomaThread[]>>;
  setBlockedAuthors: React.Dispatch<React.SetStateAction<string[]>>;
}

/** Loads and subscribes to university-isolated board posts, KomaTomo profiles/threads, friend notes, and block lists. */
export function useUniversityLiveSocial({
  uni,
  onboarded,
  sessionUserId,
  email,
  komaWatermarksRef,
  komaPrefsRef,
  blockedAuthorsRef,
  setPosts,
  setKomaProfiles,
  setFriendNotes,
  setKomaThreads,
  setBlockedAuthors,
}: UseUniversityLiveSocialOptions): void {
  useEffect(() => {
    if (!isSupabaseConfigured || !onboarded) return;
    let cancelled = false;
    const activeUniId = getUniversityId(uni);
    const activeUid = sessionUserId || email || 'local-student';

    const applyKomaThreads = (threads: KomaThread[]) => {
      setKomaThreads(
        reconcileThreadReadState({
          threads,
          watermarks: komaWatermarksRef.current,
          deletedIds: komaPrefsRef.current.deleted,
          mutedIds: komaPrefsRef.current.muted,
          blockedIds: blockedAuthorsRef.current,
        })
      );
    };

    const refreshLiveSocial = async () => {
      const [livePosts, liveKoma, liveNotes, liveThreads, liveBlocks] = await Promise.all([
        fetchLiveBoardPosts(activeUniId),
        fetchLiveKomaProfiles(activeUniId, activeUid),
        fetchLiveFriendNotes(activeUniId),
        fetchLiveKomaThreads(activeUniId, activeUid),
        fetchBlockedAuthorsRemote(activeUid),
      ]);
      if (cancelled) return;
      if (sessionUserId) {
        setPosts(livePosts);
        setKomaProfiles(liveKoma);
        setFriendNotes(liveNotes);
        applyKomaThreads(liveThreads);
      } else {
        if (livePosts.length > 0) setPosts(livePosts);
        if (liveKoma.length > 0) setKomaProfiles(liveKoma);
        if (liveNotes.length > 0) setFriendNotes(liveNotes);
        if (liveThreads.length > 0) applyKomaThreads(liveThreads);
      }
      if (liveBlocks.length > 0) setBlockedAuthors(liveBlocks);
    };
    void refreshLiveSocial();

    const unsubscribe = subscribeUniversityRealtime({
      universityId: activeUniId,
      myUserId: activeUid,
      onBoardChanged: () => {
        void fetchLiveBoardPosts(activeUniId).then((list) => {
          if (!cancelled && (sessionUserId || list.length > 0)) setPosts(list);
        });
      },
      onNoteChanged: () => {
        void fetchLiveFriendNotes(activeUniId).then((list) => {
          if (!cancelled && (sessionUserId || list.length > 0)) setFriendNotes(list);
        });
      },
      onKomaThreadChanged: () => {
        void fetchLiveKomaThreads(activeUniId, activeUid).then((liveThreads) => {
          if (cancelled || (!sessionUserId && liveThreads.length === 0)) return;
          applyKomaThreads(liveThreads);
        });
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [
    uni,
    onboarded,
    sessionUserId,
    email,
    komaWatermarksRef,
    komaPrefsRef,
    blockedAuthorsRef,
    setPosts,
    setKomaProfiles,
    setFriendNotes,
    setKomaThreads,
    setBlockedAuthors,
  ]);
}
