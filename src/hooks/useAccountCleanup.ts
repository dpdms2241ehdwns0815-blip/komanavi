'use client';

import type React from 'react';
import { useCallback } from 'react';
import type { MapRadiusMeters } from '@/components/MapChapter';
import type { GuestEntryPopupVariant } from '@/components/GuestEntryPopup';
import { clearInitialSetupDone } from '@/components/InitialSetupModal';
import {
  INITIAL_BOARD_DIRECTORY,
  INITIAL_GRADUATION_SETTINGS,
  IS_DEMO_SEED_ENABLED,
  getInitialReleaseNotifications,
} from '@/data/seedCore';
import { DEFAULT_CAFETERIA_USER_PREFS, type CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import { clearGuestSessionFlagsAfterAuth, getOrCreateGuestDeviceId, saveGuestSessionState } from '@/lib/guestSession';
import {
  clearMemberPreservedLocalState,
  deleteRemoteUserAccount,
  recordAccountDeletionCooldown,
  saveMemberUserPrefs,
  signOutSupabase,
  type RemoteUserAppPrefs,
} from '@/lib/komanaviService';
import {
  clearCampusLocationPing,
  setAcademicNoticePushPreference,
  setConveniencePushPreferences,
} from '@/lib/liveLocationAndPush';
import { invalidateCachedStoragePrefix } from '@/lib/localJsonCache';
import { clearPrivateChatMediaUrlCache } from '@/lib/media/mediaUploadClient';
import { logSafeError } from '@/lib/safeLogger';
import { clearTimetableWidgetSnapshot, scheduleFirstPeriodReminder } from '@/lib/native';
import { clearRecentChatFiles } from '@/lib/recentChatFiles';
import { runAccountExitCleanup } from '@/lib/sessionCleanup';
import { ensureFriendNotesExpiresAt } from '@/lib/statusNoteTimer';
import { cancelAllTaskReminderNotifications } from '@/lib/taskNotifications';
import { stopTimedLocationShare } from '@/lib/timedLocationShare';
import { clearAppInstallAnchor, type LiveUniversityNoticeRow } from '@/lib/universityNoticeService';
import type { IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import { buildCampusDataForUniversity } from '@/stores/timetableCatalogStore';
import {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  type AccountRoleMode,
  type AppNotificationItem,
  type BoardDirectoryItem,
  type CampusConveniencePushPrefs,
  type CampusMapData,
  type CampusName,
  type DmThread,
  type FriendNote,
  type GraduationSettings,
  type KomaPhotoItem,
  type KomaProfile,
  type KomaPurposeBadge,
  type KomaSpecs,
  type KomaThread,
  type NoticeItem,
  type PlanCode,
  type PostItem,
  type ProvisionalStatus,
  type SemesterArchiveRecord,
  type TimetableCourse,
  type UniversityName,
  type VerificationTier,
} from '@/types/komanavi';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseAccountCleanupParams {
  sessionUserId: string | null;
  email: string;
  isAdminUser: boolean;
  currentUserPrefsSnapshot: RemoteUserAppPrefs;
  flushPendingRemoteUserPrefs: (uidOverride?: string | null) => void;
  cancelPendingPersistedState: () => void;
  saveByokApiKey: (nextKey: string) => void;
  showToast: (message: string) => void;

  // Refs
  remotePrefsSyncTimerRef: React.MutableRefObject<number | null>;
  pendingRemotePrefsRef: React.MutableRefObject<{
    userId: string;
    payload: {
      selected_campus: string;
      first_period_reminder: boolean;
      academic_notice_push: boolean;
      app_prefs: RemoteUserAppPrefs;
    };
    jsonKey: string;
  } | null>;
  lastSyncedRemotePrefsJsonRef: React.MutableRefObject<string>;
  explicitCampusOverrideRef: React.MutableRefObject<boolean>;
  remoteUserRowExistsRef: React.MutableRefObject<boolean>;
  lastSyncedProfileUidRef: React.MutableRefObject<string | null>;
  pendingProfileFieldLockRef: React.MutableRefObject<{
    uid: string;
    faculty?: { value: string; updatedAt: number };
    year?: { value: string; updatedAt: number };
  }>;
  adminPreviewUniRef: React.MutableRefObject<UniversityName | null>;
  isGuestRef: React.MutableRefObject<boolean>;
  hiddenPostIdsRef: React.MutableRefObject<string[]>;
  guestPlansBeforeAuthRef: React.MutableRefObject<{
    wasGuest: boolean;
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
    uni: UniversityName;
  }>;
  suppressEntryPopupOnLogoutRef: React.MutableRefObject<boolean>;
  localAlertedRefsRef: React.MutableRefObject<Set<string>>;
  persistedAlertRefsRef: React.MutableRefObject<Set<string>>;
  officialAccountVerifiedRef: React.MutableRefObject<boolean>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  tourSnapshot: React.MutableRefObject<{
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
  } | null>;
  tutorialDeferredSyncRef: React.MutableRefObject<boolean>;

  // State setters
  setShowMyPage: StateSetter<boolean>;
  setOnboarded: StateSetter<boolean>;
  setIsGuest: StateSetter<boolean>;
  setSessionUserId: StateSetter<string | null>;
  setIsAdminUser: StateSetter<boolean>;
  setEmail: StateSetter<string>;
  setNickname: StateSetter<string>;
  setDoodleIdx: StateSetter<number>;
  setCustomPhotoUrl: StateSetter<string | null>;
  setFaculty: StateSetter<string>;
  setYear: StateSetter<string>;
  setAccountRoleMode: StateSetter<AccountRoleMode>;
  setActivePlan: StateSetter<PlanCode>;
  setActiveChapter: StateSetter<number>;
  setActiveDmId: StateSetter<string | null>;
  setTutorialSeen: StateSetter<boolean>;
  setTutorialCompletedSteps: StateSetter<string[]>;
  setDismissedTips: StateSetter<string[]>;
  setRemoteSynced: StateSetter<boolean>;
  setRemotePlanIds: StateSetter<Partial<Record<PlanCode, string>>>;
  setSemesterArchives: StateSetter<SemesterArchiveRecord[]>;
  setGraduationSettings: StateSetter<GraduationSettings>;
  setVerificationTier: StateSetter<VerificationTier>;
  setProvisionalStatus: StateSetter<ProvisionalStatus>;
  setAcJpUpgradeDeadline: StateSetter<string | null>;
  setOfficialAccountVerified: StateSetter<boolean>;
  setExp: StateSetter<number>;
  setPeerDriftPts: StateSetter<number>;
  setPurchasedLikes: StateSetter<number>;
  setWelcomePackPurchased: StateSetter<boolean>;
  setLastRankDelta: StateSetter<'promoted' | 'demoted' | 'steady'>;
  setDailyLikesUsed: StateSetter<number>;
  setMySpecs: StateSetter<KomaSpecs>;
  setMyPrivateCustomCards: StateSetter<string[]>;
  setMyPhotos: StateSetter<KomaPhotoItem[]>;
  setMyKonomiCards: StateSetter<string[]>;
  setMyQaAnswers: StateSetter<Array<{ q: string; a: string }>>;
  setKomaGenderSelf: StateSetter<'男性' | '女性' | '非公開'>;
  setKomaPurposeBadge: StateSetter<KomaPurposeBadge>;
  setKomaShowGender: StateSetter<boolean>;
  setKomaShowFaculty: StateSetter<boolean>;
  setKomaShowGrade: StateSetter<boolean>;
  setCafeteriaPrefs: StateSetter<CafeteriaUserPrefs>;
  setConveniencePushPrefs: StateSetter<CampusConveniencePushPrefs>;
  setPosts: StateSetter<PostItem[]>;
  setPlans: StateSetter<Record<PlanCode, TimetableCourse[]>>;
  setKomaProfiles: StateSetter<KomaProfile[]>;
  setKomaThreads: StateSetter<KomaThread[]>;
  setIncomingIcebreakerRequests: StateSetter<IncomingIcebreakerRequest[]>;
  setMyNote: StateSetter<string>;
  setMyNoteRemaining: StateSetter<number>;
  setMyNoteExpiresAt: StateSetter<string | null>;
  setReadNoteIds: StateSetter<string[]>;
  setFriendNotes: StateSetter<FriendNote[]>;
  setDmThreads: StateSetter<DmThread[]>;
  setBlockedAuthors: StateSetter<string[]>;
  setBlockedAnonPostIds: StateSetter<string[]>;
  setHiddenPostIds: StateSetter<string[]>;
  setRemoteNotices: StateSetter<NoticeItem[]>;
  setLiveCancelNoticeRows: StateSetter<LiveUniversityNoticeRow[]>;
  setNotifications: StateSetter<AppNotificationItem[]>;
  setPermLocation: StateSetter<boolean>;
  setSharingAccount: StateSetter<string | null>;
  setAuthPrefill: StateSetter<{
    seq: number;
    mode: 'login' | 'signup';
    signupStep: 1 | 2 | 3;
    uniPreselected?: UniversityName;
    admissionYear?: number;
  }>;
  setGuestEntryPopup: StateSetter<{
    open: boolean;
    variant: GuestEntryPopupVariant;
    initialSubStep: 'prompt' | 'uni_picker';
  }>;
  setUni: StateSetter<UniversityName>;
  setPermCalendar: StateSetter<boolean>;
  setPermPush: StateSetter<boolean>;
  setPermStorage: StateSetter<boolean>;
  setPermClipboard: StateSetter<boolean>;
  setPermCamera: StateSetter<boolean>;
  setPermMicrophone: StateSetter<boolean>;
  setFirstPeriodReminder: StateSetter<boolean>;
  setAcademicNoticePush: StateSetter<boolean>;
  setBoardDirectory: StateSetter<BoardDirectoryItem[]>;
  setCampusData: StateSetter<Record<CampusName, CampusMapData>>;
  setMapRadiusMeters: StateSetter<MapRadiusMeters>;
  setTutorialIntroPending: StateSetter<'signup' | 'manual' | null>;
  setTutorialLiveActive: StateSetter<boolean>;
  setShowTutorial: StateSetter<boolean>;
}

export function useAccountCleanup({
  sessionUserId,
  email,
  isAdminUser,
  currentUserPrefsSnapshot,
  flushPendingRemoteUserPrefs,
  cancelPendingPersistedState,
  saveByokApiKey,
  showToast,
  remotePrefsSyncTimerRef,
  pendingRemotePrefsRef,
  lastSyncedRemotePrefsJsonRef,
  explicitCampusOverrideRef,
  remoteUserRowExistsRef,
  lastSyncedProfileUidRef,
  pendingProfileFieldLockRef,
  adminPreviewUniRef,
  isGuestRef,
  hiddenPostIdsRef,
  guestPlansBeforeAuthRef,
  suppressEntryPopupOnLogoutRef,
  localAlertedRefsRef,
  persistedAlertRefsRef,
  officialAccountVerifiedRef,
  tutorialLiveRef,
  tourSnapshot,
  tutorialDeferredSyncRef,
  setShowMyPage,
  setOnboarded,
  setIsGuest,
  setSessionUserId,
  setIsAdminUser,
  setEmail,
  setNickname,
  setDoodleIdx,
  setCustomPhotoUrl,
  setFaculty,
  setYear,
  setAccountRoleMode,
  setActivePlan,
  setActiveChapter,
  setActiveDmId,
  setTutorialSeen,
  setTutorialCompletedSteps,
  setDismissedTips,
  setRemoteSynced,
  setRemotePlanIds,
  setSemesterArchives,
  setGraduationSettings,
  setVerificationTier,
  setProvisionalStatus,
  setAcJpUpgradeDeadline,
  setOfficialAccountVerified,
  setExp,
  setPeerDriftPts,
  setPurchasedLikes,
  setWelcomePackPurchased,
  setLastRankDelta,
  setDailyLikesUsed,
  setMySpecs,
  setMyPrivateCustomCards,
  setMyPhotos,
  setMyKonomiCards,
  setMyQaAnswers,
  setKomaGenderSelf,
  setKomaPurposeBadge,
  setKomaShowGender,
  setKomaShowFaculty,
  setKomaShowGrade,
  setCafeteriaPrefs,
  setConveniencePushPrefs,
  setPosts,
  setPlans,
  setKomaProfiles,
  setKomaThreads,
  setIncomingIcebreakerRequests,
  setMyNote,
  setMyNoteRemaining,
  setMyNoteExpiresAt,
  setReadNoteIds,
  setFriendNotes,
  setDmThreads,
  setBlockedAuthors,
  setBlockedAnonPostIds,
  setHiddenPostIds,
  setRemoteNotices,
  setLiveCancelNoticeRows,
  setNotifications,
  setPermLocation,
  setSharingAccount,
  setAuthPrefill,
  setGuestEntryPopup,
  setUni,
  setPermCalendar,
  setPermPush,
  setPermStorage,
  setPermClipboard,
  setPermCamera,
  setPermMicrophone,
  setFirstPeriodReminder,
  setAcademicNoticePush,
  setBoardDirectory,
  setCampusData,
  setMapRadiusMeters,
  setTutorialIntroPending,
  setTutorialLiveActive,
  setShowTutorial,
}: UseAccountCleanupParams) {
  // Unified account-exit reset shared across logout, forced session expiration, and account deletion.
  // Guarantees no authenticated shell, profile/timetable state, or native 1st-period reminder leaks across sessions.
  const resetAllUserState = useCallback(
    (reason: 'logout' | 'session_expired' | 'delete_account') => {
      if (remotePrefsSyncTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(remotePrefsSyncTimerRef.current);
        remotePrefsSyncTimerRef.current = null;
        pendingRemotePrefsRef.current = null;
      }
      lastSyncedRemotePrefsJsonRef.current = '';
      explicitCampusOverrideRef.current = false;
      remoteUserRowExistsRef.current = false;
      lastSyncedProfileUidRef.current = null;
      pendingProfileFieldLockRef.current = { uid: '' };
      adminPreviewUniRef.current = null;
      cancelPendingPersistedState();
      void scheduleFirstPeriodReminder(false);

      setShowMyPage(false);
      setOnboarded(false);
      setIsGuest(false);
      isGuestRef.current = false;
      setSessionUserId(null);
      setIsAdminUser(false);
      setEmail('');
      setNickname('');
      setDoodleIdx(0);
      setCustomPhotoUrl(null);
      setFaculty('');
      setYear('');
      setAccountRoleMode('student');
      setActivePlan('A');
      setActiveChapter(0);
      setActiveDmId(null);
      setTutorialSeen(false);
      setTutorialCompletedSteps([]);
      setDismissedTips([]);
      setRemoteSynced(false);
      setRemotePlanIds({});
      setSemesterArchives([]);
      setGraduationSettings(INITIAL_GRADUATION_SETTINGS);
      setVerificationTier('verified_student');
      setProvisionalStatus('approved');
      setAcJpUpgradeDeadline(null);
      setOfficialAccountVerified(false);
      setExp(0);
      setPeerDriftPts(0);
      setPurchasedLikes(0);
      setWelcomePackPurchased(false);
      setLastRankDelta('steady');
      setDailyLikesUsed(0);
      setMySpecs({
        birthplace: '',
        mbti: '未設定',
        holiday: '',
        meetPref: '',
        bio: '',
      });
      setMyPrivateCustomCards([]);
      setMyPhotos([]);
      setMyKonomiCards([]);
      setMyQaAnswers([]);
      setKomaGenderSelf('非公開');
      setKomaPurposeBadge('学内交流');
      setKomaShowGender(true);
      setKomaShowFaculty(true);
      setKomaShowGrade(true);
      setCafeteriaPrefs({ ...DEFAULT_CAFETERIA_USER_PREFS });
      setConveniencePushPrefs({ ...DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS });
      setPosts([]);
      setPlans({ A: [], B: [], C: [] });
      setKomaProfiles([]);
      setKomaThreads([]);
      setIncomingIcebreakerRequests([]);
      setMyNote('');
      setMyNoteRemaining(0);
      setMyNoteExpiresAt(null);
      setReadNoteIds([]);
      setFriendNotes([]);
      setDmThreads([]);
      setBlockedAuthors([]);
      setBlockedAnonPostIds([]);
      setHiddenPostIds([]);
      hiddenPostIdsRef.current = [];
      setRemoteNotices([]);
      setLiveCancelNoticeRows([]);
      setNotifications(getInitialReleaseNotifications());
      setPermLocation(false);
      setSharingAccount(null);
      saveByokApiKey('');
      guestPlansBeforeAuthRef.current.wasGuest = false;
      if (reason === 'logout' || reason === 'session_expired') {
        suppressEntryPopupOnLogoutRef.current = true;
        setAuthPrefill((prev) => ({ seq: prev.seq + 1, mode: 'login', signupStep: 1 }));
      }
    },
    [
      remotePrefsSyncTimerRef,
      pendingRemotePrefsRef,
      lastSyncedRemotePrefsJsonRef,
      explicitCampusOverrideRef,
      remoteUserRowExistsRef,
      lastSyncedProfileUidRef,
      pendingProfileFieldLockRef,
      adminPreviewUniRef,
      isGuestRef,
      hiddenPostIdsRef,
      guestPlansBeforeAuthRef,
      suppressEntryPopupOnLogoutRef,
      setShowMyPage,
      setOnboarded,
      setIsGuest,
      setSessionUserId,
      setIsAdminUser,
      setEmail,
      setNickname,
      setDoodleIdx,
      setCustomPhotoUrl,
      setFaculty,
      setYear,
      setAccountRoleMode,
      setActivePlan,
      setActiveChapter,
      setActiveDmId,
      setTutorialSeen,
      setTutorialCompletedSteps,
      setDismissedTips,
      setRemoteSynced,
      setRemotePlanIds,
      setSemesterArchives,
      setGraduationSettings,
      setVerificationTier,
      setProvisionalStatus,
      setAcJpUpgradeDeadline,
      setOfficialAccountVerified,
      setExp,
      setPeerDriftPts,
      setPurchasedLikes,
      setWelcomePackPurchased,
      setLastRankDelta,
      setDailyLikesUsed,
      setMySpecs,
      setMyPrivateCustomCards,
      setMyPhotos,
      setMyKonomiCards,
      setMyQaAnswers,
      setKomaGenderSelf,
      setKomaPurposeBadge,
      setKomaShowGender,
      setKomaShowFaculty,
      setKomaShowGrade,
      setPosts,
      setPlans,
      setKomaProfiles,
      setKomaThreads,
      setIncomingIcebreakerRequests,
      setMyNote,
      setMyNoteRemaining,
      setMyNoteExpiresAt,
      setReadNoteIds,
      setFriendNotes,
      setDmThreads,
      setBlockedAuthors,
      setBlockedAnonPostIds,
      setHiddenPostIds,
      setRemoteNotices,
      setLiveCancelNoticeRows,
      setNotifications,
      setPermLocation,
      setSharingAccount,
      setAuthPrefill,
      setCafeteriaPrefs,
      setConveniencePushPrefs,
      cancelPendingPersistedState,
      saveByokApiKey,
    ]
  );

  const handleLogout = useCallback(() => {
    const wasGuestMode = isGuestRef.current;
    const prevUid = sessionUserId;
    if (!wasGuestMode && prevUid) {
      saveMemberUserPrefs(prevUid, currentUserPrefsSnapshot);
      flushPendingRemoteUserPrefs(prevUid);
    }
    cancelPendingPersistedState();
    clearGuestSessionFlagsAfterAuth();
    saveGuestSessionState({ isGuest: false, entryPopupSeen: true });
    setGuestEntryPopup((prev) => ({ ...prev, open: false }));
    if (wasGuestMode) {
      clearInitialSetupDone(`guest_${getOrCreateGuestDeviceId()}`);
    }
    resetAllUserState('logout');
    setNickname('');
    saveByokApiKey('');
    void runAccountExitCleanup({
      prevUserId: prevUid,
      reason: 'logout',
    });
    if (prevUid) {
      void Promise.allSettled([
        stopTimedLocationShare('logout'),
        clearCampusLocationPing(prevUid),
        cancelAllTaskReminderNotifications(),
      ]);
      void signOutSupabase();
    }
  }, [
    isGuestRef,
    sessionUserId,
    currentUserPrefsSnapshot,
    flushPendingRemoteUserPrefs,
    cancelPendingPersistedState,
    setGuestEntryPopup,
    resetAllUserState,
    setNickname,
    saveByokApiKey,
  ]);

  const handleDeleteAccount = useCallback(async () => {
    if (isGuestRef.current) return;
    const prevUid = sessionUserId;
    const prevEmail = email;
    const wasAdminUser = isAdminUser;
    // Execute remote account deletion FIRST so failed RPC never destroys local/device data prematurely.
    if (prevUid) {
      await deleteRemoteUserAccount(prevUid, prevEmail);
    }
    cancelPendingPersistedState();
    await Promise.allSettled([
      stopTimedLocationShare('account_delete'),
      ...(prevUid ? [clearCampusLocationPing(prevUid)] : []),
      clearTimetableWidgetSnapshot(),
      cancelAllTaskReminderNotifications(),
    ]);
    clearPrivateChatMediaUrlCache();
    clearRecentChatFiles();
    clearGuestSessionFlagsAfterAuth();
    clearInitialSetupDone(`guest_${getOrCreateGuestDeviceId()}`);
    if (prevUid || prevEmail) {
      clearInitialSetupDone(prevUid || prevEmail, [prevEmail, prevEmail.trim().toLowerCase()]);
    }
    clearMemberPreservedLocalState();
    saveByokApiKey('');
    await runAccountExitCleanup({
      prevUserId: prevUid,
      reason: 'delete_account',
    });
    clearAppInstallAnchor();
    resetAllUserState('delete_account');
    setUni('立命館大学');
    setPermCalendar(false);
    setPermPush(false);
    setPermStorage(false);
    setPermClipboard(false);
    setPermCamera(false);
    setPermMicrophone(false);
    setFirstPeriodReminder(true);
    setAcademicNoticePush(true);
    setAcademicNoticePushPreference(true);
    setConveniencePushPreferences(DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS);
    setBoardDirectory(INITIAL_BOARD_DIRECTORY);
    invalidateCachedStoragePrefix('komanavi_recent_boards_v1_');
    invalidateCachedStoragePrefix('komanavi_recent_pinned_boards_v1_');
    invalidateCachedStoragePrefix('komanavi_feed_seen_v1_');
    invalidateCachedStoragePrefix('komanavi_hot_promotions_v1_');
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('komanavi_board_fav_touched_v1');
        Object.keys(window.localStorage)
          .filter(
            (k) =>
              k.startsWith('komanavi_recent_boards_v1_') ||
              k.startsWith('komanavi_recent_pinned_boards_v1_') ||
              k.startsWith('komanavi_feed_seen_v1_') ||
              k.startsWith('komanavi_hot_promotions_v1_')
          )
          .forEach((k) => window.localStorage.removeItem(k));
      } catch (error) {
        logSafeError('account_cleanup_storage_error', error);
      }
    }
    setCampusData(buildCampusDataForUniversity('立命館大学', IS_DEMO_SEED_ENABLED));
    localAlertedRefsRef.current.clear();
    persistedAlertRefsRef.current.clear();
    if (IS_DEMO_SEED_ENABLED) {
      void import('@/data/seed').then((seedMod) => {
        setKomaProfiles(seedMod.getInitialDemoKomaProfiles(true));
        setKomaThreads(seedMod.getInitialDemoKomaThreads(true));
        setPosts(seedMod.getInitialDemoPosts(true));
        setFriendNotes(ensureFriendNotesExpiresAt(seedMod.getInitialDemoFriendNotes(true)));
        setNotifications(seedMod.getInitialDemoNotifications(true));
      });
    }
    officialAccountVerifiedRef.current = false;
    setMapRadiusMeters(500);
    setTutorialIntroPending(null);
    tutorialLiveRef.current = false;
    tourSnapshot.current = null;
    tutorialDeferredSyncRef.current = false;
    setTutorialLiveActive(false);
    setShowTutorial(false);
    if (prevEmail && !wasAdminUser) {
      void recordAccountDeletionCooldown(prevEmail);
    }
    showToast(
      wasAdminUser
        ? '管理者初期化：全データを初期状態に戻しました'
        : 'アカウントデータを即時削除しました（30日間は再登録できません）'
    );
  }, [
    isGuestRef,
    sessionUserId,
    email,
    isAdminUser,
    cancelPendingPersistedState,
    saveByokApiKey,
    resetAllUserState,
    setUni,
    setPermCalendar,
    setPermPush,
    setPermStorage,
    setPermClipboard,
    setPermCamera,
    setPermMicrophone,
    setFirstPeriodReminder,
    setAcademicNoticePush,
    setBoardDirectory,
    setCampusData,
    localAlertedRefsRef,
    persistedAlertRefsRef,
    setKomaProfiles,
    setKomaThreads,
    setPosts,
    setFriendNotes,
    setNotifications,
    officialAccountVerifiedRef,
    setMapRadiusMeters,
    setTutorialIntroPending,
    tutorialLiveRef,
    tourSnapshot,
    tutorialDeferredSyncRef,
    setTutorialLiveActive,
    setShowTutorial,
    showToast,
  ]);

  return {
    resetAllUserState,
    handleLogout,
    handleDeleteAccount,
  };
}
