'use client';

import { HomePageContent } from '@/components/home/HomePageContent';
import { useCallback, useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  isOverlaySwipeBlocked,
  setRootBackFallback,
  subscribeOverlayChange,
  useOverlayLock,
} from '@/lib/overlayNavigation';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useChatAndKomaActions } from '@/hooks/useChatAndKomaActions';
import { useChapterSwipe } from '@/hooks/useChapterSwipe';
import { useViewportMode } from '@/hooks/useViewportMode';
import { useProfileAndMapActions } from '@/hooks/useProfileAndMapActions';
import { useTimetableActions } from '@/hooks/useTimetableActions';
import { parseFriendInvitePayload } from '@/lib/appUrl';
import { applyHiddenPostIds, fetchLiveBoardPosts } from '@/lib/liveSocialService';
import { createStatusNoteExpiresAt } from '@/lib/statusNoteTimer';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getUniversityId } from '@/lib/komanaviService';
import { fetchGuestBoardList } from '@/lib/guestBoardService';
import { IS_DEMO_SEED_ENABLED, mergeQaDemoById } from '@/data/seedCore';
import { markIosAttPrompted } from '@/lib/admobService';
import { useTutorialFlow } from '@/components/useTutorialFlow';
import { usePageRuntime } from './usePageRuntime';
import { usePageWorkspaceState } from './usePageWorkspaceState';

