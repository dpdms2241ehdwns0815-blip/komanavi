import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeGradeForUni } from '@/data/constants';
import { useAppShellPreferences } from '@/hooks/useAppShellPreferences';
import { subscribeVisualViewportHeight } from '@/lib/visualViewport';
import { useKomaProfileState } from '@/hooks/useKomaProfileState';
import { useUnreadPreferencesState } from '@/hooks/useUnreadPreferencesState';
import { useWorkspaceSync } from '@/hooks/useWorkspaceSync';
import { useUserAccountStore } from '@/stores/userAccountStore';
import { buildCampusDataForUniversity, useTimetableCatalogStore } from '@/stores/timetableCatalogStore';
import { useCommunityFeedStore } from '@/stores/communityFeedStore';
import type { IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { getSupportedUniversity, getUniversityMeta } from '@/data/universities';
import { normalizeFacultyForUniversity, resolveCampusForFaculty } from '@/data/universityFaculties';
import type { ScheduleNoticeDraft } from '@/components/ScheduleNoticeApplyModal';
import { type RemoteUserAppPrefs } from '@/lib/komanaviService';
import type { GuestEntryPopupVariant } from '@/components/GuestEntryPopup';
import { useGuestMigration } from '@/hooks/useGuestMigration';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import { resolveChapterSystemBarTheme, setBaseSystemBarTheme } from '@/lib/systemBarTheme';
import { getSemesterCapForStudent } from '@/data/universities';
import { type HomeNoticeDeepLinkTarget, type PushNavigatePayload } from '@/lib/pushNavigation';
import { isProvisionalReadOnly } from '@/lib/freshmanAdmission';
import type { ProvisionalStatus, VerificationTier } from '@/types/komanavi';
import {
  type FontPresetId,
  type PlanCode,
  type TimetableCourse,
  type UniversityName,
} from '@/types/komanavi';

export function usePageWorkspaceState() {
  useEffect(subscribeVisualViewportHeight, []);

  const [onboarded, setOnboarded] = useState(false);
  const [homeSearchOpen, setHomeSearchOpen] = useState(false);
  const {
    uni, setUni,
    email, setEmail,
    doodleIdx, setDoodleIdx,
    customPhotoUrl, setCustomPhotoUrl,
    nickname, setNickname,
    faculty, setFaculty,
    year, setYear,
    permPush, setPermPush,
    permLocation: locationEnabled, setPermLocation,
    permStorage, setPermStorage,
    permClipboard, setPermClipboard,
    permCamera, setPermCamera,
    permMicrophone, setPermMicrophone,
    permCalendar, setPermCalendar,
    firstPeriodReminder, setFirstPeriodReminder,
    academicNoticePush, setAcademicNoticePush,
    conveniencePushPrefs, setConveniencePushPrefs,
    cafeteriaPrefs, setCafeteriaPrefs,
    officialAccountVerified, setOfficialAccountVerified,
    userStrikes,
    exp, setExp,
    peerDriftPts, setPeerDriftPts,
    lastRankDelta, setLastRankDelta,
    purchasedLikes, setPurchasedLikes,
    welcomePackPurchased, setWelcomePackPurchased,
    isAdminUser, setIsAdminUser,
  } = useUserAccountStore();

  const [activeChapter, setActiveChapter] = useState(0);
  const [verificationTier, setVerificationTier] = useState<VerificationTier>('verified_student');
  const [provisionalStatus, setProvisionalStatus] = useState<ProvisionalStatus>('approved');
  const [acJpUpgradeDeadline, setAcJpUpgradeDeadline] = useState<string | null>(null);
  const [acJpUpgradeModalOpen, setAcJpUpgradeModalOpen] = useState(false);
  const [acJpUpgradeReason, setAcJpUpgradeReason] = useState<string | null>(null);
  const [hiddenPostIds, setHiddenPostIds] = useState<string[]>([]);
  const [blockedAnonPostIds, setBlockedAnonPostIds] = useState<string[]>([]);
  const hiddenPostIdsRef = useRef<string[]>(hiddenPostIds);
  hiddenPostIdsRef.current = hiddenPostIds;
  const provisionalReadOnly = useMemo(
    () => isProvisionalReadOnly(verificationTier, provisionalStatus, acJpUpgradeDeadline),
    [verificationTier, provisionalStatus, acJpUpgradeDeadline]
  );
  const openAcJpUpgradeModal = useCallback((reason?: string) => {
    setAcJpUpgradeReason(reason ?? null);
    setAcJpUpgradeModalOpen(true);
  }, []);
  const [msgToggleFilterSignal, setMsgToggleFilterSignal] = useState(0);
  const [msgResetToAllSignal, setMsgResetToAllSignal] = useState(0);
  const [komaResetSignal, setKomaResetSignal] = useState(0);
  const [homeRefreshSignal, setHomeRefreshSignal] = useState(0);
  const fontId: FontPresetId = 'standard';

  const {
    boardDirectory, setBoardDirectory,
    remoteNotices, setRemoteNotices,
    posts, setPosts,
    blockedAuthors, setBlockedAuthors,
    notifications, setNotifications,
    myNote, setMyNote,
    myNoteRemaining, setMyNoteRemaining,
    myNoteExpiresAt, setMyNoteExpiresAt,
    friendNotes, setFriendNotes,
    readNoteIds, setReadNoteIds,
    dmThreads, setDmThreads,
    activeDmId, setActiveDmId,
    pendingBoardPostId, setPendingBoardPostId,
    pendingGroupInviteId, setPendingGroupInviteId,
  } = useCommunityFeedStore();
  const releaseBoardDirectory = useMemo(
    () => FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket
      ? boardDirectory
      : boardDirectory.filter((board) => board.name !== 'フリマ・譲ります'),
    [boardDirectory]
  );
  const dmThreadsRef = useRef(dmThreads);
  dmThreadsRef.current = dmThreads;

  const {
    activePlan, setActivePlan,
    plans, setPlans,
    remotePlanIds, setRemotePlanIds,
    graduationSettings, setGraduationSettings,
    semesterArchives, setSemesterArchives,
    syllabusCourses, setSyllabusCourses,
    courseCatalog, setCourseCatalog,
    catalogAvailability, setCatalogAvailability,
    courseSearchOpen, setCourseSearchOpen,
    searchTriggeredImportOpen, setSearchTriggeredImportOpen,
    courseSearchQuery, setCourseSearchQuery,
    courseSearchTargetCode, setCourseSearchTargetCode,
    courseSearchTargetProfessor, setCourseSearchTargetProfessor,
    selectedCampus, setSelectedCampus,
    campusData, setCampusData,
    mapRadiusMeters, setMapRadiusMeters,
  } = useTimetableCatalogStore();

  const [showTutorial, setShowTutorial] = useState(false);
  const [scheduleNoticeDraft, setScheduleNoticeDraft] = useState<ScheduleNoticeDraft | null>(null);
  const [pendingMiniSlug, setPendingMiniSlug] = useState<string | null>(null);
  const [pendingHomeNoticeTarget, setPendingHomeNoticeTarget] = useState<(HomeNoticeDeepLinkTarget & { token: string }) | null>(null);
  const [pendingTimetableCourseTarget, setPendingTimetableCourseTarget] = useState<{ courseName?: string; token: string } | null>(null);
  const [tutorialSeen, setTutorialSeen] = useState(false);
  const [tutorialLiveActive, setTutorialLiveActive] = useState(false);
  const [tutorialIntroPending, setTutorialIntroPending] = useState<'signup' | 'manual' | null>(null);
  const tutorialLiveRef = useRef(false);
  const tourSnapshot = useRef<{ plans: typeof plans; activePlan: PlanCode } | null>(null);
  const tutorialDeferredSyncRef = useRef(false);
  const tutorialStepRef = useRef(0);
  const [tutorialLiveStepIdx, setTutorialLiveStepIdx] = useState(0);
  const [tutorialCompletedSteps, setTutorialCompletedSteps] = useState<string[]>([]);
  const [tutorialCompleteBanner, setTutorialCompleteBanner] = useState(false);
  const [dismissedTips, setDismissedTips] = useState<string[]>([]);
  const [foregroundPushBanner, setForegroundPushBanner] = useState<PushNavigatePayload | null>(null);
  const [pendingGroupOpenMode, setPendingGroupOpenMode] = useState<'chat' | 'detail'>('detail');
  const [externalKomaTarget, setExternalKomaTarget] = useState<{
    seq: number;
    kind: 'koma_dm' | 'koma_match' | 'talk_request' | 'feed_comment';
    threadId?: string;
    profileId?: string;
    postId?: string;
  } | null>(null);

  const dmTempIdMapRef = useRef<Map<string, string>>(new Map());
  const pendingDmCreationRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const komaTempIdMapRef = useRef<Map<string, string>>(new Map());
  const pendingKomaCreationRef = useRef<Map<string, Promise<string | null>>>(new Map());

  const assignedCampus = useMemo(
    () => resolveCampusForFaculty(uni, faculty, Object.keys(campusData), year),
    [uni, faculty, campusData, year]
  );

  const {
    komaProfiles,
    setKomaProfiles,
    komaThreads,
    setKomaThreads,
    komaPurposeBadge,
    setKomaPurposeBadge,
    myPrivateCustomCards,
    setMyPrivateCustomCards,
    dailyLikesUsed,
    setDailyLikesUsed,
    komaGenderSelf,
    setKomaGenderSelf,
    komaShowGender,
    setKomaShowGender,
    komaShowFaculty,
    setKomaShowFaculty,
    komaShowGrade,
    setKomaShowGrade,
    myKonomiCards,
    setMyKonomiCards,
    mySpecs,
    setMySpecs,
    myPhotos,
    setMyPhotos,
    myQaAnswers,
    setMyQaAnswers,
  } = useKomaProfileState();
  const myLocalKomaRef = useRef({
    myPhotos,
    myKonomiCards,
    mySpecs,
    komaGenderSelf,
    komaPurposeBadge,
    komaShowGender,
    komaShowFaculty,
    komaShowGrade,
    myQaAnswers,
    plans,
    activePlan,
    nickname,
    faculty,
    year,
  });
  myLocalKomaRef.current = {
    myPhotos,
    myKonomiCards,
    mySpecs,
    komaGenderSelf,
    komaPurposeBadge,
    komaShowGender,
    komaShowFaculty,
    komaShowGrade,
    myQaAnswers,
    plans,
    activePlan,
    nickname,
    faculty,
    year,
  };

  const {
    hydrated,
    setHydrated,
    authBootSettled,
    setAuthBootSettled,
    splashPhase,
    themeMode,
    accountRoleMode,
    setAccountRoleMode,
    byokAiProvider,
    setByokAiProvider,
    byokGeminiKey,
    hydrateByokFromCache,
    saveByokProvider,
    saveByokApiKey,
    showRankSheet,
    setShowRankSheet,
    showMyPage,
    setShowMyPage,
    showNotificationInbox,
    setShowNotificationInbox,
    legalCenterState,
    setLegalCenterState,
    showAttModal,
    setShowAttModal,
    focusMyPageSection,
    setFocusMyPageSection,
  } = useAppShellPreferences();

  useEffect(() => {
    setBaseSystemBarTheme(
      resolveChapterSystemBarTheme({
        dark: false,
        onboarded,
        splashActive: splashPhase !== 'done',
        activeChapter,
      })
    );
  }, [onboarded, splashPhase, activeChapter]);

  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const isGuestRef = useRef(false);
  isGuestRef.current = isGuest;
  const [guestAdmissionYear, setGuestAdmissionYear] = useState<number | undefined>(undefined);
  const [showInitialSetup, setShowInitialSetup] = useState(false);
  const [guestEntryPopup, setGuestEntryPopup] = useState<{
    open: boolean;
    variant: GuestEntryPopupVariant;
    initialSubStep: 'prompt' | 'uni_picker';
  }>({
    open: false,
    variant: 'entry',
    initialSubStep: 'prompt',
  });
  const [authPrefill, setAuthPrefill] = useState<{
    seq: number;
    mode: 'login' | 'signup';
    signupStep: 1 | 2 | 3;
    uniPreselected?: UniversityName;
    admissionYear?: number;
  }>({
    seq: 0,
    mode: 'login',
    signupStep: 1,
  });
  const [authGate, setAuthGate] = useState<{
    open: boolean;
    title?: string;
    reasonText: string | null;
  }>({
    open: false,
    reasonText: null,
  });
  const entryBootEvaluatedRef = useRef(false);
  const guestPlansBeforeAuthRef = useRef<{
    wasGuest: boolean;
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
    uni: UniversityName;
  }>({
    wasGuest: false,
    plans: { A: [], B: [], C: [] },
    activePlan: 'A',
    uni: '立命館大学',
  });
  const [remoteSynced, setRemoteSynced] = useState(false);
  const [remoteSyncInFlight, setRemoteSyncInFlight] = useState(false);

  const [notice, setNotice] = useState('');
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(''), 3100);
  }, []);
  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  const sessionUserIdRef = useRef(sessionUserId);
  sessionUserIdRef.current = sessionUserId;
  const remoteSyncGenerationRef = useRef(0);
  const [deviceLocationAllowed, setDeviceLocationAllowed] = useState(false);
  const [sharingAccount, setSharingAccount] = useState<string | null>(null);
  const permLocation = Boolean(sessionUserId && sharingAccount === sessionUserId && locationEnabled && !isGuest);
  const locationBusy = useRef(false);
  const pushToggleBusyRef = useRef(false);
  const remotePlanIdsRef = useRef(remotePlanIds);
  remotePlanIdsRef.current = remotePlanIds;
  const syncUniRef = useRef(uni);
  syncUniRef.current = uni;
  const adminPreviewUniRef = useRef<UniversityName | null>(null);

  const syncPlanCoursesToRemoteRef = useRef<(planCode: PlanCode, list: TimetableCourse[]) => Promise<void>>(
    async () => {}
  );
  const forwardSyncPlanCoursesToRemote = useCallback(
    (planCode: PlanCode, list: TimetableCourse[]) => syncPlanCoursesToRemoteRef.current(planCode, list),
    []
  );

  const plansRef = useRef(plans);
  plansRef.current = plans;
  const activePlanRef = useRef(activePlan);
  activePlanRef.current = activePlan;

  const {
    migrationConflict,
    handleAuthenticatedSync,
    chooseServerTimetable,
    chooseAddGuestAsSeparatePlan,
  } = useGuestMigration({
    setPlans,
    setActivePlan,
    syncPlanCoursesToRemote: forwardSyncPlanCoursesToRemote,
    onToast: showToast,
  });

  const requireAuthGate = useCallback((reasonText: string, title?: string) => {
    setAuthGate({ open: true, title, reasonText });
  }, []);

  const explicitCampusOverrideRef = useRef(false);
  const hydrateRemoteTransitFavoritesRef = useRef<(stations: string[], lines: string[]) => void>(() => {});
  const remotePrefsSyncTimerRef = useRef<number | null>(null);
  const pendingRemotePrefsRef = useRef<{
    userId: string;
    payload: {
      selected_campus: string;
      first_period_reminder: boolean;
      academic_notice_push: boolean;
      app_prefs: RemoteUserAppPrefs;
    };
    jsonKey: string;
  } | null>(null);
  const lastSyncedRemotePrefsJsonRef = useRef('');

  useEffect(() => {
    if (!hydrated || !faculty) return;
    if (explicitCampusOverrideRef.current) return;
    if (assignedCampus && campusData[assignedCampus]) {
      setSelectedCampus(assignedCampus);
    }
  }, [hydrated, faculty, assignedCampus, campusData, setSelectedCampus]);

  const [incomingIcebreakerRequests, setIncomingIcebreakerRequests] = useState<IncomingIcebreakerRequest[]>([]);

  const {
    dmWatermarks,
    komaWatermarks,
    dmPrefs,
    dmWatermarksRef,
    komaWatermarksRef,
    dmPrefsRef,
    komaPrefsRef,
    blockedAuthorsRef,
    activeDmIdRef,
    reloadLocalReadPreferences,
    markDmThreadRead,
    markKomaThreadRead,
    visibleNotifications,
    dismissNotifications,
    unreadSummary,
  } = useUnreadPreferencesState({
    hydrated,
    sessionUserId,
    activeDmId,
    blockedAuthors,
    dmThreads,
    friendNotes,
    readNoteIds,
    komaProfiles,
    komaThreads,
    incomingIcebreakerRequests,
    notifications,
    setDmThreads,
    setFriendNotes,
    setReadNoteIds,
    setKomaThreads,
    setNotifications,
  });

  const lastCapContextRef = useRef<string>('');

  const applyUniversityContext = useCallback((nextUni: UniversityName, nextFaculty?: string, nextYear?: string) => {
    setUni(nextUni);
    const resolvedFaculty = nextFaculty !== undefined ? nextFaculty : faculty;
    const resolvedYear = nextYear !== undefined ? nextYear : year;
    const normFaculty = resolvedFaculty ? normalizeFacultyForUniversity(resolvedFaculty, nextUni) : '';
    const normYear = resolvedYear ? normalizeGradeForUni(resolvedYear, nextUni) : '';
    setFaculty(normFaculty);
    setYear(normYear);
    const meta = getUniversityMeta(nextUni);
    const capSpec = getSemesterCapForStudent(nextUni, normFaculty, normYear);
    lastCapContextRef.current = `${nextUni}|${normFaculty}|${normYear}`;
    const nextCampuses = buildCampusDataForUniversity(
      nextUni,
      shouldPreserveQaDemoData(IS_DEMO_SEED_ENABLED, isGuestRef.current, sessionUserIdRef.current)
    );
    setCampusData(nextCampuses);
    explicitCampusOverrideRef.current = false;
    setSelectedCampus(resolveCampusForFaculty(nextUni, normFaculty, Object.keys(nextCampuses), normYear));
    setGraduationSettings((prev) => ({
      ...prev,
      gpaScale: meta.gpaScale,
      capLimit: capSpec.capLimit,
    }));
  }, [faculty, year, setCampusData, setFaculty, setGraduationSettings, setSelectedCampus, setUni, setYear]);

  const adminUniAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hydrated || !isAdminUser || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paramUni = params.get('admin_uni');
    let storedUni: string | null = null;
    try {
      storedUni = window.sessionStorage.getItem('komanavi_admin_preview_uni');
    } catch {
      storedUni = null;
    }
    const targetIdOrName = (paramUni || storedUni || '').trim();
    if (!targetIdOrName || adminUniAppliedRef.current === targetIdOrName) return;
    const targetUni = getSupportedUniversity(targetIdOrName);
    if (!targetUni) return;
    adminUniAppliedRef.current = targetIdOrName;
    adminPreviewUniRef.current = targetUni.name;
    applyUniversityContext(targetUni.name);
    setOnboarded(true);
    if (paramUni) {
      params.delete('admin_uni');
      const nextSearch = params.toString();
      window.history.replaceState(null, '', nextSearch ? `/?${nextSearch}` : '/');
    }
  }, [hydrated, isAdminUser, applyUniversityContext]);

  const remoteUserRowExistsRef = useRef(false);
  const lastSyncedProfileUidRef = useRef<string | null>(null);
  const pendingProfileFieldLockRef = useRef<{
    uid: string;
    faculty?: { value: string; updatedAt: number };
    year?: { value: string; updatedAt: number };
  }>({ uid: '' });

  const officialAccountVerifiedRef = useRef(officialAccountVerified);
  const uniRef = useRef(uni);

  const {
    applySyncedPlanSlotIds,
    syncPlanCoursesToRemote,
    syncFromSupabase,
    cancelPendingPersistedState,
    flushPendingPersistedState,
  } = useWorkspaceSync({
    hydrated,
    sessionUserId,
    isGuest,
    onboarded,
    isAdminUser,
    uni,
    email,
    doodleIdx,
    customPhotoUrl,
    nickname,
    faculty,
    year,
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
    cafeteriaPrefs,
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
    activePlan,
    plans,
    graduationSettings,
    semesterArchives,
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
    selectedCampus,
    campusData,
    komaProfiles,
    komaThreads,
    myKonomiCards,
    mySpecs,
    myPhotos,
    tutorialSeen,
    sessionUserIdRef,
    remoteSyncGenerationRef,
    remotePlanIdsRef,
    syncUniRef,
    uniRef,
    adminPreviewUniRef,
    officialAccountVerifiedRef,
    locationBusy,
    pushToggleBusyRef,
    explicitCampusOverrideRef,
    hydrateRemoteTransitFavoritesRef,
    lastSyncedRemotePrefsJsonRef,
    remoteUserRowExistsRef,
    lastSyncedProfileUidRef,
    pendingProfileFieldLockRef,
    hiddenPostIdsRef,
    guestPlansBeforeAuthRef,
    plansRef,
    activePlanRef,
    tutorialLiveRef,
    tutorialDeferredSyncRef,
    tourSnapshot,
    dmWatermarksRef,
    dmPrefsRef,
    blockedAuthorsRef,
    activeDmIdRef,
    myLocalKomaRef,
    handleAuthenticatedSync,
    hydrateByokFromCache,
    setHydrated,
    setRemoteSynced,
    setRemoteSyncInFlight,
    setIncomingIcebreakerRequests,
    setBlockedAuthors,
    setUni,
    setEmail,
    setNickname,
    setCustomPhotoUrl,
    setFaculty,
    setYear,
    setDoodleIdx,
    setExp,
    setPeerDriftPts,
    setPurchasedLikes,
    setWelcomePackPurchased,
    setByokAiProvider,
    setVerificationTier,
    setProvisionalStatus,
    setAcJpUpgradeDeadline,
    setSharingAccount,
    setPermLocation,
    setPermPush,
    setPermStorage,
    setPermClipboard,
    setPermCamera,
    setPermMicrophone,
    setPermCalendar,
    setOnboarded,
    setIsGuest,
    setCampusData,
    setSelectedCampus,
    setFirstPeriodReminder,
    setAcademicNoticePush,
    setConveniencePushPrefs,
    setCafeteriaPrefs,
    setAccountRoleMode,
    setGraduationSettings,
    setSemesterArchives,
    setMapRadiusMeters,
    setDismissedTips,
    setTutorialCompletedSteps,
    setShowInitialSetup,
    setTutorialSeen,
    setBoardDirectory,
    setRemoteNotices,
    setHiddenPostIds,
    setPosts,
    setFriendNotes,
    setKomaThreads,
    setSyllabusCourses,
    setMyNote,
    setMyNoteRemaining,
    setMyNoteExpiresAt,
    setReadNoteIds,
    setNotifications,
    setRemotePlanIds,
    setPlans,
    setActivePlan,
    setDmThreads,
    setKomaProfiles,
    setMyPhotos,
    setMyKonomiCards,
    setMySpecs,
    setKomaGenderSelf,
    setKomaPurposeBadge,
    setKomaShowGender,
    setKomaShowFaculty,
    setKomaShowGrade,
    setMyQaAnswers,
    setMyPrivateCustomCards,
    setDailyLikesUsed,
    setOfficialAccountVerified,
    setPendingGroupInviteId,
    setPendingMiniSlug,
    setActiveChapter,
  });
  syncPlanCoursesToRemoteRef.current = syncPlanCoursesToRemote;

  return {
    acJpUpgradeModalOpen, acJpUpgradeReason, academicNoticePush, accountRoleMode, activeChapter, activeDmId,
    activeDmIdRef, activePlan, adminPreviewUniRef, applySyncedPlanSlotIds, applyUniversityContext,
    assignedCampus, authBootSettled, authGate, authPrefill, blockedAnonPostIds, blockedAuthors,
    blockedAuthorsRef, boardDirectory, byokAiProvider, byokGeminiKey, cafeteriaPrefs, campusData,
    cancelPendingPersistedState, catalogAvailability, chooseAddGuestAsSeparatePlan, chooseServerTimetable,
    conveniencePushPrefs, courseCatalog, courseSearchOpen, courseSearchQuery, courseSearchTargetCode,
    courseSearchTargetProfessor, customPhotoUrl, dailyLikesUsed, deviceLocationAllowed, dismissNotifications,
    dismissedTips, dmPrefsRef, dmTempIdMapRef, dmThreads, dmThreadsRef, dmWatermarks, dmWatermarksRef,
    doodleIdx, email, entryBootEvaluatedRef, exp, explicitCampusOverrideRef, externalKomaTarget, faculty,
    firstPeriodReminder, flushPendingPersistedState, focusMyPageSection, fontId, foregroundPushBanner,
    friendNotes, graduationSettings, guestAdmissionYear, guestEntryPopup, guestPlansBeforeAuthRef,
    hiddenPostIdsRef, homeRefreshSignal, homeSearchOpen, hydrateRemoteTransitFavoritesRef, hydrated,
    incomingIcebreakerRequests, isAdminUser, isGuest, isGuestRef, komaGenderSelf, komaPrefsRef,
    komaProfiles, komaPurposeBadge, komaResetSignal, komaShowFaculty, komaShowGender, komaShowGrade,
    komaTempIdMapRef, komaThreads, komaWatermarksRef, lastCapContextRef, lastRankDelta,
    lastSyncedProfileUidRef, lastSyncedRemotePrefsJsonRef, legalCenterState, locationBusy, locationEnabled,
    mapRadiusMeters, markDmThreadRead, markKomaThreadRead, migrationConflict, msgResetToAllSignal,
    msgToggleFilterSignal, myKonomiCards, myNote, myNoteExpiresAt, myNoteRemaining, myPhotos,
    myPrivateCustomCards, myQaAnswers, mySpecs, nickname, notice, officialAccountVerified,
    officialAccountVerifiedRef, onboarded, openAcJpUpgradeModal, peerDriftPts,
    pendingBoardPostId, pendingDmCreationRef, pendingGroupInviteId, pendingGroupOpenMode,
    pendingHomeNoticeTarget, pendingKomaCreationRef, pendingMiniSlug, pendingProfileFieldLockRef,
    pendingRemotePrefsRef, pendingTimetableCourseTarget, permCalendar, permCamera, permClipboard, permLocation,
    permMicrophone, permPush, permStorage, plans, posts, provisionalReadOnly, provisionalStatus,
    purchasedLikes, pushToggleBusyRef, readNoteIds, releaseBoardDirectory, reloadLocalReadPreferences,
    remoteNotices, remotePlanIds, remotePlanIdsRef, remotePrefsSyncTimerRef, remoteSyncInFlight, remoteSynced,
    remoteUserRowExistsRef, requireAuthGate, saveByokApiKey, saveByokProvider, scheduleNoticeDraft,
    searchTriggeredImportOpen, selectedCampus, semesterArchives, sessionUserId, sessionUserIdRef,
    setAcJpUpgradeDeadline, setAcJpUpgradeModalOpen, setAcJpUpgradeReason, setAcademicNoticePush,
    setAccountRoleMode, setActiveChapter, setActiveDmId, setActivePlan, setAuthBootSettled, setAuthGate,
    setAuthPrefill, setBlockedAnonPostIds, setBlockedAuthors, setBoardDirectory, setCafeteriaPrefs,
    setCampusData, setCatalogAvailability, setConveniencePushPrefs, setCourseCatalog, setCourseSearchOpen,
    setCourseSearchQuery, setCourseSearchTargetCode, setCourseSearchTargetProfessor, setCustomPhotoUrl,
    setDailyLikesUsed, setDeviceLocationAllowed, setDismissedTips, setDmThreads, setDoodleIdx, setEmail,
    setExp, setExternalKomaTarget, setFaculty, setFirstPeriodReminder, setFocusMyPageSection,
    setForegroundPushBanner, setFriendNotes, setGraduationSettings, setGuestAdmissionYear, setGuestEntryPopup,
    setHiddenPostIds, setHomeRefreshSignal, setHomeSearchOpen, setIncomingIcebreakerRequests, setIsAdminUser,
    setIsGuest, setKomaGenderSelf, setKomaProfiles, setKomaPurposeBadge, setKomaResetSignal,
    setKomaShowFaculty, setKomaShowGender, setKomaShowGrade, setKomaThreads, setLastRankDelta,
    setLegalCenterState, setMapRadiusMeters, setMsgResetToAllSignal, setMsgToggleFilterSignal,
    setMyKonomiCards, setMyNote, setMyNoteExpiresAt, setMyNoteRemaining, setMyPhotos, setMyPrivateCustomCards,
    setMyQaAnswers, setMySpecs, setNickname, setNotifications, setOfficialAccountVerified, setOnboarded,
    setPeerDriftPts, setPendingBoardPostId, setPendingGroupInviteId, setPendingGroupOpenMode,
    setPendingHomeNoticeTarget, setPendingMiniSlug, setPendingTimetableCourseTarget, setPermCalendar,
    setPermCamera, setPermClipboard, setPermLocation, setPermMicrophone, setPermPush, setPermStorage, setPlans,
    setPosts, setProvisionalStatus, setPurchasedLikes, setReadNoteIds, setRemoteNotices, setRemotePlanIds,
    setRemoteSynced, setScheduleNoticeDraft, setSearchTriggeredImportOpen, setSelectedCampus,
    setSemesterArchives, setSessionUserId, setSharingAccount, setShowAttModal, setShowInitialSetup,
    setShowMyPage, setShowNotificationInbox, setShowRankSheet, setShowTutorial, setSyllabusCourses,
    setTutorialCompleteBanner, setTutorialCompletedSteps, setTutorialIntroPending, setTutorialLiveActive,
    setTutorialLiveStepIdx, setTutorialSeen, setUni, setVerificationTier, setWelcomePackPurchased, setYear,
    sharingAccount, showAttModal, showInitialSetup, showMyPage, showNotificationInbox, showRankSheet,
    showToast, showTutorial, splashPhase, syllabusCourses, syncFromSupabase, syncPlanCoursesToRemote,
    themeMode, tourSnapshot, tutorialCompleteBanner, tutorialCompletedSteps, tutorialDeferredSyncRef,
    tutorialIntroPending, tutorialLiveActive, tutorialLiveRef, tutorialLiveStepIdx, tutorialSeen,
    tutorialStepRef, uni, uniRef, unreadSummary, userStrikes, verificationTier, visibleNotifications,
    welcomePackPurchased, year,
  };
}
