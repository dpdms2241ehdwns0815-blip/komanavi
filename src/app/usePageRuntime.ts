import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAccountSessionBootstrap } from '@/hooks/useAccountSessionBootstrap';
import { useBoardAndSafetyActions } from '@/hooks/useBoardAndSafetyActions';
import { useLiveNoticeAlerts } from '@/hooks/useLiveNoticeAlerts';
import { useLiveSyncEffects } from '@/hooks/useLiveSyncEffects';
import { useQaAmbientSimulation } from '@/hooks/useQaAmbientSimulation';
import { useUniversityCatalogLoader } from '@/hooks/useUniversityCatalogLoader';
import { writeCachedJson } from '@/lib/localJsonCache';
import { syncAndroidDeviceSystemFont } from '@/lib/nativeDeviceFont';
import { applyHiddenPostIds, loadHiddenPostIds, upsertMyStatusNoteRemote } from '@/lib/liveSocialService';
import {
  getNextStatusNoteTickDelayMs,
  reconcileFriendNotesWithClock,
  resolveMyStatusNoteState,
} from '@/lib/statusNoteTimer';
import { isAdsEnabled } from '@/config/appMode';
import { prewarmRecentPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import { prewarmPublicImagesFromDisk } from '@/lib/media/publicImageCache';
import { getUniversityId, isFullAccessAccountEmail, updateRemoteUserSettings, type RemoteUserAppPrefs } from '@/lib/komanaviService';
import { MINI_BOARD_SYNC_EVENT, loadMiniBoardApplications } from '@/lib/miniBoardSystem';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import { registerKomaNaviServiceWorker } from '@/lib/pwaRegister';
import { subscribeForegroundResume } from '@/lib/native';
import { reconcileBusDepartureTimers } from '@/lib/busDepartureReminders';
import { usePendingOfflineSyncCount } from '@/lib/offlineSyncQueue';
import { initializeNativeAdMob, shouldShowIosAttPrePrompt } from '@/lib/admobService';
import type { usePageWorkspaceState } from './usePageWorkspaceState';

export function usePageRuntime(workspace: ReturnType<typeof usePageWorkspaceState>) {
  const {
    academicNoticePush, accountRoleMode, activeChapter, activeDmIdRef, activePlan, adminPreviewUniRef,
    applyUniversityContext, assignedCampus, authBootSettled, blockedAuthors, blockedAuthorsRef, boardDirectory,
    cafeteriaPrefs, cancelPendingPersistedState, conveniencePushPrefs, dismissedTips, dmPrefsRef, dmThreads,
    dmWatermarksRef, email, entryBootEvaluatedRef, exp, explicitCampusOverrideRef, faculty,
    firstPeriodReminder, friendNotes, graduationSettings, guestPlansBeforeAuthRef, hiddenPostIdsRef,
    hydrateRemoteTransitFavoritesRef, hydrated, isAdminUser, isGuest, isGuestRef, komaPrefsRef,
    komaThreads, komaWatermarksRef, lastSyncedProfileUidRef, lastSyncedRemotePrefsJsonRef, mapRadiusMeters,
    myNote, myNoteExpiresAt, myNoteRemaining, nickname, officialAccountVerified, officialAccountVerifiedRef,
    onboarded, peerDriftPts, pendingProfileFieldLockRef, pendingRemotePrefsRef, plans, posts,
    pushToggleBusyRef, readNoteIds, reloadLocalReadPreferences, remoteNotices, remotePrefsSyncTimerRef,
    remoteSynced, remoteUserRowExistsRef, requireAuthGate, saveByokApiKey, selectedCampus, semesterArchives,
    sessionUserId, sessionUserIdRef, setAcJpUpgradeDeadline, setAcademicNoticePush, setAccountRoleMode,
    setActiveChapter, setActiveDmId, setActivePlan, setAuthBootSettled, setAuthPrefill, setBlockedAnonPostIds,
    setBlockedAuthors, setBoardDirectory, setCafeteriaPrefs, setCampusData, setCatalogAvailability,
    setConveniencePushPrefs, setCourseCatalog, setCustomPhotoUrl, setDailyLikesUsed, setDismissedTips,
    setDmThreads, setDoodleIdx, setEmail, setExp, setFaculty, setFirstPeriodReminder, setFriendNotes,
    setGraduationSettings, setGuestAdmissionYear, setGuestEntryPopup, setHiddenPostIds,
    setIncomingIcebreakerRequests, setIsAdminUser, setIsGuest, setKomaGenderSelf, setKomaProfiles,
    setKomaPurposeBadge, setKomaShowFaculty, setKomaShowGender, setKomaShowGrade, setKomaThreads,
    setLastRankDelta, setMapRadiusMeters, setMyKonomiCards, setMyNote, setMyNoteExpiresAt, setMyNoteRemaining,
    setMyPhotos, setMyPrivateCustomCards, setMyQaAnswers, setMySpecs, setNickname, setNotifications,
    setOfficialAccountVerified, setOnboarded, setPeerDriftPts, setPermCalendar, setPermCamera,
    setPermClipboard, setPermLocation, setPermMicrophone, setPermPush, setPermStorage, setPlans, setPosts,
    setProvisionalStatus, setPurchasedLikes, setReadNoteIds, setRemoteNotices, setRemotePlanIds,
    setRemoteSynced, setSemesterArchives, setSessionUserId, setSharingAccount, setShowAttModal, setShowMyPage,
    setShowTutorial, setSyllabusCourses, setTutorialCompletedSteps, setTutorialIntroPending,
    setTutorialLiveActive, setTutorialSeen, setUni, setVerificationTier, setWelcomePackPurchased, setYear,
    showToast, showTutorial, syncFromSupabase, themeMode, tourSnapshot, tutorialCompletedSteps,
    tutorialDeferredSyncRef, tutorialIntroPending, tutorialLiveActive, tutorialLiveRef, tutorialSeen, uni,
    uniRef, userStrikes, year,
  } = workspace;

  const localAlertedRefsRef = useRef<Set<string>>(new Set());
  const persistedAlertRefsRef = useRef<Set<string>>(new Set());

  const {
    favoriteStations,
    favoriteLines,
    setLiveCancelNoticeRows,
    notices,
    refreshLiveTransit,
    hydrateRemoteTransitFavorites,
    handleToggleFavoriteStation,
    handleToggleFavoriteLine,
    handleAddCustomTransitFavorite,
    handleReplaceTransitFavorites,
  } = useLiveNoticeAlerts({
    hydrated,
    onboarded,
    isGuest,
    uni,
    faculty,
    year,
    assignedCampus,
    selectedCampus,
    plans,
    activePlan,
    sessionUserId,
    email,
    remoteNotices,
    setRemoteNotices,
    officialAccountVerified,
    setOfficialAccountVerified,
    officialAccountVerifiedRef,
    setDmThreads,
    setNotifications,
    dmWatermarksRef,
    dmPrefsRef,
    blockedAuthorsRef,
    activeDmIdRef,
    localAlertedRefsRef,
    persistedAlertRefsRef,
    academicNoticePush,
    conveniencePushPrefs,
    remoteSynced,
  });
  hydrateRemoteTransitFavoritesRef.current = hydrateRemoteTransitFavorites;

  const offlineQueueScope = sessionUserId || email || 'local-student';
  const pendingSyncCount = usePendingOfflineSyncCount(offlineQueueScope);

  // Live/remote refreshes can re-deliver friend notes as unread; honor locally recorded read ids
  useEffect(() => {
    if (readNoteIds.length === 0) return;
    setFriendNotes((prev) =>
      prev.some((n) => n.unread && readNoteIds.includes(n.id))
        ? prev.map((n) => (n.unread && readNoteIds.includes(n.id) ? { ...n, unread: false } : n))
        : prev
    );
  }, [friendNotes, readNoteIds, setFriendNotes]);

  // Real-time countdown & auto-expiration for myNote and friendNotes
  useEffect(() => {
    if (!hydrated) return;
    let timerId: number | null = null;

    const reconcile = () => {
      reconcileBusDepartureTimers();
      const nowMs = Date.now();
      const resolved = resolveMyStatusNoteState(
        { myNote, myNoteRemaining, myNoteExpiresAt },
        nowMs
      );
      if (resolved.myNote !== myNote) setMyNote(resolved.myNote);
      if (resolved.myNoteRemaining !== myNoteRemaining) setMyNoteRemaining(resolved.myNoteRemaining);
      if (resolved.myNoteExpiresAt !== myNoteExpiresAt) setMyNoteExpiresAt(resolved.myNoteExpiresAt);

      if (myNote && !resolved.myNote && sessionUserId) {
        void upsertMyStatusNoteRemote({
          userId: sessionUserId,
          universityId: getUniversityId(uni),
          body: '',
        });
      }

      setFriendNotes((prev) => reconcileFriendNotesWithClock(prev, nowMs));

      const nextDelayMs = getNextStatusNoteTickDelayMs(
        resolved.myNoteExpiresAt,
        friendNotes,
        nowMs
      );
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      if (nextDelayMs !== null) {
        timerId = window.setTimeout(reconcile, nextDelayMs);
      }
    };

    reconcile();

    const onVisible = () => {
      if (document.visibilityState === 'visible') reconcile();
    };
    const onFocus = () => reconcile();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    const unsubResume = subscribeForegroundResume(() => reconcile());

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      unsubResume();
    };
  }, [
    hydrated,
    myNote,
    myNoteRemaining,
    myNoteExpiresAt,
    friendNotes,
    sessionUserId,
    uni,
    setMyNote,
    setMyNoteRemaining,
    setMyNoteExpiresAt,
    setFriendNotes,
  ]);

  useEffect(() => {
    void registerKomaNaviServiceWorker();
  }, []);

  useEffect(() => {
    const scope = (sessionUserId || email || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (typeof window !== 'undefined' && hydrated) {
      if (sessionUserId && !remoteSynced && tutorialCompletedSteps.length === 0) return;
      writeCachedJson(`komanavi_tutorial_done_v1_${scope}`, tutorialCompletedSteps);
    }
  }, [tutorialCompletedSteps, sessionUserId, email, hydrated, remoteSynced]);

  const currentUserPrefsSnapshot = useMemo<RemoteUserAppPrefs>(
    () => ({
      ...(faculty.trim() && faculty.trim() !== '未設定' ? { faculty: faculty.trim() } : {}),
      ...(year.trim() ? { year: year.trim() } : {}),
      selectedCampus,
      firstPeriodReminder,
      academicNoticePush,
      convenienceNoticePush: conveniencePushPrefs,
      cafeteriaPrefs,
      themeMode,
      accountRoleMode,
      activePlan,
      tutorialSeen,
      tutorialCompletedSteps,
      dismissedTips,
      mapRadiusMeters,
      graduationSettings,
      semesterArchives,
    }),
    [
      faculty,
      year,
      selectedCampus,
      firstPeriodReminder,
      academicNoticePush,
      conveniencePushPrefs,
      cafeteriaPrefs,
      themeMode,
      accountRoleMode,
      activePlan,
      tutorialSeen,
      tutorialCompletedSteps,
      dismissedTips,
      mapRadiusMeters,
      graduationSettings,
      semesterArchives,
    ]
  );

  const flushPendingRemoteUserPrefs = useCallback((uidOverride?: string | null) => {
    if (remotePrefsSyncTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(remotePrefsSyncTimerRef.current);
      remotePrefsSyncTimerRef.current = null;
    }
    const pending = pendingRemotePrefsRef.current;
    pendingRemotePrefsRef.current = null;
    if (!pending) return;
    if (uidOverride && pending.userId !== uidOverride) return;
    lastSyncedRemotePrefsJsonRef.current = pending.jsonKey;
    void updateRemoteUserSettings(pending.userId, pending.payload);
  }, [lastSyncedRemotePrefsJsonRef, pendingRemotePrefsRef, remotePrefsSyncTimerRef]);

  useLiveSyncEffects({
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
  });

  // Phase 3: Native iOS ATT Pre-Prompt, Google AdMob Banner, & Native Push Token Registration
  useEffect(() => {
    if (!onboarded || tutorialIntroPending || showTutorial || tutorialLiveActive || !isAdsEnabled()) return;
    if (shouldShowIosAttPrePrompt()) {
      const t = setTimeout(() => setShowAttModal(true), 700);
      return () => clearTimeout(t);
    }
    void initializeNativeAdMob();
  }, [onboarded, tutorialIntroPending, showTutorial, tutorialLiveActive, setShowAttModal]);

  const [hasFullAccessEmail, setHasFullAccessEmail] = useState(false);
  useEffect(() => {
    let active = true;
    if (isGuest || !email) {
      setHasFullAccessEmail(false);
      return;
    }
    void isFullAccessAccountEmail(email).then((allowed) => {
      if (active) setHasFullAccessEmail(allowed);
    });
    return () => {
      active = false;
    };
  }, [email, isGuest]);

  const isMasterEmail = !isGuest && (isAdminUser || hasFullAccessEmail);
  const allowQaLocalDemo = IS_DEMO_SEED_ENABLED;
  const [aiLiveSimEnabled, setAiLiveSimEnabled] = useState<boolean>(() => {
    if (!IS_DEMO_SEED_ENABLED || typeof window === 'undefined') return false;
    try {
      const raw = window.localStorage.getItem('komanavi_mock_ai_live_v1');
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  useQaAmbientSimulation({
    onboarded,
    sessionUserId,
    tutorialLiveActive,
    allowDemo: shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId),
    aiLiveSimEnabled: IS_DEMO_SEED_ENABLED && aiLiveSimEnabled && !isGuest,
    setFriendNotes,
    setCampusData,
    setPosts,
    setKomaProfiles,
    setDmThreads,
    setNotifications,
  });

  useEffect(() => {
    if (!hydrated || !onboarded) return;
    const syncApprovedMiniBoards = () => {
      const approved = loadMiniBoardApplications(uni).filter((a) => a.status === 'approved');
      if (approved.length === 0) return;
      setBoardDirectory((prev) => {
        const existingNames = new Set(prev.map((b) => b.name));
        const additions = approved
          .filter((a) => !existingNames.has(a.name))
          .map((a) => ({
            id: a.boardId || `bm_${a.slug}`,
            name: a.name,
            minor: true,
            fav: false,
            slug: a.slug,
            description: a.description,
            category: a.category,
            visibility: a.visibility,
            memberOnly: a.memberOnly,
            privateMemberView: a.privateMemberView,
            managerId: a.applicantId,
            managerName: a.applicantName,
            createdAt: a.reviewedAt || a.createdAt,
          }));
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
    };
    syncApprovedMiniBoards();
    window.addEventListener(MINI_BOARD_SYNC_EVENT, syncApprovedMiniBoards);
    window.addEventListener('storage', syncApprovedMiniBoards);
    return () => {
      window.removeEventListener(MINI_BOARD_SYNC_EVENT, syncApprovedMiniBoards);
      window.removeEventListener('storage', syncApprovedMiniBoards);
    };
  }, [hydrated, onboarded, uni, setBoardDirectory]);

  useUniversityCatalogLoader({
    uni,
    faculty,
    year,
    setCatalogAvailability,
    setSyllabusCourses,
    setGraduationSettings,
    setCourseCatalog,
  });

  useEffect(() => {
    void syncAndroidDeviceSystemFont();
    const onResumeFontCheck = () => {
      if (document.visibilityState === 'visible') {
        void syncAndroidDeviceSystemFont();
      }
    };
    document.addEventListener('visibilitychange', onResumeFontCheck);
    return () => {
      document.removeEventListener('visibilitychange', onResumeFontCheck);
    };
  }, []);

  useEffect(() => {
    void prewarmPublicImagesFromDisk(140);
  }, []);
  useEffect(() => {
    if (!sessionUserId) return;
    void prewarmRecentPrivateChatThumbsFromDisk(sessionUserId, 240);
  }, [sessionUserId]);
  const hiddenPostsScope = isGuest ? 'guest' : sessionUserId || email || 'local';
  useEffect(() => {
    const loaded = loadHiddenPostIds(hiddenPostsScope);
    hiddenPostIdsRef.current = loaded;
    setHiddenPostIds(loaded);
    if (loaded.length > 0) {
      setPosts((prev) => applyHiddenPostIds(prev, loaded));
    }
  }, [hiddenPostIdsRef, hiddenPostsScope, setHiddenPostIds, setPosts]);

  const {
    handleBlockAuthor,
    handleUnblockAuthor,
    handleBlockDmUser,
    handleBlockKomaProfile,
    handleUnblockKomaProfile,
    handleKomaSafetyReport,
    handleClearBlockedAuthors,
    handleSubmitTakedownReport,
    handleSelectBoardFromDrawer,
    handleToggleBoardFav,
    handleCreateMiniBoard,
    handleSubmitMiniBoardRequest,
    handleRenameMiniBoard,
    handleTogglePostLike,
    handleCycleFleaStatus,
    handleReportPost,
    handleOpenPostView,
    handleVoteComment,
    handleAddComment,
    handleCreatePost,
    handleHidePost,
    handleDeletePost,
    handleDeleteComment,
    handleRestoreHiddenPosts,
  } = useBoardAndSafetyActions({
    sessionUserId,
    isGuest,
    uni,
    email,
    nickname,
    exp,
    peerDriftPts,
    userStrikes,
    accountRoleMode,
    allowQaLocalDemo,
    offlineQueueScope,
    hiddenPostsScope,
    posts,
    boardDirectory,
    blockedAuthors,
    sessionUserIdRef,
    hiddenPostIdsRef,
    tutorialLiveRef,
    requireAuthGate,
    showToast,
    setPosts,
    setBoardDirectory,
    setBlockedAuthors,
    setBlockedAnonPostIds,
    setHiddenPostIds,
    setExp,
    setNotifications,
  });

  const suppressEntryPopupOnLogoutRef = useRef(false);

  const { handleLogout, handleDeleteAccount } = useAccountSessionBootstrap({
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
    uni,
    isGuest,
    uniRef,
    syncFromSupabase,
    setAuthBootSettled,
    hydrated,
    authBootSettled,
    onboarded,
    entryBootEvaluatedRef,
    setGuestAdmissionYear,
    applyUniversityContext,
    dmThreads,
    komaThreads,
  });

  return {
    aiLiveSimEnabled, allowQaLocalDemo, currentUserPrefsSnapshot, favoriteLines, favoriteStations,
    handleAddComment, handleAddCustomTransitFavorite, handleBlockAuthor, handleBlockDmUser,
    handleBlockKomaProfile, handleClearBlockedAuthors, handleCreateMiniBoard, handleCreatePost,
    handleCycleFleaStatus, handleDeleteAccount, handleDeleteComment, handleDeletePost, handleHidePost,
    handleKomaSafetyReport, handleLogout, handleOpenPostView, handleRenameMiniBoard,
    handleReplaceTransitFavorites, handleReportPost, handleRestoreHiddenPosts, handleSelectBoardFromDrawer,
    handleSubmitMiniBoardRequest, handleSubmitTakedownReport, handleToggleBoardFav, handleToggleFavoriteLine,
    handleToggleFavoriteStation, handleTogglePostLike, handleUnblockAuthor, handleUnblockKomaProfile,
    handleVoteComment, isMasterEmail, notices, offlineQueueScope, pendingSyncCount, refreshLiveTransit,
    setAiLiveSimEnabled,
  };
}
