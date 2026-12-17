'use client';

import { CampusIcon } from '@/components/ui/CampusIcon';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import dynamic from 'next/dynamic';
import {
  formatCommunityRankLabel,
  getRankForExp,
  normalizeGradeForUni,
} from '@/data/constants';
import { type CourseCatalogItem } from '@/data/courseCatalog';
import {
  closeAllOverlays,
  isOverlaySwipeBlocked,
  setRootBackFallback,
  subscribeOverlayChange,
  useOverlayLock,
} from '@/lib/overlayNavigation';
import { useAccountCleanup } from '@/hooks/useAccountCleanup';
import { useAppShellPreferences } from '@/hooks/useAppShellPreferences';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useBoardAndSafetyActions } from '@/hooks/useBoardAndSafetyActions';
import { useChatAndKomaActions } from '@/hooks/useChatAndKomaActions';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useChapterSwipe } from '@/hooks/useChapterSwipe';
import { subscribeVisualViewportHeight } from '@/lib/visualViewport';
import { useKomaProfileState } from '@/hooks/useKomaProfileState';
import { useLiveNoticeAlerts } from '@/hooks/useLiveNoticeAlerts';
import { useQaAmbientSimulation } from '@/hooks/useQaAmbientSimulation';
import { useSupabaseSessionSync } from '@/hooks/useSupabaseSessionSync';
import { useTimetableActions } from '@/hooks/useTimetableActions';
import { useUniversityCatalogLoader } from '@/hooks/useUniversityCatalogLoader';
import { useUniversityLiveSocial } from '@/hooks/useUniversityLiveSocial';
import { useUnreadPreferencesState } from '@/hooks/useUnreadPreferencesState';
import { useWorkspaceSync } from '@/hooks/useWorkspaceSync';
import { useUserAccountStore, userAccountStore } from '@/stores/userAccountStore';
import { buildCampusDataForUniversity, useTimetableCatalogStore } from '@/stores/timetableCatalogStore';
import { useCommunityFeedStore } from '@/stores/communityFeedStore';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { mergeThreadsWithOptimisticMessages } from '@/lib/chatEngine';
import { parseFriendInvitePayload } from '@/lib/appUrl';
import { syncAndroidDeviceSystemFont } from '@/lib/nativeDeviceFont';
import {
  applyHiddenPostIds,
  fetchLiveBoardPosts,
  fetchLiveKomaThreads,
  loadHiddenPostIds,
  uploadImageToBucket,
  syncUserRankExpRemote,
  upsertMyStatusNoteRemote,
} from '@/lib/liveSocialService';
import {
  createStatusNoteExpiresAt,
  ensureFriendNotesExpiresAt,
  getNextStatusNoteTickDelayMs,
  reconcileFriendNotesWithClock,
  resolveMyStatusNoteState,
} from '@/lib/statusNoteTimer';
import {
  fetchIncomingIcebreakerRequests,
  type IncomingIcebreakerRequest,
} from '@/lib/campusFeedService';
import { saveRemoteIdentityProfile } from '@/lib/komanaviService';
import { FIRST_RELEASE_FEATURE_FLAGS, isAdsEnabled, isIapEnabled } from '@/config/appMode';
import { getClassHours } from '@/data/classHours';
import { requestRealOsPermission, scheduleFirstPeriodReminder } from '@/lib/native';
import { checkRealOsPermissions, openNativeAppSettings } from '@/lib/nativePermissions';
import {
  fetchReviewRewardStatus,
  getActiveDailyFreeRequestLimit,
  saveLocalTalkRequestBalance,
} from '@/lib/iapService';
import { deriveGradeFromAdmissionYear, getSupportedUniversity, getUniversityMeta } from '@/data/universities';
import { normalizeFacultyForUniversity, resolveCampusForFaculty } from '@/data/universityFaculties';
import {
  ScheduleNoticeApplyModal,
  type ScheduleNoticeDraft,
} from '@/components/ScheduleNoticeApplyModal';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  consumeLastMediaBlockMessage,
  markUploadedMediaAssetDeleted,
  prewarmRecentPrivateChatThumbsFromDisk,
} from '@/lib/media/mediaUploadClient';
import { prewarmPublicImagesFromDisk } from '@/lib/media/publicImageCache';
import {
  clearDeviceIndexedDbCaches,
  clearPersistedState,
  deleteAllInAppNotificationsRemote,
  deleteInAppNotificationRemote,
  deleteRemoteCourseReview,
  deleteRemotePost,
  deleteRemotePostComment,
  getUniversityId,
  loadPersistedState,
  mapLiveCoursesToCatalogItems,
  markAllInAppNotificationsReadRemote,
  markInAppNotificationReadRemote,
  saveMemberUserPrefs,
  submitRemotePostReport,
  updateRemoteUserSettings,
  upsertRemoteProfile,
  type RemoteUserAppPrefs,
} from '@/lib/komanaviService';
import {
  loadCachedDmThreads,
  loadCachedKomaThreads,
  mergeCachedThreadCollections,
  saveCachedDmThreads,
  saveCachedKomaThreads,
} from '@/lib/localChatStore';
import {
  getOrCreateGuestDeviceId,
  loadGuestSessionState,
  saveGuestSessionState,
} from '@/lib/guestSession';
import {
  fetchGuestBoardList,
} from '@/lib/guestBoardService';
import { GuestEntryPopup, type GuestEntryPopupVariant } from '@/components/GuestEntryPopup';
import { AuthGateSheet, GuestMigrationConflictModal, GuestTurnstileHost } from '@/components/AuthGateSheet';
import {
  InitialSetupModal,
  isInitialSetupDone,
} from '@/components/InitialSetupModal';
import { useGuestMigration } from '@/hooks/useGuestMigration';
import {
  MINI_BOARD_SYNC_EVENT,
  loadMiniBoardApplications,
} from '@/lib/miniBoardSystem';
import {
  IS_DEMO_SEED_ENABLED,
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  getInitialReleaseNotifications,
  mergeQaDemoById,
  shouldPreserveQaDemoData,
  stripDemoPinsFromCampusData,
} from '@/data/seedCore';
import { HomeBoardChapter } from '@/components/HomeBoardChapter';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { OfflineStatusBanner } from '@/components/OfflineStatusBanner';
import { registerKomaNaviServiceWorker } from '@/lib/pwaRegister';
import { subscribeForegroundResume } from '@/lib/native';
import { resolveChapterSystemBarTheme, setBaseSystemBarTheme } from '@/lib/systemBarTheme';
import { saveTextOrBlobFile } from '@/lib/nativeFileSaver';
import { reconcileThreadReadState } from '@/lib/unreadState';
import { getSemesterCapForStudent } from '@/data/universities';
import {
  enqueueOfflineMutation,
  flushOfflineMutations,
  usePendingOfflineSyncCount,
} from '@/lib/offlineSyncQueue';
import {
  initializeNativeAdMob,
  markIosAttPrompted,
  requestIosAttAndInitAdMob,
  shouldShowIosAttPrePrompt,
} from '@/lib/admobService';
import {
  clearCampusLocationPing,
  ensureNativePushChannel,
  registerNativePushToken,
  resolveNativePushPermissionGranted,
  setAcademicNoticePushPreference,
  setConveniencePushPreferences,
  syncCafeteriaPrefsToPushTokens,
  syncNativeAppBadge,
  syncPushPreferences,
} from '@/lib/liveLocationAndPush';
import {
  normalizeCafeteriaUserPrefs,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';
import { saveLocalCafeteriaUserPrefs } from '@/lib/cafeteriaCrowdService';
import {
  isNativeTimedLocationSupported,
  stopTimedLocationShare,
} from '@/lib/timedLocationShare';
import {
  resolveHomeNoticeDeepLinkForPush,
  type HomeNoticeDeepLinkTarget,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';
import { isProvisionalReadOnly } from '@/lib/freshmanAdmission';
import { AcJpUpgradeModal } from '@/components/AcJpUpgradeModal';
import type { ProvisionalStatus, VerificationTier } from '@/types/komanavi';
import { ForegroundPushBanner } from '@/components/ForegroundPushBanner';
import { initRevenueCat } from '@/lib/iapService';
import { GUEST_TUTORIAL_STEP_META, INTERACTIVE_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';

const TutorialOverlay = dynamic(
  () => import('@/components/TutorialOverlay').then((m) => m.TutorialOverlay),
  { ssr: false }
);
const TutorialCompleteBanner = dynamic(
  () => import('@/components/TutorialOverlay').then((m) => m.TutorialCompleteBanner),
  { ssr: false }
);
const TutorialLiveCoachHud = dynamic(
  () => import('@/components/TutorialOverlay').then((m) => m.TutorialLiveCoachHud),
  { ssr: false }
);

// Lazy-loaded chapters & heavy modals to keep First Load JS lean on mobile WebViews
function DelayedChapterFallback({ variant }: { variant: 'messages' | 'komatomo' }) {
  const showSkeleton = useDelayedLoading(true);
  return showSkeleton ? <SkeletonLoader variant={variant} /> : null;
}

const CourseSearchSheet = dynamic(
  () => import('@/components/CourseSearchSheet').then((m) => m.CourseSearchSheet),
  { ssr: false }
);
const TimetableImportModal = dynamic(
  () => import('@/components/TimetableImportModal').then((m) => m.TimetableImportModal),
  { ssr: false }
);
const TimetableChapter = dynamic(
  () => import('@/components/TimetableChapter').then((m) => m.TimetableChapter),
  { ssr: false, loading: () => null }
);
const MessagesChapter = dynamic(
  () => import('@/components/MessagesChapter').then((m) => m.MessagesChapter),
  { ssr: false, loading: () => <DelayedChapterFallback variant="messages" /> }
);
const MapChapter = dynamic(
  () => import('@/components/MapChapter').then((m) => m.MapChapter),
  { ssr: false, loading: () => null }
);
const KomaTomoChapter = dynamic(
  () => import('@/components/KomaTomoChapter').then((m) => m.KomaTomoChapter),
  { ssr: false, loading: () => <DelayedChapterFallback variant="komatomo" /> }
);
const MyPageOverlay = dynamic(
  () => import('@/components/MyPageOverlay').then((m) => m.MyPageOverlay),
  { ssr: false }
);
const RankSheet = dynamic(
  () => import('@/components/MyPageOverlay').then((m) => m.RankSheet),
  { ssr: false }
);
const OnboardingView = dynamic(
  () => import('@/components/OnboardingView').then((m) => m.OnboardingView),
  { ssr: false }
);
const AttConsentModal = dynamic(
  () => import('@/components/AttConsentModal').then((m) => m.AttConsentModal),
  { ssr: false }
);
const LegalCenterModal = dynamic(
  () => import('@/components/LegalCenterModal').then((m) => m.LegalCenterModal),
  { ssr: false }
);
const NotificationInboxModal = dynamic(
  () => import('@/components/NotificationInboxModal').then((m) => m.NotificationInboxModal),
  { ssr: false }
);
import {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  type AccountRoleMode,
  type CampusConveniencePushKind,
  type CampusName,
  type ChatMessage,
  type CircleBadgeConfig,
  type DmThreadMember,
  type FontPresetId,
  type GraduationSettings,
  type PlanCode,
  type SemesterArchiveRecord,
  type TimetableCourse,
  type UniversityName,
} from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function KomaNaviAppPageInner() {
  useEffect(subscribeVisualViewportHeight, []);

  const router = useRouter();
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
    userStrikes, setUserStrikes,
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
  const prevRankLvRef = useRef<number | null>(null);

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
  const [sharingIntent, setSharingIntent] = useState<{ uid: string; enabled: boolean } | null>(null);
  const sharingPending = !!sharingIntent && sharingIntent.uid === sessionUserId;
  const sharingDisplay = sharingPending ? sharingIntent.enabled : permLocation;
  const changeSharing = async (next: boolean): Promise<boolean> => {
    const uid = sessionUserId;
    if (!uid || isGuest) { showToast('位置共有の利用にはログインが必要です'); return false; }
    if (locationBusy.current || tutorialLiveRef.current || !FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation) return false;
    const prevLocation = permLocation;
    if (!next) {
      setPermLocation(false);
      setSharingAccount(null);
      setSharingIntent(null);
      void stopTimedLocationShare('user_stopped');
      void clearCampusLocationPing(uid);
      localStorage.removeItem('kn.location.optIn.' + uid);
      void updateRemoteUserSettings(uid, { location_sharing_enabled: false }).then((result) => {
        if (sessionUserIdRef.current !== uid || result.ok) return;
        setPermLocation(prevLocation);
        if (prevLocation) setSharingAccount(uid);
        showToast(result.error || '共有設定を保存できませんでした');
      }).catch(() => {
        if (sessionUserIdRef.current !== uid) return;
        setPermLocation(prevLocation);
        if (prevLocation) setSharingAccount(uid);
        showToast('共有設定を保存できませんでした');
      });
      return true;
    }

    locationBusy.current = true;
    setSharingIntent({ uid, enabled: true });
    try {
      const permission = await requestRealOsPermission('location');
      if (sessionUserIdRef.current !== uid) return false;
      if (!permission.granted) {
        showToast(permission.message || '設定から位置情報を許可してください');
        return false;
      }
      if (isNativeTimedLocationSupported()) {
        // Best-effort notification permission so Android 13+ displays the ongoing FGS stop control
        await requestRealOsPermission('push').catch(() => undefined);
      }
      localStorage.setItem('kn.location.optIn.' + uid, '1');
      setSharingAccount(uid);
      setPermLocation(true);
      setSharingIntent(null);
      locationBusy.current = false;
      void updateRemoteUserSettings(uid, { location_sharing_enabled: true }).then((result) => {
        if (sessionUserIdRef.current !== uid || result.ok) return;
        localStorage.removeItem('kn.location.optIn.' + uid);
        setSharingAccount(null);
        setPermLocation(false);
        void stopTimedLocationShare('settings_save_failed');
        showToast(result.error || '共有設定を保存できませんでした');
      }).catch(() => {
        if (sessionUserIdRef.current !== uid) return;
        localStorage.removeItem('kn.location.optIn.' + uid);
        setSharingAccount(null);
        setPermLocation(false);
        void stopTimedLocationShare('settings_save_failed');
        showToast('共有設定を保存できませんでした');
      });
      return true;
    } finally {
      locationBusy.current = false;
      setSharingIntent(null);
    }
  };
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
    komaPrefs,
    dmReadGuardRef,
    komaReadGuardRef,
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
  }, []);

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

  // Phase 3: Native iOS ATT Pre-Prompt, Google AdMob Banner, & Native Push Token Registration
  useEffect(() => {
    if (!onboarded || tutorialIntroPending || showTutorial || tutorialLiveActive || !isAdsEnabled()) return;
    if (shouldShowIosAttPrePrompt()) {
      const t = setTimeout(() => setShowAttModal(true), 700);
      return () => clearTimeout(t);
    }
    void initializeNativeAdMob();
  }, [onboarded, tutorialIntroPending, showTutorial, tutorialLiveActive, setShowAttModal]);

  useEffect(() => {
    if (!onboarded || isGuest || tutorialIntroPending || showTutorial || tutorialLiveActive) return;
    const activeUid = sessionUserId || email || '';
    if (!activeUid) return;
    ensureNativePushChannel();
    if (isIapEnabled()) {
      void initRevenueCat(activeUid);
      void fetchReviewRewardStatus(sessionUserId).then((st) => {
        if (st.bonusRequestStock > 0) setPurchasedLikes((prev) => Math.max(prev, st.bonusRequestStock));
      });
    }
    const onBalChange = (ev: Event) => {
      const nextStock = Number((ev as CustomEvent<{ bonusRequestStock?: number }>).detail?.bonusRequestStock ?? 0);
      if (nextStock > 0) {
        setPurchasedLikes((prev) => Math.max(prev, nextStock));
      }
    };
    window.addEventListener('komanavi-request-balance-changed', onBalChange);
    if (permPush) {
      void resolveNativePushPermissionGranted().then((osGranted) => {
        if (!osGranted) {
          if (!pushToggleBusyRef.current) setPermPush(false);
          void syncPushPreferences({
            userId: activeUid,
            firstPeriodEnabled: firstPeriodReminder,
            academicNoticeEnabled: academicNoticePush,
            conveniencePushPrefs,
            pushEnabled: false,
          });
          return;
        }
        void registerNativePushToken({
          userId: activeUid,
          universityId: getUniversityId(uni),
          firstPeriodEnabled: firstPeriodReminder,
          academicNoticeEnabled: academicNoticePush,
          conveniencePushPrefs,
          pushEnabled: true,
        });
      });
    } else {
      void syncPushPreferences({
        userId: activeUid,
        firstPeriodEnabled: firstPeriodReminder,
        academicNoticeEnabled: academicNoticePush,
        conveniencePushPrefs,
        pushEnabled: false,
      });
    }
    return () => {
      window.removeEventListener('komanavi-request-balance-changed', onBalChange);
    };
  }, [onboarded, isGuest, sessionUserId, email, uni, permPush, setPermPush, setPurchasedLikes, tutorialIntroPending, showTutorial, tutorialLiveActive, firstPeriodReminder, academicNoticePush, conveniencePushPrefs]);

  useEffect(() => {
    if (isGuest) return;
    const activeUid = sessionUserId || email || '';
    if (!activeUid) return;
    setAcademicNoticePushPreference(academicNoticePush);
    setConveniencePushPreferences(conveniencePushPrefs);
    void syncPushPreferences({
      userId: activeUid,
      firstPeriodEnabled: firstPeriodReminder,
      academicNoticeEnabled: academicNoticePush,
      conveniencePushPrefs,
      pushEnabled: permPush,
    });
  }, [isGuest, permPush, firstPeriodReminder, academicNoticePush, conveniencePushPrefs, sessionUserId, email]);

  const isMasterEmail = isAdminUser;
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
  }, [hiddenPostsScope, setPosts]);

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

  const { resetAllUserState, handleLogout, handleDeleteAccount } = useAccountCleanup({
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
  });

  useSupabaseSessionSync({
    uni,
    isGuest,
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
    onSessionExpiredReset: () => resetAllUserState('session_expired'),
  });

  useEffect(() => {
    if (!hydrated || !authBootSettled) return;
    if (sessionUserId) {
      setIsGuest(false);
      return;
    }
    if (entryBootEvaluatedRef.current) return;
    entryBootEvaluatedRef.current = true;
    const guestState = loadGuestSessionState();
    if (guestState.isGuest) {
      const targetUni = getSupportedUniversity(guestState.universityId)?.name ?? uni;
      const savedGuest = loadPersistedState('guest');
      isGuestRef.current = true;
      setIsGuest(true);
      setGuestAdmissionYear(guestState.admissionYear);
      if (savedGuest?.plans) setPlans(savedGuest.plans);
      if (savedGuest?.activePlan) setActivePlan(savedGuest.activePlan);
      if (savedGuest?.graduationSettings) setGraduationSettings(savedGuest.graduationSettings);
      if (Array.isArray(savedGuest?.semesterArchives)) setSemesterArchives(savedGuest.semesterArchives);
      setNickname(typeof savedGuest?.nickname === 'string' && savedGuest.nickname.trim() ? savedGuest.nickname : 'ゲストユーザー');
      if (typeof savedGuest?.doodleIdx === 'number') setDoodleIdx(savedGuest.doodleIdx);
      if (savedGuest?.customPhotoUrl !== undefined) setCustomPhotoUrl(savedGuest.customPhotoUrl);
      const restoredGuestFaculty =
        typeof savedGuest?.faculty === 'string' && savedGuest.faculty.trim() !== '未設定'
          ? savedGuest.faculty.trim()
          : '';
      const restoredGuestYear =
        typeof savedGuest?.year === 'string' && savedGuest.year.trim()
          ? savedGuest.year.trim()
          : guestState.grade;
      applyUniversityContext(targetUni, restoredGuestFaculty, restoredGuestYear);
      setOnboarded(true);
      setPosts(filterOutDemoPosts);
      setFriendNotes(filterOutDemoFriendNotes);
      setDmThreads((prev) => filterOutDemoDmThreads(prev));
      setKomaProfiles(filterOutDemoKomaProfiles);
      setKomaThreads(filterOutDemoKomaThreads);
      setCampusData(stripDemoPinsFromCampusData);
      void fetchGuestBoardList(getUniversityId(targetUni)).then((guestPosts) => {
        if (guestPosts.length > 0) setPosts(guestPosts);
      });
      return;
    }
    const isNativeApp = Capacitor.isNativePlatform();
    if (
      !onboarded &&
      !suppressEntryPopupOnLogoutRef.current &&
      (!isNativeApp || !guestState.entryPopupSeen)
    ) {
      setGuestEntryPopup({
        open: true,
        variant: 'entry',
        initialSubStep: 'prompt',
      });
    }
  }, [
    hydrated,
    authBootSettled,
    sessionUserId,
    onboarded,
    uni,
    applyUniversityContext,
    setPosts,
    setFriendNotes,
    setDmThreads,
    setKomaProfiles,
    setKomaThreads,
    setCampusData,
    setActivePlan,
    setCustomPhotoUrl,
    setDoodleIdx,
    setGraduationSettings,
    setSemesterArchives,
    setNickname,
    setPlans,
  ]);

  // Commercial-app local-first chat persistence: hydrate deep IndexedDB chat history
  // per account scope and write-through immediately on DM / KomaTomo thread updates.
  const chatStoreScope = sessionUserId || (isGuest ? 'guest' : email || null);
  useEffect(() => {
    if (!hydrated || !chatStoreScope) return;
    let cancelled = false;
    const allowLocalDemo = IS_DEMO_SEED_ENABLED && !isGuest;
    void Promise.all([
      loadCachedDmThreads(chatStoreScope),
      loadCachedKomaThreads(chatStoreScope),
    ]).then(([cachedDms, cachedKoma]) => {
      if (cancelled) return;
      if (cachedDms.length > 0) {
        const sanitizedDms = filterOutDemoDmThreads(cachedDms);
        if (sanitizedDms.length > 0) {
          setDmThreads((prev) => mergeCachedThreadCollections(sanitizedDms, prev));
        }
      }
      if (cachedKoma.length > 0) {
        const sanitizedKoma = allowLocalDemo ? cachedKoma : filterOutDemoKomaThreads(cachedKoma);
        if (sanitizedKoma.length > 0) {
          setKomaThreads((prev) => mergeCachedThreadCollections(sanitizedKoma, prev));
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chatStoreScope, hydrated, isGuest, setDmThreads, setKomaThreads]);

  useEffect(() => {
    if (!hydrated || !chatStoreScope) return;
    if (!onboarded && !isGuest && !sessionUserId && !email) return;
    saveCachedDmThreads(chatStoreScope, dmThreads);
  }, [chatStoreScope, dmThreads, email, hydrated, isGuest, onboarded, sessionUserId]);

  useEffect(() => {
    if (!hydrated || !chatStoreScope) return;
    if (!onboarded && !isGuest && !sessionUserId && !email) return;
    saveCachedKomaThreads(chatStoreScope, komaThreads);
  }, [chatStoreScope, email, hydrated, isGuest, komaThreads, onboarded, sessionUserId]);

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
    overlayBlocked,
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

  useEffect(() => {
    if (!onboarded || isGuest) {
      void syncNativeAppBadge(0);
      return;
    }
    const totalBadge =
      unreadSummary.messageTabUnreadCount +
      unreadSummary.komaTabUnreadCount +
      unreadSummary.unreadAppNotificationCount;
    void syncNativeAppBadge(totalBadge);
  }, [
    onboarded,
    isGuest,
    unreadSummary.messageTabUnreadCount,
    unreadSummary.komaTabUnreadCount,
    unreadSummary.unreadAppNotificationCount,
  ]);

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
  }, [isGuest, refreshLiveTransit, sessionUserId, syncFromSupabase, uni, setPosts]);

  const guestTutorialChapterRef = useRef<number | null>(null);

  const requestTutorialIntro = useCallback((source: 'signup' | 'guest' | 'manual') => {
    closeAllOverlays();
    setShowMyPage(false);
    setTutorialCompleteBanner(false);
    if (source === 'signup' || source === 'guest') {
      guestTutorialChapterRef.current = 1;
      setActiveChapter(1);
      setTutorialSeen(false);
      setTutorialCompletedSteps([]);
    }
    setTutorialIntroPending(source === 'guest' ? 'signup' : source);
  }, [setShowMyPage]);

  useEffect(() => {
    if (!onboarded || !hydrated || !tutorialIntroPending) return;
    const frame = window.requestAnimationFrame(() => {
      if (tutorialIntroPending === 'signup') {
        const targetChap = guestTutorialChapterRef.current ?? 0;
        guestTutorialChapterRef.current = null;
        snapTrack(targetChap, false);
      }
      setTutorialIntroPending(null);
      setShowTutorial(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [onboarded, hydrated, tutorialIntroPending, snapTrack]);

  const recoveryFrameRef = useRef<number | null>(null);
  const recoveryDelayTimerRef = useRef<number | null>(null);
  const clearPendingRecovery = useCallback(() => {
    if (recoveryDelayTimerRef.current !== null) {
      window.clearTimeout(recoveryDelayTimerRef.current);
      recoveryDelayTimerRef.current = null;
    }
    if (recoveryFrameRef.current !== null) {
      window.cancelAnimationFrame(recoveryFrameRef.current);
      recoveryFrameRef.current = null;
    }
  }, []);

  const recoverStepContext = useCallback(
    (stepId: string, opts?: { delayMs?: number; targetId?: string }) => {
      clearPendingRecovery();
      const targetId = opts?.targetId;
      const keepOpenSheetForSubTarget =
        targetId === 'tutorial-prof-profile-btn' ||
        targetId === 'tutorial-prof-style-tag' ||
        targetId === 'tutorial-past-exam-more' ||
        targetId === 'tutorial-ai-tutor-sample' ||
        targetId === 'tutorial-ai-tutor-run' ||
        targetId === 'tutorial-detail-tab-ai' ||
        targetId === 'tutorial-detail-tab-reviews' ||
        targetId === 'tutorial-attendance-plus';
      const dispatchNow = () => {
        if (!keepOpenSheetForSubTarget) {
          closeAllOverlays();
        }
        recoveryFrameRef.current = window.requestAnimationFrame(() => {
          recoveryFrameRef.current = null;
          const metaList = isGuestRef.current ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
          if (!tutorialLiveRef.current || metaList[tutorialStepRef.current]?.id !== stepId) return;
          window.dispatchEvent(
            new CustomEvent('komanavi-tutorial-recover', { detail: { stepId, targetId } })
          );
        });
      };
      const delay = opts?.delayMs ?? 0;
      if (delay > 0) {
        recoveryDelayTimerRef.current = window.setTimeout(() => {
          recoveryDelayTimerRef.current = null;
          const metaList = isGuestRef.current ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
          if (!tutorialLiveRef.current || metaList[tutorialStepRef.current]?.id !== stepId) return;
          dispatchNow();
        }, delay);
      } else {
        dispatchNow();
      }
    },
    [clearPendingRecovery]
  );

  useEffect(() => {
    if (!tutorialLiveActive) return;
    const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
    const step = metaList[tutorialLiveStepIdx];
    if (!step?.needsRecovery) return;
    const timer = window.setTimeout(() => {
      if (recoveryDelayTimerRef.current !== null || recoveryFrameRef.current !== null) return;
      const shell = document.getElementById('komanavi-modal-root')?.parentElement;
      if (!shell) return;
      const bounds = shell.getBoundingClientRect();
      const found = Array.from(shell.querySelectorAll<HTMLElement>(`[data-tutorial-target="${step.targetId}"]`)).some((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.right > bounds.left && rect.left < bounds.right;
      });
      // Do not clobber a user who already progressed to an open sub-action sheet/modal within this step
      const activeModalTargets = shell.querySelectorAll<HTMLElement>(
        '[data-tutorial-target="tutorial-prof-profile-btn"], [data-tutorial-target="tutorial-prof-style-tag"], [data-tutorial-target="tutorial-past-exam-more"], [data-tutorial-target="tutorial-ai-tutor-run"], [data-tutorial-target="tutorial-meetup-send-btn"]'
      ).length > 0;
      if (!found && !activeModalTargets) recoverStepContext(step.id);
    }, 1050);
    return () => {
      window.clearTimeout(timer);
    };
  }, [tutorialLiveActive, tutorialLiveStepIdx, isGuest, recoverStepContext]);

  const maybeOpenPostTutorialGuestPopup = useCallback(() => {
    if (!isGuestRef.current) return false;
    saveGuestSessionState({ hasCompletedGuestTutorial: true });
    if (loadGuestSessionState().hasDismissedPostTutorialPopup) return false;
    setGuestEntryPopup({
      open: true,
      variant: 'post_tutorial',
      initialSubStep: 'prompt',
    });
    return true;
  }, []);

  const maybeOpenInitialSetup = useCallback(() => {
    // Never inspect a temporary email/member scope while auth is restoring or remote profile has not synced yet.
    if (!hydrated || !authBootSettled) return false;
    if (!isGuestRef.current && sessionUserId && !remoteSynced) return false;
    const scope = isGuestRef.current
      ? `guest_${getOrCreateGuestDeviceId()}`
      : sessionUserId || email || 'member_local';
    const aliases = isGuestRef.current ? [] : [email, email.trim().toLowerCase()].filter(Boolean);
    if (isInitialSetupDone(scope, aliases)) {
      setShowInitialSetup(false);
      return false;
    }
    setShowInitialSetup(true);
    return true;
  }, [hydrated, authBootSettled, sessionUserId, email, remoteSynced]);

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

  const suppressTutorialLockPopupRef = useRef(false);

  const endTutorialTour = (completed: boolean) => {
    clearPendingRecovery();
    const snapshot = tourSnapshot.current;
    tourSnapshot.current = null;
    if (snapshot) {
      setPlans(snapshot.plans);
      setActivePlan(snapshot.activePlan);
    }
    tutorialLiveRef.current = false;
    suppressTutorialLockPopupRef.current = true;
    try {
      closeAllOverlays();
    } finally {
      suppressTutorialLockPopupRef.current = false;
    }
    setSearchTriggeredImportOpen(false);
    setCourseSearchOpen(false);
    setCourseSearchTargetCode(null);
    setActiveDmId(null);
    setShowMyPage(false);
    setShowRankSheet(false);
    setShowNotificationInbox(false);
    setLegalCenterState(null);
    setShowTutorial(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('komanavi-tutorial-recover', { detail: { stepId: '__tutorial_end__' } }));
    }
    setTutorialLiveActive(false);
    setTutorialSeen(true);
    switchChapter(0);
    if (isGuestRef.current) {
      const openedGuestPopup = maybeOpenPostTutorialGuestPopup();
      const openedInitialSetup = openedGuestPopup ? false : maybeOpenInitialSetup();
      if (completed && !openedGuestPopup && !openedInitialSetup) {
        setTutorialCompleteBanner(true);
      }
    } else {
      const openedInitialSetup = maybeOpenInitialSetup();
      if (completed && !openedInitialSetup) {
        setTutorialCompleteBanner(true);
      }
    }
    if (tutorialDeferredSyncRef.current && sessionUserId && !isGuestRef.current) {
      tutorialDeferredSyncRef.current = false;
      void syncFromSupabase(sessionUserId, uni);
    }
  };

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

  useEffect(() => {
    if (!showMyPage) return;
    let cancelled = false;
    const syncOsPermissions = () => {
      void checkRealOsPermissions().then((states) => {
        if (cancelled) return;
        if (states.storage !== 'prompt') setPermStorage(states.storage === 'granted');
        if (states.camera !== 'prompt') setPermCamera(states.camera === 'granted');
        if (states.microphone !== 'prompt') setPermMicrophone(states.microphone === 'granted');
        if (states.push === 'denied' && !pushToggleBusyRef.current) setPermPush(false);
        if (states.location !== 'prompt') setDeviceLocationAllowed(states.location === 'granted');
      }).catch(() => {});
    };
    syncOsPermissions();
    const onResume = () => {
      if (!document.hidden) syncOsPermissions();
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [showMyPage, setPermStorage, setPermCamera, setPermMicrophone, setPermPush, setDeviceLocationAllowed]);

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
  }, [activeChapter]);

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

  const rollRandomDoodle = () => {
    setDoodleIdx((prev) => {
      let next = Math.floor(Math.random() * 35);
      if (next === prev) next = (next + 1) % 35;
      if (sessionUserId) {
        void saveRemoteIdentityProfile({
          nickname,
          avatarType: 'doodle',
          customPhotoUrl: null,
          doodleIdx: next,
        })
          .then((result) => {
            if (!result.ok) showToast(result.error || 'プロフィールを同期できませんでした');
          })
          .catch(() => showToast('プロフィールを同期できませんでした'));
      }
      return next;
    });
    setCustomPhotoUrl(null);
  };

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

  const hasUnreadDm = unreadSummary.hasUnreadMessages;
  const hasUnreadKoma = unreadSummary.hasUnreadKoma;
  const syncStatusLabel = remoteSynced
    ? 'オンライン同期済'
    : isSupabaseConfigured
      ? 'オンライン待機'
      : '端末保存中';

  return (
    <div className="komanavi-app-frame relative flex flex-col overflow-hidden text-[var(--kn-text-primary)]">
      {!onboarded ? (
        <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]">
          <OnboardingView
            uni={uni}
            email={email}
            initialAuthMode={authPrefill.mode}
            initialSignupStep={authPrefill.signupStep}
            initialUniPreselected={Boolean(authPrefill.uniPreselected)}
            initialAdmissionYear={authPrefill.admissionYear}
            authPrefillSeq={authPrefill.seq}
            onRequestGuestMode={() => {
              setGuestEntryPopup({
                open: true,
                variant: 'entry',
                initialSubStep: 'uni_picker',
              });
            }}
            doodleIdx={doodleIdx}
            customPhotoUrl={customPhotoUrl}
            nickname={nickname}
            faculty={faculty}
            year={year}
            accountRoleMode={accountRoleMode}
            onChangeAccountRoleMode={setAccountRoleMode}
            permPush={permPush}
            permLocation={deviceLocationAllowed}
            permStorage={permStorage}
            permClipboard={permClipboard}
            permCamera={permCamera}
            permMicrophone={permMicrophone}
            permCalendar={permCalendar}
            onChangeUni={applyUniversityContext}
            onChangeEmail={setEmail}
            onSelectDoodle={(idx) => {
              setDoodleIdx(idx);
              setCustomPhotoUrl(null);
            }}
            onRollRandomDoodle={rollRandomDoodle}
            onUploadPhoto={handleOnboardingUploadPhoto}
            onChangeNickname={setNickname}
            onChangeFaculty={setFaculty}
            onChangeYear={setYear}
            onTogglePush={() => setPermPush((v) => !v)}
            onToggleLocation={() => setDeviceLocationAllowed(v => !v)}
            onToggleStorage={() => setPermStorage((v) => !v)}
            onToggleClipboard={() => setPermClipboard((v) => !v)}
            onToggleCamera={() => setPermCamera((v) => !v)}
            onToggleMicrophone={FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? () => setPermMicrophone((v) => !v) : undefined}
            onToggleCalendar={() => setPermCalendar((v) => !v)}
            onSetPermission={(key, allow) => {
              if (key === 'push') setPermPush(allow);
              else if (key === 'location') setDeviceLocationAllowed(allow);
              else if (key === 'storage') setPermStorage(allow);
              else if (key === 'camera') setPermCamera(allow);
              else if (key === 'microphone' && FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) setPermMicrophone(allow);
              else if (key === 'clipboard') setPermClipboard(allow);
              else if (key === 'calendar') setPermCalendar(allow);
            }}
            onComplete={handleOnboardingComplete}
            onLoginSuccess={() => setOnboarded(true)}
            onToast={showToast}
          />
        </div>
      ) : (
        <>
          {notice && <div className="kn-feedback" role="status">{notice}</div>}
          <OfflineStatusBanner pendingSyncCount={pendingSyncCount} />
          <main
            ref={viewportRef}
            data-kn-main-viewport="true"
            style={{ touchAction: 'manipulation' }}
            className="flex-1 min-h-0 min-w-0 overflow-hidden bg-[#FFFFFF] relative select-none sm:select-text"
            {...chapterViewportProps}
          >
            <div
              ref={trackRef}
              style={{
                display: 'flex',
                width: '500%',
                height: '100%',
                transition: 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)',
                transform: `translate3d(${-activeChapter * 20}%, 0, 0)`,
              }}
            >
              <section className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-bg)]">
                <HomeBoardChapter
                  uni={uni}
                  resetSignal={homeRefreshSignal}
                  userId={offlineQueueScope}
                  isGuest={isGuest}
                  verificationTier={verificationTier}
                  provisionalStatus={provisionalStatus}
                  provisionalReadOnly={provisionalReadOnly}
                  onOpenAcJpUpgrade={openAcJpUpgradeModal}
                  onRequireAuthGate={requireAuthGate}
                  onMergeGuestPostDetail={(detailPost) => {
                    setPosts((prev) => {
                      const exists = prev.some((p) => p.id === detailPost.id);
                      if (!exists) return [detailPost, ...prev];
                      return prev.map((p) => (p.id === detailPost.id ? { ...p, ...detailPost } : p));
                    });
                  }}
                  nickname={nickname}
                  faculty={faculty}
                  isMasterUser={isMasterEmail}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  exp={exp}
                  peerDriftPts={peerDriftPts}
                  accountRoleMode={accountRoleMode}
                  boardDirectory={releaseBoardDirectory}
                  myCourses={plans[activePlan] ?? []}
                  notices={notices}
                  posts={posts}
                  isLoadingFeed={remoteSyncInFlight && posts.length === 0}
                  blockedAuthors={blockedAuthors}
                  blockedPostIds={blockedAnonPostIds}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 0 && !dismissedTips.includes('board_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('board_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'board_modal_v1']);
                    }
                  }}
                  onOpenRank={() => setShowRankSheet(true)}
                  onOpenMyPage={() => setShowMyPage(true)}
                  onSearchOpenChange={setHomeSearchOpen}
                  isActive={activeChapter === 0}
                  unreadNotificationsCount={unreadSummary.unreadAppNotificationCount}
                  onOpenNotifications={() => setShowNotificationInbox(true)}
                  externalOpenPostId={pendingBoardPostId}
                  onClearExternalOpenPostId={() => setPendingBoardPostId(null)}
                  externalOpenNoticeTarget={pendingHomeNoticeTarget}
                  onClearExternalOpenNoticeTarget={() => setPendingHomeNoticeTarget(null)}
                  externalOpenMiniSlug={pendingMiniSlug}
                  onClearExternalOpenMiniSlug={() => setPendingMiniSlug(null)}
                  onApplyNoticeCourseStatus={(notice) => {
                    const noticeText = [notice.title, notice.detail, notice.sourceUrl]
                      .filter(Boolean)
                      .join('\n');
                    setScheduleNoticeDraft({
                      noticeText,
                      matchedCourseId: notice.matchedCourseId ?? undefined,
                      initialAction: notice.noticeAction ?? undefined,
                      closeDmOnApply: false,
                    });
                  }}
                  onRefresh={handleRefreshHomeBoards}
                  assignedCampus={
                    selectedCampus && campusData[selectedCampus]
                      ? selectedCampus
                      : assignedCampus
                  }
                  mapCenter={campusData[selectedCampus]?.center}
                  favoriteStations={favoriteStations}
                  favoriteLines={favoriteLines}
                  onToggleFavoriteStation={handleToggleFavoriteStation}
                  onToggleFavoriteLine={handleToggleFavoriteLine}
                  onAddCustomTransitFavorite={handleAddCustomTransitFavorite}
                  onRefreshTransit={refreshLiveTransit}
                  cafeteriaPrefs={cafeteriaPrefs}
                  onChangeCafeteriaPrefs={(nextPrefs: CafeteriaUserPrefs) => {
                    const normalized = normalizeCafeteriaUserPrefs(nextPrefs);
                    setCafeteriaPrefs(normalized);
                    saveLocalCafeteriaUserPrefs(offlineQueueScope, normalized);
                    if (sessionUserId && !isGuest) {
                      const nextAppPrefs: RemoteUserAppPrefs = {
                        ...currentUserPrefsSnapshot,
                        cafeteriaPrefs: normalized,
                      };
                      saveMemberUserPrefs(sessionUserId, nextAppPrefs);
                      void updateRemoteUserSettings(sessionUserId, { app_prefs: nextAppPrefs });
                      void syncCafeteriaPrefsToPushTokens({
                        userId: sessionUserId,
                        cafeteriaPrefs: normalized,
                      });
                    }
                  }}
                  onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
                  onMessageFleaSeller={handleMessageFleaSeller}
                  onBlockAuthor={handleBlockAuthor}
                  onUnblockAuthor={handleUnblockAuthor}
                  onOpenCourseSearch={(q) => {
                    setCourseSearchQuery(q ?? '');
                    setCourseSearchTargetCode(null);
                    setCourseSearchTargetProfessor(null);
                    setCourseSearchOpen(true);
                  }}
                  courseCatalog={courseCatalog}
                  onOpenCourseDetailFromSearch={(course) => {
                    setCourseSearchQuery(course.title);
                    setCourseSearchTargetCode(course.courseCode);
                    setCourseSearchTargetProfessor(null);
                    setCourseSearchOpen(true);
                  }}
                  onOpenProfessorFromSearch={(profName) => {
                    setCourseSearchQuery(profName);
                    setCourseSearchTargetCode(null);
                    setCourseSearchTargetProfessor(profName);
                    setCourseSearchOpen(true);
                  }}
                  onSelectBoardFromDrawer={handleSelectBoardFromDrawer}
                  onToggleBoardFav={handleToggleBoardFav}
                  onCreateMiniBoard={handleCreateMiniBoard}
                  onSubmitMiniBoardRequest={handleSubmitMiniBoardRequest}
                  onRenameMiniBoard={handleRenameMiniBoard}
                  onTogglePostLike={handleTogglePostLike}
                  onCycleFleaStatus={handleCycleFleaStatus}
                  onReportPost={handleReportPost}
                  onOpenPostView={handleOpenPostView}
                  onVoteComment={handleVoteComment}
                  onAddComment={handleAddComment}
                  onCreatePost={handleCreatePost}
                  onHidePost={handleHidePost}
                  onDeletePost={handleDeletePost}
                  onDeleteComment={handleDeleteComment}
                  onRestoreHiddenPosts={handleRestoreHiddenPosts}
                  onToast={showToast}
                />
              </section>

              <section className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar bg-[var(--kn-bg)]">
                <TimetableChapter
                  uni={uni}
                  faculty={faculty}
                  year={year}
                  isGuest={isGuest}
                  verificationTier={verificationTier}
                  onOpenAcJpUpgrade={openAcJpUpgradeModal}
                  onRequireAuthGate={requireAuthGate}
                  activePlan={activePlan}
                  plans={plans}
                  syllabusCourses={syllabusCourses}
                  courseCatalog={courseCatalog}
                  graduationSettings={graduationSettings}
                  accountRoleMode={accountRoleMode}
                  tutorialActive={tutorialLiveActive}
                  semesterArchives={semesterArchives}
                  onSaveSemesterArchive={handleSaveSemesterArchive}
                  onDeleteSemesterArchive={handleDeleteSemesterArchive}
                  permCalendar={permCalendar}
                  onOpenCalendarSettings={() => setShowMyPage(true)}
                  byokAiProvider={byokAiProvider}
                  byokGeminiKey={byokGeminiKey}
                  userId={sessionUserId}
                  userEmail={email}
                  isAdminUser={isAdminUser}
                  authorLabel={`匿名 · ${formatCommunityRankLabel(exp, uni, peerDriftPts)}`}
                  onAddCourseReview={handleAddCourseReview}
                  onDeleteCourseReview={handleDeleteCourseReview}
                  onToast={showToast}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 1 && !dismissedTips.includes('timetable_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('timetable_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'timetable_modal_v1']);
                    }
                  }}
                  externalOpenCourseTarget={pendingTimetableCourseTarget}
                  onClearExternalOpenCourseTarget={() => setPendingTimetableCourseTarget(null)}
                  onUpdateCourseTips={handleUpdateCourseTips}
                  onNavigateToAiSettings={() => {
                    setFocusMyPageSection('byok');
                    setShowMyPage(true);
                  }}
                  onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
                  onSelectPlan={handleSelectPlan}
                  remoteSynced={remoteSynced}
                  onImportCourses={handleReplaceActivePlanCourses}
                  onSwapCourses={handleSwapCourses}
                  onUpdateCourse={handleUpdateCourse}
                  onAddReview={handleAddTimetableReview}
                  onDeleteCourse={handleDeleteCourse}
                  onAddCourse={handleAddSingleCourse}
                  onUpdateGraduationSettings={handleUpdateGraduationSettings}
                  onOpenCourseSearch={(q, code) => {
                    setCourseSearchQuery(q ?? '');
                    setCourseSearchTargetCode(code ?? null);
                    setCourseSearchOpen(true);
                  }}
                />
              </section>

              <section className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-surface)]">
                <MessagesChapter
                      swipeEdges={{ right: () => switchChapter(1), left: () => switchChapter(3) }}
                  toggleFilterSignal={msgToggleFilterSignal}
                  resetToAllSignal={msgResetToAllSignal}
                  uni={uni}
                  userId={sessionUserId}
                  isGuest={isGuest}
                  tutorialActive={tutorialLiveActive}
                  tutorialStepId={
                    tutorialLiveActive
                      ? (isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META)[tutorialLiveStepIdx]?.id ?? null
                      : null
                  }
                  typingThreadIds={qaTypingThreadIds}
                  unreadPendingThreadIds={qaUnreadPendingThreadIds}
                  onRequireAuthGate={requireAuthGate}
                  myName={nickname}
                  myFaculty={faculty}
                  myYear={year}
                  mapCenter={campusData[selectedCampus]?.center}
                  myCourseNames={Array.from(
                    new Set((plans[activePlan] ?? []).map((c) => c.name).filter(Boolean))
                  )}
                  myDoodleIdx={doodleIdx}
                  myCustomPhotoUrl={customPhotoUrl}
                  friendNotes={friendNotes}
                  dmThreads={unreadSummary.reconciledDmThreads}
                  isLoadingThreads={remoteSyncInFlight && unreadSummary.reconciledDmThreads.length === 0}
                  komaProfiles={komaProfiles}
                  komaThreads={komaThreads}
                  activeThreadId={activeDmId}
                  blockedAuthors={blockedAuthors}
                  universityId={getUniversityId(uni)}
                  onBlockUser={handleBlockDmUser}
                  onCreateThread={handleCreateDmThread}
                  onDeleteThread={handleDeleteDmThread}
                  onLeaveThread={handleLeaveDmThread}
                  onRenameThread={handleRenameDmThread}
                  onUpdateThreadCircleBadge={handleUpdateDmThreadCircleBadge}
                  onInviteToThread={handleInviteToDmThread}
                  onKickThreadMember={handleKickDmThreadMember}
                  officialAccountVerified={officialAccountVerified}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 2 && !dismissedTips.includes('messages_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('messages_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'messages_modal_v1']);
                    }
                  }}
                  onApplyOfficialAccount={handleApplyOfficialAccount}
                  onOpenThread={handleOpenDmThread}
                  onMarkThreadRead={handleMarkDmThreadRead}
                  readWatermarks={dmWatermarks}
                  onEnsureDmRoomId={handleEnsureDmRoomId}
                  onRetryDmMessage={handleRetryDmMessage}
                  onSendDm={handleSendDm}
                  onApplyCancelNoticeToTimetable={handleApplyCancelNoticeToTimetable}
                  onJumpToMap={() => switchChapter(3)}
                  onRefresh={handleRefreshHomeBoards}
                  onToast={showToast}
                />
              </section>

              <section className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col">
                <MapChapter
                  uni={uni}
                  isActive={activeChapter === 3}
                  userId={sessionUserId || email || 'local-student'}
                  isGuest={isGuest}
                  onRequireAuthGate={requireAuthGate}
                  isAuthenticatedUser={Boolean(sessionUserId)}
                  isMasterUser={isMasterEmail}
                  nickname={nickname}
                  sharingDisplay={sharingDisplay}
                      sharingPending={sharingPending}
                      locationSharing={FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation && permLocation}
                  faculty={faculty}
                  assignedCampus={assignedCampus}
                  selectedCampus={selectedCampus}
                  campusData={campusData}
                  friendNotes={friendNotes}
                  radiusMeters={mapRadiusMeters}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  favoriteStations={favoriteStations}
                  favoriteLines={favoriteLines}
                  onToggleFavoriteStation={handleToggleFavoriteStation}
                  onToggleFavoriteLine={handleToggleFavoriteLine}
                  onAddCustomTransitFavorite={handleAddCustomTransitFavorite}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 3 && !dismissedTips.includes('map_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('map_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'map_modal_v1']);
                    }
                  }}
                  onChangeRadius={(r) => {
                    setMapRadiusMeters(r);
                  }}
                  onToggleLocation={() => void changeSharing(!permLocation)}
                  onSetLocationSharing={(next) => changeSharing(next)}
                  onSelectCampus={setSelectedCampus}
                  onOpenCourseSearchForUni={(uniName, liveCourses) => {
                    if (!getSupportedUniversity(uniName)) return;
                    const mapped = mapLiveCoursesToCatalogItems(liveCourses, uniName);
                    if (mapped.length > 0) {
                      setCourseCatalog((prev) => {
                        const byCode = new Map<string, CourseCatalogItem>();
                        for (const item of prev) byCode.set(item.courseCode, item);
                        for (const item of mapped) byCode.set(item.courseCode, item);
                        return Array.from(byCode.values());
                      });
                    }
                    setCourseSearchQuery(uniName);
                    setCourseSearchTargetCode(null);
                    setCourseSearchOpen(true);
                  }}
                  onSendMessageFromMap={handleSendMessageFromMap}
                />
              </section>

              <section className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-surface)]">
                <KomaTomoChapter
                      onSwipeToMap={() => switchChapter(3)}
                  onExit={handleExitKomaChapter}
                  resetSignal={komaResetSignal}
                  uni={uni}
                  userId={sessionUserId}
                  isGuest={isGuest}
                  typingThreadIds={qaTypingThreadIds}
                  unreadPendingThreadIds={qaUnreadPendingThreadIds}
                  onRequireAuthGate={requireAuthGate}
                  userEmail={email}
                  isAdminUser={isAdminUser}
                  externalOpenGroupId={pendingGroupInviteId}
                  externalOpenGroupMode={pendingGroupOpenMode}
                  onClearExternalOpenGroupId={handleClearExternalOpenGroupId}
                  externalOpenKomaTarget={externalKomaTarget}
                  onClearExternalOpenKomaTarget={handleClearExternalOpenKomaTarget}
                  accountRoleMode={accountRoleMode}
                  myName={nickname}
                  mapCenter={campusData[selectedCampus]?.center}
                  myFaculty={faculty}
                  byokAiProvider={byokAiProvider}
                  byokApiKey={byokGeminiKey}
                  myYear={year}
                  myGender={komaGenderSelf}
                  myShowGender={komaShowGender}
                  myShowFaculty={komaShowFaculty}
                  myShowGrade={komaShowGrade}
                  myPurposeBadge={komaPurposeBadge}
                  myPrivateCustomCards={myPrivateCustomCards}
                  myCourseNames={Array.from(
                    new Set((plans[activePlan] ?? []).map((c) => c.name).filter(Boolean))
                  )}
                  myCourses={plans[activePlan] ?? []}
                  blockedUserIds={blockedAuthors}
                  onBlockProfile={handleBlockKomaProfile}
                  onUnblockProfile={handleUnblockKomaProfile}
                  onSafetyReport={handleKomaSafetyReport}
                  myFreeSlotLabels={(() => {
                    const busy = new Set((plans[activePlan] ?? []).map((c) => `${c.day}-${c.period}`));
                    const orderedDays = ['月曜', '火曜', '水曜', '木曜', '金曜'];
                    const free: string[] = [];
                    for (let d = 0; d < 5; d++) {
                      for (let p = 1; p <= 5; p++) {
                        if (!busy.has(`${d}-${p}`)) free.push(`${orderedDays[d]} ${p}限`);
                      }
                    }
                    return free;
                  })()}
                  dailyLikesUsed={dailyLikesUsed}
                  dailyLikeLimit={getActiveDailyFreeRequestLimit()}
                  purchasedLikes={purchasedLikes}
                  welcomePackPurchased={welcomePackPurchased}
                  onOpenLegalCenter={(tab) => setLegalCenterState({ tab: tab ?? 'terms' })}
                  profiles={komaProfiles}
                  threads={unreadSummary.reconciledKomaThreads}
                  incomingIcebreakerRequests={incomingIcebreakerRequests}
                  onRespondIcebreakerRequest={handleRespondIcebreakerRequest}
                  myKonomiCards={myKonomiCards}
                  mySpecs={mySpecs}
                  myPhotos={myPhotos}
                  myQaAnswers={myQaAnswers}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 4 && !dismissedTips.includes('komatomo_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('komatomo_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'komatomo_modal_v1']);
                    }
                  }}
                  onToggleLike={handleToggleKomaLike}
                  onCreatePrivateKonomiCard={handleCreatePrivateKonomiCard}
                  onUpdateMyKomaProfile={handleUpdateMyKomaProfile}
                  onToast={showToast}
                  onRefresh={handleRefreshHomeBoards}
                  onStartChat={handleStartKomaChat}
                  onEnsureThreadId={handleEnsureKomaThreadId}
                  onSendText={handleSendKomaText}
                  onSendOneTimePhoto={handleSendKomaOneTimePhoto}
                  onMarkOneTimeOpened={handleMarkKomaOneTimeOpened}
                  onMarkThreadRead={handleMarkKomaThreadRead}
                  onPromoteToMap={handlePromoteKomaToMap}
                />
              </section>
            </div>
          </main>

          {tutorialLiveActive && (
            <TutorialLiveCoachHud
              stepIdx={tutorialLiveStepIdx}
              chapterIdx={activeChapter}
              completedIds={tutorialCompletedSteps}
              doodleIdx={doodleIdx}
              customPhotoUrl={customPhotoUrl}
              isGuest={isGuest}
              onPrev={() => {
                clearPendingRecovery();
                const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
                const prevIdx = Math.max(0, tutorialLiveStepIdx - 1);
                const targetStep = metaList[prevIdx];
                const targetChap = targetStep?.chapterIdx ?? 0;
                const chapterChanged = targetChap !== activeChapter;
                tutorialStepRef.current = prevIdx;
                setTutorialLiveStepIdx(prevIdx);
                closeAllOverlays();
                switchChapter(targetChap, 360);
                if (targetStep?.needsRecovery && typeof window !== 'undefined') {
                  recoverStepContext(targetStep.id, { delayMs: chapterChanged ? 380 : 0 });
                }
              }}
              onMarkStepCompleted={(stepId) => {
                setTutorialCompletedSteps((prev) => (prev.includes(stepId) ? prev : [...prev, stepId]));
              }}
              onRecoverStepContext={(stepId, targetId) => recoverStepContext(stepId, { targetId })}
              onCompleteStepAndNext={() => {
                clearPendingRecovery();
                const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
                const curStep = metaList[tutorialLiveStepIdx];
                if (curStep && !tutorialCompletedSteps.includes(curStep.id)) {
                  setTutorialCompletedSteps((prev) => [...prev, curStep.id]);
                }
                const nextIdx = tutorialLiveStepIdx + 1;
                if (nextIdx >= metaList.length) {
                  endTutorialTour(true);
                } else {
                  const nextStep = metaList[nextIdx];
                  const shouldKeepOverlay =
                    Boolean(curStep?.keepOverlayOnAdvance) &&
                    nextStep?.chapterIdx === curStep?.chapterIdx;
                  if (!shouldKeepOverlay) {
                    closeAllOverlays();
                  }
                  tutorialStepRef.current = nextIdx;
                  setTutorialLiveStepIdx(nextIdx);
                  if (nextStep) {
                    const chapterChanged = nextStep.chapterIdx !== activeChapter;
                    switchChapter(nextStep.chapterIdx, 360);
                    if (!shouldKeepOverlay && nextStep.needsRecovery && typeof window !== 'undefined') {
                      recoverStepContext(nextStep.id, { delayMs: chapterChanged ? 380 : 0 });
                    }
                  }
                }
              }}
              onSkip={() => endTutorialTour(false)}
            />
          )}

          {tutorialCompleteBanner && (
            <TutorialCompleteBanner
              doodleIdx={doodleIdx}
              customPhotoUrl={customPhotoUrl}
              totalSteps={isGuest ? GUEST_TUTORIAL_STEP_META.length : INTERACTIVE_TUTORIAL_STEP_META.length}
              onClose={() => setTutorialCompleteBanner(false)}
            />
          )}

          {activeChapter !== 4 && !homeSearchOpen && <nav aria-label="メイン" className="glass-bar w-full max-w-full overflow-x-hidden border-t border-[var(--kn-border-subtle)] px-1 pt-1 pb-[calc(0.25rem+var(--sab))] flex items-center justify-around shrink-0 z-30">
            {[
              {
                idx: 0,
                label: 'ホーム・掲示板',
                unreadCount: 0,
                icon: 'home' as const,
              },
              {
                idx: 1,
                label: '時間割',
                unreadCount: 0,
                icon: 'timetable' as const,
              },
              {
                idx: 2,
                label: 'メッセージ',
                unreadCount: unreadSummary.messageTabUnreadCount,
                icon: 'plane' as const,
              },
              {
                idx: 3,
                label: 'マップ',
                unreadCount: 0,
                icon: 'pin' as const,
              },
              {
                idx: 4,
                label: 'コマ友',
                unreadCount: unreadSummary.komaTabUnreadCount,
                icon: 'koma' as const,
              },
            ].map((nav) => {
              const active = activeChapter === nav.idx;
              return (
                <button
                  key={nav.idx}
                  data-tutorial-target={nav.idx === 4 ? 'tutorial-komatomo-entry' : undefined}
                  onClick={() => {
                    if (nav.idx === 2 && activeChapter === 2) {
                      setMsgToggleFilterSignal((s) => s + 1);
                    }
                    switchChapter(nav.idx);
                  }}
                  aria-label={nav.unreadCount > 0 ? `${nav.label}（未読${nav.unreadCount}件）` : nav.label}
                  aria-current={active ? 'page' : undefined}
                  className={`relative min-h-[50px] min-w-0 flex-1 max-w-[144px] flex flex-col items-center justify-center gap-1 text-[11px] leading-tight kn-press ${
                    active ? 'font-bold text-[var(--kn-link)]' : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  <CampusIcon name={nav.icon} className="w-[22px] h-[22px]" />
                  <span className="whitespace-nowrap">{nav.idx === 0 ? 'ホーム' : nav.label}</span>
                  {nav.unreadCount > 0 && (
                    <span
                      className="absolute top-1 left-[calc(50%+7px)] w-[7px] h-[7px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
                      aria-label={`未読${nav.unreadCount}件`}
                    />
                  )}
                </button>
              );
            })}
          </nav>}
        </>
      )}

      {courseSearchOpen && (
        <CourseSearchSheet
          uni={uni}
          userFaculty={faculty}
          activePlan={activePlan}
          isGuest={isGuest}
          onRequireAuthGate={requireAuthGate}
          initialQuery={courseSearchQuery}
          initialCourseCode={courseSearchTargetCode}
          initialProfessorName={courseSearchTargetProfessor}
          catalog={courseCatalog}
          r2CatalogUnavailable={catalogAvailability?.university === uni && !catalogAvailability.hasR2Catalog}
          byokAiProvider={byokAiProvider}
          byokApiKey={byokGeminiKey}
          currentUserId={sessionUserId}
          userEmail={email}
          isAdminUser={isAdminUser}
          onToast={showToast}
          onClose={() => {
            setCourseSearchOpen(false);
            setCourseSearchTargetCode(null);
            setCourseSearchTargetProfessor(null);
          }}
          onNavigateToAiSettings={() => {
            setCourseSearchOpen(false);
            setCourseSearchTargetCode(null);
            setCourseSearchTargetProfessor(null);
            setFocusMyPageSection('byok');
            setShowMyPage(true);
          }}
          onAddToTimetable={handleAddSingleCourse}
          onOpenTimetableImport={() => {
            setCourseSearchOpen(false);
            setSearchTriggeredImportOpen(true);
          }}
          onAddCourseReview={handleAddCourseReview}
          onDeleteCourseReview={handleDeleteCourseReview}
          onUpdateCourseTips={handleUpdateCourseTips}
          onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
        />
      )}

      {searchTriggeredImportOpen && (
        <TimetableImportModal
          uni={uni}
          faculty={faculty}
          year={year}
          preferredCampus={assignedCampus}
          activePlan={activePlan}
          byokAiProvider={byokAiProvider}
          byokApiKey={byokGeminiKey}
          tutorialActive={tutorialLiveActive}
          courseCatalog={courseCatalog}
          existingCourseCount={(plans[activePlan] ?? []).length}
          onOpenCourseSearch={(q) => {
            setSearchTriggeredImportOpen(false);
            setCourseSearchQuery(q ?? '');
            setCourseSearchTargetCode(null);
            setCourseSearchOpen(true);
          }}
          onClose={() => setSearchTriggeredImportOpen(false)}
          onApplyCourses={async (imported, matchedCatalogItems) => {
            const saved = await handleReplaceActivePlanCourses(imported, matchedCatalogItems);
            if (saved) setSearchTriggeredImportOpen(false);
            return saved;
          }}
        />
      )}

      <AcJpUpgradeModal
        open={acJpUpgradeModalOpen}
        uni={uni}
        reasonHint={acJpUpgradeReason}
        onClose={() => {
          setAcJpUpgradeModalOpen(false);
          setAcJpUpgradeReason(null);
        }}
        onUpgraded={(verifiedEmail) => {
          setEmail(verifiedEmail);
          setVerificationTier('verified_student');
          setProvisionalStatus('approved');
          setAcJpUpgradeDeadline(null);
          showToast('大学メール（.ac.jp）の本認証が完了しました！');
          if (sessionUserId) {
            void syncFromSupabase(sessionUserId, uni);
          }
        }}
      />

      {showMyPage && (
        <MyPageOverlay
          uni={uni}
          email={email}
          isGuest={isGuest}
          guestAdmissionYear={guestAdmissionYear}
          onChangeGuestProfileMeta={(nextUni, nextAdmYear, nextYearLabel) => {
            setGuestAdmissionYear(nextAdmYear);
            saveGuestSessionState({
              universityId: getUniversityId(nextUni),
              admissionYear: nextAdmYear,
              grade: nextYearLabel,
            });
            applyUniversityContext(nextUni, nextUni === uni ? faculty : '', nextYearLabel);
            void fetchGuestBoardList(getUniversityId(nextUni)).then((guestPosts) => {
              setPosts(guestPosts);
            });
          }}
          onRequestRegisterFromGuest={() => {
            setAuthGate({
              open: true,
              title: 'クラウドバックアップには会員登録が必要です',
              reasonText:
                '大学メール（.ac.jp）で登録すると、時間割・出欠・課題のデータをクラウドに保存できます。',
            });
          }}
          isAdminUser={!isGuest && isAdminUser}
          verificationTier={verificationTier}
          provisionalStatus={provisionalStatus}
          provisionalReadOnly={provisionalReadOnly}
          onOpenAcJpUpgrade={openAcJpUpgradeModal}
          onAdminChangeUni={
            !isGuest && isAdminUser
              ? (nextUni) => {
                  adminPreviewUniRef.current = nextUni;
                  try {
                    window.sessionStorage.setItem('komanavi_admin_preview_uni', nextUni);
                  } catch {
                    // Keep the in-memory preview active if storage is unavailable.
                  }
                  applyUniversityContext(nextUni);
                  if (sessionUserId) void syncFromSupabase(sessionUserId, nextUni);
                }
              : undefined
          }
          nickname={nickname}
          faculty={faculty}
          year={year}
          doodleIdx={doodleIdx}
          customPhotoUrl={customPhotoUrl}
          exp={exp}
          peerDriftPts={peerDriftPts}
          accountRoleMode={accountRoleMode}
          byokAiProvider={byokAiProvider}
          byokGeminiKey={byokGeminiKey}
          onChangeByokProvider={saveByokProvider}
          permLocation={sharingDisplay}
          permPush={permPush}
          permStorage={permStorage}
          permClipboard={permClipboard}
          permCamera={permCamera}
          permMicrophone={permMicrophone}
          permCalendar={permCalendar}
          firstPeriodReminder={firstPeriodReminder}
          academicNoticePush={academicNoticePush}
          conveniencePushPrefs={conveniencePushPrefs}
          syncStatusLabel={syncStatusLabel}
          isRemoteSynced={remoteSynced}
          blockedAuthorsCount={blockedAuthors.length}
          onClose={() => setShowMyPage(false)}
          onOpenRank={() => setShowRankSheet(true)}
          onToggleAccountRoleMode={() => {
            const next: AccountRoleMode = accountRoleMode === 'student' ? 'obog' : 'student';
            setAccountRoleMode(next);
          }}
          onSaveByokGeminiKey={saveByokApiKey}
          onRollRandomDoodle={rollRandomDoodle}
          onSelectDoodle={(idx) => {
            setDoodleIdx(idx);
            setCustomPhotoUrl(null);
            if (sessionUserId) void saveRemoteIdentityProfile({ nickname, avatarType: 'doodle', customPhotoUrl: null, doodleIdx: idx })
              .then((result) => { if (!result.ok) showToast(result.error || 'プロフィールを同期できませんでした'); })
              .catch(() => showToast('プロフィールを同期できませんでした'));
          }}
          onUploadPhoto={(url) => {
            const previousPhotoUrl = customPhotoUrl;
            setCustomPhotoUrl(url);
            if (sessionUserId) void uploadImageToBucket('avatars', sessionUserId, url, 'profile').then((publicUrl) => {
              if (!publicUrl) {
                setCustomPhotoUrl(previousPhotoUrl);
                return showToast(consumeLastMediaBlockMessage() || 'プロフィール写真のアップロードに失敗しました');
              }
              setCustomPhotoUrl(publicUrl);
              void saveRemoteIdentityProfile({ nickname, avatarType: 'photo', customPhotoUrl: publicUrl, doodleIdx })
                .then((result) => { if (!result.ok) showToast(result.error || 'プロフィール写真を同期できませんでした'); })
                .catch(() => showToast('プロフィール写真を同期できませんでした'));
            });
          }}
          onRemovePhoto={() => {
            setCustomPhotoUrl(null);
            if (sessionUserId) void saveRemoteIdentityProfile({ nickname, avatarType: 'doodle', customPhotoUrl: null, doodleIdx })
              .then((result) => { if (!result.ok) showToast(result.error || 'プロフィール写真を同期できませんでした'); })
              .catch(() => showToast('プロフィール写真を同期できませんでした'));
          }}
          onSaveNickname={async (nick) => {
            const cleanName = nick.trim();
            if (!cleanName) throw new Error('ニックネームを入力してください');
            if (sessionUserId) {
              const result = await saveRemoteIdentityProfile({
                nickname: cleanName, avatarType: customPhotoUrl ? 'photo' : 'doodle', customPhotoUrl, doodleIdx,
              });
              if (!result.ok) throw new Error(result.error || 'ニックネームを同期できませんでした');
            }
            setNickname(cleanName);
            if (sessionUserId) void syncFromSupabase(sessionUserId, uni);
          }}
          focusSection={focusMyPageSection}
          onClearFocusSection={() => setFocusMyPageSection(null)}
          onChangeFaculty={async (f) => {
            const cleanFaculty = f.trim();
            setFaculty(cleanFaculty);
            const resolvedYear =
              isGuestRef.current && guestAdmissionYear
                ? deriveGradeFromAdmissionYear(guestAdmissionYear, uni, undefined, cleanFaculty)
                : year;
            if (isGuestRef.current && guestAdmissionYear && resolvedYear !== year) {
              setYear(resolvedYear);
              saveGuestSessionState({ grade: resolvedYear });
            }
            explicitCampusOverrideRef.current = false;
            const mappedCamp = resolveCampusForFaculty(uni, cleanFaculty, Object.keys(campusData), resolvedYear);
            if (mappedCamp && campusData[mappedCamp]) {
              setSelectedCampus(mappedCamp);
            }
            const nextCapSpec = getSemesterCapForStudent(uni, cleanFaculty, resolvedYear);
            lastCapContextRef.current = `${uni}|${cleanFaculty}|${resolvedYear}`;
            const nextGradSettings = {
              ...graduationSettings,
              capLimit: nextCapSpec.capLimit,
            };
            setGraduationSettings(nextGradSettings);
            if (typeof window !== 'undefined') {
              // Flush after React commits the updated faculty & graduationSettings into pendingPersistedRef
              window.setTimeout(() => flushPendingPersistedState(), 120);
            }
            if (sessionUserId && !isGuestRef.current) {
              pendingProfileFieldLockRef.current = {
                ...pendingProfileFieldLockRef.current,
                uid: sessionUserId,
                faculty: { value: cleanFaculty, updatedAt: Date.now() },
              };
              const basePrefs: RemoteUserAppPrefs = { ...currentUserPrefsSnapshot };
              if (cleanFaculty && cleanFaculty !== '未設定') {
                basePrefs.faculty = cleanFaculty;
              } else {
                delete basePrefs.faculty;
              }
              if (mappedCamp && campusData[mappedCamp]) {
                basePrefs.selectedCampus = mappedCamp as CampusName;
              }
              basePrefs.graduationSettings = nextGradSettings;
              saveMemberUserPrefs(sessionUserId, basePrefs);
              const latestSnap = userAccountStore.getState();
              if (!remoteUserRowExistsRef.current) {
                const upRes = await upsertRemoteProfile({
                  uni: latestSnap.uni,
                  nickname: latestSnap.nickname,
                  faculty: cleanFaculty,
                  year: latestSnap.year,
                  doodleIdx: latestSnap.doodleIdx,
                  permLocation,
                  permPush,
                });
                if (upRes.ok) {
                  remoteUserRowExistsRef.current = true;
                  await updateRemoteUserSettings(sessionUserId, { app_prefs: basePrefs });
                  showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
                } else {
                  showToast(upRes.error || '学部を保存できませんでした');
                }
                return;
              }
              const result = await updateRemoteUserSettings(sessionUserId, {
                faculty: cleanFaculty,
                app_prefs: basePrefs,
              });
              if (!result.ok) {
                const retryRes = await upsertRemoteProfile({
                  uni: latestSnap.uni,
                  nickname: latestSnap.nickname,
                  faculty: cleanFaculty,
                  year: latestSnap.year,
                  doodleIdx: latestSnap.doodleIdx,
                  permLocation,
                  permPush,
                });
                if (retryRes.ok) {
                  remoteUserRowExistsRef.current = true;
                  await updateRemoteUserSettings(sessionUserId, { app_prefs: basePrefs });
                  showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
                } else {
                  showToast(result.error || '学部を保存できませんでした');
                }
              } else {
                showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
              }
            } else {
              showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
            }
          }}
          onChangeYear={async (y) => {
            if (!y.trim()) return;
            const normY = normalizeGradeForUni(y, uni);
            setYear(normY);
            if (isGuestRef.current) {
              saveGuestSessionState({ grade: normY });
            }
            const mappedCamp = resolveCampusForFaculty(uni, faculty, Object.keys(campusData), normY);
            if (mappedCamp && campusData[mappedCamp]) {
              setSelectedCampus(mappedCamp);
            }
            if (typeof window !== 'undefined') {
              window.setTimeout(() => flushPendingPersistedState(), 0);
            }
            if (sessionUserId && !isGuestRef.current) {
              pendingProfileFieldLockRef.current = {
                ...pendingProfileFieldLockRef.current,
                uid: sessionUserId,
                year: { value: normY, updatedAt: Date.now() },
              };
              const nextAppPrefs: RemoteUserAppPrefs = {
                ...currentUserPrefsSnapshot,
                year: normY,
                ...(mappedCamp && campusData[mappedCamp] ? { selectedCampus: mappedCamp as CampusName } : {}),
              };
              saveMemberUserPrefs(sessionUserId, nextAppPrefs);
              const latestSnap = userAccountStore.getState();
              if (!remoteUserRowExistsRef.current) {
                const upRes = await upsertRemoteProfile({
                  uni: latestSnap.uni,
                  nickname: latestSnap.nickname,
                  faculty: latestSnap.faculty,
                  year: normY,
                  doodleIdx: latestSnap.doodleIdx,
                  permLocation,
                  permPush,
                });
                if (upRes.ok) {
                  remoteUserRowExistsRef.current = true;
                  await updateRemoteUserSettings(sessionUserId, { app_prefs: nextAppPrefs });
                } else {
                  showToast(upRes.error || '学年を保存できませんでした');
                }
                return;
              }
              const result = await updateRemoteUserSettings(sessionUserId, {
                grade: normY,
                app_prefs: nextAppPrefs,
              });
              if (!result.ok) {
                const retryRes = await upsertRemoteProfile({
                  uni: latestSnap.uni,
                  nickname: latestSnap.nickname,
                  faculty: latestSnap.faculty,
                  year: normY,
                  doodleIdx: latestSnap.doodleIdx,
                  permLocation,
                  permPush,
                });
                if (retryRes.ok) {
                  remoteUserRowExistsRef.current = true;
                } else {
                  showToast(result.error || '学年を保存できませんでした');
                }
              }
            }
          }}
          userId={sessionUserId || email || 'local-student'}
          campusName={selectedCampus}
          campusCenter={campusData[selectedCampus]?.center}
          radiusMeters={mapRadiusMeters}
          sharingDisplay={sharingDisplay}
          sharingPending={sharingPending}
          onToggleLocation={() => void changeSharing(!permLocation)}
          onSetLocationSharing={(next) => changeSharing(next)}
          onRequireAuthGate={requireAuthGate}
          onTogglePush={async () => {
            if (pushToggleBusyRef.current) return;
            const prevPermPush = permPush;
            const next = !prevPermPush;
            let granted = next;
            if (next) {
              const permission = await requestRealOsPermission('push');
              granted = permission.granted;
              if (!granted) {
                if (permission.state === 'denied') {
                  const opened = await openNativeAppSettings();
                  if (opened) {
                    showToast('端末の設定画面から通知を許可してお戻りください');
                    return;
                  }
                }
                if (permission.message) showToast(permission.message);
                return;
              }
            }
            pushToggleBusyRef.current = true;
            setPermPush(granted);
            try {
              if (!isGuest && sessionUserId) {
                const result = await updateRemoteUserSettings(sessionUserId, { push_enabled: granted });
                if (!result.ok) {
                  setPermPush(prevPermPush);
                  showToast(result.error || '通知設定を保存できませんでした');
                  return;
                }
                const preferenceResult = await syncPushPreferences({
                  userId: sessionUserId,
                  firstPeriodEnabled: firstPeriodReminder,
                  academicNoticeEnabled: academicNoticePush,
                  conveniencePushPrefs,
                  pushEnabled: granted,
                });
                if (!preferenceResult.ok) {
                  await updateRemoteUserSettings(sessionUserId, { push_enabled: prevPermPush });
                  setPermPush(prevPermPush);
                  showToast(preferenceResult.error || '通知設定を同期できませんでした');
                  return;
                }
              }
              if (granted && !isGuest && sessionUserId) {
                void registerNativePushToken({
                  userId: sessionUserId,
                  universityId: getUniversityId(uni),
                  firstPeriodEnabled: firstPeriodReminder,
                  academicNoticeEnabled: academicNoticePush,
                  conveniencePushPrefs,
                  pushEnabled: true,
                });
              }
            } finally {
              pushToggleBusyRef.current = false;
            }
          }}
          onToggleStorage={() => {
            const next = !permStorage;
            if (!next) {
              setPermStorage(false);
              return;
            }
            void requestRealOsPermission('storage').then(async (res) => {
              setPermStorage(res.granted);
              if (!res.granted) {
                if (res.state === 'denied') {
                  const opened = await openNativeAppSettings();
                  if (opened) {
                    showToast('端末の設定画面から写真・メディアのアクセスを許可してお戻りください');
                    return;
                  }
                }
                if (res.message) showToast(res.message);
              }
            });
          }}
          onToggleClipboard={() => {
            const next = !permClipboard;
            if (!next) {
              setPermClipboard(false);
              return;
            }
            void requestRealOsPermission('clipboard').then((res) => {
              setPermClipboard(res.granted);
              if (!res.granted && res.message) showToast(res.message);
            });
          }}
          onToggleCamera={() => {
            const next = !permCamera;
            if (!next) {
              setPermCamera(false);
              return;
            }
            void requestRealOsPermission('camera').then((res) => {
              setPermCamera(res.granted);
              if (!res.granted && res.message) showToast(res.message);
            });
          }}
          onToggleMicrophone={FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures ? () => {
            const next = !permMicrophone;
            if (!next) {
              setPermMicrophone(false);
              return;
            }
            void requestRealOsPermission('microphone').then((res) => {
              setPermMicrophone(res.granted);
              if (!res.granted && res.message) showToast(res.message);
            });
          } : undefined}
          onToggleCalendar={() => setPermCalendar((v) => !v)}
          onToggleFirstPeriodReminder={() => {
            const next = !firstPeriodReminder;
            const firstCourse = (plans[activePlan] ?? []).find((c) => c.period === 1);
            const firstPeriodStart = getClassHours(uni, faculty)?.[0]?.[0];
            void scheduleFirstPeriodReminder(next, firstCourse?.name, firstCourse?.room, firstPeriodStart).then((res) => {
              if (res.ok) setFirstPeriodReminder(next);
              else showToast(res.message);
            });
          }}
          onToggleAcademicNoticePush={async () => {
            const next = !academicNoticePush;
            if (!isGuest && sessionUserId) {
              const result = await syncPushPreferences({
                userId: sessionUserId,
                firstPeriodEnabled: firstPeriodReminder,
                academicNoticeEnabled: next,
                conveniencePushPrefs,
                pushEnabled: permPush,
              });
              if (!result.ok) { showToast(result.error || '通知設定を保存できませんでした'); return; }
            }
            setAcademicNoticePush(next);
            setAcademicNoticePushPreference(next);
          }}
          onToggleConveniencePushKind={async (kind: CampusConveniencePushKind) => {
            const nextPrefs = {
              ...conveniencePushPrefs,
              [kind]: conveniencePushPrefs[kind] === false,
            };
            if (!isGuest && sessionUserId) {
              const result = await syncPushPreferences({
                userId: sessionUserId,
                firstPeriodEnabled: firstPeriodReminder,
                academicNoticeEnabled: academicNoticePush,
                conveniencePushPrefs: nextPrefs,
                pushEnabled: permPush,
              });
              if (!result.ok) { showToast(result.error || '通知設定を保存できませんでした'); return; }
            }
            setConveniencePushPrefs(nextPrefs);
            setConveniencePushPreferences(nextPrefs);
          }}
          aiLiveSimEnabled={aiLiveSimEnabled}
          onToggleAiLiveSim={() => {
            if (!IS_DEMO_SEED_ENABLED) return;
            setAiLiveSimEnabled((prev) => {
              const next = !prev;
              try {
                window.localStorage.setItem('komanavi_mock_ai_live_v1', next ? 'true' : 'false');
              } catch {
                // ignore
              }
              return next;
            });
          }}
          onOpenLegalCenter={(tab) => setLegalCenterState({ tab: tab ?? 'terms' })}
          pendingSyncCount={pendingSyncCount}
          tutorialCompletedCount={
            new Set(
              tutorialCompletedSteps.filter((id) =>
                (isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META).some((step) => step.id === id)
              )
            ).size
          }
          tutorialTotalCount={(isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META).length}
          onExportBackup={() => {
            if (typeof window === 'undefined') return;
            const payload = {
              exportedAt: new Date().toISOString(),
              uni,
              nickname,
              faculty,
              year,
              plans,
              graduationSettings,
        semesterArchives,
              themeMode,
              accountRoleMode,
              tutorialCompletedSteps,
            };
            void saveTextOrBlobFile({
              content: JSON.stringify(payload, null, 2),
              filename: `komanavi-backup-${new Date().toISOString().slice(0, 10)}.json`,
              mimeType: 'application/json',
              showNativeToast: false,
            });
          }}
          onImportBackup={(jsonText) => {
            try {
              const parsed = JSON.parse(jsonText) as Partial<{
                uni: UniversityName;
                nickname: string;
                faculty: string;
                year: string;
                plans: Record<PlanCode, TimetableCourse[]>;
                graduationSettings: GraduationSettings;
                accountRoleMode: AccountRoleMode;
                tutorialCompletedSteps: string[];
              }>;
              if (parsed.uni) applyUniversityContext(parsed.uni);
              if (typeof parsed.nickname === 'string') setNickname(parsed.nickname);
              if (typeof parsed.faculty === 'string') setFaculty(parsed.faculty);
              if (typeof parsed.year === 'string') setYear(parsed.year);
              if (parsed.plans) setPlans(parsed.plans);
              if (parsed.graduationSettings) setGraduationSettings(parsed.graduationSettings);
              if (parsed.accountRoleMode === 'student' || parsed.accountRoleMode === 'obog') {
                setAccountRoleMode(parsed.accountRoleMode);
              }
              if (Array.isArray(parsed.tutorialCompletedSteps)) {
                setTutorialCompletedSteps(parsed.tutorialCompletedSteps);
              }
            } catch {
              showToast('バックアップファイルの形式が正しくありません');
            }
          }}
          onClearBlockedAuthors={handleClearBlockedAuthors}
          onLogout={handleLogout}
          onDeleteAccount={handleDeleteAccount}
          onStartInteractiveTutorial={() => requestTutorialIntro('manual')}
          onReplayTutorial={() => requestTutorialIntro('manual')}
          onQrFriendAdded={(friendInfo) => {
            const nextIdx = friendNotes.filter((f) => f.id.startsWith('qr_')).length + 1;
            const friendLabel = friendInfo?.name?.trim() || `QR友だち #${nextIdx}`;
            const alreadyFriend =
              qrHandledNamesRef.current.has(friendLabel) ||
              dmThreads.some((t) => t.name === friendLabel && t.category === '友だち') ||
              friendNotes.some((n) => n.name === friendLabel && n.id.startsWith('qr_'));
            if (alreadyFriend) {
              return;
            }
            qrHandledNamesRef.current.add(friendLabel);
            setExp((v) => v + 50);
            const qrFriendId = `qr_friend_${Date.now()}`;
            const qrThreadId = `dm_qr_${Date.now()}`;
            const resolvedDoodle = (
              typeof friendInfo?.doodleIdx === 'number'
                ? friendInfo.doodleIdx
                : nextIdx % 6
            ) as 0 | 1 | 2 | 3 | 4 | 5;
            setFriendNotes((prev) => [
              {
                id: qrFriendId,
                threadId: qrThreadId,
                name: friendLabel,
                doodleIdx: resolvedDoodle,
                text: friendInfo?.faculty ? `${friendInfo.faculty} · QR友だち追加！` : 'QRコードで友だちになりました！',
                remaining: 86400,
                expiresAt: createStatusNoteExpiresAt(Date.now(), 86400),
                unread: false,
                friendsOnly: true,
              },
              ...prev,
            ]);
            setDmThreads((prev) => [
              {
                id: qrThreadId,
                category: '友だち',
                name: friendLabel,
                sub: friendInfo?.uni ? `${friendInfo.uni}${friendInfo.faculty ? ` · ${friendInfo.faculty}` : ''}` : 'QRコードで追加',
                doodleIdx: resolvedDoodle,
                unread: false,
                time: 'たった今',
                messages: [],
              },
              ...prev,
            ]);
          }}
        />
      )}

      {showRankSheet && (
        <RankSheet
          uni={uni}
          exp={exp}
          peerDriftPts={peerDriftPts}
          lastRankDelta={lastRankDelta}
          onClose={() => setShowRankSheet(false)}
        />
      )}
      {showAttModal && isAdsEnabled() && (
        <AttConsentModal
          onContinue={() => {
            setShowAttModal(false);
            void requestIosAttAndInitAdMob();
          }}
          onLater={() => {
            markIosAttPrompted();
            setShowAttModal(false);
            void initializeNativeAdMob();
          }}
        />
      )}

      {showTutorial && (
        <TutorialOverlay
          nickname={nickname}
          doodleIdx={doodleIdx}
          customPhotoUrl={customPhotoUrl}
          isGuest={isGuest}
          completedIds={tutorialCompletedSteps}
          onStartLiveTour={(startIdx = 0) => {
            suppressTutorialLockPopupRef.current = true;
            try {
              closeAllOverlays();
            } finally {
              suppressTutorialLockPopupRef.current = false;
            }
            setShowTutorial(false);
            const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
            const safeStartIdx = Math.min(Math.max(startIdx, 0), Math.max(metaList.length - 1, 0));
            const targetStep = metaList[safeStartIdx];
            clearPendingRecovery();
            const targetChap = targetStep?.chapterIdx ?? 0;
            const chapterChanged = targetChap !== activeChapter;
            tutorialStepRef.current = safeStartIdx;
            tourSnapshot.current = { plans, activePlan };
            tutorialLiveRef.current = true;
            setTutorialLiveStepIdx(safeStartIdx);
            setTutorialLiveActive(true);
            switchChapter(targetChap, 360);
            if (targetStep?.needsRecovery && typeof window !== 'undefined') {
              recoverStepContext(targetStep.id, { delayMs: chapterChanged ? 380 : 0 });
            }
          }}
          onFinish={() => {
            setShowTutorial(false);
            setTutorialSeen(true);
            if (isGuestRef.current) {
              const openedGuestPopup = maybeOpenPostTutorialGuestPopup();
              if (!openedGuestPopup) maybeOpenInitialSetup();
            } else {
              maybeOpenInitialSetup();
            }
          }}
        />
      )}
      {showNotificationInbox && (
        <NotificationInboxModal
          items={visibleNotifications}
          onGroupInviteAccepted={() => {
            if (sessionUserId) void syncFromSupabase(sessionUserId, uni);
          }}
          onMarkAllRead={() => {
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
            setReadNoteIds((prev) => Array.from(new Set([...prev, ...friendNotes.map((n) => n.id)])));
            setFriendNotes((prev) => prev.map((n) => (n.unread ? { ...n, unread: false } : n)));
            if (sessionUserId) {
              void markAllInAppNotificationsReadRemote(sessionUserId);
            }
          }}
          onDeleteItem={(item) => {
            dismissNotifications([item]);
            if (sessionUserId) {
              void deleteInAppNotificationRemote(item.id, sessionUserId);
            }
          }}
          onClearAll={() => {
            dismissNotifications(visibleNotifications);
            if (sessionUserId) {
              void deleteAllInAppNotificationsRemote(sessionUserId);
            }
          }}
          onSelectItem={(item) => {
            setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
            if (sessionUserId) {
              void markInAppNotificationReadRemote(item.id, sessionUserId);
            }
            setShowNotificationInbox(false);
            if (item.targetPostId) {
              switchChapter(0);
              setPendingBoardPostId(item.targetPostId);
              return;
            }
            if (item.targetThreadId) {
              switchChapter(2);
              const resolvedId = dmTempIdMapRef.current.get(item.targetThreadId) ?? item.targetThreadId;
              markDmThreadRead(resolvedId);
              setActiveDmId(resolvedId);
              return;
            }
            if (item.targetGroupId) {
              switchChapter(4);
              setPendingGroupInviteId(item.targetGroupId);
              return;
            }
            if (item.targetFeedId) {
              switchChapter(4);
              setExternalKomaTarget((prev) => ({
                seq: (prev?.seq ?? 0) + 1,
                kind: 'feed_comment',
                postId: item.targetFeedId,
              }));
              return;
            }
            if (item.targetTicketId) {
              setShowMyPage(true);
              return;
            }
            if (item.kind === 'reply') {
              const titleSnippet = item.title.match(/「([^」]{2,18})/)?.[1]?.replace(/…$/, '') ?? '';
              const matchedPost =
                posts.find((p) => p.title.includes(titleSnippet) || p.board === titleSnippet) ??
                (item.body ? posts.find((p) => p.comments.some((c) => c.text.includes(item.body.slice(0, 12)))) : undefined);
              switchChapter(0);
              if (matchedPost) {
                setPendingBoardPostId(matchedPost.id);
              }
              return;
            }
            if (item.kind === 'koma_msg') {
              const senderName = item.title.replace(/からメッセージ$/, '').trim();
              const matchedThread = dmThreads.find((t) => t.name === senderName);
              switchChapter(2);
              if (matchedThread) {
                markDmThreadRead(matchedThread.id);
                setActiveDmId(matchedThread.id);
              }
              return;
            }
            if (item.kind === 'cancel') {
              const derivedCourse = item.title.includes('·')
                ? item.title.split('·').slice(1).join('·').trim()
                : item.title.trim();
              switchChapter(1);
              setPendingTimetableCourseTarget({
                courseName: derivedCourse || undefined,
                token: String(Date.now()),
              });
              return;
            }
            const inboxNoticeTarget = resolveHomeNoticeDeepLinkForPush({
              sourceRef: item.sourceRef ?? undefined,
              title: item.title,
              body: item.body,
              kind:
                item.kind === 'system' && item.targetTab === 0
                  ? item.sourceRef?.startsWith('transit_') ||
                    /遅延|見合わせ|ダイヤ乱れ|運休|運行/.test(`${item.title} ${item.body}`)
                    ? 'transit_notice'
                    : item.sourceRef?.startsWith('univ_notice_')
                      ? 'academic_notice'
                      : ''
                  : '',
            });
            if (inboxNoticeTarget) {
              switchChapter(0);
              setPendingHomeNoticeTarget({
                ...inboxNoticeTarget,
                token: String(Date.now()),
              });
              return;
            }
            if (typeof item.targetTab === 'number') {
              switchChapter(item.targetTab);
            }
          }}
          onClose={() => setShowNotificationInbox(false)}
        />
      )}
      {legalCenterState && (
        <LegalCenterModal
          initialTab={legalCenterState.tab}
          initialReportTarget={legalCenterState.reportTarget ?? null}
          onClose={() => setLegalCenterState(null)}
          onSubmitTakedown={handleSubmitTakedownReport}
        />
      )}
      <ScheduleNoticeApplyModal
        draft={scheduleNoticeDraft}
        plans={plans}
        activePlan={activePlan}
        onClose={() => setScheduleNoticeDraft(null)}
        onApply={handleApplyScheduleNoticePayload}
      />
      <GuestEntryPopup
        open={guestEntryPopup.open}
        variant={guestEntryPopup.variant}
        initialSubStep={guestEntryPopup.initialSubStep}
        initialUni={uni}
        initialAdmissionYear={guestAdmissionYear}
        onClose={() => {
          saveGuestSessionState({ entryPopupSeen: true });
          setGuestEntryPopup((prev) => ({ ...prev, open: false }));
        }}
        onChooseAuth={handleChooseAuthFromGuest}
        onEnterGuest={handleEnterGuest}
        onContinueGuest={handleContinueGuest}
      />
      <InitialSetupModal
        open={showInitialSetup}
        uni={uni}
        faculty={faculty}
        year={year}
        assignedCampus={assignedCampus}
        selectedCampus={selectedCampus}
        campusData={campusData}
        favoriteStations={favoriteStations}
        favoriteLines={favoriteLines}
        firstPeriodReminder={firstPeriodReminder}
        academicNoticePush={academicNoticePush}
        locationSharing={sharingDisplay}
        isGuest={isGuest}
        onSelectCampus={(campus) => {
          explicitCampusOverrideRef.current = true;
          setSelectedCampus(campus);
        }}
        onChangeFaculty={setFaculty}
        onChangeYear={setYear}
        onToggleFavoriteStation={handleToggleFavoriteStation}
        onToggleFavoriteLine={handleToggleFavoriteLine}
        onAddCustomTransitFavorite={handleAddCustomTransitFavorite}
        onReplaceTransitFavorites={handleReplaceTransitFavorites}
        onSetFirstPeriodReminder={setFirstPeriodReminder}
        onSetAcademicNoticePush={setAcademicNoticePush}
        onSetLocationSharing={async (enabled) => {
          return await changeSharing(enabled);
        }}
        onCompleteSetup={handleCompleteInitialSetup}
        onToast={showToast}
      />
      <AuthGateSheet
        open={authGate.open}
        title={authGate.title}
        reasonText={authGate.reasonText}
        onClose={() => setAuthGate({ open: false, reasonText: null })}
        onRegisterClick={() => {
          openAuthFromGuest({
            mode: 'signup',
            signupStep: 2,
            uniOverride: uni,
            admissionYearOverride: guestAdmissionYear,
          });
        }}
      />
      <GuestMigrationConflictModal
        conflict={migrationConflict}
        onChooseServer={chooseServerTimetable}
        onChooseKeepAsPlan={() => {
          void chooseAddGuestAsSeparatePlan();
        }}
      />
      <GuestTurnstileHost disabled={tutorialLiveActive} />
      <div id="komanavi-modal-root" />
      <ForegroundPushBanner
        banner={foregroundPushBanner}
        onPress={(payload) => {
          setForegroundPushBanner(null);
          applyPushNavigation(payload);
        }}
        onDismiss={() => setForegroundPushBanner(null)}
      />
      {splashPhase !== 'done' && (
        <div
          aria-live="polite"
          aria-busy={splashPhase === 'showing'}
          aria-label="コマナビを読み込み中"
          className={`absolute inset-0 z-[90] bg-[var(--kn-bg)] flex flex-col overflow-hidden select-none transition-opacity duration-[180ms] ease-out motion-reduce:transition-none ${
            splashPhase === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <SkeletonLoader variant="appBoot" />
        </div>
      )}
    </div>
  );
}

export default function KomaNaviAppPage() {
  return (
    <AppErrorBoundary>
      <KomaNaviAppPageInner />
    </AppErrorBoundary>
  );
}
