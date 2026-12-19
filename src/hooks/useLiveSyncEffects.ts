'use client';

import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { getRankForExp } from '@/data/constants';
import { userAccountStore, useUserAccountStore } from '@/stores/userAccountStore';
import { useWorkspaceSync } from '@/hooks/useWorkspaceSync';
import { useUniversityLiveSocial } from '@/hooks/useUniversityLiveSocial';
import { subscribeForegroundResume } from '@/lib/native';
import { isSupabaseConfigured } from '@/lib/supabase';
import { saveMemberUserPrefs, getUniversityId, deleteRemotePost, deleteRemotePostComment, deleteRemoteCourseReview } from '@/lib/komanaviService';
import { updateRemoteUserSettings } from '@/lib/komanaviService';
import { flushOfflineMutations } from '@/lib/offlineSyncQueue';
import { markUploadedMediaAssetDeleted } from '@/lib/media/mediaUploadClient';
import { syncUserRankExpRemote, fetchLiveKomaThreads } from '@/lib/liveSocialService';
import { fetchIncomingIcebreakerRequests, type IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import { ensureNativePushChannel, registerNativePushToken, resolveNativePushPermissionGranted, syncPushPreferences } from '@/lib/liveLocationAndPush';
import { mergeThreadsWithOptimisticMessages } from '@/lib/chatEngine';
import { reconcileThreadReadState } from '@/lib/unreadState';
import type { RemoteUserAppPrefs } from '@/lib/komanaviService';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type LiveSocialOptions = Parameters<typeof useUniversityLiveSocial>[0];
type Props = LiveSocialOptions & {
  hydrated: boolean;
  remoteSynced: boolean;
  selectedCampus: RemoteUserAppPrefs['selectedCampus'];
  firstPeriodReminder: boolean;
  academicNoticePush: boolean;
  currentUserPrefsSnapshot: RemoteUserAppPrefs;
  flushPendingRemoteUserPrefs: (uidOverride?: string | null) => void;
  remotePrefsSyncTimerRef: MutableRefObject<number | null>;
  pendingRemotePrefsRef: MutableRefObject<{
    userId: string;
    payload: Parameters<typeof updateRemoteUserSettings>[1];
    jsonKey: string;
  } | null>;
  lastSyncedRemotePrefsJsonRef: MutableRefObject<string>;
  offlineQueueScope: string;
  exp: number;
  peerDriftPts: number;
  setLastRankDelta: ReturnType<typeof useUserAccountStore>['setLastRankDelta'];
  pushToggleBusyRef: MutableRefObject<boolean>;
  setPermPush: ReturnType<typeof useUserAccountStore>['setPermPush'];
  reloadLocalReadPreferences: () => void;
  syncFromSupabase: ReturnType<typeof useWorkspaceSync>['syncFromSupabase'];
  setIncomingIcebreakerRequests: Dispatch<SetStateAction<IncomingIcebreakerRequest[]>>;
  activeChapter: number;
  tutorialLiveActive: boolean;
  tutorialLiveRef: MutableRefObject<boolean>;
};

export function useLiveSyncEffects({
  hydrated, onboarded, isGuest, sessionUserId, remoteSynced, uni, email,
  selectedCampus, firstPeriodReminder, academicNoticePush,
  currentUserPrefsSnapshot, flushPendingRemoteUserPrefs,
  remotePrefsSyncTimerRef, pendingRemotePrefsRef, lastSyncedRemotePrefsJsonRef,
  offlineQueueScope, exp, peerDriftPts, setLastRankDelta,
  pushToggleBusyRef, setPermPush, reloadLocalReadPreferences,
  syncFromSupabase, setIncomingIcebreakerRequests, activeChapter,
  tutorialLiveActive, tutorialLiveRef,
  komaWatermarksRef, komaPrefsRef, blockedAuthorsRef,
  setPosts, setKomaProfiles, setFriendNotes, setKomaThreads, setBlockedAuthors,
}: Props) {
  const prevRankLvRef = useRef<number | null>(null);

  useEffect(() => {
    if (!hydrated || !onboarded || isGuest || !sessionUserId || !remoteSynced) return;
    saveMemberUserPrefs(sessionUserId, currentUserPrefsSnapshot);
    const payload = {
      selected_campus: selectedCampus,
      first_period_reminder: firstPeriodReminder,
      academic_notice_push: academicNoticePush,
      app_prefs: currentUserPrefsSnapshot,
    };
    const jsonKey = JSON.stringify(payload);
    if (jsonKey === lastSyncedRemotePrefsJsonRef.current) return;
    pendingRemotePrefsRef.current = {
      userId: sessionUserId,
      payload,
      jsonKey,
    };
    if (remotePrefsSyncTimerRef.current !== null) {
      window.clearTimeout(remotePrefsSyncTimerRef.current);
    }
    remotePrefsSyncTimerRef.current = window.setTimeout(() => {
      flushPendingRemoteUserPrefs(sessionUserId);
    }, 800);
    return () => {
      if (remotePrefsSyncTimerRef.current !== null) {
        window.clearTimeout(remotePrefsSyncTimerRef.current);
        remotePrefsSyncTimerRef.current = null;
      }
    };
  }, [
    hydrated,
    onboarded,
    isGuest,
    sessionUserId,
    remoteSynced,
    selectedCampus,
    firstPeriodReminder,
    academicNoticePush,
    currentUserPrefsSnapshot,
    flushPendingRemoteUserPrefs,
    lastSyncedRemotePrefsJsonRef,
    pendingRemotePrefsRef,
    remotePrefsSyncTimerRef,
  ]);

  useEffect(() => {
    if (!sessionUserId || !isSupabaseConfigured) return;
    const runFlush = () => {
      void flushOfflineMutations(offlineQueueScope, async (item) => {
        if (item.type === 'delete_post') {
          const ok = await deleteRemotePost(String(item.payload.postId ?? ''), sessionUserId);
          if (ok && Array.isArray(item.payload.assetIds)) {
            for (const rawId of item.payload.assetIds) {
              if (typeof rawId === 'string' && rawId.trim()) {
                void markUploadedMediaAssetDeleted(rawId);
              }
            }
          }
          return ok;
        }
        if (item.type === 'delete_comment') {
          return deleteRemotePostComment(String(item.payload.commentId ?? ''), sessionUserId);
        }
        if (item.type === 'delete_course_review') {
          return deleteRemoteCourseReview(String(item.payload.reviewId ?? ''), sessionUserId);
        }
        return true;
      });
    };
    runFlush();
    window.addEventListener('online', runFlush);
    return () => window.removeEventListener('online', runFlush);
  }, [sessionUserId, offlineQueueScope]);

  useEffect(() => {
    const nextLv = getRankForExp(exp, uni, peerDriftPts).lv;
    if (prevRankLvRef.current !== null && prevRankLvRef.current !== nextLv) {
      setLastRankDelta(nextLv > prevRankLvRef.current ? 'promoted' : 'demoted');
    }
    prevRankLvRef.current = nextLv;
    if (sessionUserId && hydrated) {
      void syncUserRankExpRemote({
        userId: sessionUserId,
        universityId: getUniversityId(uni),
        expPoints: exp,
      });
    }
  }, [exp, uni, peerDriftPts, sessionUserId, hydrated, setLastRankDelta]);

  useUniversityLiveSocial({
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
  });

  // Foreground resume & network recovery: refresh local watermarks and pull REST delta safely
  useEffect(() => {
    if (!onboarded) return;
    let lastResumeSyncAt = 0;
    const unsubResume = subscribeForegroundResume(() => {
      reloadLocalReadPreferences();
      ensureNativePushChannel();
      void resolveNativePushPermissionGranted().then((osGranted) => {
        const currentPermPush = userAccountStore.getState().permPush;
        const currentConvPrefs = userAccountStore.getState().conveniencePushPrefs;
        const activeUid = sessionUserId || email || '';
        if (!osGranted) {
          if (currentPermPush && !pushToggleBusyRef.current) setPermPush(false);
          if (!isGuest && activeUid) {
            void syncPushPreferences({
              userId: activeUid,
              firstPeriodEnabled: firstPeriodReminder,
              academicNoticeEnabled: academicNoticePush,
              conveniencePushPrefs: currentConvPrefs,
              pushEnabled: false,
            });
          }
          return;
        }
        if (!currentPermPush) {
          if (!isGuest && activeUid) {
            void syncPushPreferences({
              userId: activeUid,
              firstPeriodEnabled: firstPeriodReminder,
              academicNoticeEnabled: academicNoticePush,
              conveniencePushPrefs: currentConvPrefs,
              pushEnabled: false,
            });
          }
          return;
        }
        if (!isGuest && activeUid) {
          void registerNativePushToken({
            userId: activeUid,
            universityId: getUniversityId(uni),
            firstPeriodEnabled: firstPeriodReminder,
            academicNoticeEnabled: academicNoticePush,
            conveniencePushPrefs: currentConvPrefs,
            pushEnabled: true,
          });
        }
      });
      const now = Date.now();
      if (now - lastResumeSyncAt < 3000) return;
      lastResumeSyncAt = now;
      if (!isGuest && sessionUserId && isSupabaseConfigured && !tutorialLiveRef.current) {
        void syncFromSupabase(sessionUserId, uni);
        void fetchIncomingIcebreakerRequests(sessionUserId).then(setIncomingIcebreakerRequests);
        void fetchLiveKomaThreads(getUniversityId(uni), sessionUserId).then((liveThreads) => {
          if (liveThreads.length === 0) return;
          setKomaThreads((prev) =>
            reconcileThreadReadState({
              threads: mergeThreadsWithOptimisticMessages(liveThreads, prev),
              watermarks: komaWatermarksRef.current,
              deletedIds: komaPrefsRef.current.deleted,
              mutedIds: komaPrefsRef.current.muted,
              blockedIds: blockedAuthorsRef.current,
            })
          );
        });
      }
    });
    return unsubResume;
  }, [
    onboarded,
    isGuest,
    sessionUserId,
    email,
    uni,
    firstPeriodReminder,
    academicNoticePush,
    setPermPush,
    reloadLocalReadPreferences,
    syncFromSupabase,
    blockedAuthorsRef,
    komaPrefsRef,
    komaWatermarksRef,
    setKomaThreads,
    pushToggleBusyRef,
    setIncomingIcebreakerRequests,
    tutorialLiveRef,
  ]);

  const lastMessagesTabSyncRef = useRef(0);
  useEffect(() => {
    if (
      activeChapter !== 2 ||
      isGuest ||
      !onboarded ||
      !sessionUserId ||
      !UUID_RE.test(sessionUserId) ||
      !isSupabaseConfigured ||
      tutorialLiveActive
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastMessagesTabSyncRef.current < 3000) return;
    lastMessagesTabSyncRef.current = now;
    void syncFromSupabase(sessionUserId, uni);
  }, [activeChapter, isGuest, onboarded, sessionUserId, uni, tutorialLiveActive, syncFromSupabase]);
}
