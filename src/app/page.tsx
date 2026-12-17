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
  hasTimetableColorConflict,
  normalizeGradeForUni,
  normalizeTimetableColorIdx,
  OFFICIAL_BOARDS,
  pickDistinctDayColor,
} from '@/data/constants';
import { type CourseCatalogItem } from '@/data/courseCatalog';
import { saveCourseAiTipToLocalCache } from '@/lib/aiClient';
import {
  closeAllOverlays,
  isOverlaySwipeBlocked,
  setRootBackFallback,
  subscribeOverlayChange,
  useOverlayLock,
} from '@/lib/overlayNavigation';
import { useAppShellPreferences } from '@/hooks/useAppShellPreferences';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useChapterSwipe } from '@/hooks/useChapterSwipe';
import { subscribeVisualViewportHeight } from '@/lib/visualViewport';
import { useKomaProfileState } from '@/hooks/useKomaProfileState';
import { useLiveNoticeAlerts } from '@/hooks/useLiveNoticeAlerts';
import { useQaAmbientSimulation } from '@/hooks/useQaAmbientSimulation';
import { useSupabaseSessionSync } from '@/hooks/useSupabaseSessionSync';
import { useUniversityCatalogLoader } from '@/hooks/useUniversityCatalogLoader';
import { useUniversityLiveSocial } from '@/hooks/useUniversityLiveSocial';
import { useUnreadPreferencesState } from '@/hooks/useUnreadPreferencesState';
import { useUserAccountStore, userAccountStore } from '@/stores/userAccountStore';
import { buildCampusDataForUniversity, useTimetableCatalogStore } from '@/stores/timetableCatalogStore';
import { useCommunityFeedStore } from '@/stores/communityFeedStore';
import { readCachedJson, invalidateCachedStoragePrefix, writeCachedJson } from '@/lib/localJsonCache';
import {
  generateClientMessageUuid,
  mergeThreadsWithOptimisticMessages,
  reconcileOptimisticChatMessages,
} from '@/lib/chatEngine';
import { buildChatSystemEventText } from '@/lib/chatMessageEnvelope';
import { sortMessagesChronologically } from '@/lib/threadSort';
import { parseFriendInvitePayload } from '@/lib/appUrl';
import { courseSlotsOverlap, getCourseCoveredPeriods } from '@/lib/timetableSpan';
import { cycleFleaPostStatus } from '@/lib/boardPostMeta';
import { syncAndroidDeviceSystemFont } from '@/lib/nativeDeviceFont';
import { clearAppInstallAnchor, setAppInstallAnchorIso } from '@/lib/universityNoticeService';
import {
  applyHiddenPostIds,
  blockAuthorRemote,
  blockPostAuthorRemote,
  clearBlockedAuthorsRemote,
  createOrGetLiveKomaThread,
  fetchLiveBoardPosts,
  fetchBlockedAuthorsRemote,
  fetchLiveKomaThreads,
  fetchMyStatusNoteRemote,
  loadHiddenPostIds,
  markLiveOneTimePhotoOpenedRemote,
  saveHiddenPostIds,
  sendLiveKomaMessageRemote,
  syncKomaPhotosToStorage,
  uploadImageToBucket,
  syncUserRankExpRemote,
  unblockUserRemote,
  updatePostFleaStatusRemote,
  upsertLiveKomaProfile,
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
import {
  applyRemoteOfficialAccount,
  recordAccountDeletionCooldown,
  saveRemoteIdentityProfile,
  submitRemoteCourseReview,
  submitRemoteTakedownReport,
} from '@/lib/komanaviService';
import { FIRST_RELEASE_FEATURE_FLAGS, getCurrentSemester, isAdsEnabled, isIapEnabled } from '@/config/appMode';
import {
  buildSemesterArchiveSnapshot,
  resolveAutoSemesterRollover,
  upsertSemesterArchive,
} from '@/lib/academicCredits';
import { getClassHours } from '@/data/classHours';
import { clearTimetableWidgetSnapshot, requestRealOsPermission, scheduleFirstPeriodReminder } from '@/lib/native';
import { cancelAllTaskReminderNotifications } from '@/lib/taskNotifications';
import { checkRealOsPermissions, openNativeAppSettings } from '@/lib/nativePermissions';
import {
  consumeTalkRequestAtomic,
  fetchReviewRewardStatus,
  getActiveDailyFreeRequestLimit,
  loadLocalTalkRequestBalance,
  saveLocalTalkRequestBalance,
} from '@/lib/iapService';
import { deriveGradeFromAdmissionYear, getSupportedUniversity, getUniversityMeta } from '@/data/universities';
import { normalizeFacultyForUniversity, resolveCampusForFaculty } from '@/data/universityFaculties';
import {
  buildScheduleNoticeCoursePatch,
} from '@/lib/scheduleNoticeParser';
import {
  ScheduleNoticeApplyModal,
  type ScheduleNoticeApplyPayload,
  type ScheduleNoticeDraft,
} from '@/components/ScheduleNoticeApplyModal';
import {
  isMandatoryUniversityNoticeThread,
  preserveMandatoryOfficialThread,
} from '@/lib/universityNoticeService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { logSafeError } from '@/lib/safeLogger';
import {
  clearPrivateChatMediaUrlCache,
  consumeLastMediaBlockMessage,
  markUploadedMediaAssetDeleted,
  prewarmRecentPrivateChatThumbsFromDisk,
} from '@/lib/media/mediaUploadClient';
import { prewarmPublicImagesFromDisk } from '@/lib/media/publicImageCache';
import { runAccountExitCleanup } from '@/lib/sessionCleanup';
import {
  mergeBlockedAuthorsState,
  mergeBoardPostsState,
  mergeKomaProfilesState,
} from '@/lib/socialStateMerge';
import { clearRecentChatFiles } from '@/lib/recentChatFiles';
import {
  addRemotePostComment,
  addRemoteTimetableCourse,
  clearDeviceIndexedDbCaches,
  clearMemberPreservedLocalState,
  clearPersistedState,
  createRemoteChatRoom,
  createRemoteMinorBoard,
  createRemotePost,
  deleteAllInAppNotificationsRemote,
  deleteInAppNotificationRemote,
  deleteRemoteCourseReview,
  deleteRemotePost,
  deleteRemotePostComment,
  deleteRemoteTimetableCourse,
  ensureRemoteTimetablePlanId,
  replaceRemoteTimetablePlanAtomic,
  deleteRemoteUserAccount,
  fetchInAppNotifications,
  fetchRemoteWorkspace,
  fetchRemoteDmRoomMessages,
  fetchRemoteRoomPeerReadAtMs,
  getUniversityId,
  inviteRemoteChatMembers,
  leaveRemoteChatRoom,
  loadMemberUserPrefs,
  loadPersistedState,
  mapLiveCoursesToCatalogItems,
  markAllInAppNotificationsReadRemote,
  markInAppNotificationReadRemote,
  openOrCreateFleaMarketDmRemote,
  renameRemoteChatRoom,
  updateRemoteChatCircleBadge,
  saveMemberUserPrefs,
  savePersistedState,
  sendRemoteDmMessage,
  subscribeRemoteDmRoomMessages,
  sendRemoteDmSystemEvent,
  setRemoteBoardFavorite,
  setRemotePostLike,
  signOutSupabase,
  submitRemotePostReport,
  submitSupportTicket,
  toggleRemoteKomaLike,
  updateRemoteTimetableCourse,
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
  clearGuestSessionFlagsAfterAuth,
  getOrCreateGuestDeviceId,
  loadGuestSessionState,
  saveGuestSessionState,
} from '@/lib/guestSession';
import {
  deleteGuestBoardComment,
  deleteGuestBoardPost,
  fetchGuestBoardList,
} from '@/lib/guestBoardService';
import { GuestEntryPopup, type GuestEntryPopupVariant } from '@/components/GuestEntryPopup';
import { AuthGateSheet, GuestMigrationConflictModal, GuestTurnstileHost } from '@/components/AuthGateSheet';
import {
  clearInitialSetupDone,
  InitialSetupModal,
  isInitialSetupDone,
  markInitialSetupDone,
  type InitialSetupCompletionPayload,
} from '@/components/InitialSetupModal';
import { useGuestMigration } from '@/hooks/useGuestMigration';
import {
  MINI_BOARD_SYNC_EVENT,
  encodeMiniBoardTicketDetail,
  loadMiniBoardApplications,
  type MiniBoardMetaRecord,
} from '@/lib/miniBoardSystem';
import {
  DEMO_DM_THREAD_IDS,
  INITIAL_BOARD_DIRECTORY,
  INITIAL_GRADUATION_SETTINGS,
  IS_DEMO_SEED_ENABLED,
  getInitialGraduationSettings,
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPlans,
  filterOutDemoPosts,
  isTutorialDemoDmThread,
  getInitialReleaseNotifications,
  mergeQaDemoById,
  shouldPreserveQaDemoData,
  shouldUseDemoSeeds,
  stripDemoPinsFromCampusData,
} from '@/data/seedCore';
import {
  computeBoardReplyDelayMs,
  computeReadDelayMs,
  computeTypingDelayMs,
  generateQaBoardComment,
  generateQaDmReply,
  generateQaKomaReply,
} from '@/lib/qaLiveSimulation';
import { atomicReplaceTimetablePlan } from '@/lib/timetableMatcher';
import { HomeBoardChapter } from '@/components/HomeBoardChapter';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { OfflineStatusBanner } from '@/components/OfflineStatusBanner';
import { registerKomaNaviServiceWorker } from '@/lib/pwaRegister';
import { subscribeForegroundResume, syncTimetableWidgetSnapshot } from '@/lib/native';
import { resolveChapterSystemBarTheme, setBaseSystemBarTheme } from '@/lib/systemBarTheme';
import { saveTextOrBlobFile } from '@/lib/nativeFileSaver';
import {
  addDeletedThreadPref,
  reconcileThreadReadState,
  removeDeletedThreadPrefs,
  saveDmThreadPrefs,
} from '@/lib/unreadState';
import { dedupeOneTimeSystemMessages } from '@/lib/localChatMerge';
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
  DEFAULT_CAFETERIA_USER_PREFS,
  normalizeCafeteriaUserPrefs,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';
import { saveLocalCafeteriaUserPrefs } from '@/lib/cafeteriaCrowdService';
import {
  isNativeTimedLocationSupported,
  stopTimedLocationShare,
} from '@/lib/timedLocationShare';
import {
  buildAdminExternalUrl,
  consumePendingPushNavigation,
  parsePushNavigatePayload,
  resolveHomeNoticeDeepLinkForPush,
  resolveTargetChapterForPush,
  setActiveForegroundChatRoom,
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
  normalizeConveniencePushPrefs,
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
  const [pendingColdPushPayload, setPendingColdPushPayload] = useState<PushNavigatePayload | null>(null);
  const [pendingColdDmRoomId, setPendingColdDmRoomId] = useState<string | null>(null);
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

  const applySyncedPlanSlotIds = useCallback(
    (course: TimetableCourse, idBySlot: Map<string, string>): TimetableCourse => {
      const slotIds = getCourseCoveredPeriods(course)
        .map((p) => idBySlot.get(`${course.day}-${p}`))
        .filter((id): id is string => Boolean(id));
      if (slotIds.length === 0) return course;
      const next: TimetableCourse = { ...course, id: slotIds[0] };
      if (slotIds.length > 1) {
        next.remoteSlotIds = slotIds;
      } else {
        delete next.remoteSlotIds;
      }
      return next;
    },
    []
  );

  const syncPlanCoursesToRemote = useCallback(
    async (planCode: PlanCode, list: TimetableCourse[]) => {
      const uid = sessionUserIdRef.current;
      if (!uid || !isSupabaseConfigured) return;
      const planId =
        remotePlanIdsRef.current[planCode] ??
        (await ensureRemoteTimetablePlanId({
          userId: uid,
          uni: syncUniRef.current,
          planCode,
        }));
      if (!planId) return;
      setRemotePlanIds((prev) => (prev[planCode] === planId ? prev : { ...prev, [planCode]: planId }));
      const result = await replaceRemoteTimetablePlanAtomic({
        planId,
        nextCourses: list,
        userId: uid,
        uni: syncUniRef.current,
        planCode,
      });
      if (result.ok) {
        if (result.resolvedPlanId && result.resolvedPlanId !== remotePlanIdsRef.current[planCode]) {
          setRemotePlanIds((prev) => ({ ...prev, [planCode]: result.resolvedPlanId }));
        }
        setPlans((prev) => ({
          ...prev,
          [planCode]: prev[planCode].map((course) => applySyncedPlanSlotIds(course, result.idBySlot)),
        }));
      }
    },
    [applySyncedPlanSlotIds, setPlans, setRemotePlanIds]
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
    syncPlanCoursesToRemote,
    onToast: showToast,
  });

  const requireAuthGate = useCallback((reasonText: string, title?: string) => {
    setAuthGate({ open: true, title, reasonText });
  }, []);

  const openAuthFromGuest = useCallback(
    (opts?: {
      mode?: 'login' | 'signup';
      signupStep?: 1 | 2;
      uniOverride?: UniversityName;
      admissionYearOverride?: number;
    }) => {
      const targetUni = opts?.uniOverride ?? uni;
      const targetYear = opts?.admissionYearOverride ?? guestAdmissionYear;
      if ((opts?.mode ?? 'signup') === 'signup' && ((opts?.signupStep ?? 2) === 2 || nickname === 'ゲストユーザー')) {
        setNickname('');
      }
      if (isGuestRef.current || loadGuestSessionState().isGuest) {
        const persistedGuestPlans = loadPersistedState('guest')?.plans;
        const sourcePlans = tourSnapshot.current?.plans ?? (isGuestRef.current ? plans : persistedGuestPlans ?? plans);
        guestPlansBeforeAuthRef.current = {
          wasGuest: true,
          plans: {
            A: (sourcePlans.A ?? []).map((c) => ({ ...c })),
            B: (sourcePlans.B ?? []).map((c) => ({ ...c })),
            C: (sourcePlans.C ?? []).map((c) => ({ ...c })),
          },
          activePlan: tourSnapshot.current?.activePlan ?? activePlan,
          uni: targetUni,
        };
      }
      saveGuestSessionState({
        hasCompletedGuestTutorial: true,
        hasDismissedPostTutorialPopup: true,
      });
      setAuthGate({ open: false, reasonText: null });
      setGuestEntryPopup((prev) => ({ ...prev, open: false }));
      setShowTutorial(false);
      setTutorialLiveActive(false);
      if (tourSnapshot.current) {
        setPlans(tourSnapshot.current.plans);
        setActivePlan(tourSnapshot.current.activePlan);
        tourSnapshot.current = null;
      }
      tutorialLiveRef.current = false;
      setShowMyPage(false);
      setIsGuest(false);
      setOnboarded(false);
      setAuthPrefill((prev) => ({
        seq: prev.seq + 1,
        mode: opts?.mode ?? 'signup',
        signupStep: opts?.signupStep ?? 2,
        uniPreselected: targetUni,
        admissionYear: targetYear,
      }));
    },
    [activePlan, guestAdmissionYear, nickname, plans, setActivePlan, setNickname, setPlans, setShowMyPage, uni]
  );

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

  useEffect(() => {
    if (!hydrated) return;
    const ctxKey = `${uni}|${faculty}|${year}`;
    if (!lastCapContextRef.current) {
      lastCapContextRef.current = ctxKey;
      const capSpec = getSemesterCapForStudent(uni, faculty, year);
      setGraduationSettings((prev) =>
        prev.capLimit === INITIAL_GRADUATION_SETTINGS.capLimit && capSpec.capLimit !== prev.capLimit
          ? { ...prev, capLimit: capSpec.capLimit }
          : prev
      );
      return;
    }
    if (lastCapContextRef.current !== ctxKey) {
      lastCapContextRef.current = ctxKey;
      const capSpec = getSemesterCapForStudent(uni, faculty, year);
      setGraduationSettings((prev) => ({
        ...prev,
        capLimit: capSpec.capLimit,
      }));
    }
  }, [hydrated, uni, faculty, year, setGraduationSettings]);

  // Automatic semester-end credit rollover: preserves timetable while snapshotting passed credits & real GPA
  useEffect(() => {
    if (!hydrated || !authBootSettled || !onboarded || tutorialLiveActive) return;
    if (sessionUserId && !remoteSynced) return;
    const rollover = resolveAutoSemesterRollover({
      lastActiveSemester: graduationSettings.lastActiveSemester,
      currentSemesterCode: getCurrentSemester(),
      activeCourses: plans[activePlan] ?? [],
      semesterArchives,
      gpaScale: graduationSettings.gpaScale,
    });
    if (rollover.nextArchives) {
      setSemesterArchives(rollover.nextArchives);
      if (rollover.rolledOverLabel) {
        showToast(`${rollover.rolledOverLabel}の取得単位を累計に自動反映しました`);
      }
    }
    if (rollover.shouldUpdateLastSemester) {
      setGraduationSettings((prev) =>
        prev.lastActiveSemester === rollover.nextLastSemester
          ? prev
          : { ...prev, lastActiveSemester: rollover.nextLastSemester }
      );
    }
  }, [
    hydrated,
    authBootSettled,
    onboarded,
    tutorialLiveActive,
    sessionUserId,
    remoteSynced,
    graduationSettings.lastActiveSemester,
    graduationSettings.gpaScale,
    plans,
    activePlan,
    semesterArchives,
    setSemesterArchives,
    setGraduationSettings,
    showToast,
  ]);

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

  const syncFromSupabase = useCallback(async (uid: string, fallbackUni: UniversityName) => {
    const generation = ++remoteSyncGenerationRef.current;
    const isCurrentSync = () => generation === remoteSyncGenerationRef.current && sessionUserIdRef.current === uid;
    if (tutorialLiveRef.current) {
      tutorialDeferredSyncRef.current = true;
      return;
    }
    setRemoteSyncInFlight(true);
    try {
      const [remote, remoteBlockedIds, remoteIncomingIce] = await Promise.all([
        fetchRemoteWorkspace(uid, fallbackUni),
        fetchBlockedAuthorsRemote(uid),
        fetchIncomingIcebreakerRequests(uid),
      ]);
      if (!isCurrentSync()) return;
      if (tutorialLiveRef.current) {
        tutorialDeferredSyncRef.current = true;
        return;
      }
      setIncomingIcebreakerRequests(remoteIncomingIce);
      if (!remote) return;
      const normalizedBlocked = mergeBlockedAuthorsState({
        incoming: remoteBlockedIds,
        source: 'remote',
        authoritative: true,
      });
      setBlockedAuthors(normalizedBlocked);

    remoteUserRowExistsRef.current = Boolean(remote.profile);
    if (remote.profile) {
      const adminPreviewUni = isAdminUser ? adminPreviewUniRef.current : null;
      const profileUni = adminPreviewUni ?? remote.profile.uni;
      const rawRemoteFaculty = adminPreviewUni
        ? ''
        : remote.profile.faculty && remote.profile.faculty !== '未設定'
          ? remote.profile.faculty.trim()
          : '';
      const rawRemoteYear = adminPreviewUni
        ? ''
        : remote.profile.year
          ? normalizeGradeForUni(remote.profile.year, profileUni)
          : '';
      const localMemberPrefs = loadMemberUserPrefs(uid);
      const remoteAppPrefs = remote.profile.appPrefs;
      const effectivePrefs: RemoteUserAppPrefs = {
        ...(localMemberPrefs ?? {}),
        ...(remoteAppPrefs ?? {}),
      };
      if (lastSyncedProfileUidRef.current !== uid) {
        lastSyncedProfileUidRef.current = uid;
        pendingProfileFieldLockRef.current = { uid };
      }
      const lock = pendingProfileFieldLockRef.current;
      const storeSnap = userAccountStore.getState();
      const nowMs = Date.now();
      let profileFaculty = rawRemoteFaculty;
      let profileYear = rawRemoteYear;
      let repairPatch: Partial<{ faculty: string; grade: string }> | null = null;
      if (!adminPreviewUni) {
        if (lock.uid === uid && lock.faculty && nowMs - lock.faculty.updatedAt < 15_000) {
          if (rawRemoteFaculty === lock.faculty.value) {
            delete lock.faculty;
          } else {
            profileFaculty = lock.faculty.value;
          }
        } else if (!rawRemoteFaculty) {
          const backupFaculty =
            (typeof effectivePrefs.faculty === 'string' && effectivePrefs.faculty.trim() !== '未設定'
              ? effectivePrefs.faculty.trim()
              : '') ||
            (storeSnap.uni === profileUni && storeSnap.faculty.trim() && storeSnap.faculty.trim() !== '未設定'
              ? storeSnap.faculty.trim()
              : '');
          if (backupFaculty) {
            profileFaculty = backupFaculty;
            repairPatch = { ...(repairPatch ?? {}), faculty: backupFaculty };
          }
        }
        if (lock.uid === uid && lock.year && nowMs - lock.year.updatedAt < 15_000) {
          if (rawRemoteYear === lock.year.value) {
            delete lock.year;
          } else {
            profileYear = lock.year.value;
          }
        } else if (!rawRemoteYear) {
          const rawBackupYear =
            (typeof effectivePrefs.year === 'string' ? effectivePrefs.year.trim() : '') ||
            (storeSnap.uni === profileUni ? storeSnap.year.trim() : '');
          if (rawBackupYear) {
            profileYear = normalizeGradeForUni(rawBackupYear, profileUni);
            repairPatch = { ...(repairPatch ?? {}), grade: profileYear };
          }
        }
        if (repairPatch) {
          void updateRemoteUserSettings(uid, repairPatch);
        }
      }
      setUni(profileUni);
      setNickname(remote.profile.nickname);
      setCustomPhotoUrl(remote.profile.customPhotoUrl);
      setFaculty(profileFaculty);
      setYear(profileYear);
      setDoodleIdx(remote.profile.doodleIdx);
      setExp(remote.profile.exp);
      setVerificationTier(remote.profile.verificationTier);
      setProvisionalStatus(remote.profile.provisionalStatus);
      setAcJpUpgradeDeadline(remote.profile.acJpUpgradeDeadline);
      if (!locationBusy.current) {
            const optedIn = remote.profile.permLocation && localStorage.getItem('kn.location.optIn.' + uid) === '1';
            setSharingAccount(optedIn ? uid : null);
            setPermLocation(optedIn);
          }
      if (!pushToggleBusyRef.current) {
        setPermPush(remote.profile.permPush);
      }
      setOnboarded(true);
      const nextCampuses = buildCampusDataForUniversity(profileUni, IS_DEMO_SEED_ENABLED);
      setCampusData(nextCampuses);
      const campusKeys = Object.keys(nextCampuses);
      const preferredCampus =
        (remote.profile.selectedCampus && campusKeys.includes(remote.profile.selectedCampus)
          ? remote.profile.selectedCampus
          : null) ??
        (localMemberPrefs?.selectedCampus && campusKeys.includes(localMemberPrefs.selectedCampus)
          ? localMemberPrefs.selectedCampus
          : null);
      if (preferredCampus) {
        explicitCampusOverrideRef.current = true;
        setSelectedCampus(preferredCampus);
      } else {
        explicitCampusOverrideRef.current = false;
        setSelectedCampus(
          resolveCampusForFaculty(
            profileUni,
            profileFaculty,
            campusKeys,
            profileYear
          )
        );
      }
      const nextFirstPeriod =
        remoteAppPrefs?.firstPeriodReminder !== undefined
          ? remote.profile.firstPeriodReminder
          : typeof localMemberPrefs?.firstPeriodReminder === 'boolean'
            ? localMemberPrefs.firstPeriodReminder
            : remote.profile.firstPeriodReminder;
      const nextAcademicPush =
        remoteAppPrefs?.academicNoticePush !== undefined
          ? remote.profile.academicNoticePush
          : typeof localMemberPrefs?.academicNoticePush === 'boolean'
            ? localMemberPrefs.academicNoticePush
            : remote.profile.academicNoticePush;
      const nextConveniencePush = normalizeConveniencePushPrefs(
        remoteAppPrefs?.convenienceNoticePush ?? localMemberPrefs?.convenienceNoticePush
      );
      const nextCafeteriaPrefs = normalizeCafeteriaUserPrefs(
        remoteAppPrefs?.cafeteriaPrefs ?? localMemberPrefs?.cafeteriaPrefs
      );
      setFirstPeriodReminder(nextFirstPeriod);
      setAcademicNoticePush(nextAcademicPush);
      setAcademicNoticePushPreference(nextAcademicPush);
      setConveniencePushPrefs(nextConveniencePush);
      setConveniencePushPreferences(nextConveniencePush);
      setCafeteriaPrefs(nextCafeteriaPrefs);
      saveLocalCafeteriaUserPrefs(uid, nextCafeteriaPrefs);
      hydrateRemoteTransitFavoritesRef.current(
        remote.profile.favoriteStations,
        remote.profile.favoriteLines
      );
      if (effectivePrefs.accountRoleMode) {
        setAccountRoleMode(effectivePrefs.accountRoleMode);
      }
      if (effectivePrefs.graduationSettings) {
        setGraduationSettings(effectivePrefs.graduationSettings);
      }
      if (Array.isArray(effectivePrefs.semesterArchives)) {
        setSemesterArchives(effectivePrefs.semesterArchives);
      }
      if (typeof effectivePrefs.mapRadiusMeters === 'number') {
        setMapRadiusMeters(effectivePrefs.mapRadiusMeters);
      }
      if (Array.isArray(effectivePrefs.dismissedTips)) {
        setDismissedTips(effectivePrefs.dismissedTips.filter((x): x is string => typeof x === 'string'));
      }
      const tutScope = uid.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      const localTutSteps = readCachedJson<unknown[]>(`komanavi_tutorial_done_v1_${tutScope}`, []).filter(
        (x): x is string => typeof x === 'string'
      );
      const mergedTutSteps = Array.from(
        new Set([
          ...(Array.isArray(effectivePrefs.tutorialCompletedSteps)
            ? effectivePrefs.tutorialCompletedSteps.filter((x): x is string => typeof x === 'string')
            : []),
          ...localTutSteps,
        ])
      );
      if (mergedTutSteps.length > 0) {
        setTutorialCompletedSteps(mergedTutSteps);
      }
      const memberAliases = email ? [email, email.trim().toLowerCase()].filter(Boolean) : [];
      const setupAlreadyDone =
        remote.profile.initialSetupDone ||
        Boolean(localMemberPrefs) && isInitialSetupDone(uid, memberAliases) ||
        isInitialSetupDone(uid, memberAliases);
      if (setupAlreadyDone) {
        markInitialSetupDone(uid, memberAliases);
        setShowInitialSetup(false);
        setTutorialSeen(true);
      } else if (typeof effectivePrefs.tutorialSeen === 'boolean') {
        setTutorialSeen(effectivePrefs.tutorialSeen);
      }
      if (remoteAppPrefs && remote.profile.selectedCampus) {
        lastSyncedRemotePrefsJsonRef.current = JSON.stringify({
          selected_campus: preferredCampus ?? resolveCampusForFaculty(profileUni, profileFaculty, campusKeys, profileYear),
          first_period_reminder: nextFirstPeriod,
          academic_notice_push: nextAcademicPush,
          app_prefs: {
            ...(remoteAppPrefs?.faculty ? { faculty: remoteAppPrefs.faculty } : {}),
            ...(remoteAppPrefs?.year ? { year: remoteAppPrefs.year } : {}),
            selectedCampus: preferredCampus ?? resolveCampusForFaculty(profileUni, profileFaculty, campusKeys, profileYear),
            firstPeriodReminder: nextFirstPeriod,
            academicNoticePush: nextAcademicPush,
            convenienceNoticePush: nextConveniencePush,
            themeMode: effectivePrefs.themeMode,
            accountRoleMode: effectivePrefs.accountRoleMode,
            activePlan: effectivePrefs.activePlan,
            tutorialSeen: setupAlreadyDone ? true : effectivePrefs.tutorialSeen,
            tutorialCompletedSteps: mergedTutSteps,
            dismissedTips: effectivePrefs.dismissedTips,
            mapRadiusMeters: effectivePrefs.mapRadiusMeters,
            graduationSettings: effectivePrefs.graduationSettings,
            semesterArchives: effectivePrefs.semesterArchives,
          },
        });
      }
    }

    const qaSeedMod = IS_DEMO_SEED_ENABLED ? await import('@/data/seed') : null;
    if (remote.boardDirectory.length > 0) setBoardDirectory(remote.boardDirectory);
    setRemoteNotices(remote.notices);
    const persistedHiddenIds = loadHiddenPostIds(uid);
    hiddenPostIdsRef.current = persistedHiddenIds;
    setHiddenPostIds(persistedHiddenIds);
    setPosts((prev) =>
      applyHiddenPostIds(
        mergeBoardPostsState({
          incoming: remote.posts,
          previous: prev,
          source: 'remote',
          hasSession: true,
          allowDemoSeed: false,
          blockedAuthors: normalizedBlocked,
        }),
        persistedHiddenIds
      )
    );
    if (IS_DEMO_SEED_ENABLED && qaSeedMod) {
      setFriendNotes((prev) => mergeQaDemoById(prev, qaSeedMod.INITIAL_FRIEND_NOTES));
      setKomaThreads((prev) => mergeQaDemoById(prev, qaSeedMod.INITIAL_KOMA_THREADS));
    }
    if (remote.syllabusCourses.length > 0) setSyllabusCourses(remote.syllabusCourses);

    const [remoteInAppNotifs, remoteMyNote] = await Promise.all([
      fetchInAppNotifications(uid),
      fetchMyStatusNoteRemote(uid),
    ]);
    if (!isCurrentSync()) return;
    if (remoteMyNote) {
      setMyNote(remoteMyNote.body);
      setMyNoteRemaining(remoteMyNote.remaining);
      setMyNoteExpiresAt(remoteMyNote.expiresAt);
    }
    if (remoteInAppNotifs.length > 0) {
      setNotifications((prev) => {
        const remoteTitles = new Set(remoteInAppNotifs.map((r) => r.title));
        const pendingLocal = prev.filter(
          (p) =>
            (p.id.startsWith('cancel_notice_') ||
              p.id.startsWith('transit_notice_') ||
              p.id.startsWith('academic_')) &&
            !remoteTitles.has(p.title)
        );
        return [...pendingLocal, ...remoteInAppNotifs].slice(0, 30);
      });
    } else if (remote.profile) {
      setNotifications((prev) => prev.filter((n) => n.id !== 'notif_cancel_demo_1'));
    }

    if (Object.keys(remote.planIds).length > 0) {
      setRemotePlanIds(remote.planIds);
    }

    setIsGuest(false);
    const persistedGuest = loadGuestSessionState();
    const snappedGuest = guestPlansBeforeAuthRef.current;
    const wasGuestAuth = snappedGuest.wasGuest || persistedGuest.isGuest;
    let migrationOutcome: 'applied_empty' | 'mismatch_reset' | 'conflict_modal' | 'pass_through' = 'pass_through';
    if (wasGuestAuth) {
      const fallbackGuestPlans = loadPersistedState('guest')?.plans ?? plansRef.current;
      const guestPlansSnapshot = snappedGuest.wasGuest
        ? snappedGuest.plans
        : {
            A: [...(fallbackGuestPlans.A ?? [])],
            B: [...(fallbackGuestPlans.B ?? [])],
            C: [...(fallbackGuestPlans.C ?? [])],
          };
      const guestActivePlan = snappedGuest.wasGuest ? snappedGuest.activePlan : activePlanRef.current;
      migrationOutcome = await handleAuthenticatedSync({
        userId: uid,
        authUniversityId: getUniversityId(remote.profile?.uni ?? fallbackUni),
        guestPlansSnapshot,
        guestActivePlan,
        remotePlans: remote.plans,
        remotePlanIds: remote.planIds,
        wasGuestOverride: true,
      });
      if (!isCurrentSync()) return;
      guestPlansBeforeAuthRef.current.wasGuest = false;
    }

    if (migrationOutcome === 'pass_through') {
      if (tutorialLiveRef.current) {
        tutorialDeferredSyncRef.current = true;
      } else if (Object.keys(remote.planIds).length > 0) {
        setPlans(remote.plans);
      }
      const savedActivePlan =
        remote.profile?.appPrefs?.activePlan ?? loadMemberUserPrefs(uid)?.activePlan;
      if (savedActivePlan === 'A' || savedActivePlan === 'B' || savedActivePlan === 'C') {
        setActivePlan(savedActivePlan);
      }
    }
    for (const staleTutorialRoom of remote.dmThreads) {
      if (isTutorialDemoDmThread(staleTutorialRoom) && UUID_RE.test(staleTutorialRoom.id)) {
        void leaveRemoteChatRoom(staleTutorialRoom.id, uid);
      }
    }
    setDmThreads((prev) => {
      const targetUni = remote.profile?.uni ?? fallbackUni;
      const prevById = new Map(prev.map((t) => [t.id, t]));
      const reconciledRemoteThreads = remote.dmThreads.map((r) => {
        const localMatch = prevById.get(r.id);
        if (!localMatch) return r;
        const mergedPeerReadAtMs = Math.max(
          r.peerLastReadAtMs ?? 0,
          localMatch.peerLastReadAtMs ?? 0
        );
        return {
          ...r,
          ...(mergedPeerReadAtMs > 0 ? { peerLastReadAtMs: mergedPeerReadAtMs } : {}),
          members: r.members && r.members.length > 0 ? r.members : localMatch.members,
          managerNames:
            r.managerNames && r.managerNames.length > 0 ? r.managerNames : localMatch.managerNames,
          messages: reconcileOptimisticChatMessages(r.messages, localMatch.messages),
        };
      });
      const customPending = prev.filter(
        (t) =>
          (t.id.startsWith('dm_qr_') || t.id.startsWith('dm_custom_')) &&
          !reconciledRemoteThreads.some((r) => r.id === t.id || r.name === t.name)
      );
      const mergedRemote =
        reconciledRemoteThreads.length > 0 || customPending.length > 0
          ? [...customPending, ...reconciledRemoteThreads]
          : [];
      const merged =
        remote.profile || mergedRemote.length > 0
          ? preserveMandatoryOfficialThread({
              filteredThreads: filterOutDemoDmThreads(mergedRemote),
              previousThreads: prev,
              uni: targetUni,
              officialVerified: officialAccountVerifiedRef.current,
            })
          : prev;
      const nextThreads = reconcileThreadReadState({
        threads: merged,
        watermarks: dmWatermarksRef.current,
        deletedIds: dmPrefsRef.current.deleted,
        deletedAtMap: dmPrefsRef.current.deletedAt,
        mutedIds: dmPrefsRef.current.muted,
        blockedIds: blockedAuthorsRef.current,
        activeThreadId: activeDmIdRef.current,
        protectedIds: merged.filter((t) => t.category === '公式・通知').map((t) => t.id),
      });
      const surfacedIds = nextThreads
        .map((t) => t.id)
        .filter((id) => dmPrefsRef.current.deleted.includes(id));
      if (surfacedIds.length > 0) {
        const cleanedPrefs = removeDeletedThreadPrefs(dmPrefsRef.current, surfacedIds);
        queueMicrotask(() => saveDmThreadPrefs(uid, cleanedPrefs));
      }
      return nextThreads;
    });
    if (remote.profile || remote.komaProfiles.length > 0) {
      setKomaProfiles((prev) =>
        mergeKomaProfilesState({
          incoming: remote.komaProfiles,
          previous: prev,
          source: 'remote',
          hasSession: true,
          allowDemoSeed: false,
          blockedAuthors: normalizedBlocked,
        })
      );
    }

    if (remote.myKomaProfile) {
      const mk = remote.myKomaProfile;
      setMyPhotos(mk.photos);
      setMyKonomiCards(mk.konomiCards);
      setMySpecs(mk.specs);
      setKomaGenderSelf('非公開');
      setKomaPurposeBadge(mk.purposeBadge);
      setKomaShowGender(false);
      setKomaShowFaculty(mk.showFaculty);
      setKomaShowGrade(mk.showGrade);
      if (mk.qa.length > 0) setMyQaAnswers(mk.qa);
    } else if (remote.profile && myLocalKomaRef.current.myPhotos.length >= 1) {
      const snap = myLocalKomaRef.current;
      const backfillYear = Number(remote.profile.year.match(/^(\d)/)?.[1] ?? snap.year.match(/^(\d)/)?.[1] ?? '2');
      const busy = new Set((snap.plans[snap.activePlan] ?? []).map((course) => `${course.day}-${course.period}`));
      const days = ['月曜', '火曜', '水曜', '木曜', '金曜'];
      const freeSlots: string[] = [];
      for (let d = 0; d < 5; d += 1) for (let p = 1; p <= 5; p += 1) if (!busy.has(`${d}-${p}`)) freeSlots.push(`${days[d]} ${p}限`);
      void syncKomaPhotosToStorage(uid, snap.myPhotos).then((uploadedPhotos) => {
        if (!isCurrentSync()) return;
        setMyPhotos(uploadedPhotos);
        void upsertLiveKomaProfile({
          userId: uid,
          universityId: getUniversityId(remote.profile?.uni ?? fallbackUni),
          nickname: remote.profile?.nickname || snap.nickname || '学生',
          faculty: remote.profile?.faculty || snap.faculty,
          yearNum: backfillYear,
          gender: snap.komaGenderSelf,
          showGender: snap.komaShowGender,
          showFaculty: snap.komaShowFaculty,
          showGrade: snap.komaShowGrade,
          purposeBadge: snap.komaPurposeBadge,
          konomiCards: snap.myKonomiCards,
          specs: snap.mySpecs,
          photos: uploadedPhotos,
          freeSlots,
          qa: snap.myQaAnswers,
        });
      });
    }

      setRemoteSynced(true);
    } finally {
      setRemoteSyncInFlight(false);
    }
  }, [
    activeDmIdRef,
    blockedAuthorsRef,
    dmPrefsRef,
    dmWatermarksRef,
    email,
    setAcademicNoticePush,
    setConveniencePushPrefs,
    setCafeteriaPrefs,
    setAccountRoleMode,
    setActivePlan,
    setBoardDirectory,
    setCampusData,
    setDismissedTips,
    setDmThreads,
    setDoodleIdx,
    setExp,
    setFaculty,
    setFirstPeriodReminder,
    setFriendNotes,
    setGraduationSettings,
    setKomaProfiles,
    setKomaThreads,
    setKomaGenderSelf,
    setKomaPurposeBadge,
    setKomaShowFaculty,
    setKomaShowGender,
    setKomaShowGrade,
    setMyKonomiCards,
    setMyPhotos,
    setMyQaAnswers,
    setMySpecs,
    setMapRadiusMeters,
    setMyNote,
    setMyNoteExpiresAt,
    setMyNoteRemaining,
    setNickname,
    setNotifications,
    setPermLocation,
    setPermPush,
    setPlans,
    setPosts,
    setRemoteNotices,
    setCustomPhotoUrl,
    setRemotePlanIds,
    setSelectedCampus,
    setSemesterArchives,
    setBlockedAuthors,
    setSyllabusCourses,
    setUni,
    setYear,
    handleAuthenticatedSync,
    isAdminUser,
  ]);

  const officialAccountVerifiedRef = useRef(officialAccountVerified);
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

  useEffect(() => {
    const bootGuest = loadGuestSessionState();
    const saved = bootGuest.isGuest
      ? loadPersistedState('guest') ?? loadPersistedState()
      : loadPersistedState();
    if (saved) {
      try {
      if (typeof saved.onboarded === 'boolean') setOnboarded(saved.onboarded);
      if (saved.uni) setUni(getSupportedUniversity(saved.uni)?.name ?? saved.uni);
      if (typeof saved.email === 'string') setEmail(saved.email);
      if (typeof saved.doodleIdx === 'number') setDoodleIdx(saved.doodleIdx);
      else setDoodleIdx(Math.floor(Math.random() * 35));
      if (saved.customPhotoUrl !== undefined) setCustomPhotoUrl(saved.customPhotoUrl);
      if (bootGuest.isGuest) {
        setNickname(typeof saved.nickname === 'string' && saved.nickname.trim() ? saved.nickname : 'ゲストユーザー');
      } else if (typeof saved.nickname === 'string') {
        setNickname(saved.nickname);
      }
      if (saved.onboarded && saved.faculty && saved.faculty !== '未設定') setFaculty(saved.faculty);
      if (saved.onboarded && saved.year) setYear(normalizeGradeForUni(saved.year, saved.uni ?? '立命館大学'));
      if (typeof saved.permPush === 'boolean') setPermPush(saved.permPush);
      // Sharing is restored only after the signed-in account is confirmed.
      if (typeof saved.permStorage === 'boolean') setPermStorage(saved.permStorage);
      if (typeof saved.permClipboard === 'boolean') setPermClipboard(saved.permClipboard);
      if (typeof saved.permCamera === 'boolean') setPermCamera(saved.permCamera);
      if (typeof saved.permMicrophone === 'boolean') setPermMicrophone(saved.permMicrophone);
      if (typeof saved.permCalendar === 'boolean') setPermCalendar(saved.permCalendar);
      if (typeof saved.firstPeriodReminder === 'boolean') setFirstPeriodReminder(saved.firstPeriodReminder);
      if (typeof saved.academicNoticePush === 'boolean') {
        setAcademicNoticePush(saved.academicNoticePush);
        setAcademicNoticePushPreference(saved.academicNoticePush);
      }
      if (saved.convenienceNoticePush) {
        const restoredConv = normalizeConveniencePushPrefs(saved.convenienceNoticePush);
        setConveniencePushPrefs(restoredConv);
        setConveniencePushPreferences(restoredConv);
      }
      if (saved.cafeteriaPrefs) {
        setCafeteriaPrefs(normalizeCafeteriaUserPrefs(saved.cafeteriaPrefs));
      }
      if (saved.mapRadiusMeters === 500 || saved.mapRadiusMeters === 1000 || saved.mapRadiusMeters === 1500) {
        setMapRadiusMeters(saved.mapRadiusMeters);
      } else if (saved.mapRadiusMeters) {
        setMapRadiusMeters(500);
      }
      if (typeof saved.purchasedLikes === 'number') setPurchasedLikes(saved.purchasedLikes);
      if (typeof saved.peerDriftPts === 'number') setPeerDriftPts(saved.peerDriftPts);
      if (saved.byokAiProvider === 'gemini' || saved.byokAiProvider === 'openai') {
        setByokAiProvider(saved.byokAiProvider);
      }
      if (Array.isArray(saved.dismissedTips)) setDismissedTips(saved.dismissedTips.filter((x): x is string => typeof x === 'string'));
      const restoredBlocked = Array.isArray(saved.blockedAuthors)
        ? mergeBlockedAuthorsState({ incoming: saved.blockedAuthors, source: 'local' })
        : [];
      if (Array.isArray(saved.blockedAuthors)) {
        setBlockedAuthors((prev) =>
          mergeBlockedAuthorsState({ incoming: restoredBlocked, previous: prev, source: 'local' })
        );
      }
      if (typeof saved.officialAccountVerified === 'boolean') setOfficialAccountVerified(saved.officialAccountVerified);
      const allowLocalDemo = shouldUseDemoSeeds(null, saved.email);
      if (typeof saved.exp === 'number') {
        const isLegacyDefaultExp = !allowLocalDemo && saved.exp === 650 && !saved.onboarded;
        setExp(isLegacyDefaultExp ? 0 : saved.exp);
      }
      const localBal = loadLocalTalkRequestBalance();
      if (localBal.bonusRequestStock > (saved.purchasedLikes ?? 0)) {
        setPurchasedLikes(localBal.bonusRequestStock);
      }
      if (Array.isArray(saved.boardDirectory)) {
        if (allowLocalDemo) {
          setBoardDirectory(saved.boardDirectory);
        } else {
          const officialDefaults = INITIAL_BOARD_DIRECTORY.map((b) => ({ ...b, minor: false, fav: false }));
          const defaultByName = new Map(officialDefaults.map((b) => [b.name, b]));
          const favTouched =
            typeof window !== 'undefined' &&
            window.localStorage.getItem('komanavi_board_fav_touched_v1') === '1';
          const customMinorBoards = saved.boardDirectory.filter(
            (b) => b.minor && b.id !== 'b9' && b.id !== 'b10'
          );
          const mergedOfficial = officialDefaults.map((b) => {
            const match = saved.boardDirectory?.find((s) => s.name === b.name);
            return match && favTouched ? { ...b, fav: Boolean(match.fav) } : b;
          });
          setBoardDirectory([
            ...customMinorBoards,
            ...mergedOfficial.filter((b) => defaultByName.has(b.name)),
          ]);
        }
      }
      const cleanCommunityBadge = (b?: string) =>
        b ? b.replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '').replace(/\s*·?\s*上位\s*[\d.]+%/g, '').trim() : b;
      if (Array.isArray(saved.posts)) {
        const validSavedPosts = saved.posts.filter((p): p is NonNullable<typeof p> => Boolean(p && typeof p === 'object' && typeof p.id === 'string'));
        const upgraded = validSavedPosts.map((p) => {
          const safeComments = Array.isArray(p.comments) ? p.comments.filter((c) => Boolean(c && typeof c === 'object')) : [];
          return {
            ...p,
            authorRankBadge: cleanCommunityBadge(p.authorRankBadge),
            comments: safeComments.map((c) => ({
              ...c,
              authorRankBadge: cleanCommunityBadge(c.authorRankBadge),
            })),
          };
        });
        setPosts(allowLocalDemo ? upgraded : filterOutDemoPosts(upgraded));
      }
      if (saved.activePlan === 'A' || saved.activePlan === 'B' || saved.activePlan === 'C') setActivePlan(saved.activePlan);
      if (saved.plans && typeof saved.plans === 'object') {
        const nextPlans = {
          A: Array.isArray(saved.plans?.A) ? saved.plans.A : [],
          B: Array.isArray(saved.plans?.B) ? saved.plans.B : [],
          C: Array.isArray(saved.plans?.C) ? saved.plans.C : [],
        };
        const sanitizedPlans = allowLocalDemo ? nextPlans : filterOutDemoPlans(nextPlans);
        setPlans((prev) => ({
          A: Array.isArray(saved.plans?.A) ? sanitizedPlans.A : prev.A,
          B: Array.isArray(saved.plans?.B) ? sanitizedPlans.B : prev.B,
          C: Array.isArray(saved.plans?.C) ? sanitizedPlans.C : prev.C,
        }));
      }
      if (Array.isArray(saved.semesterArchives)) {
        setSemesterArchives(saved.semesterArchives);
      }
      if (saved.graduationSettings && typeof saved.graduationSettings === 'object') {
        const gs = saved.graduationSettings;
        const isLegacyMockGrad =
          !allowLocalDemo &&
          gs.priorGpa === 3.95 &&
          gs.earnedByCategory?.教養 === 18 &&
          gs.earnedByCategory?.専門必修 === 16;
        setGraduationSettings(
          isLegacyMockGrad
            ? {
                ...gs,
                targetGpa: 0,
                priorGpa: 0,
                earnedByCategory: { 教養: 0, 外国語: 0, 専門必修: 0, 専門選択: 0, 自由: 0 },
              }
            : gs
        );
      }
      const savedMyNote = typeof saved.myNote === 'string' ? saved.myNote : '';
      const savedMyNoteRemaining = typeof saved.myNoteRemaining === 'number' ? saved.myNoteRemaining : 0;
      const savedMyNoteExpiresAt = typeof saved.myNoteExpiresAt === 'string' ? saved.myNoteExpiresAt : null;
      const isLegacyMockNote =
        !allowLocalDemo && savedMyNote === '3限空きコマ' && savedMyNoteRemaining === 54 && !savedMyNoteExpiresAt;
      if (isLegacyMockNote) {
        setMyNote('');
        setMyNoteRemaining(0);
        setMyNoteExpiresAt(null);
      } else {
        const resolvedNote = resolveMyStatusNoteState({
          myNote: savedMyNote,
          myNoteRemaining: savedMyNoteRemaining,
          myNoteExpiresAt: savedMyNoteExpiresAt,
        });
        setMyNote(resolvedNote.myNote);
        setMyNoteRemaining(resolvedNote.myNoteRemaining);
        setMyNoteExpiresAt(resolvedNote.myNoteExpiresAt);
      }
      if (Array.isArray(saved.readNoteIds)) {
        const cleanReadIds = saved.readNoteIds.filter((id): id is string => typeof id === 'string');
        setReadNoteIds(cleanReadIds);
        if (!allowLocalDemo) setFriendNotes([]);
      }
      if (Array.isArray(saved.dmThreads)) {
        const validDms = saved.dmThreads.filter((t): t is NonNullable<typeof t> => Boolean(t && typeof t === 'object' && typeof t.id === 'string'));
        const hydratedDms = validDms.map((t) => ({
          ...t,
          messages: Array.isArray(t.messages) ? t.messages : [],
        }));
        const sanitizedPersistedDms = preserveMandatoryOfficialThread({
          filteredThreads: filterOutDemoDmThreads(hydratedDms),
          previousThreads: hydratedDms,
          uni: saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : uniRef.current,
          officialVerified: officialAccountVerifiedRef.current,
        });
        setDmThreads(sanitizedPersistedDms);
      } else {
        setDmThreads((prev) =>
          preserveMandatoryOfficialThread({
            filteredThreads: filterOutDemoDmThreads(prev),
            previousThreads: prev,
            uni: saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : uniRef.current,
            officialVerified: officialAccountVerifiedRef.current,
          })
        );
      }
      if (allowLocalDemo) {
        void import('@/data/seed').then((seedMod) => {
          setNotifications(seedMod.getInitialDemoNotifications(true));
          if (Array.isArray(saved.posts)) {
            const seedById = new Map(seedMod.INITIAL_POSTS.map((sp) => [sp.id, sp]));
            const validSavedPosts = saved.posts.filter((p): p is NonNullable<typeof p> => Boolean(p && typeof p === 'object' && typeof p.id === 'string'));
            const savedIds = new Set(validSavedPosts.map((p) => p.id));
            const upgraded = validSavedPosts.map((p) => {
              const safeComments = Array.isArray(p.comments) ? p.comments.filter((c) => Boolean(c && typeof c === 'object')) : [];
              const seedMatch = seedById.get(p.id);
              if (!seedMatch) return p;
              const seedCommentIds = new Set(seedMatch.comments.map((c) => c.id));
              const extraComments = safeComments
                .filter((c) => !seedCommentIds.has(c.id))
                .map((c) => ({ ...c, authorRankBadge: cleanCommunityBadge(c.authorRankBadge) }));
              return {
                ...p,
                title: seedMatch.title,
                body: seedMatch.body,
                author: seedMatch.author,
                authorRankBadge: seedMatch.authorRankBadge,
                createdMinutesAgo: p.createdMinutesAgo ?? seedMatch.createdMinutesAgo,
                comments: [...seedMatch.comments, ...extraComments],
              };
            });
            setPosts([...upgraded, ...seedMod.INITIAL_POSTS.filter((sp) => !savedIds.has(sp.id))]);
          } else {
            setPosts(seedMod.getInitialDemoPosts(true));
          }
          const readSet = new Set(Array.isArray(saved.readNoteIds) ? saved.readNoteIds.filter((id): id is string => typeof id === 'string') : []);
          setFriendNotes(
            ensureFriendNotesExpiresAt(
              seedMod.INITIAL_FRIEND_NOTES.map((n) => (readSet.has(n.id) ? { ...n, unread: false } : n))
            )
          );
          if (!Array.isArray(saved.komaProfiles) || saved.komaProfiles.length === 0) {
            setKomaProfiles((prev) =>
              mergeKomaProfilesState({
                incoming: seedMod.getInitialDemoKomaProfiles(true),
                previous: prev,
                source: 'demo',
                hasSession: false,
                allowDemoSeed: allowLocalDemo,
                blockedAuthors: restoredBlocked,
              })
            );
          } else {
            setKomaProfiles((prev) =>
              mergeKomaProfilesState({
                incoming: prev,
                previous: prev,
                source: 'local',
                hasSession: false,
                allowDemoSeed: allowLocalDemo,
                blockedAuthors: restoredBlocked,
                demoSeed: seedMod.INITIAL_KOMA_PROFILES,
              })
            );
          }
          if (!Array.isArray(saved.komaThreads) || saved.komaThreads.length === 0) {
            setKomaThreads(seedMod.getInitialDemoKomaThreads(true));
          } else {
            setKomaThreads((prev) => mergeQaDemoById(prev, seedMod.INITIAL_KOMA_THREADS));
          }
        });
      }
      if (saved.selectedCampus) setSelectedCampus(saved.selectedCampus);
      if (saved.uni || (saved.campusData && typeof saved.campusData === 'object')) {
        const restoredUni = saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : uniRef.current;
        const freshCampuses = buildCampusDataForUniversity(restoredUni, allowLocalDemo);
        if (saved.campusData && typeof saved.campusData === 'object') {
          for (const [k, val] of Object.entries(freshCampuses)) {
            const savedEntry = saved.campusData[k];
            const promotedPins = (savedEntry?.pins ?? []).filter((p) => p.id.startsWith('mp_promoted_'));
            if (promotedPins.length > 0) {
              const existingIds = new Set(val.pins.map((p) => p.id));
              val.pins = [...val.pins, ...promotedPins.filter((p) => !existingIds.has(p.id))];
            }
          }
        }
        setCampusData(freshCampuses);
      }
      if (Array.isArray(saved.komaProfiles)) {
        const validKoma = saved.komaProfiles.filter((p): p is NonNullable<typeof p> => Boolean(p && typeof p === 'object' && p.specs && p.konomiCards));
        if (validKoma.length === saved.komaProfiles.length && validKoma.length > 0) {
          setKomaProfiles((prev) =>
            mergeKomaProfilesState({
              incoming: validKoma,
              previous: prev,
              source: 'local',
              hasSession: false,
              allowDemoSeed: allowLocalDemo,
              blockedAuthors: restoredBlocked,
            })
          );
        }
      }
      if (Array.isArray(saved.komaThreads)) {
        setKomaThreads(allowLocalDemo ? saved.komaThreads : filterOutDemoKomaThreads(saved.komaThreads));
      }
      if (saved.accountRoleMode === 'student' || saved.accountRoleMode === 'obog') {
        setAccountRoleMode(saved.accountRoleMode);
      }
      if (saved.komaPurposeBadge) setKomaPurposeBadge(saved.komaPurposeBadge);
      if (Array.isArray(saved.myPrivateCustomCards)) setMyPrivateCustomCards(saved.myPrivateCustomCards);
      if (typeof saved.dailyLikesUsed === 'number') setDailyLikesUsed(saved.dailyLikesUsed);
      if (saved.komaGenderSelf === '男性' || saved.komaGenderSelf === '女性' || saved.komaGenderSelf === '非公開') {
        setKomaGenderSelf(saved.komaGenderSelf);
      }
      if (typeof saved.komaShowGender === 'boolean') setKomaShowGender(saved.komaShowGender);
      if (typeof saved.komaShowFaculty === 'boolean') setKomaShowFaculty(saved.komaShowFaculty);
      if (typeof saved.komaShowGrade === 'boolean') setKomaShowGrade(saved.komaShowGrade);
      if (Array.isArray(saved.myKonomiCards)) setMyKonomiCards(saved.myKonomiCards);
      if (saved.mySpecs && typeof saved.mySpecs === 'object') setMySpecs(saved.mySpecs);
      if (Array.isArray(saved.myPhotos)) setMyPhotos(saved.myPhotos);
      if (typeof saved.tutorialSeen === 'boolean') setTutorialSeen(saved.tutorialSeen);
      } catch (error) {
        // A single incompatible field must never erase the user's entire local profile.
        logSafeError('saved_app_state_restore_failed', error);
      }
    } else {
      setDoodleIdx(Math.floor(Math.random() * 35));
      if (IS_DEMO_SEED_ENABLED) {
        void import('@/data/seed').then((seedMod) => {
          setNotifications(seedMod.getInitialDemoNotifications(true));
          setPosts(seedMod.getInitialDemoPosts(true));
          setFriendNotes(ensureFriendNotesExpiresAt(seedMod.getInitialDemoFriendNotes(true)));
          setDmThreads((prev) =>
            preserveMandatoryOfficialThread({
              filteredThreads: filterOutDemoDmThreads(prev),
              previousThreads: prev,
              uni: uniRef.current,
              officialVerified: officialAccountVerifiedRef.current,
            })
          );
          setKomaProfiles(seedMod.getInitialDemoKomaProfiles(true));
          setKomaThreads(seedMod.getInitialDemoKomaThreads(true));
        });
      }
    }
    hydrateByokFromCache();
    if (typeof window !== 'undefined') {
      try {
        const tutScope = (saved?.email || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        const parsedTut = readCachedJson<unknown[]>(`komanavi_tutorial_done_v1_${tutScope}`, []);
        if (Array.isArray(parsedTut) && parsedTut.length > 0) {
          setTutorialCompletedSteps(parsedTut.filter((x): x is string => typeof x === 'string'));
        }
        const params = new URLSearchParams(window.location.search);
        const friendParam = params.get('add_friend');
        if (friendParam) {
          const parsedFriend = parseFriendInvitePayload(`?add_friend=${friendParam}`);
          if (parsedFriend?.name) {
            const cleanFriend = parsedFriend.name;
            const safeDoodle =
              typeof parsedFriend.doodleIdx === 'number'
                ? parsedFriend.doodleIdx
                : cleanFriend.length % 6;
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
          }
          try {
            const cleaned = new URL(window.location.href);
            cleaned.searchParams.delete('add_friend');
            window.history.replaceState({}, '', `${cleaned.pathname}${cleaned.search}${cleaned.hash}`);
          } catch {
            // ignore URL cleanup failures
          }
        }
        const groupParam = params.get('group');
        if (groupParam && groupParam.trim()) {
          setPendingGroupInviteId(groupParam.trim());
          setActiveChapter(4);
        }
        const miniParam = params.get('mini');
        if (miniParam && miniParam.trim()) {
          setPendingMiniSlug(miniParam.trim().toLowerCase());
          setActiveChapter(0);
        }
      } catch {
        // Ignore query / tutorial restore error
      }
    }
    setHydrated(true);
  }, [
    hydrateByokFromCache,
    setAcademicNoticePush,
    setConveniencePushPrefs,
    setCafeteriaPrefs,
    setAccountRoleMode,
    setActivePlan,
    setBlockedAuthors,
    setBoardDirectory,
    setByokAiProvider,
    setCampusData,
    setCustomPhotoUrl,
    setDailyLikesUsed,
    setDmThreads,
    setDoodleIdx,
    setEmail,
    setExp,
    setFaculty,
    setFirstPeriodReminder,
    setFriendNotes,
    setGraduationSettings,
    setSemesterArchives,
    setHydrated,
    setKomaGenderSelf,
    setKomaProfiles,
    setKomaPurposeBadge,
    setKomaShowFaculty,
    setKomaShowGender,
    setKomaShowGrade,
    setKomaThreads,
    setMapRadiusMeters,
    setMyKonomiCards,
    setMyNote,
    setMyNoteExpiresAt,
    setMyNoteRemaining,
    setMyPhotos,
    setMyPrivateCustomCards,
    setMySpecs,
    setNickname,
    setNotifications,
    setOfficialAccountVerified,
    setPeerDriftPts,
    setPendingGroupInviteId,
    setPermCalendar,
    setPermCamera,
    setPermClipboard,
    setPermLocation,
    setPermMicrophone,
    setPermPush,
    setPermStorage,
    setPlans,
    setPosts,
    setPurchasedLikes,
    setReadNoteIds,
    setSelectedCampus,
    setUni,
    setWelcomePackPurchased,
    setYear,
  ]);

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

  useEffect(() => {
    if (!onboarded || tutorialLiveActive) return;
    syncTimetableWidgetSnapshot({
      universityName: uni,
      faculty,
      activePlan,
      courses: plans[activePlan] ?? [],
    });
  }, [onboarded, tutorialLiveActive, uni, faculty, activePlan, plans]);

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
  const [qaTypingThreadIds, setQaTypingThreadIds] = useState<Record<string, boolean>>({});
  const [qaUnreadPendingThreadIds, setQaUnreadPendingThreadIds] = useState<Record<string, boolean>>({});
  const qaChatTimersRef = useRef<Map<string, number[]>>(new Map());

  const scheduleQaTypingFlow = useCallback(
    (threadKey: string, incomingText: string, replyText: string, onDeliver: () => void) => {
      if (typeof window === 'undefined') return;
      const prevTimers = qaChatTimersRef.current.get(threadKey);
      if (prevTimers) {
        prevTimers.forEach((id) => window.clearTimeout(id));
      }
      setQaUnreadPendingThreadIds((prev) => ({ ...prev, [threadKey]: true }));
      const readMs = computeReadDelayMs(incomingText);
      const typingPauseMs = 260 + Math.round(Math.random() * 240);
      const typingMs = computeTypingDelayMs(replyText);

      const tRead = window.setTimeout(() => {
        setQaUnreadPendingThreadIds((prev) => {
          if (!prev[threadKey]) return prev;
          const next = { ...prev };
          delete next[threadKey];
          return next;
        });
      }, readMs);

      const tStartTyping = window.setTimeout(() => {
        setQaTypingThreadIds((prev) => ({ ...prev, [threadKey]: true }));
      }, readMs + typingPauseMs);

      const tDeliver = window.setTimeout(() => {
        setQaTypingThreadIds((prev) => {
          if (!prev[threadKey]) return prev;
          const next = { ...prev };
          delete next[threadKey];
          return next;
        });
        qaChatTimersRef.current.delete(threadKey);
        onDeliver();
      }, readMs + typingPauseMs + typingMs);

      qaChatTimersRef.current.set(threadKey, [tRead, tStartTyping, tDeliver]);
    },
    []
  );

  useEffect(() => {
    const timersMap = qaChatTimersRef.current;
    return () => {
      timersMap.forEach((list) => list.forEach((id) => window.clearTimeout(id)));
      timersMap.clear();
    };
  }, []);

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

  const uniRef = useRef(uni);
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

  const pendingPersistedRef = useRef<{
    snapshot: import('@/lib/komanaviService').PersistedAppState;
    scope: string | null;
  } | null>(null);
  const persistTimerRef = useRef<number | null>(null);
  const suppressEntryPopupOnLogoutRef = useRef(false);

  const cancelPendingPersistedState = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    pendingPersistedRef.current = null;
  }, []);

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
      setActiveDmId,
      setRemotePlanIds,
      setSemesterArchives,
      setGraduationSettings,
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
      setMyNote,
      setMyNoteRemaining,
      setMyNoteExpiresAt,
      setReadNoteIds,
      setFriendNotes,
      setDmThreads,
      setBlockedAuthors,
      setRemoteNotices,
      setLiveCancelNoticeRows,
      setNotifications,
      setPermLocation,
      setCafeteriaPrefs,
      setConveniencePushPrefs,
      cancelPendingPersistedState,
      saveByokApiKey,
    ]
  );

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

  const flushPendingPersistedState = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const pending = pendingPersistedRef.current;
    if (!pending) return;
    pendingPersistedRef.current = null;
    savePersistedState(pending.snapshot, pending.scope);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingPersistedState();
      }
    };
    const onPageHide = () => {
      flushPendingPersistedState();
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    let removeNativeListeners: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      const pAppState = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) flushPendingPersistedState();
      });
      const pPause = CapacitorApp.addListener('pause', () => {
        flushPendingPersistedState();
      });
      removeNativeListeners = () => {
        void pAppState.then((h) => h.remove()).catch(() => {});
        void pPause.then((h) => h.remove()).catch(() => {});
      };
    }
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      removeNativeListeners?.();
      flushPendingPersistedState();
    };
  }, [flushPendingPersistedState]);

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

  useEffect(() => {
    if (!hydrated) return;
    if (!onboarded && !isGuest && !sessionUserId && !email) {
      return;
    }
    pendingPersistedRef.current = {
      scope: sessionUserId || (isGuest ? 'guest' : email || null),
      snapshot: {
        onboarded,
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
        convenienceNoticePush: conveniencePushPrefs,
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
        activePlan: tourSnapshot.current?.activePlan ?? activePlan,
        plans: tourSnapshot.current?.plans ?? plans,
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
        dmThreads: dmThreads.map((t) => (t.messages.length > 25 ? { ...t, messages: t.messages.slice(-25) } : t)),
        selectedCampus,
        campusData,
        komaProfiles,
        komaThreads: komaThreads.map((t) => (t.messages.length > 25 ? { ...t, messages: t.messages.slice(-25) } : t)),
        myKonomiCards,
        mySpecs,
        myPhotos,
        tutorialSeen,
      },
    };
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      flushPendingPersistedState();
    }, 1500);
    return () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
    };
  }, [
    flushPendingPersistedState,
    hydrated,
    sessionUserId,
    isGuest,
    onboarded,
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
  ]);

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

  const applyPushNavigation = useCallback(
    (payload: PushNavigatePayload) => {
      if (!hydrated || !onboarded) {
        setPendingColdPushPayload(payload);
        return;
      }

      setForegroundPushBanner(null);
      const eventKind = payload.type || payload.kind;

      if (eventKind === 'admin_alert') {
        if (!isAdminUser) return;
        const targetUrl = buildAdminExternalUrl(payload.adminTab ?? 'members');
        if (typeof window !== 'undefined') {
          if (Capacitor.isNativePlatform()) {
            window.open(targetUrl, '_blank', 'noopener,noreferrer');
          } else {
            const tabQuery = payload.adminTab ? `?tab=${encodeURIComponent(payload.adminTab)}` : '';
            window.location.href = `/admin${tabQuery}`;
          }
        }
        return;
      }

      closeAllOverlays();
      setShowNotificationInbox(false);
      setShowRankSheet(false);
      setLegalCenterState(null);
      setCourseSearchOpen(false);
      setShowAttModal(false);
      if (eventKind !== 'support_reply') {
        setShowMyPage(false);
      }

      const targetTab = resolveTargetChapterForPush(payload);
      if (targetTab !== null) {
        switchChapter(targetTab);
      }

      if (payload.postId && (eventKind === 'post_comment' || eventKind === 'post_like')) {
        setActiveDmId(null);
        setPendingBoardPostId(payload.postId);
        if (!posts.some((p) => p.id === payload.postId)) {
          if (sessionUserId) {
            void syncFromSupabase(sessionUserId, uni);
          } else {
            void fetchLiveBoardPosts(getUniversityId(uni)).then((live) => {
              if (live.length > 0) setPosts(live);
            });
          }
        }
        return;
      }

      if (
        payload.groupId &&
        (eventKind === 'group_chat' || eventKind === 'group_join' || eventKind === 'group_event')
      ) {
        setActiveDmId(null);
        setPendingGroupOpenMode(eventKind === 'group_chat' ? 'chat' : 'detail');
        setPendingGroupInviteId(payload.groupId);
        return;
      }

      if (
        eventKind === 'koma_dm' ||
        eventKind === 'koma_match' ||
        eventKind === 'talk_request' ||
        eventKind === 'feed_comment'
      ) {
        setActiveDmId(null);
        setExternalKomaTarget({
          seq: Date.now(),
          kind: eventKind,
          threadId: payload.threadId,
          profileId: payload.profileId,
          postId: payload.postId,
        });
        return;
      }

      if (eventKind === 'support_reply') {
        setActiveDmId(null);
        setFocusMyPageSection('support');
        setShowMyPage(true);
        return;
      }

      if (
        eventKind === 'cancel_notice' ||
        eventKind === 'first_period' ||
        (eventKind === 'schedule' && targetTab === 1)
      ) {
        setActiveDmId(null);
        const derivedCourseName =
          payload.courseName?.trim() ||
          (eventKind === 'cancel_notice' && payload.title?.includes('·')
            ? payload.title.split('·').slice(1).join('·').trim()
            : '');
        setPendingTimetableCourseTarget({
          courseName: derivedCourseName || undefined,
          token: String(Date.now()),
        });
        return;
      }

      const homeNoticeTarget = resolveHomeNoticeDeepLinkForPush(payload);
      if (homeNoticeTarget) {
        setActiveDmId(null);
        setPendingHomeNoticeTarget({
          ...homeNoticeTarget,
          token: String(Date.now()),
        });
        return;
      }

      const rawRoom = payload.roomId || payload.threadId;
      if (rawRoom && (!eventKind || eventKind === 'dm')) {
        const resolvedId = dmTempIdMapRef.current.get(rawRoom) ?? rawRoom;
        setActiveDmId(resolvedId);
        markDmThreadRead(resolvedId);
        if (!dmThreads.some((t) => t.id === resolvedId)) {
          setPendingColdDmRoomId(resolvedId);
          if (sessionUserId) {
            void syncFromSupabase(sessionUserId, uni);
          }
        } else {
          setPendingColdDmRoomId(null);
        }
      }
    },
    [
      hydrated,
      onboarded,
      posts,
      dmThreads,
      sessionUserId,
      isAdminUser,
      uni,
      switchChapter,
      setPendingBoardPostId,
      setPendingGroupInviteId,
      setActiveDmId,
      markDmThreadRead,
      syncFromSupabase,
      setPosts,
      setShowNotificationInbox,
      setShowRankSheet,
      setLegalCenterState,
      setCourseSearchOpen,
      setShowAttModal,
      setShowMyPage,
      setFocusMyPageSection,
    ]
  );

  useEffect(() => {
    setActiveForegroundChatRoom(activeDmId);
  }, [activeDmId]);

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

  useEffect(() => {
    if (!onboarded || isGuest || !sessionUserId || !activeDmId || !UUID_RE.test(activeDmId)) return;
    let cancelled = false;
    let fetching = false;
    let refreshQueued = false;
    const activeThread = dmThreadsRef.current.find((thread) => thread.id === activeDmId);
    let cursorIso = activeThread?.messages.reduce<string | null>((latest, message) => {
      const candidate = message.createdAtIso ?? null;
      return candidate && (!latest || candidate > latest) ? candidate : latest;
    }, null) ?? null;

    const refreshRoomDelta = async () => {
      if (fetching) {
        refreshQueued = true;
        return;
      }
      fetching = true;
      try {
        const [messages, peerReadAtMs] = await Promise.all([
          fetchRemoteDmRoomMessages(activeDmId, sessionUserId, cursorIso),
          fetchRemoteRoomPeerReadAtMs(activeDmId, sessionUserId),
        ]);
        if (cancelled) return;
        if (peerReadAtMs > 0) {
          setDmThreads((previous) =>
            previous.map((thread) =>
              thread.id === activeDmId && peerReadAtMs > (thread.peerLastReadAtMs ?? 0)
                ? { ...thread, peerLastReadAtMs: peerReadAtMs }
                : thread
            )
          );
        }
        if (messages.length === 0) return;
        for (const message of messages) {
          if (message.createdAtIso && (!cursorIso || message.createdAtIso > cursorIso)) {
            cursorIso = message.createdAtIso;
          }
        }
        setDmThreads((previous) => previous.map((thread) => {
          if (thread.id !== activeDmId) return thread;
          const byId = new Map(thread.messages.map((m) => [m.id, m]));
          for (const incoming of messages) {
            const existing = incoming.id ? byId.get(incoming.id) : undefined;
            if (existing) {
              byId.set(incoming.id, { ...existing, ...incoming });
            } else if (incoming.id) {
              byId.set(incoming.id, incoming);
            }
          }
          const merged = dedupeOneTimeSystemMessages(
            sortMessagesChronologically(Array.from(byId.values()))
          );
          const latest = merged[merged.length - 1];
          return { ...thread, messages: merged, unread: false, ...(latest ? { time: latest.time } : {}) };
        }));
        if (messages.some((message) => message.from === 'them')) {
          markDmThreadRead(activeDmId);
        }
      } finally {
        fetching = false;
        if (refreshQueued && !cancelled) {
          refreshQueued = false;
          void refreshRoomDelta();
        }
      }
    };

    const unsubscribe = subscribeRemoteDmRoomMessages(activeDmId, (insertedMsg) => {
        if (cancelled) return;
        if (!insertedMsg) {
          void refreshRoomDelta();
          return;
        }
        if (insertedMsg.createdAtIso && (!cursorIso || insertedMsg.createdAtIso > cursorIso)) {
          cursorIso = insertedMsg.createdAtIso;
        }
        setDmThreads((previous) => {
          let changed = false;
          const next = previous.map((thread) => {
            if (thread.id !== activeDmId) return thread;
            const existingIdx = thread.messages.findIndex((m) => m.id === insertedMsg.id);
            if (
              existingIdx >= 0 &&
              insertedMsg.from === 'me' &&
              thread.messages[existingIdx].deliveryStatus === 'sent'
            ) {
              return thread;
            }
            changed = true;
            const nextList =
              existingIdx >= 0
                ? thread.messages.map((m, i) => (i === existingIdx ? { ...m, ...insertedMsg } : m))
                : [...thread.messages, insertedMsg];
            const merged = dedupeOneTimeSystemMessages(sortMessagesChronologically(nextList));
            const latest = merged[merged.length - 1];
            return { ...thread, messages: merged, unread: false, ...(latest ? { time: latest.time } : {}) };
          });
          return changed ? next : previous;
        });
        if (insertedMsg.from === 'them') {
          markDmThreadRead(activeDmId);
        }
      },
      (readerId, readAtMs) => {
        if (cancelled || readerId === sessionUserId) return;
        setDmThreads((previous) =>
          previous.map((thread) =>
            thread.id === activeDmId && readAtMs > (thread.peerLastReadAtMs ?? 0)
              ? { ...thread, peerLastReadAtMs: readAtMs }
              : thread
          )
        );
      },
      sessionUserId
    );
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshRoomDelta();
    };
    document.addEventListener('visibilitychange', onVisibility);
    void refreshRoomDelta();
    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeDmId, isGuest, markDmThreadRead, onboarded, sessionUserId, setDmThreads]);

  useEffect(() => {
    if (isGuest || !onboarded || !sessionUserId || !UUID_RE.test(sessionUserId) || !isSupabaseConfigured || !supabase) {
      return;
    }
    const client = supabase;
    let active = true;
    const refreshIncoming = () => {
      void fetchIncomingIcebreakerRequests(sessionUserId).then((items) => {
        if (active) setIncomingIcebreakerRequests(items);
      });
    };
    refreshIncoming();
    const channel = client
      .channel(`komanavi-icebreakers-${sessionUserId}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'campus_icebreaker_requests',
          filter: `recipient_id=eq.${sessionUserId}`,
        },
        refreshIncoming
      )
      .subscribe();
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [isGuest, onboarded, sessionUserId]);

  useEffect(() => {
    if (!hydrated || !onboarded || !pendingColdPushPayload) return;
    const queued = pendingColdPushPayload;
    setPendingColdPushPayload(null);
    applyPushNavigation(queued);
  }, [hydrated, onboarded, pendingColdPushPayload, applyPushNavigation]);

  useEffect(() => {
    if (!pendingColdDmRoomId) return;
    const matched = dmThreads.find((t) => t.id === pendingColdDmRoomId);
    if (matched) {
      setActiveDmId(matched.id);
      markDmThreadRead(matched.id);
      setPendingColdDmRoomId(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingColdDmRoomId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [pendingColdDmRoomId, dmThreads, setActiveDmId, markDmThreadRead]);

  const applyPushNavigationRef = useRef(applyPushNavigation);
  applyPushNavigationRef.current = applyPushNavigation;

  useEffect(() => {
    ensureNativePushChannel();
    const initialQueued = consumePendingPushNavigation();
    if (initialQueued) {
      applyPushNavigationRef.current(initialQueued);
    }

    const onForegroundPush = (ev: Event) => {
      const custom = ev as CustomEvent<Partial<PushNavigatePayload>>;
      const detail = custom.detail ?? {};
      const payload = parsePushNavigatePayload(detail, detail.title, detail.body);
      if (payload.title || payload.body) {
        setForegroundPushBanner(payload);
      }
    };
    const onPushNavigate = (ev: Event) => {
      consumePendingPushNavigation();
      const custom = ev as CustomEvent<Partial<PushNavigatePayload>>;
      const detail = custom.detail ?? {};
      const payload = parsePushNavigatePayload(detail, detail.title, detail.body);
      applyPushNavigationRef.current(payload);
    };
    window.addEventListener('komanavi-foreground-push', onForegroundPush);
    window.addEventListener('komanavi-push-navigate', onPushNavigate);
    return () => {
      window.removeEventListener('komanavi-foreground-push', onForegroundPush);
      window.removeEventListener('komanavi-push-navigate', onPushNavigate);
    };
  }, []);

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

  const handleAddSingleCourse = (course: Omit<TimetableCourse, 'id'>, targetPlan: PlanCode = activePlan) => {
    const tempId = `tc_${crypto.randomUUID()}`;
    const existingList = plans[targetPlan] ?? [];
    const remainingOnDay = existingList.filter((x) => !courseSlotsOverlap(x, course));
    const candidateColor = normalizeTimetableColorIdx(course.colorIdx);
    const assignedColor =
      !course.colorLocked && hasTimetableColorConflict(remainingOnDay, { ...course, colorIdx: candidateColor })
        ? pickDistinctDayColor(remainingOnDay, course.day, [], {
            period: course.period,
            spanPeriods: course.spanPeriods,
            seedKey: course.name,
          })
        : candidateColor;
    const newCourse: TimetableCourse = { ...course, colorIdx: assignedColor, id: tempId };
    setPlans((prev) => ({
      ...prev,
      [targetPlan]: [...(prev[targetPlan] ?? []).filter((x) => !courseSlotsOverlap(x, course)), newCourse],
    }));
    const remotePlanId = remotePlanIds[targetPlan];
    if (!tutorialLiveRef.current && sessionUserId && remotePlanId) {
      void addRemoteTimetableCourse(remotePlanId, newCourse).then((created) => {
        if (!created) return;
        setPlans((prev) => ({
          ...prev,
          [targetPlan]: (prev[targetPlan] ?? []).map((c) =>
            c.id === tempId
              ? { ...c, id: created.id, ...(created.remoteSlotIds ? { remoteSlotIds: created.remoteSlotIds } : {}) }
              : c
          ),
        }));
      });
    } else if (!tutorialLiveRef.current && sessionUserId && isSupabaseConfigured && !remotePlanId) {
      void ensureRemoteTimetablePlanId({
        userId: sessionUserId,
        uni,
        planCode: targetPlan,
      }).then((resolvedId) => {
        if (!resolvedId) return;
        setRemotePlanIds((prev) => (prev[targetPlan] === resolvedId ? prev : { ...prev, [targetPlan]: resolvedId }));
        void addRemoteTimetableCourse(resolvedId, newCourse).then((created) => {
          if (!created) return;
          setPlans((prev) => ({
            ...prev,
            [targetPlan]: (prev[targetPlan] ?? []).map((c) =>
              c.id === tempId
                ? { ...c, id: created.id, ...(created.remoteSlotIds ? { remoteSlotIds: created.remoteSlotIds } : {}) }
                : c
            ),
          }));
        });
      });
    }
    return tempId;
  };

  const handleApplyScheduleNoticePayload = (payload: ScheduleNoticeApplyPayload) => {
    const targetPlan = payload.planCode;
    if (targetPlan !== activePlan) {
      setActivePlan(targetPlan);
    }

    if (payload.mode === 'create_new' && payload.newCourse) {
      const nextStatus: TimetableCourse['status'] =
        payload.action === 'cancelled' || payload.action === 'makeup' ? payload.action : 'normal';
      const existingList = plans[targetPlan] ?? [];
      const newCourseInput: Omit<TimetableCourse, 'id'> = {
        day: payload.newCourse.day,
        period: payload.newCourse.period,
        name: payload.newCourse.name,
        room: payload.newCourse.room || '未定',
        prof: '担当教員',
        credits: 2,
        colorIdx: pickDistinctDayColor(existingList, payload.newCourse.day, [], {
          period: payload.newCourse.period,
          seedKey: payload.newCourse.name,
        }),
        grade: 'A+',
        absences: 0,
        examInfo: '期末試験・レポート',
        status: nextStatus,
        ...(payload.newCourse.sourceUrl ? { syllabusUrl: payload.newCourse.sourceUrl } : {}),
        reviews: [],
      };
      handleAddSingleCourse(newCourseInput, targetPlan);
      setScheduleNoticeDraft(null);
      if (payload.closeDmOnApply) setActiveDmId(null);
      switchChapter(1);
      return;
    }

    const currentCourses = plans[targetPlan] ?? [];
    const targetCourse = currentCourses.find((c) => c.id === payload.courseId);
    if (!targetCourse) {
      showToast('対象の講義がありません');
      return;
    }

    const patch = buildScheduleNoticeCoursePatch({
      course: targetCourse,
      action: payload.action,
      roomInput: payload.room,
    });
    const updatedCourse: TimetableCourse = { ...targetCourse, ...patch };

    setPlans((prev) => ({
      ...prev,
      [targetPlan]: (prev[targetPlan] ?? []).map((c) => (c.id === targetCourse.id ? updatedCourse : c)),
    }));

    if (!tutorialLiveRef.current && sessionUserId) {
      const targetIds = (targetCourse.remoteSlotIds ?? [targetCourse.id]).filter((id) => UUID_RE.test(id));
      if (targetIds.length > 0) {
        void updateRemoteTimetableCourse(targetIds, patch);
      } else {
        const remotePlanId = remotePlanIds[targetPlan];
        if (remotePlanId) {
          void addRemoteTimetableCourse(remotePlanId, updatedCourse).then((created) => {
            if (!created) return;
            setPlans((prev) => ({
              ...prev,
              [targetPlan]: (prev[targetPlan] ?? []).map((c) =>
                c.id === targetCourse.id
                  ? {
                      ...c,
                      id: created.id,
                      ...(created.remoteSlotIds ? { remoteSlotIds: created.remoteSlotIds } : {}),
                    }
                  : c
              ),
            }));
          });
        }
      }
    }

    setScheduleNoticeDraft(null);
    if (payload.closeDmOnApply) setActiveDmId(null);
    switchChapter(1);
  };

  const importingPlanRef = useRef(false);
  const importContextRef = useRef({ uni, sessionUserId, activePlan });
  importContextRef.current = { uni, sessionUserId, activePlan };

  const handleReplaceActivePlanCourses = useCallback(
    async (
      imported: Omit<TimetableCourse, 'id'>[],
      matchedCatalogItems?: import('@/data/courseCatalog').CourseCatalogItem[]
    ): Promise<boolean> => {
      if (importingPlanRef.current) return false;
      importingPlanRef.current = true;
      try {
        const targetPlan = activePlan;
        const stamped: TimetableCourse[] = imported.map((course) => ({ ...course, id: `imp_${crypto.randomUUID()}` }));
        const tour = tourSnapshot.current;
        const localResult = await atomicReplaceTimetablePlan({ plans, activePlan: targetPlan, nextCourses: stamped });
        if (tourSnapshot.current !== tour) return false;
        if (!localResult.ok) {
          showToast(localResult.error ?? '時間割の内容を確認してください');
          return false;
        }

        if (tutorialLiveActive) {
          setPlans((previous) => ({ ...previous, [targetPlan]: stamped }));
          return true;
        }

        let savedCourses = stamped;
        if (sessionUserId && isSupabaseConfigured && !showTutorial) {
          const planId =
            remotePlanIds[targetPlan] ??
            (await ensureRemoteTimetablePlanId({
              userId: sessionUserId,
              uni,
              planCode: targetPlan,
            }));
          if (!planId) {
            showToast('時間割を同期できませんでした。もう一度試してください');
            return false;
          }
          if (planId !== remotePlanIds[targetPlan]) {
            setRemotePlanIds((prev) => (prev[targetPlan] === planId ? prev : { ...prev, [targetPlan]: planId }));
          }
          const result = await replaceRemoteTimetablePlanAtomic({
            planId,
            nextCourses: stamped,
            userId: sessionUserId,
            uni,
            planCode: targetPlan,
          });
          if (!result.ok) {
            showToast(result.error);
            return false;
          }
          if (result.resolvedPlanId && result.resolvedPlanId !== planId) {
            setRemotePlanIds((prev) => ({ ...prev, [targetPlan]: result.resolvedPlanId }));
          }
          savedCourses = stamped.map((course) => applySyncedPlanSlotIds(course, result.idBySlot));
        }

        const current = importContextRef.current;
        if (current.uni !== uni || current.sessionUserId !== sessionUserId) return false;
        if (matchedCatalogItems && matchedCatalogItems.length > 0) {
          setCourseCatalog((previous) => {
            const existing = new Set(previous.map((course) => `${course.courseCode.trim().toUpperCase()}|${course.professor}`));
            const additions = matchedCatalogItems.filter((item) => {
              const key = `${item.courseCode.trim().toUpperCase()}|${item.professor}`;
              if (existing.has(key)) return false;
              existing.add(key);
              return true;
            });
            return additions.length ? [...previous, ...additions] : previous;
          });
        }
        setPlans((previous) => ({ ...previous, [targetPlan]: savedCourses }));
        if (current.activePlan === targetPlan) {
          syncTimetableWidgetSnapshot({ universityName: uni, activePlan: targetPlan, courses: savedCourses });
        }
        return true;
      } finally {
        importingPlanRef.current = false;
      }
    },
    [activePlan, plans, uni, remotePlanIds, sessionUserId, showToast, showTutorial, tutorialLiveActive, applySyncedPlanSlotIds, setCourseCatalog, setPlans, setRemotePlanIds]
  );

  const handleAddCourseReview = (
    courseCode: string,
    review: {
      overall: number;
      easiness: number;
      fulfillment: number;
      workload: number;
      attendance: string;
      examFormat: string;
      comment: string;
    },
    options?: { persistedRemotely?: boolean }
  ) => {
    const communityRank = formatCommunityRankLabel(exp, uni, peerDriftPts);
    setCourseCatalog((prev) =>
      prev.map((c) => {
        if (c.courseCode !== courseCode && c.title !== courseCode) return c;
        const nextReviews = [
          {
            id: `cr_${Date.now()}`,
            authorLabel: `匿名 · ${communityRank}`,
            authorUserId: sessionUserId ?? undefined,
            isMine: true,
            overall: review.overall,
            easiness: review.easiness,
            fulfillment: review.fulfillment,
            workload: review.workload,
            attendance: review.attendance,
            examFormat: review.examFormat,
            comment: review.comment,
            createdAt: 'たった今',
          },
          ...c.userReviews,
        ];
        const avgOverall = nextReviews.reduce((s, r) => s + r.overall, 0) / nextReviews.length;
        const avgEasy = nextReviews.reduce((s, r) => s + r.easiness, 0) / nextReviews.length;
        const avgFulfillment = nextReviews.reduce((s, r) => s + (r.fulfillment ?? r.overall), 0) / nextReviews.length;
        const avgWorkload = nextReviews.reduce((s, r) => s + (r.workload ?? r.easiness), 0) / nextReviews.length;
        return {
          ...c,
          overallRating: Number(avgOverall.toFixed(1)),
          easinessRating: Number(avgEasy.toFixed(1)),
          fulfillmentRating: Number(avgFulfillment.toFixed(1)),
          workloadRating: Number(avgWorkload.toFixed(1)),
          userReviews: nextReviews,
        };
      })
    );
    if (sessionUserId && !options?.persistedRemotely) {
      const matched = courseCatalog.find((c) => c.courseCode === courseCode || c.title === courseCode) as
        | (CourseCatalogItem & { id?: string })
        | undefined;
      void submitRemoteCourseReview({
        uni,
        courseId: matched?.id,
        userId: sessionUserId,
        overall: review.overall,
        easiness: review.easiness,
        fulfillment: review.fulfillment,
        workload: review.workload,
        attendance: review.attendance,
        examFormat: review.examFormat,
        comment: review.comment,
      }).then((res) => {
        if (!res.ok) showToast(res.error || 'レビューを保存できませんでした');
      });
    }
  };

  const handleDeleteCourseReview = (courseCode: string, reviewId: string) => {
    setCourseCatalog((prev) =>
      prev.map((c) => {
        if (c.courseCode !== courseCode && c.title !== courseCode) return c;
        const nextReviews = c.userReviews.filter((r) => r.id !== reviewId);
        if (nextReviews.length === c.userReviews.length) return c;
        if (nextReviews.length === 0) {
          return { ...c, userReviews: [] };
        }
        const avgOverall = nextReviews.reduce((s, r) => s + r.overall, 0) / nextReviews.length;
        const avgEasy = nextReviews.reduce((s, r) => s + r.easiness, 0) / nextReviews.length;
        const avgFulfillment = nextReviews.reduce((s, r) => s + (r.fulfillment ?? r.overall), 0) / nextReviews.length;
        const avgWorkload = nextReviews.reduce((s, r) => s + (r.workload ?? r.easiness), 0) / nextReviews.length;
        return {
          ...c,
          overallRating: Number(avgOverall.toFixed(1)),
          easinessRating: Number(avgEasy.toFixed(1)),
          fulfillmentRating: Number(avgFulfillment.toFixed(1)),
          workloadRating: Number(avgWorkload.toFixed(1)),
          userReviews: nextReviews,
        };
      })
    );
    if (sessionUserId && UUID_RE.test(reviewId)) {
      void deleteRemoteCourseReview(reviewId, sessionUserId).then((ok) => {
        if (!ok) enqueueOfflineMutation(offlineQueueScope, 'delete_course_review', { reviewId });
      });
    }
  };

  const handleUpdateCourseTips = useCallback(
    (
      courseCode: string,
      aiStudyTips: string[],
      attribution?: string,
      extra?: {
        summaryJp?: string;
        tags?: string[];
        sampleReview?: string;
        modelName?: string;
        qualityTier?: 'standard' | 'high';
        billingSource?: 'cache' | 'server' | 'byok';
      }
    ) => {
      const existing = courseCatalog.find((c) => c.courseCode === courseCode || c.title === courseCode);
      setCourseCatalog((prev) =>
        prev.map((c) =>
          c.courseCode === courseCode || c.title === courseCode
            ? {
                ...c,
                aiStudyTips,
                ...(extra?.summaryJp ? { summary: { ...c.summary, jp: extra.summaryJp } } : {}),
                ...(extra?.tags && extra.tags.length > 0 ? { tags: extra.tags } : {}),
                ...(extra?.sampleReview ? { sampleReview: extra.sampleReview } : {}),
                ...(extra?.modelName ? { aiModelUsed: extra.modelName } : {}),
                ...(extra?.qualityTier ? { aiQualityTier: extra.qualityTier } : {}),
                ...(attribution
                  ? { copyrightSafeNotice: attribution, lastAiSyncedAt: 'たった今 公開更新済' }
                  : {}),
              }
            : c
        )
      );
      if (aiStudyTips.length >= 8) {
        const resolvedSource: 'user-byok' | 'app-gemini' =
          extra?.billingSource === 'byok' || (extra?.billingSource !== 'server' && byokGeminiKey.trim())
            ? 'user-byok'
            : 'app-gemini';
        saveCourseAiTipToLocalCache(
          existing?.universityName || uni,
          existing?.courseCode || courseCode,
          {
            summaryJp: extra?.summaryJp || existing?.summary.jp || '',
            tags: extra?.tags && extra.tags.length > 0 ? extra.tags : existing?.tags || [],
            aiStudyTips,
            ...(extra?.sampleReview || existing?.sampleReview
              ? { sampleReview: extra?.sampleReview || existing?.sampleReview }
              : {}),
            modelName: extra?.modelName ?? existing?.aiModelUsed,
            qualityTier: extra?.qualityTier ?? existing?.aiQualityTier,
            attribution:
              attribution ||
              (resolvedSource === 'user-byok'
                ? '自分のGeminiキーで生成・保存済'
                : 'KomaNavi AI解析'),
            source: resolvedSource,
            updatedAt: new Date().toISOString(),
          }
        );
      }
    },
    [courseCatalog, uni, byokGeminiKey, setCourseCatalog]
  );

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
            onUploadPhoto={(url) => {
              const previousPhotoUrl = customPhotoUrl;
              setCustomPhotoUrl(url);
              if (sessionUserId) void uploadImageToBucket('avatars', sessionUserId, url, 'profile').then((publicUrl) => {
                if (!publicUrl) {
                  setCustomPhotoUrl(previousPhotoUrl);
                  return showToast(consumeLastMediaBlockMessage() || 'プロフィール写真の同期に失敗しました');
                }
                setCustomPhotoUrl(publicUrl);
                void saveRemoteIdentityProfile({ nickname, avatarType: 'photo', customPhotoUrl: publicUrl, doodleIdx })
                  .then((result) => { if (!result.ok) showToast(result.error || 'プロフィール写真を同期できませんでした'); })
                  .catch(() => showToast('プロフィール写真を同期できませんでした'));
              });
            }}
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
            onComplete={() => {
              setOnboarded(true);
              requestTutorialIntro('signup');
              setAppInstallAnchorIso(new Date().toISOString());
              const mappedCamp = resolveCampusForFaculty(uni, faculty, Object.keys(campusData), year);
              if (mappedCamp && campusData[mappedCamp]) {
                setSelectedCampus(mappedCamp);
              }
              if (IS_DEMO_SEED_ENABLED && !sessionUserId && isMasterEmail) {
                void import('@/data/seed').then((seedMod) => {
                  setPosts((prev) => (prev.length > 0 ? prev : seedMod.getInitialDemoPosts(true)));
                  setFriendNotes((prev) => (prev.length > 0 ? prev : ensureFriendNotesExpiresAt(seedMod.getInitialDemoFriendNotes(true))));
                  setKomaProfiles((prev) => (prev.length > 0 ? prev : seedMod.getInitialDemoKomaProfiles(true)));
                  setKomaThreads((prev) => (prev.length > 0 ? prev : seedMod.getInitialDemoKomaThreads(true)));
                });
                setCampusData((prev) => {
                  const totalPins = Object.values(prev).reduce((sum, entry) => sum + (entry.pins?.length ?? 0), 0);
                  return totalPins > 0 ? prev : buildCampusDataForUniversity(uni, true);
                });
              }
              void (async () => {
                const latestUid =
                  (isSupabaseConfigured && supabase
                    ? (await supabase.auth.getUser().catch(() => null))?.data?.user?.id
                    : null) || sessionUserId;
                if (latestUid) {
                  if (latestUid !== sessionUserId) setSessionUserId(latestUid);
                  let resolvedAvatarUrl = customPhotoUrl;
                  let resolvedAvatarType: 'photo' | 'doodle' = customPhotoUrl ? 'photo' : 'doodle';
                  if (customPhotoUrl && customPhotoUrl.startsWith('data:')) {
                    const uploadedUrl = await uploadImageToBucket('avatars', latestUid, customPhotoUrl, 'profile').catch(() => null);
                    if (uploadedUrl) {
                      resolvedAvatarUrl = uploadedUrl;
                      setCustomPhotoUrl(uploadedUrl);
                    } else {
                      resolvedAvatarUrl = null;
                      resolvedAvatarType = 'doodle';
                      showToast('プロフィール画像のアップロードに失敗しました。あとからマイページで再設定できます');
                    }
                  }
                  const latestAcc = userAccountStore.getState();
                  const signupUni = latestAcc.uni;
                  const signupNickname = latestAcc.nickname;
                  const signupFaculty = latestAcc.faculty;
                  const signupYear = latestAcc.year ? normalizeGradeForUni(latestAcc.year, signupUni) : '';
                  const signupDoodle = latestAcc.doodleIdx;
                  if (signupYear && signupYear !== latestAcc.year) {
                    setYear(signupYear);
                  }
                  void upsertRemoteProfile({
                    uni: signupUni,
                    nickname: signupNickname,
                    faculty: signupFaculty,
                    year: signupYear,
                    doodleIdx: signupDoodle,
                    permLocation,
                    permPush,
                  }).then(async (res) => {
                    if (!res.ok) return showToast(res.error || 'プロフィール同期に失敗しました');
                    remoteUserRowExistsRef.current = true;
                    const identity = await saveRemoteIdentityProfile({
                      nickname: signupNickname,
                      avatarType: resolvedAvatarType,
                      customPhotoUrl: resolvedAvatarUrl,
                      doodleIdx: signupDoodle,
                    });
                    if (!identity.ok) showToast(identity.error || 'プロフィール同期に失敗しました');
                    else void syncFromSupabase(latestUid, signupUni);
                  }).catch(() => showToast('プロフィールを同期できませんでした'));
                }
              })();
            }}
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
                  onMessageFleaSeller={async (post) => {
                    if (isGuest) {
                      requireAuthGate(
                        '出品者へのメッセージには在学生認証（.ac.jp）が必要です。',
                        '在学生認証が必要です'
                      );
                      return false;
                    }
                    if (post.isMine) {
                      showToast('自分の出品にはメッセージできません');
                      return false;
                    }
                    if (sessionUserId && UUID_RE.test(post.id)) {
                      const res = await openOrCreateFleaMarketDmRemote(post.id);
                      if (!res.ok || !res.roomId) {
                        const errMap: Record<string, string> = {
                          FLEA_SELF_POST: '自分の出品にはメッセージできません',
                          FLEA_POST_COMPLETED: 'この出品は取引完了しています',
                          FLEA_USER_BLOCKED: 'ブロック中のユーザーとはメッセージできません',
                          FLEA_POST_NOT_FOUND: '出品が見つかりませんでした',
                        };
                        const errKey = Object.keys(errMap).find((k) => (res.error ?? '').includes(k));
                        showToast(errKey ? errMap[errKey] : 'チャットを開始できませんでした');
                        return false;
                      }
                      const roomId = res.roomId;
                      if (dmPrefsRef.current.deleted.includes(roomId)) {
                        saveDmThreadPrefs(
                          sessionUserId,
                          removeDeletedThreadPrefs(dmPrefsRef.current, [roomId])
                        );
                      }
                      const sellerName = res.sellerName || (post.anon ? 'フリマ出品者' : post.author);
                      const sellerDoodle = res.sellerDoodle ?? 0;
                      const nowIso = new Date().toISOString();
                      setDmThreads((prev) => {
                        if (prev.some((t) => t.id === roomId)) return prev;
                        return [
                          {
                            id: roomId,
                            ...(res.sellerId ? { profileId: res.sellerId } : {}),
                            category: '友だち' as const,
                            name: sellerName,
                            sub: `フリマ: ${post.title}`,
                            doodleIdx: sellerDoodle,
                            unread: false,
                            time: 'たった今',
                            lastMessageAt: nowIso,
                            ...(res.sellerId
                              ? {
                                  members: [
                                    {
                                      id: res.sellerId,
                                      name: sellerName,
                                      sub: `フリマ: ${post.title}`,
                                      doodleIdx: sellerDoodle,
                                      ...(res.sellerAvatarUrl ? { avatarUrl: res.sellerAvatarUrl } : {}),
                                      role: 'member' as const,
                                    },
                                  ],
                                }
                              : {}),
                            messages: res.created
                              ? [
                                  {
                                    id: `flea_sys_${roomId}`,
                                    from: 'system' as const,
                                    systemKind: 'room_created' as const,
                                    text: `フリマ「${post.title.slice(0, 32)}」についてトークを開始しました`,
                                    time: 'たった今',
                                    createdAtIso: nowIso,
                                  },
                                ]
                              : [],
                          },
                          ...prev,
                        ];
                      });
                      markDmThreadRead(roomId);
                      setActiveDmId(roomId);
                      switchChapter(2);
                      window.setTimeout(() => setActiveDmId(roomId), 160);
                      return true;
                    }

                    // Local / QA fallback for non-UUID Flea posts
                    const localRoomId = `dm_flea_${post.id}`;
                    const sellerName = post.anon ? 'フリマ出品者' : post.author;
                    const nowIso = new Date().toISOString();
                    setDmThreads((prev) => {
                      if (prev.some((t) => t.id === localRoomId)) return prev;
                      return [
                        {
                          id: localRoomId,
                          category: '友だち' as const,
                          name: sellerName,
                          sub: `フリマ: ${post.title}`,
                          doodleIdx: (sellerName.length * 5) % 35,
                          unread: false,
                          time: 'たった今',
                          lastMessageAt: nowIso,
                          messages: [
                            {
                              id: `flea_sys_${Date.now()}`,
                              from: 'system' as const,
                              systemKind: 'room_created' as const,
                              text: `フリマ「${post.title.slice(0, 32)}」についてトークを開始しました`,
                              time: 'たった今',
                              createdAtIso: nowIso,
                            },
                          ],
                        },
                        ...prev,
                      ];
                    });
                    markDmThreadRead(localRoomId);
                    setActiveDmId(localRoomId);
                    switchChapter(2);
                    window.setTimeout(() => setActiveDmId(localRoomId), 160);
                    return true;
                  }}
                  onBlockAuthor={(authorLabel, meta) => {
                    if (!sessionUserId) {
                      if (IS_DEMO_SEED_ENABLED && !isGuest) {
                        if (meta?.isAnon || authorLabel === '匿名') {
                          if (meta?.postId) {
                            const targetId = meta.postId;
                            setBlockedAnonPostIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
                          }
                          return;
                        }
                        const localKey = meta?.authorId || authorLabel;
                        setBlockedAuthors((prev) => (prev.includes(localKey) ? prev : [...prev, localKey]));
                        return;
                      }
                      showToast('ログイン状態を確認できません。再ログインしてからブロックしてください。');
                      return;
                    }
                    if (meta?.isAnon || authorLabel === '匿名') {
                      const targetPostId = meta?.postId;
                      if (!targetPostId) return;
                      const captureUid = sessionUserId;
                      setBlockedAnonPostIds((prev) => (prev.includes(targetPostId) ? prev : [...prev, targetPostId]));
                      if (UUID_RE.test(targetPostId)) {
                        void blockPostAuthorRemote(targetPostId)
                          .then(async () => {
                            if (sessionUserIdRef.current !== captureUid) return;
                            const latestBlocked = await fetchBlockedAuthorsRemote(captureUid);
                            if (sessionUserIdRef.current === captureUid && latestBlocked.length > 0) {
                              setBlockedAuthors((prev) => Array.from(new Set([...prev, ...latestBlocked])));
                            }
                          })
                          .catch((error) => {
                            setBlockedAnonPostIds((prev) => prev.filter((id) => id !== targetPostId));
                            showToast(error instanceof Error ? error.message : 'ブロックを保存できませんでした');
                          });
                      }
                      return;
                    }
                    const blockKey = meta?.authorId && UUID_RE.test(meta.authorId) ? meta.authorId : authorLabel;
                    setBlockedAuthors((prev) => (prev.includes(blockKey) ? prev : [...prev, blockKey]));
                    void blockAuthorRemote(
                      sessionUserId,
                      getUniversityId(uni),
                      authorLabel,
                      meta?.authorId ?? undefined
                    ).catch((error) => {
                      setBlockedAuthors((prev) => prev.filter((label) => label !== blockKey));
                      showToast(error instanceof Error ? error.message : 'ブロックを保存できませんでした');
                    });
                  }}
                  onUnblockAuthor={async (authorKey) => {
                    let removed = false;
                    setBlockedAuthors((prev) => {
                      removed = prev.includes(authorKey);
                      return prev.filter((id) => id !== authorKey);
                    });
                    if (!sessionUserId) return true;
                    const ok = await unblockUserRemote(authorKey, sessionUserId);
                    if (!ok) {
                      if (removed) {
                        setBlockedAuthors((prev) => (prev.includes(authorKey) ? prev : [...prev, authorKey]));
                      }
                      showToast('ブロック解除に失敗しました。もう一度試してください');
                      return false;
                    }
                    return true;
                  }}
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
                  onSelectBoardFromDrawer={(name) => {
                    setBoardDirectory((prev) => {
                      const idx = prev.findIndex((b) => b.name === name);
                      if (idx <= 0) return prev;
                      const copy = [...prev];
                      const [moved] = copy.splice(idx, 1);
                      copy.unshift(moved);
                      return copy;
                    });
                  }}
                  onToggleBoardFav={(id) => {
                    if (typeof window !== 'undefined') {
                      try {
                        window.localStorage.setItem('komanavi_board_fav_touched_v1', '1');
                      } catch {}
                    }
                    const target = boardDirectory.find((b) => b.id === id);
                    const nextFav = target ? !target.fav : true;
                    setBoardDirectory((prev) => {
                      if (prev.some((b) => b.id === id)) {
                        return prev.map((b) => (b.id === id ? { ...b, fav: nextFav } : b));
                      }
                      const fallbackName = id.startsWith('official_')
                        ? id.slice('official_'.length)
                        : id.startsWith('board_')
                          ? id.slice('board_'.length)
                          : '';
                      if (!fallbackName) return prev;
                      return [
                        ...prev,
                        {
                          id,
                          name: fallbackName,
                          minor: !(OFFICIAL_BOARDS as readonly string[]).includes(fallbackName),
                          fav: nextFav,
                        },
                      ];
                    });
                    if (sessionUserId && UUID_RE.test(id)) {
                      void setRemoteBoardFavorite(sessionUserId, id, nextFav);
                    }
                  }}
                  onCreateMiniBoard={(name, meta?: MiniBoardMetaRecord) => {
                    const tempId = meta?.boardId || `bm_${Date.now()}`;
                    setBoardDirectory((prev) => [
                      {
                        id: tempId,
                        name,
                        minor: true,
                        fav: true,
                        ...(meta ? {
                          slug: meta.slug,
                          description: meta.description,
                          category: meta.category,
                          visibility: meta.visibility,
                          memberOnly: meta.memberOnly,
                          privateMemberView: meta.privateMemberView,
                          managerId: meta.managerId,
                          managerName: meta.managerName,
                          createdAt: meta.createdAt,
                        } : {}),
                      },
                      ...prev.filter((b) => b.name !== name),
                    ]);
                    setExp((v) => v + 15);
                    if (sessionUserId) {
                      void createRemoteMinorBoard(uni, sessionUserId, name, meta?.slug).then((created) => {
                        if (!created) return;
                        setBoardDirectory((prev) => prev.map((b) => (b.id === tempId ? { ...b, ...created } : b)));
                      });
                    }
                  }}
                  onSubmitMiniBoardRequest={(appRecord) => {
                    void submitSupportTicket({
                      userId: sessionUserId,
                      uni,
                      email: email || null,
                      category: 'feature',
                      subject: `[ミニ板開設] ${appRecord.name} (/mini/${appRecord.slug})`,
                      detail: encodeMiniBoardTicketDetail(appRecord),
                    });
                  }}
                  onRenameMiniBoard={(oldName, newName) => {
                    setBoardDirectory((prev) =>
                      prev.map((b) => (b.name === oldName ? { ...b, name: newName } : b))
                    );
                    setPosts((prev) =>
                      prev.map((p) => (p.board === oldName ? { ...p, board: newName } : p))
                    );
                  }}
                  onTogglePostLike={(id) => {
                    const existing = posts.find((p) => p.id === id);
                    const nextLiked = existing ? !existing.liked : true;
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== id) return p;
                        if (nextLiked) setExp((v) => v + 2);
                        return { ...p, liked: nextLiked, likes: Math.max(0, p.likes + (nextLiked ? 1 : -1)) };
                      })
                    );
                    if (sessionUserId && UUID_RE.test(id)) {
                      void setRemotePostLike(id, sessionUserId, nextLiked);
                    }
                  }}
                  onCycleFleaStatus={(postId) => {
                    const target = posts.find((p) => p.id === postId);
                    if (!target || !target.isMine) return;
                    const prevStatus = target.fleaStatus ?? '募集中';
                    const nextFlea = cycleFleaPostStatus(prevStatus);
                    setPosts((prev) =>
                      prev.map((p) => (p.id === postId ? { ...p, fleaStatus: nextFlea } : p))
                    );
                    if (sessionUserId && UUID_RE.test(postId)) {
                      void updatePostFleaStatusRemote(postId, nextFlea).then((ok) => {
                        if (ok) return;
                        setPosts((prev) =>
                          prev.map((p) => (p.id === postId ? { ...p, fleaStatus: prevStatus } : p))
                        );
                        showToast('ステータスを更新できませんでした');
                      });
                    }
                  }}
                  onReportPost={(id) => {
                    const previousPost = posts.find((post) => post.id === id);
                    if (previousPost?.isMine) return;
                    if (!sessionUserId) {
                      showToast('ログイン状態を確認できません。再ログインしてから通報してください。');
                      return;
                    }
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== id || p.reportedByMe || p.isMine) return p;
                        const nextRep = p.reports + 1;
                        const blinded = nextRep >= 3;
                        return { ...p, reportedByMe: true, reports: nextRep, blinded };
                      })
                    );
                    if (UUID_RE.test(id)) {
                      void submitRemotePostReport(id, sessionUserId).then((res) => {
                        if (!res) throw new Error('通報を保存できませんでした。再試行してください。');
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.id === id ? { ...p, reports: res.reportCount, blinded: res.blinded } : p
                          )
                        );
                      }).catch((error) => {
                        setPosts((prev) => prev.map((post) => post.id === id ? {
                          ...post,
                          reportedByMe: previousPost?.reportedByMe ?? false,
                          reports: previousPost?.reports ?? Math.max(0, post.reports - 1),
                          blinded: previousPost?.blinded ?? false,
                        } : post));
                        showToast(error instanceof Error ? error.message : '通報を保存できませんでした。もう一度試してください');
                      });
                    }
                  }}
                  onOpenPostView={(postId) => {
                    setPosts((prev) =>
                      prev.map((p) => (p.id === postId ? { ...p, views: (p.views ?? p.likes * 10 + p.comments.length * 14) + 1 } : p))
                    );
                  }}
                  onVoteComment={(postId, commentId, dir) => {
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== postId) return p;
                        return {
                          ...p,
                          comments: p.comments.map((c) => {
                            if (c.id !== commentId) return c;
                            const prevVote = c.myVote ?? null;
                            let up = c.upvotes ?? 0;
                            let down = c.downvotes ?? 0;
                            if (prevVote === 'up') up = Math.max(0, up - 1);
                            if (prevVote === 'down') down = Math.max(0, down - 1);
                            const nextVote = prevVote === dir ? null : dir;
                            if (nextVote === 'up') up += 1;
                            if (nextVote === 'down') down += 1;
                            return { ...c, upvotes: up, downvotes: down, myVote: nextVote };
                          }),
                        };
                      })
                    );
                  }}
                  onAddComment={(postId, text, replyToLabel) => {
                    if (!sessionUserId && isGuest) {
                      requireAuthGate(
                        '掲示板へのコメントには在学生認証（.ac.jp）が必要です。',
                        '在学生認証が必要です'
                      );
                      return;
                    }
                    const tempId = `c_${Date.now()}`;
                    const formattedBody = replyToLabel ? `@${replyToLabel} ${text}` : text;
                    const myRankLabel = formatCommunityRankLabel(exp, uni, peerDriftPts);
                    const targetPost = posts.find((x) => x.id === postId);
                    const nowIso = new Date().toISOString();
                    // Compute OP/anonymous index synchronously from current posts snapshot
                    // before calling setPosts (avoids React 19 batched updater mutation race).
                    const computedIsOp = Boolean(targetPost?.isMine);
                    const prevMyAnonIndex = targetPost?.myAnonIndex;
                    const maxAnon = (targetPost?.comments ?? []).reduce(
                      (mx, c) => Math.max(mx, c.anonNum ?? 0),
                      0
                    );
                    const computedAnonNum = computedIsOp ? undefined : (prevMyAnonIndex ?? maxAnon + 1);
                    const computedLabel = computedIsOp ? '匿名 · 主' : `匿名${computedAnonNum}`;
                    const remoteAnonLabel = computedIsOp ? '主' : computedLabel;
                    const captureUserId = sessionUserId;
                    if (targetPost && !targetPost.isMine) {
                      setNotifications((prev) => [
                        {
                          id: `notif_comment_${Date.now()}`,
                          kind: 'reply',
                          title: `「${targetPost.board}」の投稿にコメントしました`,
                          body: text.slice(0, 60),
                          time: 'たった今',
                          createdAtIso: nowIso,
                          read: true,
                          targetTab: 0,
                          targetPostId: postId,
                        },
                        ...prev.slice(0, 29),
                      ]);
                    }
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== postId) return p;
                        if (computedIsOp) {
                          return {
                            ...p,
                            comments: [
                              ...p.comments,
                              {
                                id: tempId,
                                author: '匿名 · 主',
                                authorRankBadge: myRankLabel,
                                isOp: true,
                                isMine: true,
                                ...(replyToLabel ? { replyToLabel } : {}),
                                text,
                                time: 'たった今',
                                createdAtIso: nowIso,
                              },
                            ],
                          };
                        }
                        return {
                          ...p,
                          myAnonIndex: computedAnonNum,
                          comments: [
                            ...p.comments,
                            {
                              id: tempId,
                              author: computedLabel,
                              authorRankBadge: myRankLabel,
                              anonNum: computedAnonNum,
                              isMine: true,
                              ...(replyToLabel ? { replyToLabel } : {}),
                              text,
                              time: 'たった今',
                              createdAtIso: nowIso,
                            },
                          ],
                        };
                      })
                    );
                    setExp((v) => v + 5);
                    if (captureUserId && UUID_RE.test(postId)) {
                      const rollbackOptimisticComment = () => {
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.id === postId
                              ? {
                                  ...p,
                                  myAnonIndex: prevMyAnonIndex,
                                  comments: p.comments.filter((c) => c.id !== tempId),
                                }
                              : p
                          )
                        );
                        setExp((v) => Math.max(0, v - 5));
                        if (sessionUserIdRef.current === captureUserId) {
                          showToast('コメントを送信できませんでした。もう一度試してください');
                        }
                      };
                      void addRemotePostComment({
                        postId,
                        userId: captureUserId,
                        isAnonymous: true,
                        anonLabel: remoteAnonLabel,
                        body: formattedBody,
                      })
                        .then((created) => {
                          if (!created || sessionUserIdRef.current !== captureUserId) {
                            rollbackOptimisticComment();
                            return;
                          }
                          setPosts((prev) =>
                            prev.map((p) =>
                              p.id === postId
                                ? {
                                    ...p,
                                    comments: p.comments.map((c) =>
                                      c.id === tempId ? { ...c, id: created.id } : c
                                    ),
                                  }
                                : p
                            )
                          );
                        })
                        .catch(() => {
                          rollbackOptimisticComment();
                        });
                    } else if (
                      shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) &&
                      !UUID_RE.test(postId) &&
                      !tutorialLiveRef.current &&
                      targetPost &&
                      !targetPost.isMine
                    ) {
                      window.setTimeout(() => {
                        const sim = generateQaBoardComment(
                          targetPost.title,
                          text,
                          false,
                          targetPost.comments
                        );
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.id === postId
                              ? {
                                  ...p,
                                  comments: [
                                    ...p.comments,
                                    {
                                      id: `c_qa_${Date.now()}`,
                                      author: sim.isOp ? '主' : (sim.replyAuthor || `匿名${p.comments.length + 1}`),
                                      authorRankBadge: sim.isOp ? targetPost.authorRankBadge : (sim.replyBadge || 'Lv.8 3回生'),
                                      isOp: sim.isOp,
                                      text: sim.text,
                                      time: 'たった今',
                                      createdAtIso: new Date().toISOString(),
                                      upvotes: 1,
                                      downvotes: 0,
                                    },
                                  ],
                                }
                              : p
                          )
                        );
                        setNotifications((prev) => [
                          {
                            id: `notif_qa_c_${Date.now()}`,
                            kind: 'reply',
                            title: `「${targetPost.title.slice(0, 18)}…」に${sim.isOp ? '主' : (sim.replyAuthor || '学内メンバー')}から返信`,
                            body: sim.text.slice(0, 60),
                            time: 'たった今',
                            createdAtIso: new Date().toISOString(),
                            read: false,
                            targetTab: 0,
                            targetPostId: postId,
                          },
                          ...prev.slice(0, 29),
                        ]);
                      }, computeBoardReplyDelayMs());
                    }
                  }}
                  onCreatePost={async (board, anon, title, body, fleaSpot, media, fleaSpotCoords) => {
                    if (userStrikes >= 3) {
                      showToast('規約違反の警告が3回に達したため、一時的に投稿できません');
                      return false;
                    }
                    const rankLabel = formatCommunityRankLabel(exp, uni, peerDriftPts);
                    const tempId = `p_${Date.now()}`;
                    const postCreatedIso = new Date().toISOString();
                    const cleanImages = media?.images && media.images.length > 0 ? media.images : undefined;
                    const cleanEmbedUrl = media?.embedUrl ?? null;
                    const cleanCourseTag = media?.courseTag?.trim() || undefined;
                    const isFleaBoard = board === 'フリマ・譲ります';
                    const resolvedFleaSpot = isFleaBoard ? (fleaSpot?.trim() || '正門前') : undefined;
                    const resolvedFleaCoords = isFleaBoard ? (fleaSpotCoords ?? null) : null;
                    const resolvedFleaPrice =
                      isFleaBoard && typeof media?.fleaPrice === 'number' && Number.isFinite(media.fleaPrice) && media.fleaPrice >= 0
                        ? Math.floor(media.fleaPrice)
                        : null;
                    const effectiveAnon = !sessionUserId && isGuest ? true : anon;
                    if (!sessionUserId && isGuest) {
                      requireAuthGate(
                        isFleaBoard
                          ? 'フリマ・譲りますの利用には在学生認証（.ac.jp）が必要です。'
                          : '掲示板への投稿には在学生認証（.ac.jp）が必要です。',
                        '在学生認証が必要です'
                      );
                      return false;
                    }
                    const targetBoard = boardDirectory.find((b) => b.name === board);
                    if (sessionUserId && isSupabaseConfigured && !allowQaLocalDemo && (!targetBoard || !UUID_RE.test(targetBoard.id))) {
                      return false;
                    }
                    const shouldPersistRemote = Boolean(sessionUserId && targetBoard && UUID_RE.test(targetBoard.id));
                    const captureUserId = sessionUserId;
                    setPosts((prev) => [
                      {
                        id: tempId,
                        board,
                        author: effectiveAnon ? '匿名' : `${nickname || (isGuest ? 'ゲストユーザー' : 'ゲスト')}`,
                        authorRankBadge: rankLabel,
                        isObOg: accountRoleMode === 'obog',
                        anon: effectiveAnon,
                        isMine: true,
                        time: 'たった今',
                        createdAtIso: postCreatedIso,
                        createdMinutesAgo: 0,
                        title,
                        body,
                        ...(cleanCourseTag ? { courseTag: cleanCourseTag } : {}),
                        ...(cleanImages ? { images: cleanImages } : {}),
                        ...(cleanEmbedUrl ? { embedUrl: cleanEmbedUrl } : {}),
                        likes: 0,
                        liked: false,
                        reports: 0,
                        reportedByMe: false,
                        blinded: false,
                        hidden: false,
                        ...(isFleaBoard
                          ? {
                              fleaStatus: '募集中' as const,
                              fleaSpot: resolvedFleaSpot ?? '正門前',
                              ...(resolvedFleaCoords ? { fleaSpotCoords: resolvedFleaCoords } : {}),
                              ...(resolvedFleaPrice !== null ? { fleaPrice: resolvedFleaPrice } : {}),
                            }
                          : {}),
                        comments: [],
                      },
                      ...prev.filter((post) => post.id !== tempId),
                    ]);
                    let resolvedQaPostId = tempId;
                    setExp((v) => v + 20);
                    if (shouldPersistRemote && captureUserId && targetBoard) {
                      let created: { id: string } | null = null;
                      try {
                        created = await createRemotePost({
                          uni,
                          userId: captureUserId,
                          boardId: targetBoard.id,
                          isAnonymous: anon,
                          title,
                          body,
                          ...(cleanCourseTag ? { courseTag: cleanCourseTag } : {}),
                          images: cleanImages,
                          embedUrl: cleanEmbedUrl,
                          ...(isFleaBoard
                            ? {
                                fleaStatus: '募集中' as const,
                                fleaSpot: resolvedFleaSpot ?? '正門前',
                                fleaSpotCoords: resolvedFleaCoords,
                                fleaPrice: resolvedFleaPrice,
                              }
                            : {}),
                        });
                      } catch {
                        created = null;
                      }
                      if (!created || sessionUserIdRef.current !== captureUserId) {
                        setPosts((prev) => prev.filter((post) => post.id !== tempId));
                        setExp((v) => Math.max(0, v - 20));
                        if (sessionUserIdRef.current === captureUserId) {
                          showToast('投稿を保存できませんでした。もう一度試してください');
                        }
                        return false;
                      }
                      const createdId = created.id;
                      resolvedQaPostId = createdId;
                      setPosts((prev) => {
                        const hasDup = prev.some((post) => post.id === createdId);
                        if (hasDup) return prev.filter((post) => post.id !== tempId);
                        return prev.map((post) => (post.id === tempId ? { ...post, id: createdId } : post));
                      });
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(
                          new CustomEvent('komanavi-post-id-resolved', {
                            detail: { tempId, realId: createdId },
                          })
                        );
                      }
                    }

                    if (shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) && !tutorialLiveRef.current) {
                      window.setTimeout(() => {
                        setPosts((prev) =>
                          prev.map((p) => (p.id === resolvedQaPostId || p.id === tempId ? { ...p, likes: p.likes + 1 } : p))
                        );
                      }, 1800 + Math.round(Math.random() * 900));
                      const delay1 = computeBoardReplyDelayMs();
                      window.setTimeout(() => {
                        const sim = generateQaBoardComment(title, body, true, []);
                        const c1 = {
                          id: `c_qa_${Date.now()}`,
                          author: '匿名1',
                          authorRankBadge: sim.replyBadge || 'Lv.9 4回生',
                          anonNum: 1,
                          text: sim.text,
                          time: 'たった今',
                          createdAtIso: new Date().toISOString(),
                          upvotes: 1,
                          downvotes: 0,
                        };
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.id === resolvedQaPostId || p.id === tempId
                              ? {
                                  ...p,
                                  likes: p.likes + 1,
                                  comments: [...p.comments, c1],
                                }
                              : p
                          )
                        );
                        setNotifications((prev) => [
                          {
                            id: `notif_qa_post_${Date.now()}`,
                            kind: 'reply',
                            title: `投稿「${title.slice(0, 18)}」にコメントがつきました`,
                            body: sim.text.slice(0, 60),
                            time: 'たった今',
                            createdAtIso: new Date().toISOString(),
                            read: false,
                            targetTab: 0,
                            targetPostId: resolvedQaPostId,
                          },
                          ...prev.slice(0, 29),
                        ]);
                        // Second peer joins the thread naturally a few seconds later
                        window.setTimeout(() => {
                          const sim2 = generateQaBoardComment(title, sim.text, true, [c1]);
                          setPosts((prev) =>
                            prev.map((p) =>
                              p.id === resolvedQaPostId || p.id === tempId
                                ? {
                                    ...p,
                                    likes: p.likes + 1,
                                    comments: [
                                      ...p.comments,
                                      {
                                        id: `c_qa2_${Date.now()}`,
                                        author: '匿名2',
                                        authorRankBadge: sim2.replyBadge || 'Lv.8 3回生',
                                        anonNum: 2,
                                        text: sim2.text,
                                        time: 'たった今',
                                        createdAtIso: new Date().toISOString(),
                                        upvotes: 1,
                                        downvotes: 0,
                                      },
                                    ],
                                  }
                                : p
                            )
                          );
                        }, computeBoardReplyDelayMs() + 1200);
                      }, delay1);
                    }
                    return true;
                  }}
                  onHidePost={(id) => {
                    const nextHidden = hiddenPostIdsRef.current.includes(id)
                      ? hiddenPostIdsRef.current
                      : [...hiddenPostIdsRef.current, id];
                    hiddenPostIdsRef.current = nextHidden;
                    setHiddenPostIds(nextHidden);
                    saveHiddenPostIds(hiddenPostsScope, nextHidden);
                    setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, hidden: true } : p)));
                  }}
                  onDeletePost={(postId) => {
                    const targetPost = posts.find((p) => p.id === postId);
                    const orphanAssetIds = (targetPost?.images ?? [])
                      .map((img) => img.assetId)
                      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
                    setPosts((prev) => prev.filter((p) => p.id !== postId));
                    if (sessionUserId && UUID_RE.test(postId)) {
                      void deleteRemotePost(postId, sessionUserId).then((ok) => {
                        if (ok) {
                          for (const assetId of orphanAssetIds) {
                            void markUploadedMediaAssetDeleted(assetId);
                          }
                          return;
                        }
                        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                          enqueueOfflineMutation(offlineQueueScope, 'delete_post', {
                            postId,
                            assetIds: orphanAssetIds,
                          });
                          return;
                        }
                        if (targetPost) {
                          setPosts((prev) => (prev.some((p) => p.id === postId) ? prev : [targetPost, ...prev]));
                        }
                        showToast('投稿を削除できませんでした');
                      });
                    } else if (!sessionUserId && isGuest && UUID_RE.test(postId)) {
                      void deleteGuestBoardPost(postId).then((ok) => {
                        if (!ok) {
                          if (targetPost) {
                            setPosts((prev) => (prev.some((p) => p.id === postId) ? prev : [targetPost, ...prev]));
                          }
                          showToast('投稿を削除できませんでした');
                        }
                      });
                    } else {
                      for (const assetId of orphanAssetIds) {
                        void markUploadedMediaAssetDeleted(assetId);
                      }
                    }
                  }}
                  onDeleteComment={(postId, commentId) => {
                    const targetPost = posts.find((p) => p.id === postId);
                    const targetComment = targetPost?.comments.find((c) => c.id === commentId);
                    setPosts((prev) =>
                      prev.map((p) =>
                        p.id === postId
                          ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
                          : p
                      )
                    );
                    if (sessionUserId && UUID_RE.test(commentId)) {
                      void deleteRemotePostComment(commentId, sessionUserId).then((ok) => {
                        if (ok) {
                          return;
                        }
                        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                          enqueueOfflineMutation(offlineQueueScope, 'delete_comment', { commentId });
                          return;
                        }
                        if (targetComment) {
                          setPosts((prev) =>
                            prev.map((p) =>
                              p.id === postId && !p.comments.some((c) => c.id === commentId)
                                ? { ...p, comments: [...p.comments, targetComment] }
                                : p
                            )
                          );
                        }
                        showToast('コメントを削除できませんでした');
                      });
                    } else if (!sessionUserId && isGuest && UUID_RE.test(commentId)) {
                      void deleteGuestBoardComment(postId, commentId).then((ok) => {
                        if (!ok && targetComment) {
                          setPosts((prev) =>
                            prev.map((p) =>
                              p.id === postId && !p.comments.some((c) => c.id === commentId)
                                ? { ...p, comments: [...p.comments, targetComment] }
                                : p
                            )
                          );
                          showToast('コメントを削除できませんでした');
                        }
                      });
                    }
                  }}
                  onRestoreHiddenPosts={() => {
                    hiddenPostIdsRef.current = [];
                    setHiddenPostIds([]);
                    saveHiddenPostIds(hiddenPostsScope, []);
                    setPosts((prev) => prev.map((p) => ({ ...p, hidden: false })));
                  }}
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
                  onSaveSemesterArchive={(semesterLabel) => {
                    const currentCourses = plans[activePlan] ?? [];
                    if (currentCourses.length === 0) return;
                    const semCode = getCurrentSemester();
                    const rec = buildSemesterArchiveSnapshot({
                      semesterCode: semCode,
                      semesterLabel,
                      courses: currentCourses,
                      gpaScale: graduationSettings.gpaScale,
                    });
                    setSemesterArchives((prev) => upsertSemesterArchive(prev, rec));
                    setGraduationSettings((prev) =>
                      prev.lastActiveSemester === semCode ? prev : { ...prev, lastActiveSemester: semCode }
                    );
                    showToast(`${rec.semesterLabel}（${rec.earnedCredits}単位）を累計に反映しました`);
                  }}
                  onDeleteSemesterArchive={(archiveId) => {
                    setSemesterArchives((prev) => prev.filter((item) => item.id !== archiveId));
                  }}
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
                  onSelectPlan={setActivePlan}
                  remoteSynced={remoteSynced}
                  onImportCourses={handleReplaceActivePlanCourses}
                  onSwapCourses={(firstId, firstPatch, secondId, secondPatch) => {
                    const targetPlan = activePlan;
                    const nextList = (plans[targetPlan] ?? []).map((c) => {
                      if (c.id === firstId) return { ...c, ...firstPatch };
                      if (c.id === secondId) return { ...c, ...secondPatch };
                      return c;
                    });
                    setPlans((prev) => ({
                      ...prev,
                      [targetPlan]: prev[targetPlan].map((c) => {
                        if (c.id === firstId) return { ...c, ...firstPatch };
                        if (c.id === secondId) return { ...c, ...secondPatch };
                        return c;
                      }),
                    }));
                    if (!tutorialLiveRef.current && sessionUserId && isSupabaseConfigured) {
                      void syncPlanCoursesToRemote(targetPlan, nextList);
                    }
                  }}
                  onUpdateCourse={(courseId, patch) => {
                    const currentCourse = (plans[activePlan] ?? []).find((c) => c.id === courseId);
                    const nextList = (plans[activePlan] ?? []).map((c) =>
                      c.id === courseId ? { ...c, ...patch } : c
                    );
                    setPlans((prev) => ({
                      ...prev,
                      [activePlan]: prev[activePlan].map((c) => (c.id === courseId ? { ...c, ...patch } : c)),
                    }));
                    const slotChanged =
                      patch.day !== undefined || patch.period !== undefined || patch.spanPeriods !== undefined;
                    const ids = (currentCourse?.remoteSlotIds ?? [courseId]).filter((id) => UUID_RE.test(id));
                    if (!tutorialLiveRef.current && sessionUserId && isSupabaseConfigured && slotChanged) {
                      const targetPlan = activePlan;
                      const planId = remotePlanIdsRef.current[targetPlan] ?? remotePlanIds[targetPlan];
                      if (planId) {
                        void replaceRemoteTimetablePlanAtomic({
                          planId,
                          nextCourses: nextList,
                          userId: sessionUserId,
                          uni,
                          planCode: targetPlan,
                        }).then((result) => {
                          if (!result.ok) {
                            showToast(result.error);
                            return;
                          }
                          if (result.resolvedPlanId && result.resolvedPlanId !== remotePlanIdsRef.current[targetPlan]) {
                            setRemotePlanIds((prev) => ({ ...prev, [targetPlan]: result.resolvedPlanId }));
                          }
                          setPlans((prev) => ({
                            ...prev,
                            [targetPlan]: prev[targetPlan].map((course) =>
                              applySyncedPlanSlotIds(course, result.idBySlot)
                            ),
                          }));
                        });
                      }
                    } else if (!tutorialLiveRef.current && sessionUserId && UUID_RE.test(courseId)) {
                      void updateRemoteTimetableCourse(ids.length > 1 ? ids : courseId, patch);
                    }
                  }}
                  onAddReview={(courseId, text) => {
                    setPlans((prev) => ({
                      ...prev,
                      [activePlan]: prev[activePlan].map((c) =>
                        c.id === courseId ? { ...c, reviews: [...c.reviews, text] } : c
                      ),
                    }));
                  }}
                  onDeleteCourse={(courseId) => {
                    const targetCourse = (plans[activePlan] ?? []).find((c) => c.id === courseId);
                    const ids = (targetCourse?.remoteSlotIds ?? [courseId]).filter((id) => UUID_RE.test(id));
                    setPlans((prev) => ({
                      ...prev,
                      [activePlan]: prev[activePlan].filter((c) => c.id !== courseId),
                    }));
                    if (!tutorialLiveRef.current && sessionUserId && UUID_RE.test(courseId)) {
                      void deleteRemoteTimetableCourse(ids.length > 1 ? ids : courseId);
                    }
                  }}
                  onAddCourse={handleAddSingleCourse}
                  onUpdateGraduationSettings={(patch) =>
                    setGraduationSettings((prev) => ({ ...prev, ...patch }))
                  }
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
                  onBlockUser={async (blockedId, blockedName) => {
                    if (!sessionUserId) throw new Error('ログイン状態を確認できません。再ログインしてください。');
                    await blockAuthorRemote(sessionUserId, getUniversityId(uni), blockedName, blockedId);
                    setBlockedAuthors((prev) => prev.includes(blockedId) ? prev : [...prev, blockedId]);
                  }}
                  onCreateThread={(payload: {
                    clientTempId?: string;
                    category: '友だち' | 'サークル';
                    name: string;
                    sub?: string;
                    doodleIdx?: number;
                    circleBadge?: CircleBadgeConfig | null;
                    members?: DmThreadMember[];
                    initialMessage?: string;
                    initialExtra?: Partial<ChatMessage>;
                  }) => {
                    const cleanName = payload.name.trim();
                    const initText = payload.initialMessage?.trim() ?? '';
                    const hasAttachment = Boolean(payload.initialExtra?.mediaUrl || payload.initialExtra?.fileName);
                    const hasInitialMsg = Boolean(initText || hasAttachment);
                    if (!cleanName) return Promise.resolve(null);
                    const primaryMemberId = payload.members?.[0]?.id;
                    if (
                      tutorialLiveRef.current ||
                      isTutorialDemoDmThread({
                        id: payload.clientTempId || '',
                        name: cleanName,
                        sub: payload.sub || '',
                        profileId: primaryMemberId,
                        members: payload.members,
                      })
                    ) {
                      return Promise.resolve(null);
                    }
                    const existing =
                      payload.category === '友だち'
                        ? dmThreadsRef.current.find(
                            (t) =>
                              t.category === '友だち' &&
                              ((payload.clientTempId && t.clientTempId === payload.clientTempId) ||
                                t.name === cleanName ||
                                (primaryMemberId &&
                                  (t.profileId === primaryMemberId ||
                                    t.members?.some((m) => m.id === primaryMemberId))))
                          )
                        : undefined;
                    if (existing) {
                      markDmThreadRead(existing.id);
                      setActiveDmId(existing.id);
                      if (hasInitialMsg) {
                        const existingRoomId = dmTempIdMapRef.current.get(existing.id) ?? existing.id;
                        const sendText = initText || 'メディアを送信しました';
                        const msgId =
                          payload.initialExtra?.id && UUID_RE.test(payload.initialExtra.id)
                            ? payload.initialExtra.id
                            : generateClientMessageUuid();
                        const sentIso = new Date().toISOString();
                        const isRemote = Boolean(sessionUserId && UUID_RE.test(existingRoomId));
                        setDmThreads((prev) =>
                          prev.map((t) =>
                            t.id === existing.id || t.id === existingRoomId
                              ? {
                                  ...t,
                                  unread: false,
                                  time: 'たった今',
                                  lastMessageAt: sentIso,
                                  messages: [
                                    ...t.messages,
                                    {
                                      id: msgId,
                                      from: 'me',
                                      text: sendText,
                                      time: 'たった今',
                                      createdAtIso: sentIso,
                                      deliveryStatus: isRemote ? 'sending' : 'sent',
                                      ...(payload.initialExtra ?? {}),
                                    },
                                  ],
                                }
                              : t
                          )
                        );
                        if (isRemote && sessionUserId) {
                          return sendRemoteDmMessage(existingRoomId, sessionUserId, sendText, {
                            ...(payload.initialExtra ?? {}),
                            id: msgId,
                          }).then((res) => {
                            setDmThreads((prev) =>
                              prev.map((t) =>
                                t.id === existing.id || t.id === existingRoomId
                                  ? {
                                      ...t,
                                      messages: t.messages.map((m) =>
                                        m.id === msgId
                                          ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
                                          : m
                                      ),
                                    }
                                  : t
                              )
                            );
                            if (!res.ok && res.error) showToast(`送信同期に失敗しました: ${res.error}`);
                            return { threadId: existing.id, remoteRoomId: existingRoomId, messageSent: res.ok };
                          });
                        }
                      }
                      const resolvedExisting = dmTempIdMapRef.current.get(existing.id) ?? existing.id;
                      return Promise.resolve({
                        threadId: existing.id,
                        remoteRoomId: UUID_RE.test(resolvedExisting) ? resolvedExisting : null,
                        messageSent: true,
                      });
                    }
                    const stamp = Date.now();
                    const tempId = payload.clientTempId || `dm_custom_${stamp}`;
                    const sysIso = new Date(stamp - (hasInitialMsg ? 1 : 0)).toISOString();
                    const msgIso = new Date(stamp).toISOString();
                    const myNick = (nickname || 'あなた').trim();
                    // KakaoTalk parity: Group/Circle chats show a creation system banner from the start;
                    // 1:1 DMs start cleanly without injecting a post-message "joined" banner.
                    const sysMsg: ChatMessage | null =
                      payload.category === 'サークル'
                        ? {
                            id: generateClientMessageUuid(),
                            from: 'system',
                            sysKind: 'create',
                            actorName: myNick,
                            text: buildChatSystemEventText('create', myNick, cleanName),
                            time: 'たった今',
                            createdAtIso: sysIso,
                          }
                        : null;
                    const memberUuids = (payload.members ?? [])
                      .map((m) => m.id)
                      .filter((id) => UUID_RE.test(id));
                    const useRemoteRoom = Boolean(
                      sessionUserId &&
                        UUID_RE.test(sessionUserId) &&
                        (!IS_DEMO_SEED_ENABLED || memberUuids.length > 0)
                    );
                    const initMsgUuid =
                      payload.initialExtra?.id && UUID_RE.test(payload.initialExtra.id)
                        ? payload.initialExtra.id
                        : generateClientMessageUuid();
                    const initialMessages: ChatMessage[] = [
                      ...(sysMsg ? [sysMsg] : []),
                      ...(hasInitialMsg
                        ? [
                            {
                              id: initMsgUuid,
                              from: 'me' as const,
                              text: initText || 'メディアを送信しました',
                              time: 'たった今',
                              createdAtIso: msgIso,
                              deliveryStatus: (useRemoteRoom ? 'sending' : 'sent') as 'sending' | 'sent',
                              ...(payload.initialExtra ?? {}),
                            },
                          ]
                        : []),
                    ];
                    setDmThreads((prev) => [
                      {
                        id: tempId,
                        clientTempId: tempId,
                        ...(payload.category === '友だち' && payload.members?.length === 1 && payload.members[0]?.id
                          ? { profileId: payload.members[0].id }
                          : {}),
                        category: payload.category,
                        name: cleanName,
                        sub:
                          payload.sub?.trim() ||
                          payload.circleBadge?.label ||
                          (payload.category === 'サークル' ? 'グループチャット' : '友だち'),
                        doodleIdx: payload.doodleIdx ?? (cleanName.length * 3) % 35,
                        unread: false,
                        time: 'たった今',
                        lastMessageAt: msgIso,
                        circleBadge: payload.circleBadge ?? null,
                        members: payload.members,
                        managerNames: payload.category === 'サークル' ? [myNick] : undefined,
                        messages: initialMessages,
                      },
                      ...prev,
                    ]);
                    setActiveDmId(tempId);
                    if (useRemoteRoom && sessionUserId) {
                      let msgSentOk = true;
                      const roomPromise = createRemoteChatRoom({
                        universityId: getUniversityId(uni),
                        creatorId: sessionUserId,
                        roomType: payload.category === 'サークル' ? 'circle' : 'friend',
                        title: cleanName,
                        circleBadge: payload.circleBadge,
                        memberUserIds: memberUuids,
                        ...(sysMsg ? { initialSystemId: sysMsg.id, initialSystemText: sysMsg.text } : {}),
                        ...(hasInitialMsg
                          ? {
                              initialMessage: initText || 'メディアを送信しました',
                              initialExtra: { ...(payload.initialExtra ?? {}), id: initMsgUuid },
                            }
                          : {}),
                      }).then((res) => {
                        if (!res.ok || !res.roomId) {
                          msgSentOk = false;
                          if (res.error) showToast(`リモート同期待機中: ${res.error}`);
                          if (hasInitialMsg) {
                            setDmThreads((prev) =>
                              prev.map((t) =>
                                t.id === tempId
                                  ? {
                                      ...t,
                                      messages: t.messages.map((m) =>
                                        m.id === initMsgUuid ? { ...m, deliveryStatus: 'failed' as const } : m
                                      ),
                                    }
                                  : t
                              )
                            );
                          }
                          return null;
                        }
                        const rid = res.roomId;
                        msgSentOk = res.messageSent !== false;
                        dmTempIdMapRef.current.set(tempId, rid);
                        if (dmPrefsRef.current.deleted.includes(rid) || dmPrefsRef.current.deleted.includes(tempId)) {
                          saveDmThreadPrefs(
                            sessionUserId,
                            removeDeletedThreadPrefs(dmPrefsRef.current, [rid, tempId])
                          );
                        }
                        markDmThreadRead(rid);
                        setDmThreads((prev) =>
                          prev.map((t) =>
                            t.id === tempId
                              ? {
                                  ...t,
                                  id: rid,
                                  clientTempId: t.clientTempId ?? tempId,
                                  messages: hasInitialMsg
                                    ? t.messages.map((m) =>
                                        m.id === initMsgUuid
                                          ? { ...m, deliveryStatus: msgSentOk ? ('sent' as const) : ('failed' as const) }
                                          : m
                                      )
                                    : t.messages,
                                }
                              : t
                          )
                        );
                        setActiveDmId((cur) => (cur === tempId ? rid : cur));
                        if (!msgSentOk && res.error) {
                          showToast(`送信同期に失敗しました: ${res.error}`);
                        }
                        return rid;
                      }).finally(() => {
                        pendingDmCreationRef.current.delete(tempId);
                      });
                      pendingDmCreationRef.current.set(tempId, roomPromise);
                      return roomPromise.then((rid) => ({
                        threadId: rid ?? tempId,
                        remoteRoomId: rid,
                        messageSent: Boolean(rid && msgSentOk),
                      }));
                    } else if (
                      shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) &&
                      !tutorialLiveRef.current &&
                      initText
                    ) {
                      const replyText = generateQaDmReply(cleanName, initText, payload.category);
                      scheduleQaTypingFlow(tempId, initText, replyText, () => {
                        const replyIso = new Date().toISOString();
                        const isViewing = activeDmIdRef.current === tempId;
                        setDmThreads((prev) =>
                          prev.map((t) =>
                            t.id === tempId
                              ? {
                                  ...t,
                                  unread: !isViewing,
                                  time: 'たった今',
                                  lastMessageAt: replyIso,
                                  messages: [
                                    ...t.messages,
                                    {
                                      id: `dm_qa_${Date.now()}`,
                                      from: 'them',
                                      text: replyText,
                                      time: 'たった今',
                                      createdAtIso: replyIso,
                                    },
                                  ],
                                }
                              : t
                          )
                        );
                      });
                    }
                    return Promise.resolve({ threadId: tempId, remoteRoomId: null, messageSent: true });
                  }}
                  onDeleteThread={(threadId) => {
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const target = dmThreads.find((t) => t.id === threadId || t.id === resolvedThreadId);
                    if (target && isMandatoryUniversityNoticeThread(target)) {
                      showToast('大学の教務・学事通知は削除できません（長押しで通知オフ可能）');
                      return;
                    }
                    const nextDeletedPrefs = addDeletedThreadPref(
                      addDeletedThreadPref(dmPrefsRef.current, resolvedThreadId),
                      threadId
                    );
                    saveDmThreadPrefs(sessionUserId, nextDeletedPrefs);
                    markDmThreadRead(threadId);
                    setDmThreads((prev) => prev.filter((t) => t.id !== threadId && t.id !== resolvedThreadId));
                    if (activeDmId === threadId || activeDmId === resolvedThreadId) setActiveDmId(null);
                    if (sessionUserId && UUID_RE.test(resolvedThreadId)) {
                      void leaveRemoteChatRoom(resolvedThreadId, sessionUserId);
                    }
                  }}
                  onLeaveThread={(threadId) => {
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const target = dmThreads.find((t) => t.id === threadId || t.id === resolvedThreadId);
                    if (!target) return;
                    if (isMandatoryUniversityNoticeThread(target)) {
                      showToast('大学の教務・学事通知からは退出できません');
                      return;
                    }
                    const isGroupCircle = target.category === 'サークル';
                    const myNick = (nickname || 'あなた').trim();
                    const nowIso = new Date().toISOString();
                    saveDmThreadPrefs(
                      sessionUserId,
                      addDeletedThreadPref(
                        addDeletedThreadPref(dmPrefsRef.current, resolvedThreadId),
                        threadId
                      )
                    );
                    markDmThreadRead(threadId);
                    setDmThreads((prev) =>
                      prev
                        .map((t) =>
                          t.id === threadId || t.id === resolvedThreadId
                            ? {
                                ...t,
                                members: (t.members ?? []).filter((m) => m.name !== myNick),
                                messages: isGroupCircle
                                  ? [
                                      ...t.messages,
                                      {
                                        id: generateClientMessageUuid(),
                                        from: 'system' as const,
                                        sysKind: 'leave' as const,
                                        actorName: myNick,
                                        text: buildChatSystemEventText('leave', myNick, 'dm'),
                                        time: 'たった今',
                                        createdAtIso: nowIso,
                                      },
                                    ]
                                  : t.messages,
                              }
                            : t
                        )
                        .filter((t) => t.id !== threadId && t.id !== resolvedThreadId)
                    );
                    if (activeDmId === threadId || activeDmId === resolvedThreadId) setActiveDmId(null);
                    if (sessionUserId && UUID_RE.test(resolvedThreadId)) {
                      if (isGroupCircle) {
                        void sendRemoteDmSystemEvent({
                          roomId: resolvedThreadId,
                          senderId: sessionUserId,
                          kind: 'leave',
                          actorName: myNick,
                          detail: 'dm',
                        }).finally(() => {
                          void leaveRemoteChatRoom(resolvedThreadId, sessionUserId);
                        });
                      } else {
                        void leaveRemoteChatRoom(resolvedThreadId, sessionUserId);
                      }
                    }
                  }}
                  onRenameThread={(threadId, nextName) => {
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const clean = nextName.trim();
                    if (!clean) return;
                    const myNick = (nickname || 'あなた').trim();
                    const sysMsgId = generateClientMessageUuid();
                    const renameText = buildChatSystemEventText('rename', myNick, clean);
                    const nowIso = new Date().toISOString();
                    setDmThreads((prev) =>
                      prev.map((t) =>
                        t.id === threadId || t.id === resolvedThreadId
                          ? {
                              ...t,
                              name: clean,
                              category: t.category === '公式・通知' ? '公式・通知' : 'サークル',
                              messages: [
                                ...t.messages,
                                {
                                  id: sysMsgId,
                                  from: 'system' as const,
                                  sysKind: 'rename' as const,
                                  actorName: myNick,
                                  text: renameText,
                                  time: 'たった今',
                                  createdAtIso: nowIso,
                                },
                              ],
                            }
                          : t
                      )
                    );
                    if (sessionUserId && UUID_RE.test(resolvedThreadId)) {
                      void renameRemoteChatRoom(resolvedThreadId, clean);
                      void sendRemoteDmSystemEvent({
                        roomId: resolvedThreadId,
                        senderId: sessionUserId,
                        kind: 'rename',
                        actorName: myNick,
                        detail: clean,
                        messageId: sysMsgId,
                      });
                    }
                  }}
                  onUpdateThreadCircleBadge={(threadId, nextBadge) => {
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    setDmThreads((prev) =>
                      prev.map((t) => {
                        if (t.id !== threadId && t.id !== resolvedThreadId) return t;
                        const memberSub =
                          t.members && t.members.length > 0
                            ? `メンバー: ${t.members.map((m) => m.name).join('・')}`
                            : 'グループチャット';
                        return {
                          ...t,
                          circleBadge: nextBadge,
                          sub: nextBadge?.label ?? (t.category === 'サークル' ? memberSub : t.sub),
                        };
                      })
                    );
                    if (sessionUserId && UUID_RE.test(resolvedThreadId)) {
                      void updateRemoteChatCircleBadge(resolvedThreadId, nextBadge);
                    }
                  }}
                  onInviteToThread={(threadId, members) => {
                    if (members.length === 0) return;
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const names = members.map((m) => m.name).join('・');
                    const nowIso = new Date().toISOString();
                    const myNick = (nickname || 'あなた').trim();
                    const sysMsgId = generateClientMessageUuid();
                    const inviteText = buildChatSystemEventText('invite', names);
                    setDmThreads((prev) =>
                      prev.map((t) => {
                        if (t.id !== threadId && t.id !== resolvedThreadId) return t;
                        const isExistingGroup = t.category === 'サークル';
                        const existingMembers: DmThreadMember[] =
                          t.members && t.members.length > 0
                            ? t.members
                            : isExistingGroup
                              ? []
                              : [
                                  {
                                    id: 'self',
                                    name: myNick,
                                    sub: [faculty, year].filter(Boolean).join(' ') || '管理者',
                                    doodleIdx,
                                    role: 'manager',
                                  },
                                  {
                                    id: `partner_${t.id}`,
                                    name: t.name,
                                    sub: t.sub || '友だち',
                                    doodleIdx: t.doodleIdx,
                                    role: 'member',
                                  },
                                ];
                        const existingNames = new Set(existingMembers.map((m) => m.name));
                        const addedMembers: DmThreadMember[] = members
                          .filter((m) => !existingNames.has(m.name))
                          .map((m) => ({ ...m, role: 'member' }));
                        const nextMembers = [...existingMembers, ...addedMembers];
                        const nextName = isExistingGroup ? t.name : `${t.name}・${names}`;
                        const nextSub = `メンバー: ${nextMembers.map((m) => m.name).join('・')}`;
                        return {
                          ...t,
                          category: t.category === '公式・通知' ? '公式・通知' : 'サークル',
                          name: nextName,
                          sub: nextSub,
                          time: 'たった今',
                          lastMessageAt: nowIso,
                          members: nextMembers,
                          managerNames: Array.from(
                            new Set([...(t.managerNames ?? []), myNick])
                          ),
                          messages: [
                            ...t.messages,
                            {
                              id: sysMsgId,
                              from: 'system' as const,
                              sysKind: 'invite' as const,
                              actorName: names,
                              text: inviteText,
                              time: 'たった今',
                              createdAtIso: nowIso,
                            },
                          ],
                        };
                      })
                    );
                    if (sessionUserId && UUID_RE.test(resolvedThreadId)) {
                      const invitedUuids = members.map((m) => m.id).filter((id) => UUID_RE.test(id));
                      if (invitedUuids.length > 0) {
                        void inviteRemoteChatMembers(resolvedThreadId, invitedUuids);
                      }
                      void sendRemoteDmSystemEvent({
                        roomId: resolvedThreadId,
                        senderId: sessionUserId,
                        kind: 'invite',
                        actorName: names,
                        text: inviteText,
                        messageId: sysMsgId,
                      });
                    }
                  }}
                  onKickThreadMember={(threadId, memberId) => {
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    let remoteKickPayload: { msgId: string; text: string; actorName: string } | null = null;
                    setDmThreads((prev) =>
                      prev.map((t) => {
                        if ((t.id !== threadId && t.id !== resolvedThreadId) || !t.members) return t;
                        const target = t.members.find((m) => m.id === memberId);
                        if (!target) return t;
                        const managerCount = t.members.filter((m) => m.role === 'manager').length;
                        if (target.role === 'manager' && managerCount <= 1) return t;
                        const nextMembers = t.members.filter((m) => m.id !== memberId);
                        const kickText = buildChatSystemEventText('kick', target.name, 'dm');
                        const sysMsgId = generateClientMessageUuid();
                        remoteKickPayload = { msgId: sysMsgId, text: kickText, actorName: target.name };
                        return {
                          ...t,
                          members: nextMembers,
                          sub: `メンバー: ${nextMembers.map((m) => m.name).join('・')}`,
                          messages: [
                            ...t.messages,
                            {
                              id: sysMsgId,
                              from: 'system' as const,
                              sysKind: 'kick' as const,
                              actorName: target.name,
                              text: kickText,
                              time: 'たった今',
                              createdAtIso: new Date().toISOString(),
                            },
                          ],
                        };
                      })
                    );
                    if (remoteKickPayload && sessionUserId && UUID_RE.test(resolvedThreadId)) {
                      const ev = remoteKickPayload as { msgId: string; text: string; actorName: string };
                      void sendRemoteDmSystemEvent({
                        roomId: resolvedThreadId,
                        senderId: sessionUserId,
                        kind: 'kick',
                        actorName: ev.actorName,
                        text: ev.text,
                        messageId: ev.msgId,
                      });
                    }
                  }}
                  officialAccountVerified={officialAccountVerified}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 2 && !dismissedTips.includes('messages_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('messages_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'messages_modal_v1']);
                    }
                  }}
                  onApplyOfficialAccount={async (payload) => {
                    try {
                      await applyRemoteOfficialAccount({
                        userId: sessionUserId,
                        uni,
                        organizationName: payload.organizationName,
                        departmentRole: payload.departmentRole,
                        officialEmail: payload.officialEmail,
                        badgeTier: 'official_verified',
                      });
                    } catch {
                      showToast('申請できませんでした。時間をおいて試してください');
                    }
                  }}
                  onOpenThread={(id) => {
                    if (id) {
                      markDmThreadRead(id);
                    }
                    setActiveDmId(id);
                  }}
                  onMarkThreadRead={(id) => markDmThreadRead(id)}
                  readWatermarks={dmWatermarks}
                  onEnsureDmRoomId={async (threadId) => {
                    const mapped = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    if (UUID_RE.test(mapped)) return mapped;
                    const pending = pendingDmCreationRef.current.get(threadId);
                    if (pending) {
                      const createdId = await pending;
                      if (createdId && UUID_RE.test(createdId)) return createdId;
                    }
                    if (!sessionUserId || !UUID_RE.test(sessionUserId)) return null;
                    const targetThread = dmThreadsRef.current.find(
                      (t) => t.id === threadId || t.id === mapped || t.clientTempId === threadId
                    );
                    if (!targetThread || targetThread.category === '公式・通知') return null;
                    const peerIds = Array.from(
                      new Set(
                        [
                          targetThread.profileId,
                          ...(targetThread.members?.map((m) => m.id) ?? []),
                        ].filter((id): id is string => Boolean(id && UUID_RE.test(id) && id !== sessionUserId))
                      )
                    );
                    const promoPromise = createRemoteChatRoom({
                      universityId: getUniversityId(uni),
                      creatorId: sessionUserId,
                      roomType: targetThread.category === 'サークル' ? 'circle' : 'friend',
                      title: targetThread.name,
                      circleBadge: targetThread.circleBadge,
                      memberUserIds: peerIds,
                    }).then((res) => {
                      if (!res.ok || !res.roomId) return null;
                      const rid = res.roomId;
                      dmTempIdMapRef.current.set(threadId, rid);
                      markDmThreadRead(rid);
                      setDmThreads((prev) =>
                        prev.map((t) =>
                          t.id === threadId || t.clientTempId === threadId
                            ? { ...t, id: rid, clientTempId: t.clientTempId ?? threadId }
                            : t
                        )
                      );
                      setActiveDmId((cur) => (cur === threadId ? rid : cur));
                      return rid;
                    }).finally(() => {
                      pendingDmCreationRef.current.delete(threadId);
                    });
                    pendingDmCreationRef.current.set(threadId, promoPromise);
                    return promoPromise;
                  }}
                  onRetryDmMessage={(threadId, failedMsg) => {
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const msgId = failedMsg.id;
                    if (!msgId || !sessionUserId || !UUID_RE.test(sessionUserId)) return;
                    setDmThreads((prev) =>
                      prev.map((t) =>
                        t.id === threadId || t.id === resolvedThreadId
                          ? {
                              ...t,
                              messages: t.messages.map((m) =>
                                m.id === msgId ? { ...m, deliveryStatus: 'sending' as const } : m
                              ),
                            }
                          : t
                      )
                    );
                    const runRetry = async () => {
                      let targetRoomId = resolvedThreadId;
                      if (!UUID_RE.test(targetRoomId)) {
                        const pending = pendingDmCreationRef.current.get(threadId);
                        if (pending) {
                          const created = await pending;
                          if (created) targetRoomId = created;
                        }
                      }
                      if (!UUID_RE.test(targetRoomId)) {
                        const targetThread = dmThreadsRef.current.find(
                          (t) => t.id === threadId || t.clientTempId === threadId
                        );
                        if (targetThread && targetThread.category !== '公式・通知') {
                          const peerIds = Array.from(
                            new Set(
                              [
                                targetThread.profileId,
                                ...(targetThread.members?.map((m) => m.id) ?? []),
                              ].filter((id): id is string => Boolean(id && UUID_RE.test(id) && id !== sessionUserId))
                            )
                          );
                          const createdRes = await createRemoteChatRoom({
                            universityId: getUniversityId(uni),
                            creatorId: sessionUserId,
                            roomType: targetThread.category === 'サークル' ? 'circle' : 'friend',
                            title: targetThread.name,
                            circleBadge: targetThread.circleBadge,
                            memberUserIds: peerIds,
                            initialMessage: failedMsg.text,
                            initialExtra: failedMsg,
                          });
                          if (createdRes.ok && createdRes.roomId) {
                            const rid = createdRes.roomId;
                            dmTempIdMapRef.current.set(threadId, rid);
                            markDmThreadRead(rid);
                            setDmThreads((prev) =>
                              prev.map((t) =>
                                t.id === threadId || t.clientTempId === threadId
                                  ? {
                                      ...t,
                                      id: rid,
                                      clientTempId: t.clientTempId ?? threadId,
                                      messages: t.messages.map((m) =>
                                        m.id === msgId
                                          ? { ...m, deliveryStatus: createdRes.messageSent !== false ? ('sent' as const) : ('failed' as const) }
                                          : m
                                      ),
                                    }
                                  : t
                              )
                            );
                            setActiveDmId((cur) => (cur === threadId ? rid : cur));
                            if (createdRes.messageSent === false && createdRes.error) {
                              showToast(`再送信に失敗しました: ${createdRes.error}`);
                            }
                            return;
                          }
                          setDmThreads((prev) =>
                            prev.map((t) =>
                              t.id === threadId
                                ? {
                                    ...t,
                                    messages: t.messages.map((m) =>
                                      m.id === msgId ? { ...m, deliveryStatus: 'failed' as const } : m
                                    ),
                                  }
                                : t
                            )
                          );
                          if (createdRes.error) showToast(`再送信に失敗しました: ${createdRes.error}`);
                          return;
                        }
                        return;
                      }
                      const res = await sendRemoteDmMessage(targetRoomId, sessionUserId, failedMsg.text, failedMsg);
                      setDmThreads((prev) =>
                        prev.map((t) =>
                          t.id === threadId || t.id === targetRoomId
                            ? {
                                ...t,
                                messages: t.messages.map((m) =>
                                  m.id === msgId
                                    ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
                                    : m
                                ),
                              }
                            : t
                        )
                      );
                      if (!res.ok && res.error) {
                        showToast(`再送信に失敗しました: ${res.error}`);
                      }
                    };
                    void runRetry();
                  }}
                  onSendDm={(threadId, text, extra) => {
                    if (tutorialLiveRef.current) {
                      return Promise.resolve(false);
                    }
                    const resolvedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const targetCheck = dmThreadsRef.current.find(
                      (t) => t.id === threadId || t.id === resolvedThreadId || t.clientTempId === threadId
                    );
                    if (targetCheck && (isMandatoryUniversityNoticeThread(targetCheck) || targetCheck.peerWithdrawn)) {
                      return Promise.resolve(false);
                    }
                    const sentIso = new Date().toISOString();
                    const needsRemotePromotion = Boolean(
                      sessionUserId &&
                        UUID_RE.test(sessionUserId) &&
                        !UUID_RE.test(resolvedThreadId) &&
                        !pendingDmCreationRef.current.has(threadId) &&
                        targetCheck &&
                        targetCheck.category !== '公式・通知' &&
                        !targetCheck.id.startsWith('dm_1') &&
                        !targetCheck.id.startsWith('dm_2') &&
                        !targetCheck.id.startsWith('dm_3')
                    );
                    const promotionPeerIds = needsRemotePromotion && targetCheck
                      ? Array.from(
                          new Set(
                            [
                              targetCheck.profileId,
                              ...(targetCheck.members?.map((m) => m.id) ?? []),
                              komaProfiles.find(
                                (p) => p.name.trim() === targetCheck.name.trim() && UUID_RE.test(p.id)
                              )?.id,
                            ].filter((id): id is string => Boolean(id && UUID_RE.test(id) && id !== sessionUserId))
                          )
                        )
                      : [];
                    const canPromoteRemote = needsRemotePromotion && promotionPeerIds.length > 0;
                    const isRemoteTarget = Boolean(
                      sessionUserId &&
                        (UUID_RE.test(resolvedThreadId) ||
                          pendingDmCreationRef.current.has(threadId) ||
                          canPromoteRemote)
                    );
                    const optimisticId =
                      extra?.id && UUID_RE.test(extra.id) ? extra.id : generateClientMessageUuid();
                    markDmThreadRead(threadId);
                    if (resolvedThreadId !== threadId) markDmThreadRead(resolvedThreadId);
                    setDmThreads((prev) =>
                      prev.map((t) =>
                        t.id === threadId || t.id === resolvedThreadId
                          ? {
                              ...t,
                              unread: false,
                              time: 'たった今',
                              lastMessageAt: sentIso,
                              messages: [
                                ...t.messages,
                                {
                                  id: optimisticId,
                                  from: 'me',
                                  text,
                                  time: 'たった今',
                                  createdAtIso: sentIso,
                                  deliveryStatus: isRemoteTarget ? 'sending' : 'sent',
                                  ...(extra ?? {}),
                                },
                              ],
                            }
                          : t
                      )
                    );
                    if (canPromoteRemote && sessionUserId && targetCheck) {
                      const promoRoomPromise = createRemoteChatRoom({
                        universityId: getUniversityId(uni),
                        creatorId: sessionUserId,
                        roomType: targetCheck.category === 'サークル' ? 'circle' : 'friend',
                        title: targetCheck.name,
                        circleBadge: targetCheck.circleBadge,
                        memberUserIds: promotionPeerIds,
                        initialMessage: text,
                        initialExtra: { ...(extra ?? {}), id: optimisticId },
                      }).then((res) => {
                        if (!res.ok || !res.roomId) {
                          setDmThreads((prev) =>
                            prev.map((t) =>
                              t.id === threadId
                                ? {
                                    ...t,
                                    messages: t.messages.map((m) =>
                                      m.id === optimisticId ? { ...m, deliveryStatus: 'failed' as const } : m
                                    ),
                                  }
                                : t
                            )
                          );
                          if (res.error) showToast(`送信同期に失敗しました: ${res.error}`);
                          return null;
                        }
                        const rid = res.roomId;
                        dmTempIdMapRef.current.set(threadId, rid);
                        markDmThreadRead(rid);
                        setDmThreads((prev) =>
                          prev.map((t) =>
                            t.id === threadId
                              ? {
                                  ...t,
                                  id: rid,
                                  clientTempId: t.clientTempId ?? threadId,
                                  messages: t.messages.map((m) =>
                                    m.id === optimisticId
                                      ? { ...m, deliveryStatus: res.messageSent !== false ? ('sent' as const) : ('failed' as const) }
                                      : m
                                  ),
                                }
                              : t
                          )
                        );
                        setActiveDmId((cur) => (cur === threadId ? rid : cur));
                        return res.messageSent !== false ? rid : null;
                      }).finally(() => {
                        pendingDmCreationRef.current.delete(threadId);
                      });
                      pendingDmCreationRef.current.set(threadId, promoRoomPromise);
                      return promoRoomPromise.then(Boolean);
                    } else if (isRemoteTarget && sessionUserId) {
                      const dispatchRemote = async (): Promise<boolean> => {
                        let targetRoomId = dmTempIdMapRef.current.get(threadId) ?? resolvedThreadId;
                        if (!UUID_RE.test(targetRoomId)) {
                          const pending = pendingDmCreationRef.current.get(threadId);
                          if (pending) {
                            const createdId = await pending;
                            if (createdId) targetRoomId = createdId;
                          }
                        }
                        if (!UUID_RE.test(targetRoomId)) {
                          setDmThreads((prev) =>
                            prev.map((t) =>
                              t.id === threadId
                                ? {
                                    ...t,
                                    messages: t.messages.map((m) =>
                                      m.id === optimisticId ? { ...m, deliveryStatus: 'failed' as const } : m
                                    ),
                                  }
                                : t
                            )
                          );
                          return false;
                        }
                        const res = await sendRemoteDmMessage(targetRoomId, sessionUserId, text, {
                          ...(extra ?? {}),
                          id: optimisticId,
                        });
                        setDmThreads((prev) =>
                          prev.map((t) =>
                            t.id === threadId || t.id === targetRoomId
                              ? {
                                  ...t,
                                  messages: t.messages.map((m) =>
                                    m.id === optimisticId
                                      ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
                                      : m
                                  ),
                                }
                              : t
                          )
                        );
                        if (!res.ok && res.error) {
                          showToast(`送信同期に失敗しました: ${res.error}`);
                        }
                        return res.ok;
                      };
                      return dispatchRemote();
                    } else if (
                      shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) &&
                      !UUID_RE.test(resolvedThreadId) &&
                      !tutorialLiveRef.current
                    ) {
                      const targetThread = dmThreads.find((t) => t.id === threadId || t.id === resolvedThreadId);
                      if (targetThread && targetThread.category !== '公式・通知') {
                        const history = targetThread.messages.slice(-5).map((m) => ({
                          from: m.from,
                          text: m.text,
                        }));
                        const replyText = generateQaDmReply(
                          targetThread.name,
                          text,
                          targetThread.category,
                          history,
                          targetThread.sub
                        );
                        scheduleQaTypingFlow(targetThread.id, text, replyText, () => {
                          const replyIso = new Date().toISOString();
                          const isViewing = activeDmIdRef.current === targetThread.id;
                          setDmThreads((prev) =>
                            prev.map((t) =>
                              t.id === targetThread.id
                                ? {
                                    ...t,
                                    unread: !isViewing,
                                    time: 'たった今',
                                    lastMessageAt: replyIso,
                                    messages: [
                                      ...t.messages,
                                      {
                                        id: `dm_qa_${Date.now()}`,
                                        from: 'them',
                                        text: replyText,
                                        time: 'たった今',
                                        createdAtIso: replyIso,
                                      },
                                    ],
                                  }
                                : t
                            )
                          );
                        });
                      }
                    }
                    return Promise.resolve(true);
                  }}
                  onApplyCancelNoticeToTimetable={(noticeText) => {
                    setScheduleNoticeDraft({
                      noticeText,
                      closeDmOnApply: true,
                    });
                  }}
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
                  onSendMessageFromMap={(threadId, friendName, areaLabel) => {
                    const cleanFriendName = (friendName || '').trim();
                    const mappedThreadId = dmTempIdMapRef.current.get(threadId) ?? threadId;
                    const matchedThread = dmThreads.find(
                      (t) =>
                        t.id === threadId ||
                        t.id === mappedThreadId ||
                        (UUID_RE.test(threadId) &&
                          (t.profileId === threadId || t.members?.some((m) => m.id === threadId))) ||
                        (cleanFriendName.length > 0 && t.name.trim() === cleanFriendName && t.category === '友だち')
                    );

                    let resolvedDmId = matchedThread?.id ?? '';
                    if (!resolvedDmId && cleanFriendName) {
                      const friendProfile = komaProfiles.find((p) => p.name.trim() === cleanFriendName);
                      const isPeerUuid = UUID_RE.test(threadId);
                      const fallbackId =
                        !isPeerUuid &&
                        threadId &&
                        threadId.trim().length > 0 &&
                        !DEMO_DM_THREAD_IDS.has(threadId)
                          ? threadId
                          : `dm_map_${Date.now()}`;
                      const subLabel = friendProfile?.sub || areaLabel || '友だち';
                      const safeDoodle = friendProfile?.doodleIdx ?? (cleanFriendName.length * 3) % 35;
                      const newThread = {
                        id: fallbackId,
                        ...(isPeerUuid ? { profileId: threadId } : {}),
                        category: '友だち' as const,
                        name: cleanFriendName,
                        sub: subLabel,
                        doodleIdx: safeDoodle,
                        unread: false,
                        time: 'たった今',
                        ...(isPeerUuid
                          ? {
                              members: [
                                {
                                  id: threadId,
                                  name: cleanFriendName,
                                  sub: subLabel,
                                  doodleIdx: safeDoodle,
                                  role: 'member' as const,
                                },
                              ],
                            }
                          : {}),
                        messages: [],
                      };
                      setDmThreads((prev) =>
                        prev.some((t) => t.id === fallbackId) ? prev : [newThread, ...prev]
                      );
                      resolvedDmId = fallbackId;
                    }

                    if (resolvedDmId) {
                      markDmThreadRead(resolvedDmId);
                      setActiveDmId(resolvedDmId);
                    }
                    switchChapter(2);
                    if (resolvedDmId) {
                      window.setTimeout(() => {
                        setActiveDmId(resolvedDmId);
                      }, 160);
                    }
                  }}
                />
              </section>

              <section className="komanavi-chapter-slide w-[20%] h-full overflow-hidden overscroll-y-contain no-scrollbar flex flex-col bg-[var(--kn-surface)]">
                <KomaTomoChapter
                      onSwipeToMap={() => switchChapter(3)}
                  onExit={() => switchChapter(previousMainChapter.current)}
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
                  onClearExternalOpenGroupId={() => {
                    setPendingGroupInviteId(null);
                    setPendingGroupOpenMode('detail');
                  }}
                  externalOpenKomaTarget={externalKomaTarget}
                  onClearExternalOpenKomaTarget={() => setExternalKomaTarget(null)}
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
                  onBlockProfile={(profileId, name) => {
                    setBlockedAuthors((prev) => (prev.includes(profileId) ? prev : [...prev, profileId]));
                    if (!sessionUserId) {
                      if (IS_DEMO_SEED_ENABLED && !isGuest) {
                        return;
                      }
                      setBlockedAuthors((prev) => prev.filter((id) => id !== profileId));
                      showToast('ログイン状態を確認できません。再ログインしてからブロックしてください。');
                      return;
                    }
                    return blockAuthorRemote(sessionUserId, getUniversityId(uni), name, profileId)
                      .catch((error) => {
                        setBlockedAuthors((prev) => prev.filter((id) => id !== profileId));
                        throw error;
                      });
                  }}
                  onUnblockProfile={async (profileId) => {
                    let removed = false;
                    setBlockedAuthors((prev) => {
                      removed = prev.includes(profileId);
                      return prev.filter((id) => id !== profileId);
                    });
                    if (!sessionUserId) return true;
                    const ok = await unblockUserRemote(profileId, sessionUserId);
                    if (!ok) {
                      if (removed) {
                        setBlockedAuthors((prev) => (prev.includes(profileId) ? prev : [...prev, profileId]));
                      }
                      showToast('ブロック解除に失敗しました。もう一度試してください');
                      return false;
                    }
                    return true;
                  }}
                  onSafetyReport={async (profileId, name) => {
                    if (!sessionUserId) throw new Error('ログイン状態を確認できません。再ログインしてください。');
                    await submitRemoteTakedownReport({
                      userId: sessionUserId,
                      uni,
                      category: 'コマ友ユーザー安全報告',
                      target: profileId,
                      detail: `${name}さんについてユーザーから安全報告が送信されました。`,
                    });
                  }}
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
                  onRespondIcebreakerRequest={(reqId) => {
                    setIncomingIcebreakerRequests((prev) => prev.filter((r) => r.id !== reqId));
                  }}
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
                  onToggleLike={(profileId, likeMessage, isFreePick) => {
                    if (!FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests) return;
                    const target = komaProfiles.find((p) => p.id === profileId);
                    if (target?.liked && !likeMessage) {
                      showToast('送信済みのリクエストは取り消せません');
                      return;
                    }
                    const nextLiked = true;
                    const consumesQuota = Boolean(target && !target.liked && (!isFreePick || likeMessage));
                    const isMutualMatch = Boolean(target?.receivedLike);
                    if (consumesQuota) {
                      void consumeTalkRequestAtomic({
                        targetUserId: profileId,
                        message: likeMessage,
                        currentFreeUsed: dailyLikesUsed,
                        currentBonusStock: purchasedLikes,
                      }).then((res) => {
                        if (res.ok) {
                          setDailyLikesUsed(res.dailyFreeUsed);
                          setPurchasedLikes(res.bonusRequestStock);
                        }
                      });
                    }
                    setKomaProfiles((prev) =>
                      prev.map((p) => {
                        if (p.id !== profileId) return p;
                        return {
                          ...p,
                          liked: nextLiked,
                          matched: isMutualMatch ? true : p.matched,
                          likeMessage: likeMessage ?? p.likeMessage,
                        };
                      })
                    );
                    if (isMutualMatch && target && !komaThreads.some((t) => t.profileId === target.id)) {
                      setKomaThreads((prev) => [
                        {
                          id: `kth_match_${target.id}`,
                          profileId: target.id,
                          name: target.name,
                          sub: target.sub,
                          doodleIdx: target.doodleIdx,
                          unread: true,
                          time: 'たった今',
                          messages: [
                            {
                              id: `km_match_${Date.now()}`,
                              from: 'them',
                              type: 'text',
                              text: likeMessage
                                ? `トークリクエストありがとうございます！「${likeMessage}」よろしくお願いします！`
                                : target.receivedMessage || 'よろしくお願いします！',
                              time: 'たった今',
                            },
                          ],
                        },
                        ...prev,
                      ]);
                    }
                    if (sessionUserId && UUID_RE.test(profileId)) {
                      void toggleRemoteKomaLike(sessionUserId, profileId, nextLiked, likeMessage, isMutualMatch);
                    }
                  }}
                  onCreatePrivateKonomiCard={(label) => {
                    setMyPrivateCustomCards((prev) => (prev.includes(label) ? prev : [label, ...prev]));
                  }}
                  onUpdateMyKomaProfile={(next) => {
                    const cleanNick = typeof next.nickname === 'string' ? next.nickname.trim().slice(0, 24) : '';
                    const effectiveNickname = cleanNick || nickname || '学生';
                    if (cleanNick && cleanNick !== nickname) {
                      setNickname(cleanNick);
                      if (sessionUserId) {
                        void saveRemoteIdentityProfile({
                          nickname: cleanNick,
                          avatarType: customPhotoUrl ? 'photo' : 'doodle',
                          customPhotoUrl,
                          doodleIdx,
                        }).then((result) => {
                          if (!result.ok) showToast(result.error || 'ニックネームを同期できませんでした');
                        });
                      }
                    }
                    setMyKonomiCards(next.konomiCards);
                    setMySpecs(next.specs);
                    setMyPhotos(next.photos);
                    setKomaGenderSelf('非公開');
                    setKomaPurposeBadge(next.purposeBadge);
                    setKomaShowGender(false);
                    setKomaShowFaculty(next.showFaculty);
                    setKomaShowGrade(next.showGrade);
                    if (Array.isArray(next.qa)) setMyQaAnswers(next.qa);

                    const activeUid = sessionUserId || email || 'local-student';
                    const activeUniId = getUniversityId(uni);
                    const yearNum = Number(year.match(/^(\d)/)?.[1] ?? '2');
                    void syncKomaPhotosToStorage(activeUid, next.photos).then(async (uploadedPhotos) => {
                      setMyPhotos(uploadedPhotos);
                      if (!UUID_RE.test(activeUid)) return;
                      const res = await upsertLiveKomaProfile({
                        userId: activeUid,
                        universityId: activeUniId,
                        nickname: effectiveNickname,
                        faculty,
                        yearNum,
                        showFaculty: next.showFaculty,
                        showGrade: next.showGrade,
                        purposeBadge: next.purposeBadge,
                        konomiCards: next.konomiCards,
                        specs: next.specs,
                        photos: uploadedPhotos,
                        freeSlots: (() => {
                          const busy = new Set((plans[activePlan] ?? []).map((course) => `${course.day}-${course.period}`));
                          const days = ['月曜', '火曜', '水曜', '木曜', '金曜'];
                          const slots: string[] = [];
                          for (let d = 0; d < 5; d += 1) for (let p = 1; p <= 5; p += 1) if (!busy.has(`${d}-${p}`)) slots.push(`${days[d]} ${p}限`);
                          return slots;
                        })(),
                        qa: next.qa,
                      });
                      if (!res.ok) {
                        showToast('プロフィールを保存できませんでした');
                      }
                    });
                  }}
                  onToast={showToast}
                  onRefresh={handleRefreshHomeBoards}
                  onStartChat={(profileId, peerFallback) => {
                    const existing = komaThreads.find((t) => t.profileId === profileId);
                    if (existing) {
                      if (peerFallback?.receivedRequest) {
                        const resolvedId = komaTempIdMapRef.current.get(existing.id) ?? existing.id;
                        if (UUID_RE.test(resolvedId)) peerFallback.onRemoteThreadReady?.(resolvedId);
                        return existing.id;
                      }
                      if (peerFallback?.initialMessage) {
                        const initMsg = peerFallback.initialMessage;
                        setKomaThreads((prev) =>
                          prev.map((t) =>
                            t.id === existing.id
                              ? {
                                  ...t,
                                  time: 'たった今',
                                  messages: [
                                    ...t.messages,
                                    {
                                      id: `km_${Date.now()}`,
                                      from: 'me',
                                      type: 'text',
                                      text: initMsg,
                                      time: 'たった今',
                                    },
                                  ],
                                }
                              : t
                          )
                        );
                        if (sessionUserId) {
                          const resolvedExistingId = komaTempIdMapRef.current.get(existing.id) ?? existing.id;
                          if (UUID_RE.test(resolvedExistingId)) {
                            peerFallback?.onRemoteThreadReady?.(resolvedExistingId);
                            void sendLiveKomaMessageRemote({
                              threadId: resolvedExistingId,
                              senderId: sessionUserId,
                              msgType: 'text',
                              body: initMsg,
                            });
                          }
                        }
                      }
                      return existing.id;
                    }
                    const prof = komaProfiles.find((p) => p.id === profileId);
                    const newId = `kth_${Date.now()}`;
                    const resolvedName = prof?.name ?? peerFallback?.name ?? 'キャンパスメンバー';
                    const resolvedSub = prof?.sub ?? peerFallback?.sub ?? '在学生';
                    const resolvedDoodle = prof?.doodleIdx ?? peerFallback?.doodleIdx ?? 0;
                    // A received request belongs to the peer. Never echo it back as a new message.
                    const fromRequest = peerFallback?.receivedRequest !== undefined;
                    const initText = peerFallback?.receivedRequest ?? peerFallback?.initialMessage ??
                      'フィード投稿を見ました！よかったらお話ししましょう';

                    setKomaThreads((prev) => [
                      {
                        id: newId,
                        clientTempId: newId,
                        profileId,
                        name: resolvedName,
                        sub: resolvedSub,
                        doodleIdx: resolvedDoodle,
                        unread: false,
                        time: 'たった今',
                        messages: initText
                          ? [
                              {
                                id: `km_init_${Date.now()}`,
                                from: fromRequest ? 'them' : 'me',
                                type: 'text',
                                text: initText,
                                time: 'たった今',
                              },
                            ]
                          : [],
                      },
                      ...prev,
                    ]);
                    if (sessionUserId && UUID_RE.test(profileId)) {
                      const creationPromise = createOrGetLiveKomaThread({
                        universityId: getUniversityId(uni),
                        myUserId: sessionUserId,
                        peerUserId: profileId,
                      }).then(async (remoteId) => {
                        if (!remoteId) return null;
                        komaTempIdMapRef.current.set(newId, remoteId);
                        setKomaThreads((prev) =>
                          prev.map((t) =>
                            t.id === newId || t.clientTempId === newId
                              ? { ...t, id: remoteId, clientTempId: newId }
                              : t
                          )
                        );
                        if (!fromRequest && initText) {
                          await sendLiveKomaMessageRemote({
                            threadId: remoteId,
                            senderId: sessionUserId,
                            msgType: 'text',
                            body: initText,
                          });
                        }
                        peerFallback?.onRemoteThreadReady?.(remoteId);
                        return remoteId;
                      });
                      pendingKomaCreationRef.current.set(newId, creationPromise);
                    } else if (
                      !fromRequest &&
                      shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) &&
                      !UUID_RE.test(profileId) &&
                      !tutorialLiveRef.current
                    ) {
                      const replyText = generateQaKomaReply(resolvedName, initText, false, [], resolvedSub);
                      scheduleQaTypingFlow(newId, initText, replyText, () => {
                        const replyIso = new Date().toISOString();
                        setKomaThreads((prev) =>
                          prev.map((t) =>
                            t.id === newId
                              ? {
                                  ...t,
                                  unread: true,
                                  time: 'たった今',
                                  lastMessageAt: replyIso,
                                  messages: [
                                    ...t.messages,
                                    {
                                      id: `km_qa_${Date.now()}`,
                                      from: 'them',
                                      type: 'text',
                                      text: replyText,
                                      time: 'たった今',
                                      createdAtIso: replyIso,
                                    },
                                  ],
                                }
                              : t
                          )
                        );
                      });
                    }
                    return newId;
                  }}
                  onEnsureThreadId={async (kthId) => {
                    const mapped = komaTempIdMapRef.current.get(kthId) ?? kthId;
                    if (UUID_RE.test(mapped)) return mapped;
                    const pending = pendingKomaCreationRef.current.get(kthId);
                    if (pending) {
                      const createdId = await pending;
                      if (createdId && UUID_RE.test(createdId)) return createdId;
                    }
                    return null;
                  }}
                  onSendText={(kthId, text, extra) => {
                    const resolvedKthId = komaTempIdMapRef.current.get(kthId) ?? kthId;
                    const isRemoteKoma = Boolean(
                      sessionUserId &&
                        (UUID_RE.test(resolvedKthId) || pendingKomaCreationRef.current.has(kthId))
                    );
                    const tempMsgId =
                      extra?.id && UUID_RE.test(extra.id) ? extra.id : generateClientMessageUuid();
                    const sentIso = new Date().toISOString();
                    markKomaThreadRead(kthId);
                    if (resolvedKthId !== kthId) markKomaThreadRead(resolvedKthId);
                    setKomaThreads((prev) =>
                      prev.map((t) =>
                        t.id === kthId || t.id === resolvedKthId || t.clientTempId === kthId
                          ? {
                              ...t,
                              unread: false,
                              time: 'たった今',
                              lastMessageAt: sentIso,
                              messages: [
                                ...t.messages,
                                {
                                  id: tempMsgId,
                                  from: 'me',
                                  type: 'text',
                                  text,
                                  time: 'たった今',
                                  createdAtIso: sentIso,
                                  deliveryStatus: isRemoteKoma ? 'sending' : 'sent',
                                  ...(extra ?? {}),
                                },
                              ],
                            }
                          : t
                      )
                    );
                    if (isRemoteKoma && sessionUserId) {
                      const dispatchKomaMsg = async (): Promise<boolean> => {
                        let targetThreadId = komaTempIdMapRef.current.get(kthId) ?? resolvedKthId;
                        if (!UUID_RE.test(targetThreadId)) {
                          const pending = pendingKomaCreationRef.current.get(kthId);
                          if (pending) {
                            const createdThreadId = await pending;
                            if (createdThreadId) targetThreadId = createdThreadId;
                          }
                        }
                        if (!UUID_RE.test(targetThreadId)) {
                          setKomaThreads((prev) =>
                            prev.map((t) =>
                              t.id === kthId || t.clientTempId === kthId
                                ? {
                                    ...t,
                                    messages: t.messages.map((m) =>
                                      m.id === tempMsgId ? { ...m, deliveryStatus: 'failed' as const } : m
                                    ),
                                  }
                                : t
                            )
                          );
                          return false;
                        }
                        const createdId = await sendLiveKomaMessageRemote({
                          threadId: targetThreadId,
                          senderId: sessionUserId,
                          msgType: 'text',
                          clientMessageId: tempMsgId,
                          body: text,
                          scene: extra?.scene,
                          photoUrl: extra?.mediaUrl,
                          extra,
                        });
                        setKomaThreads((prev) =>
                          prev.map((t) =>
                            t.id === targetThreadId || t.clientTempId === kthId
                              ? {
                                  ...t,
                                  messages: t.messages.map((m) =>
                                    m.id === tempMsgId
                                      ? {
                                          ...m,
                                          id: createdId || m.id,
                                          deliveryStatus: createdId ? ('sent' as const) : ('failed' as const),
                                        }
                                      : m
                                  ),
                                }
                              : t
                          )
                        );
                        return Boolean(createdId);
                      };
                      return dispatchKomaMsg();
                    } else if (
                      shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) &&
                      !UUID_RE.test(resolvedKthId) &&
                      !tutorialLiveRef.current
                    ) {
                      const targetThread = komaThreads.find((t) => t.id === kthId || t.id === resolvedKthId);
                      if (targetThread) {
                        const history = targetThread.messages.slice(-5).map((m) => ({
                          from: m.from,
                          text: m.text || '',
                        }));
                        const replyText = generateQaKomaReply(
                          targetThread.name,
                          text,
                          false,
                          history,
                          targetThread.sub
                        );
                        scheduleQaTypingFlow(targetThread.id, text, replyText, () => {
                          const replyIso = new Date().toISOString();
                          setKomaThreads((prev) =>
                            prev.map((t) =>
                              t.id === targetThread.id || t.id === resolvedKthId
                                ? {
                                    ...t,
                                    unread: true,
                                    time: 'たった今',
                                    lastMessageAt: replyIso,
                                    messages: [
                                      ...t.messages,
                                      {
                                        id: `km_qa_${Date.now()}`,
                                        from: 'them',
                                        type: 'text',
                                        text: replyText,
                                        time: 'たった今',
                                        createdAtIso: replyIso,
                                      },
                                    ],
                                  }
                                : t
                            )
                          );
                        });
                      }
                    }
                    return Promise.resolve(true);
                  }}
                  onSendOneTimePhoto={(kthId, mediaUrl) => {
                    const resolvedKthId = komaTempIdMapRef.current.get(kthId) ?? kthId;
                    const tempMsgId = `km_ot_${Date.now()}`;
                    const sentIso = new Date().toISOString();
                    markKomaThreadRead(kthId);
                    if (resolvedKthId !== kthId) markKomaThreadRead(resolvedKthId);
                    setKomaThreads((prev) =>
                      prev.map((t) =>
                        t.id === kthId || t.id === resolvedKthId || t.clientTempId === kthId
                          ? {
                              ...t,
                              unread: false,
                              time: 'たった今',
                              lastMessageAt: sentIso,
                              messages: [
                                ...t.messages,
                                {
                                  id: tempMsgId,
                                  from: 'me',
                                  type: 'onetime',
                                  scene: 'campus_coffee',
                                  mediaUrl,
                                  label: '1回表示の写真 · 10秒',
                                  opened: false,
                                  time: 'たった今',
                                  createdAtIso: sentIso,
                                },
                              ],
                            }
                          : t
                      )
                    );
                    if (sessionUserId && UUID_RE.test(resolvedKthId)) {
                      const persistPhotoUrl =
                        mediaUrl && (/^https?:\/\//i.test(mediaUrl) || mediaUrl.startsWith('r2-chat://'))
                          ? mediaUrl
                          : undefined;
                      const dispatchOneTime = async () => {
                        let targetThreadId = komaTempIdMapRef.current.get(kthId) ?? resolvedKthId;
                        if (!UUID_RE.test(targetThreadId)) {
                          const pending = pendingKomaCreationRef.current.get(kthId);
                          if (pending) {
                            const createdThreadId = await pending;
                            if (createdThreadId) targetThreadId = createdThreadId;
                          }
                        }
                        if (!UUID_RE.test(targetThreadId)) return;
                        const createdId = await sendLiveKomaMessageRemote({
                          threadId: targetThreadId,
                          senderId: sessionUserId,
                          msgType: 'onetime',
                          scene: 'campus_coffee',
                          photoUrl: persistPhotoUrl,
                        });
                        if (!createdId) return;
                        setKomaThreads((prev) =>
                          prev.map((t) =>
                            t.id === targetThreadId || t.clientTempId === kthId
                              ? { ...t, messages: t.messages.map((m) => (m.id === tempMsgId ? { ...m, id: createdId } : m)) }
                              : t
                          )
                        );
                      };
                      void dispatchOneTime();
                    } else if (
                      shouldPreserveQaDemoData(allowQaLocalDemo, isGuest, sessionUserId) &&
                      !UUID_RE.test(resolvedKthId) &&
                      !tutorialLiveRef.current
                    ) {
                      const targetThread = komaThreads.find((t) => t.id === kthId || t.id === resolvedKthId);
                      if (targetThread) {
                        const history = targetThread.messages.slice(-5).map((m) => ({
                          from: m.from,
                          text: m.text || '',
                        }));
                        const replyText = generateQaKomaReply(targetThread.name, '[写真]', true, history, targetThread.sub);
                        scheduleQaTypingFlow(targetThread.id, '写真を見ましたか？', replyText, () => {
                          const replyIso = new Date().toISOString();
                          setKomaThreads((prev) =>
                            prev.map((t) =>
                              t.id === targetThread.id || t.id === resolvedKthId
                                ? {
                                    ...t,
                                    unread: true,
                                    time: 'たった今',
                                    lastMessageAt: replyIso,
                                    messages: [
                                      ...t.messages,
                                      {
                                        id: `km_qa_${Date.now()}`,
                                        from: 'them',
                                        type: 'text',
                                        text: replyText,
                                        time: 'たった今',
                                        createdAtIso: replyIso,
                                      },
                                    ],
                                  }
                                : t
                            )
                          );
                        });
                      }
                    }
                  }}
                  onMarkOneTimeOpened={(kthId, msgId) => {
                    setKomaThreads((prev) =>
                      prev.map((t) =>
                        t.id === kthId
                          ? { ...t, messages: t.messages.map((m) => (m.id === msgId ? { ...m, opened: true } : m)) }
                          : t
                      )
                    );
                    void markLiveOneTimePhotoOpenedRemote(msgId);
                  }}
                  onMarkThreadRead={(kthId) => markKomaThreadRead(kthId)}
                  onPromoteToMap={(kthId) => {
                    const kth = komaThreads.find((t) => t.id === kthId);
                    const prof = kth ? komaProfiles.find((p) => p.id === kth.profileId) : null;
                    if (!prof) return;
                    if (prof.promotedToMap) {
                      return;
                    }
                    const newDmId = `dm_promoted_${prof.id}`;
                    setKomaProfiles((prev) => prev.map((p) => (p.id === prof.id ? { ...p, promotedToMap: true } : p)));
                    setDmThreads((prev) =>
                      prev.some((t) => t.id === newDmId)
                        ? prev
                        : [
                            {
                              id: newDmId,
                              category: '友だち',
                              name: prof.name,
                              sub: prof.sub,
                              doodleIdx: prof.doodleIdx,
                              unread: true,
                              time: 'たった今',
                              messages: [{ from: 'them', text: '追加ありがとう！アプリを開いているときにキャンパス周辺で合流しよう〜', time: 'たった今' }],
                            },
                            ...prev,
                          ]
                    );
                    setCampusData((prev) => {
                      const cur = prev[selectedCampus];
                      if (!cur || cur.pins.some((p) => p.threadId === newDmId)) return prev;
                      return {
                        ...prev,
                        [selectedCampus]: {
                          ...cur,
                          pins: [
                            ...cur.pins,
                            {
                              id: `mp_promoted_${prof.id}`,
                              threadId: newDmId,
                              name: prof.name,
                              sub: prof.sub,
                              doodleIdx: prof.doodleIdx,
                              lat: cur.center[0] + 0.0014,
                              lng: cur.center[1] + 0.0016,
                              zoneLabel: 'キャンパス外周 1km圏内',
                            },
                          ],
                        },
                      };
                    });
                  }}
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
          onClearBlockedAuthors={() => {
            const prevBlocked = blockedAuthors;
            setBlockedAuthors([]);
            if (sessionUserId) {
              void clearBlockedAuthorsRemote(sessionUserId).then((ok) => {
                if (!ok) {
                  setBlockedAuthors(prevBlocked);
                  showToast('ブロック解除を保存できませんでした');
                }
              });
            }
          }}
          onLogout={() => {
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
          }}
          onDeleteAccount={async () => {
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
            if (typeof window !== 'undefined') {
              try {
                window.localStorage.removeItem('komanavi_board_fav_touched_v1');
                Object.keys(window.localStorage)
                  .filter(
                    (k) =>
                      k.startsWith('komanavi_recent_boards_v1_') ||
                      k.startsWith('komanavi_recent_pinned_boards_v1_')
                  )
                  .forEach((k) => window.localStorage.removeItem(k));
              } catch {}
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
          }}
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
          onSubmitTakedown={async (payload) => {
            const id = await submitRemoteTakedownReport({
              userId: sessionUserId,
              uni,
              category: payload.category,
              target: payload.target,
              detail: payload.detail,
              contactEmail: payload.contactEmail,
            });
            return id;
          }}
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
        onChooseAuth={(prefill) => {
          if (guestEntryPopup.variant === 'entry') {
            saveGuestSessionState({ entryPopupSeen: true });
            setGuestEntryPopup((prev) => ({ ...prev, open: false }));
            setAuthPrefill((prev) => ({
              seq: prev.seq + 1,
              mode: 'login',
              signupStep: 1,
              uniPreselected: prefill?.uni,
              admissionYear: prefill?.admissionYear,
            }));
          } else {
            openAuthFromGuest({
              mode: 'signup',
              signupStep: 2,
              uniOverride: prefill?.uni ?? uni,
              admissionYearOverride: prefill?.admissionYear ?? guestAdmissionYear,
            });
          }
        }}
        onEnterGuest={(selected) => {
          const uniId = getUniversityId(selected.uni);
          saveGuestSessionState({
            isGuest: true,
            universityId: uniId,
            admissionYear: selected.admissionYear,
            grade: selected.grade,
            entryPopupSeen: true,
          });
          isGuestRef.current = true;
          setIsGuest(true);
          setGuestAdmissionYear(selected.admissionYear);
          setGuestEntryPopup((prev) => ({ ...prev, open: false }));
          const nextCampuses = buildCampusDataForUniversity(selected.uni, false);
          const nextCampus = resolveCampusForFaculty(selected.uni, '', Object.keys(nextCampuses), selected.grade);
          setPosts(filterOutDemoPosts);
          setFriendNotes(filterOutDemoFriendNotes);
          setDmThreads((prev) => filterOutDemoDmThreads(prev));
          setKomaProfiles(filterOutDemoKomaProfiles);
          setKomaThreads(filterOutDemoKomaThreads);
          setCampusData(nextCampuses);
          setNotifications(getInitialReleaseNotifications());
          applyUniversityContext(selected.uni, '', selected.grade);
          setOnboarded(true);
          setActiveChapter(1);
          const existingGuest = loadPersistedState('guest');
          const sameGuestUni = existingGuest?.uni === selected.uni;
          const guestNickname = 'ゲストユーザー';
          const nextGuestPlans = sameGuestUni && existingGuest?.plans ? existingGuest.plans : { A: [], B: [], C: [] };
          const nextGuestActivePlan = sameGuestUni && existingGuest?.activePlan ? existingGuest.activePlan : 'A';
          const guestMeta = getUniversityMeta(selected.uni);
          const capSpec = getSemesterCapForStudent(selected.uni, '', selected.grade);
          const nextGuestGradSettings: GraduationSettings = {
            ...(existingGuest?.graduationSettings ?? getInitialGraduationSettings(false)),
            gpaScale: guestMeta.gpaScale,
            capLimit: capSpec.capLimit,
            lastActiveSemester: existingGuest?.graduationSettings?.lastActiveSemester ?? getCurrentSemester(),
          };
          const nextGuestArchives = Array.isArray(existingGuest?.semesterArchives) ? existingGuest.semesterArchives : [];
          setNickname(guestNickname);
          setCustomPhotoUrl(null);
          savePersistedState(
            {
              ...(existingGuest ?? {}),
              onboarded: true,
              nickname: guestNickname,
              uni: selected.uni,
              email: '',
              doodleIdx,
              customPhotoUrl: null,
              faculty: '',
              year: selected.grade,
              permPush,
              permLocation,
              permStorage,
              permClipboard,
              permCamera,
              permMicrophone,
              permCalendar,
              firstPeriodReminder,
              academicNoticePush,
              convenienceNoticePush: conveniencePushPrefs,
              mapRadiusMeters,
              fontId,
              themeMode,
              accountRoleMode,
              exp,
              peerDriftPts,
              purchasedLikes,
              byokAiProvider,
              boardDirectory,
              posts: filterOutDemoPosts(posts),
              activePlan: nextGuestActivePlan,
              plans: nextGuestPlans,
              graduationSettings: nextGuestGradSettings,
              semesterArchives: nextGuestArchives,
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
              dmThreads: filterOutDemoDmThreads(dmThreads),
              selectedCampus: nextCampus,
              campusData: nextCampuses,
              komaProfiles: [],
              komaThreads: [],
              myKonomiCards,
              mySpecs,
              myPhotos,
              tutorialSeen,
            },
            'guest'
          );
          setPlans(nextGuestPlans);
          setActivePlan(nextGuestActivePlan);
          setGraduationSettings(nextGuestGradSettings);
          setSemesterArchives(nextGuestArchives);
          void fetchGuestBoardList(uniId).then((guestPosts) => {
            if (guestPosts.length > 0) setPosts(guestPosts);
          });
          if (!loadGuestSessionState().hasCompletedGuestTutorial) {
            clearInitialSetupDone(`guest_${getOrCreateGuestDeviceId()}`);
            requestTutorialIntro('guest');
          }
        }}
        onContinueGuest={() => {
          saveGuestSessionState({
            hasCompletedGuestTutorial: true,
            hasDismissedPostTutorialPopup: true,
          });
          setGuestEntryPopup((prev) => ({ ...prev, open: false }));
          maybeOpenInitialSetup();
        }}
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
        onCompleteSetup={async (payload?: InitialSetupCompletionPayload) => {
          // Persist completion before closing setup; permissions are requested contextually per feature.
          const resolvedFaculty = (payload?.faculty ?? faculty).trim();
          const rawResolvedYear = (payload?.year ?? year).trim();
          const resolvedYear = rawResolvedYear ? normalizeGradeForUni(rawResolvedYear, uni) : '';
          const resolvedCampus = (payload?.selectedCampus ?? selectedCampus).trim();
          const resolvedStations = payload?.favoriteStations ?? favoriteStations;
          const resolvedLines = payload?.favoriteLines ?? favoriteLines;
          const resolvedFirstPeriod = payload?.firstPeriodReminder ?? firstPeriodReminder;
          const resolvedAcademicPush = payload?.academicNoticePush ?? academicNoticePush;
          const resolvedLocation = payload?.locationSharing ?? permLocation;
          if (resolvedFaculty) setFaculty(resolvedFaculty);
          if (resolvedYear) setYear(resolvedYear);
          const scope = isGuestRef.current
            ? `guest_${getOrCreateGuestDeviceId()}`
            : sessionUserId || email || 'member_local';
          const aliases = isGuestRef.current ? [] : [email, email.trim().toLowerCase()].filter(Boolean);
          markInitialSetupDone(scope, aliases);
          if (isGuestRef.current) {
            if (resolvedYear) {
              saveGuestSessionState({
                universityId: getUniversityId(uni),
                grade: resolvedYear,
              });
            }
            if (typeof window !== 'undefined') {
              window.setTimeout(() => flushPendingPersistedState(), 0);
            }
          } else {
            const activeUid =
              (isSupabaseConfigured && supabase
                ? (await supabase.auth.getUser().catch(() => null))?.data?.user?.id
                : null) || sessionUserId;
            if (activeUid) {
              pendingProfileFieldLockRef.current = {
                uid: activeUid,
                ...(resolvedFaculty ? { faculty: { value: resolvedFaculty, updatedAt: Date.now() } } : {}),
                ...(resolvedYear ? { year: { value: resolvedYear, updatedAt: Date.now() } } : {}),
              };
              const nextAppPrefs: RemoteUserAppPrefs = {
                ...currentUserPrefsSnapshot,
                ...(resolvedFaculty ? { faculty: resolvedFaculty } : {}),
                ...(resolvedYear ? { year: resolvedYear } : {}),
                selectedCampus: (resolvedCampus || selectedCampus) as CampusName,
                firstPeriodReminder: resolvedFirstPeriod,
                academicNoticePush: resolvedAcademicPush,
                tutorialSeen: true,
              };
              saveMemberUserPrefs(activeUid, nextAppPrefs);
              if (typeof window !== 'undefined') {
                window.setTimeout(() => flushPendingPersistedState(), 0);
              }
              if (isSupabaseConfigured) {
                const remotePayload = {
                  selected_campus: resolvedCampus || selectedCampus,
                  first_period_reminder: resolvedFirstPeriod,
                  academic_notice_push: resolvedAcademicPush,
                  app_prefs: nextAppPrefs,
                };
                lastSyncedRemotePrefsJsonRef.current = JSON.stringify(remotePayload);
                const latestSnap = userAccountStore.getState();
                if (!remoteUserRowExistsRef.current) {
                  const upRes = await upsertRemoteProfile({
                    uni: latestSnap.uni,
                    nickname: latestSnap.nickname,
                    faculty: resolvedFaculty || latestSnap.faculty,
                    year: resolvedYear || latestSnap.year,
                    doodleIdx: latestSnap.doodleIdx,
                    permLocation: resolvedLocation,
                    permPush,
                  });
                  if (upRes.ok) {
                    remoteUserRowExistsRef.current = true;
                  }
                }
                const settingsRes = await updateRemoteUserSettings(activeUid, {
                  ...(resolvedFaculty ? { faculty: resolvedFaculty } : {}),
                  ...(resolvedYear ? { grade: resolvedYear } : {}),
                  ...(resolvedCampus ? { selected_campus: resolvedCampus } : {}),
                  favorite_stations: resolvedStations,
                  favorite_lines: resolvedLines,
                  first_period_reminder: resolvedFirstPeriod,
                  academic_notice_push: resolvedAcademicPush,
                  push_enabled: resolvedAcademicPush,
                  location_sharing_enabled: resolvedLocation,
                  initial_setup_done: true,
                  app_prefs: nextAppPrefs,
                });
                if (!settingsRes.ok) {
                  await upsertRemoteProfile({
                    uni: latestSnap.uni,
                    nickname: latestSnap.nickname,
                    faculty: resolvedFaculty || latestSnap.faculty,
                    year: resolvedYear || latestSnap.year,
                    doodleIdx: latestSnap.doodleIdx,
                    permLocation: resolvedLocation,
                    permPush,
                  });
                }
              }
            }
          }
          setShowInitialSetup(false);
          maybeOpenPostTutorialGuestPopup();
        }}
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