function usePageViewBindings() {
  const workspace = usePageWorkspaceState();
  const {
    acJpUpgradeModalOpen, acJpUpgradeReason, academicNoticePush, accountRoleMode, activeChapter, activeDmId,
    activeDmIdRef, activePlan, adminPreviewUniRef, applySyncedPlanSlotIds, applyUniversityContext,
    assignedCampus, authBootSettled, authGate, authPrefill, blockedAnonPostIds, blockedAuthors, boardDirectory,
    byokAiProvider, byokGeminiKey, cafeteriaPrefs, campusData, catalogAvailability,
    chooseAddGuestAsSeparatePlan, chooseServerTimetable, conveniencePushPrefs, courseCatalog, courseSearchOpen,
    courseSearchQuery, courseSearchTargetCode, courseSearchTargetProfessor, customPhotoUrl, dailyLikesUsed,
    deviceLocationAllowed, dismissNotifications, dismissedTips, dmPrefsRef, dmTempIdMapRef, dmThreads,
    dmThreadsRef, dmWatermarks, doodleIdx, email, exp, explicitCampusOverrideRef, externalKomaTarget, faculty,
    firstPeriodReminder, flushPendingPersistedState, focusMyPageSection, fontId, foregroundPushBanner,
    friendNotes, graduationSettings, guestAdmissionYear, guestEntryPopup, guestPlansBeforeAuthRef,
    hiddenPostIdsRef, homeRefreshSignal, homeSearchOpen, hydrated, incomingIcebreakerRequests, isAdminUser,
    isGuest, isGuestRef, komaGenderSelf, komaProfiles, komaPurposeBadge, komaResetSignal, komaShowFaculty,
    komaShowGender, komaShowGrade, komaTempIdMapRef, komaThreads, lastCapContextRef, lastRankDelta,
    lastSyncedRemotePrefsJsonRef, legalCenterState, locationBusy, locationEnabled, mapRadiusMeters,
    markDmThreadRead, markKomaThreadRead, migrationConflict, msgResetToAllSignal, msgToggleFilterSignal,
    myKonomiCards, myNote, myNoteExpiresAt, myNoteRemaining, myPhotos, myPrivateCustomCards, myQaAnswers,
    mySpecs, nickname, officialAccountVerified, onboarded, openAcJpUpgradeModal, peerDriftPts,
    pendingBoardPostId, pendingDmCreationRef, pendingGroupInviteId, pendingGroupOpenMode,
    pendingHomeNoticeTarget, pendingKomaCreationRef, pendingMiniSlug, pendingProfileFieldLockRef,
    pendingTimetableCourseTarget, permCalendar, permCamera, permClipboard, permLocation, permMicrophone,
    permPush, permStorage, plans, posts, provisionalReadOnly, provisionalStatus, purchasedLikes,
    pushToggleBusyRef, readNoteIds, releaseBoardDirectory, reloadLocalReadPreferences, remotePlanIds,
    remotePlanIdsRef, remoteSyncInFlight, remoteSynced, remoteUserRowExistsRef, requireAuthGate,
    saveByokApiKey, saveByokProvider, scheduleNoticeDraft, searchTriggeredImportOpen, selectedCampus,
    semesterArchives, sessionUserId, sessionUserIdRef, setAcJpUpgradeDeadline, setAcJpUpgradeModalOpen,
    setAcJpUpgradeReason, setAcademicNoticePush, setAccountRoleMode, setActiveChapter, setActiveDmId,
    setActivePlan, setAuthGate, setAuthPrefill, setCafeteriaPrefs, setCampusData, setConveniencePushPrefs,
    setCourseCatalog, setCourseSearchOpen, setCourseSearchQuery, setCourseSearchTargetCode,
    setCourseSearchTargetProfessor, setCustomPhotoUrl, setDailyLikesUsed, setDeviceLocationAllowed,
    setDismissedTips, setDmThreads, setDoodleIdx, setEmail, setExp, setExternalKomaTarget, setFaculty,
    setFirstPeriodReminder, setFocusMyPageSection, setForegroundPushBanner, setFriendNotes,
    setGraduationSettings, setGuestAdmissionYear, setGuestEntryPopup, setHomeRefreshSignal, setHomeSearchOpen,
    setIncomingIcebreakerRequests, setIsGuest, setKomaGenderSelf, setKomaProfiles, setKomaPurposeBadge,
    setKomaResetSignal, setKomaShowFaculty, setKomaShowGender, setKomaShowGrade, setKomaThreads,
    setLegalCenterState, setMapRadiusMeters, setMsgResetToAllSignal, setMsgToggleFilterSignal,
    setMyKonomiCards, setMyPhotos, setMyPrivateCustomCards, setMyQaAnswers, setMySpecs, setNickname,
    setNotifications, setOnboarded, setPendingBoardPostId, setPendingGroupInviteId, setPendingGroupOpenMode,
    setPendingHomeNoticeTarget, setPendingMiniSlug, setPendingTimetableCourseTarget, setPermCalendar,
    setPermCamera, setPermClipboard, setPermLocation, setPermMicrophone, setPermPush, setPermStorage, setPlans,
    setPosts, setProvisionalStatus, setPurchasedLikes, setReadNoteIds, setRemotePlanIds,
    setScheduleNoticeDraft, setSearchTriggeredImportOpen, setSelectedCampus, setSemesterArchives,
    setSessionUserId, setSharingAccount, setShowAttModal, setShowInitialSetup, setShowMyPage,
    setShowNotificationInbox, setShowRankSheet, setShowTutorial, setTutorialCompleteBanner,
    setTutorialCompletedSteps, setTutorialIntroPending, setTutorialLiveActive, setTutorialLiveStepIdx,
    setTutorialSeen, setVerificationTier, setYear, sharingAccount, showAttModal, showInitialSetup, showMyPage,
    showNotificationInbox, showRankSheet, showToast, showTutorial, splashPhase, syllabusCourses,
    syncFromSupabase, syncPlanCoursesToRemote, themeMode, tourSnapshot, tutorialCompleteBanner,
    tutorialCompletedSteps, tutorialDeferredSyncRef, tutorialIntroPending, tutorialLiveActive, tutorialLiveRef,
    tutorialLiveStepIdx, tutorialSeen, tutorialStepRef, uni, unreadSummary, verificationTier,
    visibleNotifications, welcomePackPurchased, year,
  } = workspace;
  const {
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
  } = usePageRuntime(workspace);

  const overlayBlocked = Boolean(
    showMyPage ||
      showRankSheet ||
      showNotificationInbox ||
      activeDmId ||
      courseSearchOpen ||
      showTutorial ||
      showAttModal ||
      legalCenterState ||
      authGate.open ||
      guestEntryPopup.open ||
      migrationConflict
  );

  const { isTablet } = useViewportMode();
  const {
    viewportRef,
    trackRef,
    snapTrack,
    switchChapter,
    resetSwipeGesture,
    chapterViewportProps,
  } = useChapterSwipe({
    activeChapter,
    setActiveChapter,
    tutorialLiveRef,
    reloadLocalReadPreferences,
    overlayBlocked: overlayBlocked || isTablet,
  });

  const qrHandledNamesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const t of dmThreads) {
      if (t.category === '友だち' && t.name) qrHandledNamesRef.current.add(t.name);
    }
    for (const f of friendNotes) {
      if (f.id.startsWith('qr_') && f.name) qrHandledNamesRef.current.add(f.name);
    }
  }, [dmThreads, friendNotes]);

  const applyIncomingInviteUrl = useCallback(
    (rawUrl: string) => {
      if (!rawUrl) return;
      const parsedFriend = parseFriendInvitePayload(rawUrl);
      if (parsedFriend?.name) {
        const cleanFriend = parsedFriend.name;
        if (qrHandledNamesRef.current.has(cleanFriend)) {
          return;
        }
        qrHandledNamesRef.current.add(cleanFriend);
        const safeDoodle = (
          typeof parsedFriend.doodleIdx === 'number'
            ? parsedFriend.doodleIdx
            : cleanFriend.length % 6
        ) as 0 | 1 | 2 | 3 | 4 | 5;
        const cleanFac = parsedFriend.faculty || '';
        const stamp = Date.now();
        const newId = `qr_link_${stamp}`;
        const qrThreadId = `dm_qr_${stamp}`;
        setFriendNotes((prev) => {
          if (prev.some((n) => n.name === cleanFriend && n.id.startsWith('qr_'))) return prev;
          return [
            {
              id: newId,
              threadId: qrThreadId,
              name: cleanFriend,
              doodleIdx: safeDoodle,
              text: cleanFac ? `${cleanFac} · QR招待で友だち追加！` : 'QR招待で友だちになりました！',
              remaining: 86400,
              expiresAt: createStatusNoteExpiresAt(stamp, 86400),
              unread: false,
              friendsOnly: true,
            },
            ...prev,
          ];
        });
        setDmThreads((prev) => {
          const existing = prev.find((t) => t.name === cleanFriend && t.category === '友だち');
          if (existing) return prev;
          return [
            {
              id: qrThreadId,
              category: '友だち',
              name: cleanFriend,
              sub: parsedFriend.uni
                ? `${parsedFriend.uni}${cleanFac ? ` · ${cleanFac}` : ''}`
                : cleanFac || 'QR招待から追加した友だち',
              doodleIdx: safeDoodle,
              unread: false,
              time: 'たった今',
              messages: [],
            },
            ...prev,
          ];
        });
        setExp((v) => v + 50);
        return;
      }
      try {
        const parsed = new URL(rawUrl, 'https://komanavi.app');
        const groupParam = parsed.searchParams.get('group');
        if (groupParam && groupParam.trim()) {
          setPendingGroupInviteId(groupParam.trim());
          switchChapter(4);
        }
      } catch {
        // ignore invalid deep-link URL
      }
    },
    [setDmThreads, setExp, setFriendNotes, setPendingGroupInviteId, switchChapter]
  );

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let handlePromise: Promise<{ remove: () => Promise<void> }> | null = null;
    void CapacitorApp.getLaunchUrl()
      .then((res) => {
        if (active && res?.url) applyIncomingInviteUrl(res.url);
      })
      .catch(() => {});
    try {
      handlePromise = CapacitorApp.addListener('appUrlOpen', ({ url }) => {
        if (active && url) applyIncomingInviteUrl(url);
      });
    } catch {
      // ignore on non-native environments
    }
    return () => {
      active = false;
      void handlePromise?.then((h) => h.remove()).catch(() => {});
    };
  }, [applyIncomingInviteUrl]);

  const handleRefreshHomeBoards = useCallback(async () => {
    await refreshLiveTransit();
    const persistedHidden = hiddenPostIdsRef.current;
    if (isGuest) {
      const guestPosts = await fetchGuestBoardList(getUniversityId(uni));
      if (guestPosts.length > 0) {
        setPosts(applyHiddenPostIds(guestPosts, persistedHidden));
      }
      return;
    }
    if (sessionUserId) {
      await syncFromSupabase(sessionUserId, uni);
    } else {
      const livePosts = await fetchLiveBoardPosts(getUniversityId(uni));
      if (IS_DEMO_SEED_ENABLED) {
        const seedMod = await import('@/data/seed');
        setPosts(applyHiddenPostIds(mergeQaDemoById(livePosts, seedMod.INITIAL_POSTS), persistedHidden));
      } else if (livePosts.length > 0) {
        setPosts(applyHiddenPostIds(livePosts, persistedHidden));
      }
    }
  }, [hiddenPostIdsRef, isGuest, refreshLiveTransit, sessionUserId, syncFromSupabase, uni, setPosts]);

  const {
    requestTutorialIntro, clearPendingRecovery, recoverStepContext,
    maybeOpenPostTutorialGuestPopup, maybeOpenInitialSetup,
    suppressTutorialLockPopupRef, endTutorialTour,
  } = useTutorialFlow({
    setShowMyPage, setTutorialCompleteBanner, setActiveChapter, setTutorialSeen,
    setTutorialCompletedSteps, setTutorialIntroPending, onboarded, hydrated,
    tutorialIntroPending, snapTrack, tutorialLiveRef, tutorialStepRef, isGuestRef,
    tutorialLiveActive, tutorialLiveStepIdx, isGuest, setGuestEntryPopup,
    authBootSettled, sessionUserId, remoteSynced, email, setShowInitialSetup,
    tourSnapshot, setPlans, setActivePlan, setSearchTriggeredImportOpen,
    setCourseSearchOpen, setCourseSearchTargetCode, setActiveDmId, setShowRankSheet,
    setShowNotificationInbox, setLegalCenterState, setShowTutorial,
    setTutorialLiveActive, switchChapter, tutorialDeferredSyncRef, syncFromSupabase, uni,
  });


  const {
    openAuthFromGuest,
    handleChooseAuthFromGuest,
    handleEnterGuest,
    handleContinueGuest,
    handleOnboardingUploadPhoto,
    handleOnboardingComplete,
    handleCompleteInitialSetup,
  } = useAuthSession({
    sessionUserId,
    uni,
    email,
    nickname,
    faculty,
    year,
    doodleIdx,
    customPhotoUrl,
    guestAdmissionYear,
    isMasterEmail,
    permPush,
    permLocation,
    permStorage,
    permClipboard,
    permCamera,
    permMicrophone,
    permCalendar,
    firstPeriodReminder,
    academicNoticePush,
    conveniencePushPrefs,
    mapRadiusMeters,
    fontId,
    themeMode,
    accountRoleMode,
    exp,
    peerDriftPts,
    purchasedLikes,
    byokAiProvider,
    boardDirectory,
    posts,
    myNote,
    myNoteRemaining,
    myNoteExpiresAt,
    readNoteIds,
    dismissedTips,
    blockedAuthors,
    officialAccountVerified,
    komaPurposeBadge,
    myPrivateCustomCards,
    dailyLikesUsed,
    komaGenderSelf,
    komaShowGender,
    komaShowFaculty,
    komaShowGrade,
    dmThreads,
    myKonomiCards,
    mySpecs,
    myPhotos,
    tutorialSeen,
    plans,
    activePlan,
    campusData,
    selectedCampus,
    favoriteStations,
    favoriteLines,
    guestEntryPopup,
    currentUserPrefsSnapshot,
    isGuestRef,
    tourSnapshot,
    tutorialLiveRef,
    guestPlansBeforeAuthRef,
    remoteUserRowExistsRef,
    pendingProfileFieldLockRef,
    lastSyncedRemotePrefsJsonRef,
    applyUniversityContext,
    requestTutorialIntro,
    syncFromSupabase,
    flushPendingPersistedState,
    maybeOpenInitialSetup,
    maybeOpenPostTutorialGuestPopup,
    showToast,
    setSessionUserId,
    setIsGuest,
    setGuestAdmissionYear,
    setOnboarded,
    setActiveChapter,
    setNickname,
    setCustomPhotoUrl,
    setFaculty,
    setYear,
    setSelectedCampus,
    setPosts,
    setFriendNotes,
    setDmThreads,
    setKomaProfiles,
    setKomaThreads,
    setCampusData,
    setNotifications,
    setPlans,
    setActivePlan,
    setGraduationSettings,
    setSemesterArchives,
    setShowTutorial,
    setTutorialLiveActive,
    setShowMyPage,
    setShowInitialSetup,
    setAuthGate,
    setGuestEntryPopup,
    setAuthPrefill,
  });

  useEffect(() => {
    if (
      !onboarded ||
      !hydrated ||
      !tutorialSeen ||
      showTutorial ||
      tutorialLiveActive ||
      tutorialIntroPending ||
      guestEntryPopup.open ||
      showInitialSetup
    ) {
      return;
    }
    maybeOpenInitialSetup();
  }, [
    onboarded,
    hydrated,
    tutorialSeen,
    showTutorial,
    tutorialLiveActive,
    tutorialIntroPending,
    guestEntryPopup.open,
    showInitialSetup,
    maybeOpenInitialSetup,
  ]);


  // Unified LIFO overlay back-button & chapter-swipe lock
  useOverlayLock(Boolean(activeDmId), () => setActiveDmId(null));
  useOverlayLock(showMyPage, () => setShowMyPage(false));
  useOverlayLock(showRankSheet, () => setShowRankSheet(false));
  useOverlayLock(showNotificationInbox, () => setShowNotificationInbox(false));
  useOverlayLock(searchTriggeredImportOpen, () => setSearchTriggeredImportOpen(false));
  useOverlayLock(courseSearchOpen, () => {
    setCourseSearchOpen(false);
    setCourseSearchTargetCode(null);
  });
  useOverlayLock(showTutorial, () => {
    setShowTutorial(false);
    setTutorialSeen(true);
    switchChapter(0);
    if (!suppressTutorialLockPopupRef.current) {
      if (isGuestRef.current) {
        const openedGuestPopup = maybeOpenPostTutorialGuestPopup();
        if (!openedGuestPopup) maybeOpenInitialSetup();
      } else {
        maybeOpenInitialSetup();
      }
    }
  });
  useOverlayLock(showAttModal, () => {
    markIosAttPrompted();
    setShowAttModal(false);
  });
  useOverlayLock(Boolean(legalCenterState), () => setLegalCenterState(null));

  const previousMainChapter = useRef(0);
  const prevChapterForResetRef = useRef(activeChapter);
  const activeChapterRef = useRef(activeChapter);
  useEffect(() => {
    const prev = prevChapterForResetRef.current;
    if (prev !== activeChapter && (prev === 4 || activeChapter === 4)) {
      setKomaResetSignal((s) => s + 1);
      setMsgResetToAllSignal((s) => s + 1);
      setHomeRefreshSignal((s) => s + 1);
    }
    prevChapterForResetRef.current = activeChapter;
    if (activeChapter !== 4) previousMainChapter.current = activeChapter;
    activeChapterRef.current = activeChapter;
  }, [activeChapter, setHomeRefreshSignal, setKomaResetSignal, setMsgResetToAllSignal]);

  useEffect(() => {
    setRootBackFallback(() => {
      if (activeChapterRef.current !== 0) {
        switchChapter(0);
        return true;
      }
      return false;
    });
    const unsubOverlay = subscribeOverlayChange(() => {
      if (isOverlaySwipeBlocked()) {
        resetSwipeGesture(activeChapterRef.current);
      }
    });
    return () => {
      unsubOverlay();
      setRootBackFallback(null);
    };
  }, [resetSwipeGesture, switchChapter]);

  const {
    handleAddSingleCourse,
    handleApplyScheduleNoticePayload,
    handleReplaceActivePlanCourses,
    handleAddCourseReview,
    handleDeleteCourseReview,
    handleUpdateCourseTips,
    handleSaveSemesterArchive,
    handleDeleteSemesterArchive,
    handleSelectPlan,
    handleSwapCourses,
    handleUpdateCourse,
    handleAddTimetableReview,
    handleDeleteCourse,
    handleUpdateGraduationSettings,
  } = useTimetableActions({
    hydrated,
    authBootSettled,
    onboarded,
    tutorialLiveActive,
    showTutorial,
    sessionUserId,
    remoteSynced,
    uni,
    faculty,
    year,
    activePlan,
    plans,
    remotePlanIds,
    courseCatalog,
    graduationSettings,
    semesterArchives,
    exp,
    peerDriftPts,
    byokGeminiKey,
    offlineQueueScope,
    lastCapContextRef,
    remotePlanIdsRef,
    tutorialLiveRef,
    tourSnapshot,
    setActivePlan,
    setPlans,
    setRemotePlanIds,
    setCourseCatalog,
    setGraduationSettings,
    setSemesterArchives,
    setScheduleNoticeDraft,
    setActiveDmId,
    applySyncedPlanSlotIds,
    syncPlanCoursesToRemote,
    switchChapter,
    showToast,
  });

  const {
    qaTypingThreadIds,
    qaUnreadPendingThreadIds,
    applyPushNavigation,
    handleMessageFleaSeller,
    handleSendMessageFromMap,
    handleCreateDmThread,
    handleDeleteDmThread,
    handleLeaveDmThread,
    handleRenameDmThread,
    handleUpdateDmThreadCircleBadge,
    handleInviteToDmThread,
    handleKickDmThreadMember,
    handleApplyOfficialAccount,
    handleOpenDmThread,
    handleMarkDmThreadRead,
    handleEnsureDmRoomId,
    handleRetryDmMessage,
    handleUnsendDmMessage,
    handleSendDm,
    handleApplyCancelNoticeToTimetable,
    handleExitKomaChapter,
    handleClearExternalOpenGroupId,
    handleClearExternalOpenKomaTarget,
    handleRespondIcebreakerRequest,
    handleToggleKomaLike,
    handleCreatePrivateKonomiCard,
    handleUpdateMyKomaProfile,
    handleStartKomaChat,
    handleEnsureKomaThreadId,
    handleSendKomaText,
    handleUnsendKomaMessage,
    handleSendKomaOneTimePhoto,
    handleMarkKomaOneTimeOpened,
    handleMarkKomaThreadRead,
    handlePromoteKomaToMap,
  } = useChatAndKomaActions({
    hydrated,
    onboarded,
    isGuest,
    isAdminUser,
    allowQaLocalDemo,
    sessionUserId,
    uni,
    email,
    nickname,
    faculty,
    year,
    doodleIdx,
    customPhotoUrl,
    selectedCampus,
    campusData,
    activePlan,
    plans,
    posts,
    dmThreads,
    activeDmId,
    komaProfiles,
    komaThreads,
    dailyLikesUsed,
    purchasedLikes,
    dmThreadsRef,
    dmPrefsRef,
    activeDmIdRef,
    dmTempIdMapRef,
    pendingDmCreationRef,
    komaTempIdMapRef,
    pendingKomaCreationRef,
    tutorialLiveRef,
    previousMainChapter,
    setPosts,
    setDmThreads,
    setActiveDmId,
    setKomaProfiles,
    setKomaThreads,
    setNickname,
    setDoodleIdx,
    setCustomPhotoUrl,
    setDailyLikesUsed,
    setPurchasedLikes,
    setMyKonomiCards,
    setMySpecs,
    setMyPhotos,
    setKomaGenderSelf,
    setKomaPurposeBadge,
    setKomaShowGender,
    setKomaShowFaculty,
    setKomaShowGrade,
    setMyQaAnswers,
    setMyPrivateCustomCards,
    setCampusData,
    setIncomingIcebreakerRequests,
    setForegroundPushBanner,
    setPendingBoardPostId,
    setPendingGroupInviteId,
    setPendingGroupOpenMode,
    setExternalKomaTarget,
    setPendingTimetableCourseTarget,
    setPendingHomeNoticeTarget,
    setShowNotificationInbox,
    setShowRankSheet,
    setLegalCenterState,
    setCourseSearchOpen,
    setShowAttModal,
    setShowMyPage,
    setFocusMyPageSection,
    setScheduleNoticeDraft,
    markDmThreadRead,
    markKomaThreadRead,
    switchChapter,
    syncFromSupabase,
    requireAuthGate,
    showToast,
  });

  const {
    sharingPending,
    sharingDisplay,
    changeSharing,
    rollRandomDoodle,
    handleChangeMapRadius,
    handleToggleLocationSharing,
    handleOpenCourseSearchForUni,
    handleChangeGuestProfileMeta,
    handleRequestRegisterFromGuest,
    handleAdminChangeUni,
    handleCloseMyPage,
    handleOpenRankSheet,
    handleToggleAccountRoleMode,
    handleSelectDoodle,
    handleUploadProfilePhoto,
    handleRemoveProfilePhoto,
    handleSaveNickname,
    handleClearMyPageFocusSection,
    handleChangeFaculty,
    handleChangeYear,
    handleTogglePush,
    handleToggleStorage,
    handleToggleClipboard,
    handleToggleCamera,
    handleToggleMicrophone,
    handleToggleCalendar,
    handleToggleFirstPeriodReminder,
    handleToggleAcademicNoticePush,
    handleToggleConveniencePushKind,
    handleToggleAiLiveSim,
    handleOpenLegalCenter,
    handleExportBackup,
    handleImportBackup,
    handleQrFriendAdded,
    handleNotificationGroupInviteAccepted,
    handleMarkAllNotificationsRead,
    handleDeleteNotificationItem,
    handleClearAllNotifications,
    handleSelectNotificationItem,
    handleCloseNotificationInbox,
  } = useProfileAndMapActions({
    onboarded,
    isGuest,
    isAdminUser,
    tutorialIntroPending,
    showTutorial,
    tutorialLiveActive,
    showMyPage,
    sessionUserId,
    uni,
    email,
    nickname,
    faculty,
    year,
    doodleIdx,
    customPhotoUrl,
    guestAdmissionYear,
    accountRoleMode,
    themeMode,
    selectedCampus,
    campusData,
    plans,
    activePlan,
    graduationSettings,
    semesterArchives,
    tutorialCompletedSteps,
    permPush,
    permLocation,
    locationEnabled,
    sharingAccount,
    permStorage,
    permClipboard,
    permCamera,
    permMicrophone,
    firstPeriodReminder,
    academicNoticePush,
    conveniencePushPrefs,
    posts,
    dmThreads,
    friendNotes,
    visibleNotifications,
    unreadSummary,
    currentUserPrefsSnapshot,
    isGuestRef,
    sessionUserIdRef,
    locationBusy,
    pushToggleBusyRef,
    adminPreviewUniRef,
    explicitCampusOverrideRef,
    lastCapContextRef,
    remoteUserRowExistsRef,
    pendingProfileFieldLockRef,
    dmTempIdMapRef,
    qrHandledNamesRef,
    tutorialLiveRef,
    setPermLocation,
    setSharingAccount,
    setDeviceLocationAllowed,
    setPermPush,
    setPermStorage,
    setPermClipboard,
    setPermCamera,
    setPermMicrophone,
    setPermCalendar,
    setFirstPeriodReminder,
    setAcademicNoticePush,
    setConveniencePushPrefs,
    setPurchasedLikes,
    setDoodleIdx,
    setCustomPhotoUrl,
    setNickname,
    setFaculty,
    setYear,
    setSelectedCampus,
    setAccountRoleMode,
    setPlans,
    setGraduationSettings,
    setMapRadiusMeters,
    setCourseCatalog,
    setCourseSearchQuery,
    setCourseSearchTargetCode,
    setCourseSearchOpen,
    setGuestAdmissionYear,
    setAuthGate,
    setPosts,
    setExp,
    setFriendNotes,
    setDmThreads,
    setActiveDmId,
    setNotifications,
    setReadNoteIds,
    setTutorialCompletedSteps,
    setAiLiveSimEnabled,
    setShowMyPage,
    setShowRankSheet,
    setShowNotificationInbox,
    setLegalCenterState,
    setFocusMyPageSection,
    setPendingBoardPostId,
    setPendingGroupInviteId,
    setExternalKomaTarget,
    setPendingTimetableCourseTarget,
    setPendingHomeNoticeTarget,
    applyUniversityContext,
    syncFromSupabase,
    flushPendingPersistedState,
    dismissNotifications,
    markDmThreadRead,
    switchChapter,
    showToast,
  });

  const hasUnreadKoma = unreadSummary.hasUnreadKoma;
  const syncStatusLabel = remoteSynced
    ? 'オンライン同期済'
    : isSupabaseConfigured
      ? 'オンライン待機'
      : '端末保存中';

  return {
    FIRST_RELEASE_FEATURE_FLAGS, acJpUpgradeModalOpen, acJpUpgradeReason, academicNoticePush, accountRoleMode, activeChapter, activeDmId, activePlan,
    aiLiveSimEnabled, applyPushNavigation, applyUniversityContext, assignedCampus, authGate, authPrefill, blockedAnonPostIds, blockedAuthors,
    byokAiProvider, byokGeminiKey, cafeteriaPrefs, campusData, catalogAvailability, changeSharing, chapterViewportProps, chooseAddGuestAsSeparatePlan,
    chooseServerTimetable, clearPendingRecovery, conveniencePushPrefs, courseCatalog, courseSearchOpen, courseSearchQuery, courseSearchTargetCode, courseSearchTargetProfessor,
    currentUserPrefsSnapshot, customPhotoUrl, dailyLikesUsed, deviceLocationAllowed, dismissedTips, dmWatermarks, doodleIdx, email,
    endTutorialTour, exp, explicitCampusOverrideRef, externalKomaTarget, faculty, favoriteLines, favoriteStations, firstPeriodReminder,
    focusMyPageSection, foregroundPushBanner, friendNotes, graduationSettings, guestAdmissionYear, guestEntryPopup, handleAddComment, handleAddCourseReview,
    handleAddCustomTransitFavorite, handleAddSingleCourse, handleAddTimetableReview, handleAdminChangeUni, handleApplyCancelNoticeToTimetable, handleApplyOfficialAccount, handleApplyScheduleNoticePayload, handleBlockAuthor,
    handleBlockDmUser, handleBlockKomaProfile, handleChangeFaculty, handleChangeGuestProfileMeta, handleChangeMapRadius, handleChangeYear, handleChooseAuthFromGuest, handleClearAllNotifications,
    handleClearBlockedAuthors, handleClearExternalOpenGroupId, handleClearExternalOpenKomaTarget, handleClearMyPageFocusSection, handleCloseMyPage, handleCloseNotificationInbox, handleCompleteInitialSetup, handleContinueGuest,
    handleCreateDmThread, handleCreateMiniBoard, handleCreatePost, handleCreatePrivateKonomiCard, handleCycleFleaStatus, handleDeleteAccount, handleDeleteComment, handleDeleteCourse,
    handleDeleteCourseReview, handleDeleteDmThread, handleDeleteNotificationItem, handleDeletePost, handleDeleteSemesterArchive, handleEnsureDmRoomId, handleEnsureKomaThreadId, handleEnterGuest,
    handleExitKomaChapter, handleExportBackup, handleHidePost, handleImportBackup, handleInviteToDmThread, handleKickDmThreadMember, handleKomaSafetyReport, handleLeaveDmThread,
    handleLogout, handleMarkAllNotificationsRead, handleMarkDmThreadRead, handleMarkKomaOneTimeOpened, handleMarkKomaThreadRead, handleMessageFleaSeller, handleNotificationGroupInviteAccepted, handleOnboardingComplete,
    handleOnboardingUploadPhoto, handleOpenCourseSearchForUni, handleOpenDmThread, handleOpenLegalCenter, handleOpenPostView, handleOpenRankSheet, handlePromoteKomaToMap, handleQrFriendAdded,
    handleRefreshHomeBoards, handleRemoveProfilePhoto, handleRenameDmThread, handleRenameMiniBoard, handleReplaceActivePlanCourses, handleReplaceTransitFavorites, handleReportPost, handleRequestRegisterFromGuest,
    handleRespondIcebreakerRequest, handleRestoreHiddenPosts, handleRetryDmMessage, handleUnsendDmMessage, handleSaveNickname, handleSaveSemesterArchive, handleSelectBoardFromDrawer, handleSelectDoodle, handleSelectNotificationItem,
    handleSelectPlan, handleSendDm, handleSendKomaOneTimePhoto, handleSendKomaText, handleUnsendKomaMessage, handleSendMessageFromMap, handleStartKomaChat, handleSubmitMiniBoardRequest, handleSubmitTakedownReport,
    handleSwapCourses, handleToggleAcademicNoticePush, handleToggleAccountRoleMode, handleToggleAiLiveSim, handleToggleBoardFav, handleToggleCalendar, handleToggleCamera, handleToggleClipboard,
    handleToggleConveniencePushKind, handleToggleFavoriteLine, handleToggleFavoriteStation, handleToggleFirstPeriodReminder, handleToggleKomaLike, handleToggleLocationSharing, handleToggleMicrophone, handleTogglePostLike,
    handleTogglePush, handleToggleStorage, handleUnblockAuthor, handleUnblockKomaProfile, handleUpdateCourse, handleUpdateCourseTips, handleUpdateDmThreadCircleBadge, handleUpdateGraduationSettings,
    handleUpdateMyKomaProfile, handleUploadProfilePhoto, handleVoteComment, homeRefreshSignal, homeSearchOpen, incomingIcebreakerRequests, isAdminUser, isGuest,
    isGuestRef, isMasterEmail, komaGenderSelf, komaProfiles, komaPurposeBadge, komaResetSignal, komaShowFaculty, komaShowGender,
    komaShowGrade, komaThreads, lastRankDelta, legalCenterState, mapRadiusMeters, maybeOpenInitialSetup, maybeOpenPostTutorialGuestPopup, migrationConflict,
    msgResetToAllSignal, msgToggleFilterSignal, myKonomiCards, myPhotos, myPrivateCustomCards, myQaAnswers, mySpecs, nickname,
    notices, officialAccountVerified, offlineQueueScope, onboarded, openAcJpUpgradeModal, openAuthFromGuest, peerDriftPts,
    pendingBoardPostId, pendingGroupInviteId, pendingGroupOpenMode, pendingHomeNoticeTarget, pendingMiniSlug, pendingSyncCount, pendingTimetableCourseTarget, permCalendar,
    permCamera, permClipboard, permLocation, permMicrophone, permPush, permStorage, plans, posts,
    provisionalReadOnly, provisionalStatus, purchasedLikes, qaTypingThreadIds, qaUnreadPendingThreadIds, recoverStepContext, refreshLiveTransit, releaseBoardDirectory,
    remoteSyncInFlight, remoteSynced, requestTutorialIntro, requireAuthGate, rollRandomDoodle, saveByokApiKey, saveByokProvider, scheduleNoticeDraft,
    searchTriggeredImportOpen, selectedCampus, semesterArchives, sessionUserId, setAcJpUpgradeDeadline, setAcJpUpgradeModalOpen, setAcJpUpgradeReason, setAcademicNoticePush,
    setAccountRoleMode, setAuthGate, setCafeteriaPrefs, setCourseSearchOpen, setCourseSearchQuery, setCourseSearchTargetCode, setCourseSearchTargetProfessor, setCustomPhotoUrl,
    setDeviceLocationAllowed, setDismissedTips, setDoodleIdx, setEmail, setFaculty, setFirstPeriodReminder, setFocusMyPageSection, setForegroundPushBanner,
    setGuestEntryPopup, setHomeSearchOpen, setLegalCenterState, setMsgToggleFilterSignal, setNickname, setOnboarded, setPendingBoardPostId, setPendingHomeNoticeTarget,
    setPendingMiniSlug, setPendingTimetableCourseTarget, setPermCalendar, setPermCamera, setPermClipboard, setPermMicrophone, setPermPush, setPermStorage,
    setPosts, setProvisionalStatus, setScheduleNoticeDraft, setSearchTriggeredImportOpen, setSelectedCampus, setShowAttModal, setShowMyPage, setShowNotificationInbox,
    setShowRankSheet, setShowTutorial, setTutorialCompleteBanner, setTutorialCompletedSteps, setTutorialLiveActive, setTutorialLiveStepIdx, setTutorialSeen, setVerificationTier,
    setYear, sharingDisplay, sharingPending, showAttModal, showInitialSetup, showMyPage, showNotificationInbox, showRankSheet,
    showToast, showTutorial, splashPhase, suppressTutorialLockPopupRef, switchChapter, syllabusCourses, syncFromSupabase, syncStatusLabel,
    tourSnapshot, trackRef, tutorialCompleteBanner, tutorialCompletedSteps, tutorialLiveActive, tutorialLiveRef, tutorialLiveStepIdx, tutorialStepRef,
    uni, unreadSummary, verificationTier, viewportRef, visibleNotifications, welcomePackPurchased, year,
  };
}

export type PageViewBindings = ReturnType<typeof usePageViewBindings>;

export function PageMainView() {
  const bindings = usePageViewBindings();
  return <HomePageContent {...bindings} />;
}
