'use client';

import type React from 'react';
import { useEffect } from 'react';
import {
  IS_DEMO_SEED_ENABLED,
  mergeQaDemoById,
  shouldPreserveQaDemoData,
} from '@/data/seedCore';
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
  isGuest?: boolean;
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
  isGuest = false,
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
    // Pure guest mode must never establish Supabase Realtime channels or member social RPCs
    if (!isSupabaseConfigured || !onboarded || isGuest || !sessionUserId) return;
    let cancelled = false;
    const activeUniId = getUniversityId(uni);
    const activeUid = sessionUserId;
    const preserveQaDemo = shouldPreserveQaDemoData(IS_DEMO_SEED_ENABLED, isGuest, activeUid);
    let qaSeedPromise: Promise<typeof import('@/data/seed') | null> = preserveQaDemo
      ? import('@/data/seed')
      : Promise.resolve(null);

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
      const [[livePosts, liveKoma, liveNotes, liveThreads, liveBlocks], seedMod] = await Promise.all([
        Promise.all([
          fetchLiveBoardPosts(activeUniId),
          fetchLiveKomaProfiles(activeUniId, activeUid),
          fetchLiveFriendNotes(activeUniId),
          fetchLiveKomaThreads(activeUniId, activeUid),
          fetchBlockedAuthorsRemote(activeUid),
        ]),
        qaSeedPromise,
      ]);
      if (cancelled) return;
      if (preserveQaDemo && seedMod) {
        setPosts((prev) => mergeQaDemoById(livePosts, prev.length > 0 ? prev : seedMod.INITIAL_POSTS));
        setKomaProfiles((prev) => mergeQaDemoById(liveKoma, prev.length > 0 ? prev : seedMod.INITIAL_KOMA_PROFILES));
        setFriendNotes((prev) => mergeQaDemoById(liveNotes, prev.length > 0 ? prev : seedMod.INITIAL_FRIEND_NOTES));
        setKomaThreads((prev) => {
          const merged = mergeQaDemoById(liveThreads, prev.length > 0 ? prev : seedMod.INITIAL_KOMA_THREADS);
          return reconcileThreadReadState({
            threads: merged,
            watermarks: komaWatermarksRef.current,
            deletedIds: komaPrefsRef.current.deleted,
            mutedIds: komaPrefsRef.current.muted,
            blockedIds: blockedAuthorsRef.current,
          });
        });
      } else if (sessionUserId) {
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
        void Promise.all([fetchLiveBoardPosts(activeUniId), qaSeedPromise]).then(([list, seedMod]) => {
          if (cancelled) return;
          if (preserveQaDemo && seedMod) {
            setPosts((prev) => mergeQaDemoById(list, prev.length > 0 ? prev : seedMod.INITIAL_POSTS));
          } else if (sessionUserId || list.length > 0) {
            setPosts(list);
          }
        });
      },
      onNoteChanged: () => {
        void Promise.all([fetchLiveFriendNotes(activeUniId), qaSeedPromise]).then(([list, seedMod]) => {
          if (cancelled) return;
          if (preserveQaDemo && seedMod) {
            setFriendNotes((prev) => mergeQaDemoById(list, prev.length > 0 ? prev : seedMod.INITIAL_FRIEND_NOTES));
          } else if (sessionUserId || list.length > 0) {
            setFriendNotes(list);
          }
        });
      },
      onKomaThreadChanged: () => {
        void Promise.all([fetchLiveKomaThreads(activeUniId, activeUid), qaSeedPromise]).then(([liveThreads, seedMod]) => {
          if (cancelled) return;
          if (preserveQaDemo && seedMod) {
            setKomaThreads((prev) => {
              const merged = mergeQaDemoById(liveThreads, prev.length > 0 ? prev : seedMod.INITIAL_KOMA_THREADS);
              return reconcileThreadReadState({
                threads: merged,
                watermarks: komaWatermarksRef.current,
                deletedIds: komaPrefsRef.current.deleted,
                mutedIds: komaPrefsRef.current.muted,
                blockedIds: blockedAuthorsRef.current,
              });
            });
            return;
          }
          if (!sessionUserId && liveThreads.length === 0) return;
          applyKomaThreads(liveThreads);
        });
      },
    });

    let lastSocialCatchupAt = Date.now();
    const triggerCatchup = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSocialCatchupAt < 2500) return;
      lastSocialCatchupAt = now;
      void refreshLiveSocial();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerCatchup();
    };
    window.addEventListener('focus', triggerCatchup);
    window.addEventListener('online', triggerCatchup);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', triggerCatchup);
      window.removeEventListener('online', triggerCatchup);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
    };
  }, [
    uni,
    onboarded,
    isGuest,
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
