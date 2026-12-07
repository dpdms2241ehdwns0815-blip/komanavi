'use client';


import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {
  FONT_PRESETS,
  formatCommunityRankLabel,
  formatRankTopBadge,
  getRankForExp,
  normalizeGradeForUni,
  pickDistinctDayColor,
} from '@/data/constants';
import { ALL_INITIAL_COURSE_CATALOG, type CourseCatalogItem } from '@/data/courseCatalog';
import type { LegalDocTab } from '@/data/legalDocuments';
import {
  buildCourseAiCacheKey,
  detectByokProviderFromKey,
  loadSavedCourseAiTipsCache,
  saveCourseAiTipToLocalCache,
} from '@/lib/aiClient';
import {
  closeAllOverlays,
  isOverlaySwipeBlocked,
  setRootBackFallback,
  subscribeOverlayChange,
  useOverlayLock,
} from '@/lib/overlayNavigation';
import { loadAndMergeUniversityDatabase } from '@/lib/universityDbSync';
import {
  blockAuthorRemote,
  clearBlockedAuthorsRemote,
  createOrGetLiveKomaThread,
  fetchBlockedAuthorsRemote,
  fetchLiveBoardPosts,
  fetchLiveFriendNotes,
  fetchLiveKomaProfiles,
  fetchLiveKomaThreads,
  markLiveOneTimePhotoOpenedRemote,
  markStatusNoteReadRemote,
  sendLiveKomaMessageRemote,
  subscribeUniversityRealtime,
  syncKomaPhotosToStorage,
  syncUserRankExpRemote,
  updatePostFleaStatusRemote,
  upsertLiveKomaProfile,
  upsertMyStatusNoteRemote,
} from '@/lib/liveSocialService';
import {
  applyRemoteOfficialAccount,
  isMasterUniversityEmail,
  recordAccountDeletionCooldown,
  submitRemoteCourseReview,
  submitRemoteTakedownReport,
} from '@/lib/komanaviService';
import { isAdsEnabled, isIapEnabled } from '@/config/appMode';
import { getClassHours } from '@/data/classHours';
import { requestRealOsPermission, scheduleFirstPeriodReminder } from '@/lib/native';
import { syncSystemBarsTheme } from '@/lib/nativePermissions';
import { saveKomaVerificationRecord } from '@/lib/komaVerification';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import {
  consumeIineAtomic,
  fetchReviewRewardStatus,
  getActiveDailyFreeLikeLimit,
  loadLocalIineBalance,
  saveLocalIineBalance,
} from '@/lib/iapService';
import { getSupportedUniversity, getUniversityMeta } from '@/data/universities';
import { normalizeFacultyForUniversity } from '@/data/universityFaculties';
import {
  composeEffectiveNotices,
  findMatchingEnrolledCourse,
} from '@/lib/noticeEngine';
import {
  ensureMandatoryUniversityNoticeThread,
  isMandatoryUniversityNoticeThread,
  preserveMandatoryOfficialThread,
  subscribeUniversityAcademicNotices,
  type LiveUniversityNoticeRow,
} from '@/lib/universityNoticeService';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  addRemotePostComment,
  addRemoteTimetableCourse,
  clearPersistedState,
  createRemoteMinorBoard,
  createRemotePost,
  deleteRemoteCourseReview,
  deleteRemotePost,
  deleteRemotePostComment,
  deleteRemoteTimetableCourse,
  replaceRemoteTimetablePlanAtomic,
  deleteRemoteUserAccount,
  fetchInAppNotifications,
  fetchLiveV6CoursesByUniversity,
  fetchRemoteWorkspace,
  getActiveSession,
  getUniversityId,
  insertInAppNotification,
  loadPersistedState,
  mapLiveCoursesToCatalogItems,
  markAllInAppNotificationsReadRemote,
  markInAppNotificationReadRemote,
  savePersistedState,
  sendRemoteDmMessage,
  setRemoteBoardFavorite,
  setRemotePostLike,
  signOutSupabase,
  submitRemotePostReport,
  subscribeAuthState,
  subscribeInAppNotifications,
  subscribeRemoteUpdates,
  toggleRemoteKomaLike,
  updateRemoteTimetableCourse,
  updateRemoteUserSettings,
  upsertRemoteProfile,
} from '@/lib/komanaviService';
import {
  INITIAL_BOARD_DIRECTORY,
  INITIAL_CAMPUS_DATA,
  INITIAL_DM_THREADS,
  INITIAL_FRIEND_NOTES,
  INITIAL_GRADUATION_SETTINGS,
  INITIAL_KOMA_PROFILES,
  INITIAL_KOMA_THREADS,
  INITIAL_PLANS,
  INITIAL_POSTS,
  IS_DEMO_SEED_ENABLED,
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  getInitialDemoCampusData,
  getInitialDemoDmThreads,
  getInitialDemoFriendNotes,
  getInitialDemoKomaProfiles,
  getInitialDemoKomaThreads,
  getInitialDemoPlans,
  getInitialDemoPosts,
  shouldUseDemoSeeds,
  stripDemoPinsFromCampusData,
} from '@/data/seed';
import { atomicReplaceTimetablePlan } from '@/lib/timetableMatcher';
import { HomeBoardChapter } from '@/components/HomeBoardChapter';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { OfflineStatusBanner } from '@/components/OfflineStatusBanner';
import { registerKomaNaviServiceWorker } from '@/lib/pwaRegister';
import { subscribeForegroundResume, syncTimetableWidgetSnapshot } from '@/lib/native';
import {
  MonotonicRoomReadGuard,
  aggregateUnreadState,
  createReadWatermark,
  loadDmThreadPrefs,
  loadRoomReadWatermarks,
  reconcileThreadReadState,
  saveRoomReadWatermarks,
  type DmThreadPrefs,
  type RoomReadWatermark,
} from '@/lib/unreadState';
import { getSemesterCapForStudent } from '@/data/universities';
import {
  enqueueOfflineMutation,
  flushOfflineMutations,
  usePendingOfflineSyncCount,
} from '@/lib/offlineSyncQueue';
import {
  hideNativeBannerAd,
  initializeNativeAdMob,
  markIosAttPrompted,
  requestIosAttAndInitAdMob,
  shouldShowIosAttPrePrompt,
} from '@/lib/admobService';
import {
  clearCampusLocationPing,
  registerNativePushToken,
  syncPushPreferences,
} from '@/lib/liveLocationAndPush';
import { initRevenueCat, purchaseLikePackNative } from '@/lib/iapService';
import { hapticLight } from '@/lib/haptics';
import type { MapRadiusMeters } from '@/components/MapChapter';
import {
  INTERACTIVE_TUTORIAL_STEPS,
  TutorialCompleteBanner,
  TutorialLiveCoachHud,
  TutorialOverlay,
} from '@/components/TutorialOverlay';

// Lazy-loaded chapters & heavy modals to keep First Load JS lean on mobile WebViews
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
  { ssr: false }
);
const MessagesChapter = dynamic(
  () => import('@/components/MessagesChapter').then((m) => m.MessagesChapter),
  { ssr: false }
);
const MapChapter = dynamic(
  () => import('@/components/MapChapter').then((m) => m.MapChapter),
  { ssr: false }
);
const KomaTomoChapter = dynamic(
  () => import('@/components/KomaTomoChapter').then((m) => m.KomaTomoChapter),
  { ssr: false }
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
import type {
  AccountRoleMode,
  AppNotificationItem,
  CampusMapData,
  CampusName,
  FontPresetId,
  GraduationSettings,
  KomaPhotoItem,
  KomaPurposeBadge,
  KomaSpecs,
  NoticeItem,
  PlanCode,
  SemesterArchiveRecord,
  ThemeMode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TUTORIAL_SCOPED_STORAGE_KEYS = [
  'komanavi_ai_tutor_notebooks_v1',
  'komanavi_course_exam_signals_v1',
  'komanavi_professor_style_votes_v1',
  'komanavi_professor_axis_ratings_v1',
] as const;

function buildCampusDataForUniversity(
  uniName: UniversityName,
  includeDemoPins = false
): Record<CampusName, CampusMapData> {
  if (uniName === '立命館大学') return getInitialDemoCampusData(includeDemoPins);
  const meta = getUniversityMeta(uniName);
  const entries: Record<string, CampusMapData> = {};
  meta.campuses.forEach((c) => {
    entries[c.name] = {
      campusCode: c.code,
      station: c.station,
      roadMain: c.roadMain,
      roadSub: c.roadSub,
      riverName: c.riverName,
      center: c.center,
      boundary: c.boundary,
      pins: includeDemoPins
        ? [
            {
              id: `mp_${c.code}_1`,
              threadId: 'dm1',
              name: 'はるか',
              sub: '3回生',
              doodleIdx: 26,
              lat: c.center[0] + 0.0018,
              lng: c.center[1] - 0.0022,
              zoneLabel: 'キャンパス外周 500m圏内',
            },
            {
              id: `mp_${c.code}_2`,
              threadId: 'dm2',
              name: 'けんじ',
              sub: '3回生',
              doodleIdx: 27,
              lat: c.center[0] - 0.0021,
              lng: c.center[1] + 0.0024,
              zoneLabel: 'キャンパス外周 500m圏内',
            },
          ]
        : [],
    };
  });
  return entries;
}

function KomaNaviAppPageInner() {
  const [onboarded, setOnboarded] = useState(false);
  const [uni, setUni] = useState<UniversityName>('立命館大学');
  const [email, setEmail] = useState('');
  const [doodleIdx, setDoodleIdx] = useState(0);
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string | null>(null);
  const [nickname, setNickname] = useState('');
  const [faculty, setFaculty] = useState('');
  const [year, setYear] = useState('');
  const [permPush, setPermPush] = useState(false);
  const [permLocation, setPermLocation] = useState(false);
  const [permStorage, setPermStorage] = useState(false);
  const [permClipboard, setPermClipboard] = useState(false);
  const [permCamera, setPermCamera] = useState(false);
  const [permMicrophone, setPermMicrophone] = useState(false);
  const [permCalendar, setPermCalendar] = useState(false);
  const [firstPeriodReminder, setFirstPeriodReminder] = useState(false);
  const [mapRadiusMeters, setMapRadiusMeters] = useState<MapRadiusMeters>(500);

  const [activeChapter, setActiveChapter] = useState(0);
  const [fontId, setFontId] = useState<FontPresetId>('standard');
  const [customFontName, setCustomFontName] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [accountRoleMode, setAccountRoleMode] = useState<AccountRoleMode>('student');
  const [byokAiProvider, setByokAiProvider] = useState<'gemini' | 'openai'>('gemini');
  const [byokGeminiKey, setByokGeminiKey] = useState('');
  const [exp, setExp] = useState(650);
  const [peerDriftPts, setPeerDriftPts] = useState(0);
  const [lastRankDelta, setLastRankDelta] = useState<'promoted' | 'demoted' | 'steady'>('steady');
  const prevRankLvRef = useRef<number | null>(null);
  const [purchasedLikes, setPurchasedLikes] = useState(0);
  const [welcomePackPurchased, setWelcomePackPurchased] = useState(false);

  const [showRankSheet, setShowRankSheet] = useState(false);
  const [showMyPage, setShowMyPage] = useState(false);
  const [showNotificationInbox, setShowNotificationInbox] = useState(false);
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([
    {
      id: 'notif_welcome_1',
      kind: 'system',
      title: '初期設定が完了しました',
      body: '時間割・掲示板・マップの準備が整いました。',
      time: 'たった今',
      read: false,
      targetTab: 1,
    },
    {
      id: 'notif_cancel_demo_1',
      kind: 'cancel',
      title: '休講・欠席リマインダー',
      body: '授業カードをタップすると欠席回数や休講メモを記録できます。',
      time: '今日',
      read: true,
      targetTab: 1,
    },
  ]);
  const [semesterArchives, setSemesterArchives] = useState<SemesterArchiveRecord[]>([]);
  const [userStrikes, setUserStrikes] = useState(0);
  const [legalCenterState, setLegalCenterState] = useState<{
    tab: LegalDocTab;
    reportTarget?: string | null;
  } | null>(null);

  const [boardDirectory, setBoardDirectory] = useState(INITIAL_BOARD_DIRECTORY);
  const [remoteNotices, setRemoteNotices] = useState<NoticeItem[]>([]);
  const [liveCancelNoticeRows, setLiveCancelNoticeRows] = useState<LiveUniversityNoticeRow[]>([]);
  const [posts, setPosts] = useState(getInitialDemoPosts);
  const [blockedAuthors, setBlockedAuthors] = useState<string[]>([]);
  const [officialAccountVerified, setOfficialAccountVerified] = useState(false);
  const [syllabusCourses, setSyllabusCourses] = useState<SyllabusCourseEntry[]>(RITSUMEI_SYLLABUS);
  const [courseCatalog, setCourseCatalog] = useState<CourseCatalogItem[]>(ALL_INITIAL_COURSE_CATALOG);
  const [catalogAvailability, setCatalogAvailability] = useState<{ university: string; hasR2Catalog: boolean } | null>(null);
  const [courseSearchOpen, setCourseSearchOpen] = useState(false);
  const [searchTriggeredImportOpen, setSearchTriggeredImportOpen] = useState(false);
  const [courseSearchQuery, setCourseSearchQuery] = useState('');
  const [courseSearchTargetCode, setCourseSearchTargetCode] = useState<string | null>(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialSeen, setTutorialSeen] = useState(false);
  const [tutorialLiveActive, setTutorialLiveActive] = useState(false);
  const [tutorialIntroPending, setTutorialIntroPending] = useState<'signup' | 'manual' | null>(null);
  const tutorialLiveRef = useRef(false);
  const tutorialDeferredSyncRef = useRef(false);
  const tutorialStepRef = useRef(0);
  const [tutorialLiveStepIdx, setTutorialLiveStepIdx] = useState(0);
  const [tutorialCompletedSteps, setTutorialCompletedSteps] = useState<string[]>([]);
  const [tutorialCompleteBanner, setTutorialCompleteBanner] = useState(false);
  const [dismissedTips, setDismissedTips] = useState<string[]>([]);

  const [activePlan, setActivePlan] = useState<PlanCode>('A');
  const [plans, setPlans] = useState(getInitialDemoPlans);
  const [remotePlanIds, setRemotePlanIds] = useState<Partial<Record<PlanCode, string>>>({});
  const [graduationSettings, setGraduationSettings] = useState<GraduationSettings>(INITIAL_GRADUATION_SETTINGS);

  const notices = useMemo(
    () =>
      composeEffectiveNotices({
        uni,
        remoteNotices,
        cancelNotices: liveCancelNoticeRows,
        enrolledCourses: plans[activePlan] ?? [],
      }),
    [uni, remoteNotices, liveCancelNoticeRows, plans, activePlan]
  );

  const [myNote, setMyNote] = useState('3限空きコマ');
  const [myNoteRemaining, setMyNoteRemaining] = useState(54);
  const [friendNotes, setFriendNotes] = useState(getInitialDemoFriendNotes);
  const [readNoteIds, setReadNoteIds] = useState<string[]>([]);
  const [dmThreads, setDmThreads] = useState(getInitialDemoDmThreads);
  const [activeDmId, setActiveDmId] = useState<string | null>(null);

  const [selectedCampus, setSelectedCampus] = useState<CampusName>('衣笠');
  const [campusData, setCampusData] = useState(() => getInitialDemoCampusData());

  const [komaProfiles, setKomaProfiles] = useState(getInitialDemoKomaProfiles);
  const [komaThreads, setKomaThreads] = useState(getInitialDemoKomaThreads);
  const [komaPurposeBadge, setKomaPurposeBadge] = useState<KomaPurposeBadge>('友だち探し');
  const [myPrivateCustomCards, setMyPrivateCustomCards] = useState<string[]>([]);
  const [dailyLikesUsed, setDailyLikesUsed] = useState(0);
  const [komaGenderSelf, setKomaGenderSelf] = useState<'男性' | '女性' | '非公開'>('非公開');
  const [komaShowGender, setKomaShowGender] = useState(true);
  const [komaShowFaculty, setKomaShowFaculty] = useState(true);
  const [komaShowGrade, setKomaShowGrade] = useState(true);
  const [myKonomiCards, setMyKonomiCards] = useState<string[]>([
    'カフェ巡り・珈琲',
    '写真・フィルムカメラ',
    '街歩き・路地裏散歩',
  ]);
  const [mySpecs, setMySpecs] = useState<KomaSpecs>({
    height: '170cm',
    birthplace: '京都府',
    bloodType: 'A型',
    mbti: 'ENFJ',
    alcohol: 'ときどき飲む',
    smoking: '吸わない',
    holiday: '土日休み',
    replyPace: '1日に数回',
    meetPref: 'まずはカフェでお茶したい',
    bio: '空きコマにカフェで作業したり散歩するのが好きです！よろしくお願いします。',
  });
  const [myPhotos, setMyPhotos] = useState<KomaPhotoItem[]>([]);
  const [asiatoNotifEnabled, setAsiatoNotifEnabled] = useState<boolean>(false);
  const [showAttModal, setShowAttModal] = useState<boolean>(false);
  const [focusMyPageSection, setFocusMyPageSection] = useState<'byok' | null>(null);
  const [komaShortcutSeq, setKomaShortcutSeq] = useState(0);

  const [hydrated, setHydrated] = useState(false);
  const [authBootSettled, setAuthBootSettled] = useState(() => !isSupabaseConfigured);
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);
  const [splashPhase, setSplashPhase] = useState<'showing' | 'exiting' | 'done'>('showing');
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [remoteSynced, setRemoteSynced] = useState(false);

  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinSplashElapsed(true), 680);
    const maxTimer = window.setTimeout(() => setAuthBootSettled(true), 1600);
    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !authBootSettled || !minSplashElapsed || splashPhase !== 'showing') return;
    setSplashPhase('exiting');
    const doneTimer = window.setTimeout(() => setSplashPhase('done'), 240);
    return () => window.clearTimeout(doneTimer);
  }, [hydrated, authBootSettled, minSplashElapsed, splashPhase]);

  const unreadUserScope = (sessionUserId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const dmWmStorageKey = `komanavi_dm_watermarks_v1_${unreadUserScope}`;
  const komaWmStorageKey = `komanavi_koma_watermarks_v1_${unreadUserScope}`;
  const [dmWatermarks, setDmWatermarks] = useState<Record<string, RoomReadWatermark>>({});
  const [komaWatermarks, setKomaWatermarks] = useState<Record<string, RoomReadWatermark>>({});
  const [dmPrefs, setDmPrefs] = useState<DmThreadPrefs>({ pinned: [], muted: [], deleted: [] });
  const [komaPrefs, setKomaPrefs] = useState<DmThreadPrefs>({ pinned: [], muted: [], deleted: [] });
  const dmReadGuardRef = useRef(new MonotonicRoomReadGuard());
  const komaReadGuardRef = useRef(new MonotonicRoomReadGuard());
  const dmWatermarksRef = useRef(dmWatermarks);
  const komaWatermarksRef = useRef(komaWatermarks);
  const dmPrefsRef = useRef(dmPrefs);
  const komaPrefsRef = useRef(komaPrefs);
  const blockedAuthorsRef = useRef(blockedAuthors);
  const activeDmIdRef = useRef(activeDmId);

  useEffect(() => { dmWatermarksRef.current = dmWatermarks; }, [dmWatermarks]);
  useEffect(() => { komaWatermarksRef.current = komaWatermarks; }, [komaWatermarks]);
  useEffect(() => { dmPrefsRef.current = dmPrefs; }, [dmPrefs]);
  useEffect(() => { komaPrefsRef.current = komaPrefs; }, [komaPrefs]);
  useEffect(() => { blockedAuthorsRef.current = blockedAuthors; }, [blockedAuthors]);
  useEffect(() => { activeDmIdRef.current = activeDmId; }, [activeDmId]);

  const reloadLocalReadPreferences = useCallback(() => {
    const loadedDmPrefs = loadDmThreadPrefs(sessionUserId);
    setDmPrefs(loadedDmPrefs);
    setDmWatermarks(loadRoomReadWatermarks(dmWmStorageKey));
    setKomaWatermarks(loadRoomReadWatermarks(komaWmStorageKey));
    if (typeof window !== 'undefined') {
      try {
        const rawKoma = window.localStorage.getItem('komanavi_koma_thread_prefs_v1');
        if (rawKoma) {
          const parsed = JSON.parse(rawKoma) as Partial<DmThreadPrefs>;
          setKomaPrefs({
            pinned: Array.isArray(parsed.pinned) ? parsed.pinned : [],
            muted: Array.isArray(parsed.muted) ? parsed.muted : [],
            deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
          });
        }
      } catch {
        // ignore storage parse error
      }
    }
  }, [sessionUserId, dmWmStorageKey, komaWmStorageKey]);

  useEffect(() => {
    reloadLocalReadPreferences();
    if (typeof window === 'undefined') return;
    const onDmPrefsChanged = () => reloadLocalReadPreferences();
    const onKomaPrefsChanged = () => reloadLocalReadPreferences();
    window.addEventListener('komanavi-dm-prefs-changed', onDmPrefsChanged);
    window.addEventListener('komanavi-koma-prefs-changed', onKomaPrefsChanged);
    return () => {
      window.removeEventListener('komanavi-dm-prefs-changed', onDmPrefsChanged);
      window.removeEventListener('komanavi-koma-prefs-changed', onKomaPrefsChanged);
    };
  }, [reloadLocalReadPreferences]);

  const markDmThreadRead = useCallback(
    (threadId: string) => {
      if (!threadId) return;
      dmReadGuardRef.current.beginRead(threadId);
      setFriendNotes((prevNotes) => {
        const matchedIds = prevNotes.filter((n) => n.threadId === threadId && n.unread).map((n) => n.id);
        if (matchedIds.length === 0) return prevNotes;
        setReadNoteIds((prevIds) => Array.from(new Set([...prevIds, ...matchedIds])));
        return prevNotes.map((n) => (n.threadId === threadId ? { ...n, unread: false } : n));
      });
      setDmThreads((prev) => {
        const target = prev.find((t) => t.id === threadId);
        setDmWatermarks((prevWm) => {
          const nextWm = createReadWatermark(prevWm, target ?? { id: threadId, messages: [] });
          saveRoomReadWatermarks(dmWmStorageKey, nextWm);
          return nextWm;
        });
        return prev.some((t) => t.id === threadId && t.unread)
          ? prev.map((t) => (t.id === threadId ? { ...t, unread: false } : t))
          : prev;
      });
    },
    [dmWmStorageKey]
  );

  const markKomaThreadRead = useCallback(
    (kthId: string) => {
      if (!kthId) return;
      komaReadGuardRef.current.beginRead(kthId);
      setKomaThreads((prev) => {
        const target = prev.find((t) => t.id === kthId);
        setKomaWatermarks((prevWm) => {
          const nextWm = createReadWatermark(prevWm, target ?? { id: kthId, messages: [] });
          saveRoomReadWatermarks(komaWmStorageKey, nextWm);
          return nextWm;
        });
        return prev.some((t) => t.id === kthId && t.unread)
          ? prev.map((t) => (t.id === kthId ? { ...t, unread: false } : t))
          : prev;
      });
    },
    [komaWmStorageKey]
  );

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
    const nextCampuses = buildCampusDataForUniversity(nextUni, shouldUseDemoSeeds(sessionUserId));
    setCampusData(nextCampuses);
    setSelectedCampus(Object.keys(nextCampuses)[0] ?? '衣笠');
    setGraduationSettings((prev) => ({
      ...prev,
      gpaScale: meta.gpaScale,
      capLimit: capSpec.capLimit,
    }));
  }, [faculty, year, sessionUserId]);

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
  }, [hydrated, uni, faculty, year]);

  const syncFromSupabase = useCallback(async (uid: string, fallbackUni: UniversityName) => {
    if (tutorialLiveRef.current) {
      tutorialDeferredSyncRef.current = true;
      return;
    }
    const remote = await fetchRemoteWorkspace(uid, fallbackUni);
    if (tutorialLiveRef.current) {
      tutorialDeferredSyncRef.current = true;
      return;
    }
    if (!remote) return;

    if (remote.profile) {
      setUni(remote.profile.uni);
      setNickname(remote.profile.nickname);
      setFaculty(remote.profile.faculty);
      setYear(remote.profile.year);
      setDoodleIdx(remote.profile.doodleIdx);
      setExp(remote.profile.exp);
      setPermLocation(remote.profile.permLocation);
      setPermPush(remote.profile.permPush);
      setOnboarded(true);
      const nextCampuses = buildCampusDataForUniversity(remote.profile.uni, false);
      setCampusData(nextCampuses);
      setSelectedCampus(Object.keys(nextCampuses)[0] ?? '衣笠');
    }

    if (remote.boardDirectory.length > 0) setBoardDirectory(remote.boardDirectory);
    setRemoteNotices(remote.notices);
    if (remote.profile) {
      setPosts(remote.posts);
    } else {
      setPosts((prev) => filterOutDemoPosts(prev));
    }
    if (remote.syllabusCourses.length > 0) setSyllabusCourses(remote.syllabusCourses);

    const remoteInAppNotifs = await fetchInAppNotifications(uid);
    if (remoteInAppNotifs.length > 0) {
      setNotifications((prev) => {
        const remoteTitles = new Set(remoteInAppNotifs.map((r) => r.title));
        const pendingLocal = prev.filter(
          (p) =>
            (p.id.startsWith('cancel_notice_') || p.id.startsWith('transit_notice_')) &&
            !remoteTitles.has(p.title)
        );
        return [...pendingLocal, ...remoteInAppNotifs].slice(0, 30);
      });
    } else if (remote.profile) {
      setNotifications((prev) => prev.filter((n) => n.id !== 'notif_cancel_demo_1'));
    }

    if (Object.keys(remote.planIds).length > 0) {
      setRemotePlanIds(remote.planIds);
      setPlans(remote.plans);
    }
    setDmThreads((prev) => {
      const targetUni = remote.profile?.uni ?? fallbackUni;
      const merged =
        remote.dmThreads.length > 0
          ? preserveMandatoryOfficialThread({
              filteredThreads: remote.dmThreads,
              previousThreads: prev,
              uni: targetUni,
              officialVerified: officialAccountVerifiedRef.current,
            })
          : remote.profile
            ? preserveMandatoryOfficialThread({
                filteredThreads: filterOutDemoDmThreads(prev),
                previousThreads: prev,
                uni: targetUni,
                officialVerified: officialAccountVerifiedRef.current,
              })
            : prev;
      return reconcileThreadReadState({
        threads: merged,
        watermarks: dmWatermarksRef.current,
        deletedIds: dmPrefsRef.current.deleted,
        mutedIds: dmPrefsRef.current.muted,
        blockedIds: blockedAuthorsRef.current,
        activeThreadId: activeDmIdRef.current,
        protectedIds: merged.filter((t) => t.category === '公式・通知').map((t) => t.id),
      });
    });
    if (remote.profile) {
      setKomaProfiles(remote.komaProfiles);
    } else if (remote.komaProfiles.length > 0) {
      setKomaProfiles(remote.komaProfiles);
    }

    setRemoteSynced(true);
  }, []);

  const officialAccountVerifiedRef = useRef(officialAccountVerified);
  useEffect(() => {
    officialAccountVerifiedRef.current = officialAccountVerified;
  }, [officialAccountVerified]);

  // Guarantee mandatory University Academic/Registrar Notice subscription for every student
  // and continuously receive live crawled/official notices via Supabase Realtime
  const prevUniForNoticesRef = useRef<UniversityName>(uni);
  useEffect(() => {
    if (prevUniForNoticesRef.current !== uni) {
      prevUniForNoticesRef.current = uni;
      setRemoteNotices([]);
      setOfficialAccountVerified(false);
      officialAccountVerifiedRef.current = false;
    }
    setLiveCancelNoticeRows([]);
    setDmThreads((prev) => ensureMandatoryUniversityNoticeThread(prev, uni, officialAccountVerifiedRef.current));

    return subscribeUniversityAcademicNotices({
      uni,
      onCancelRowsLoaded: (incomingRows) => {
        if (incomingRows.length === 0) return;
        setLiveCancelNoticeRows((prev) => {
          const byId = new Map<string, LiveUniversityNoticeRow>();
          for (const r of incomingRows) byId.set(r.id, r);
          for (const r of prev) if (!byId.has(r.id)) byId.set(r.id, r);
          return Array.from(byId.values()).slice(0, 30);
        });
      },
      onNoticesBatch: (incomingMsgs) => {
        if (incomingMsgs.length === 0) return;
        setDmThreads((prev) => {
          const ensured = ensureMandatoryUniversityNoticeThread(prev, uni, officialAccountVerifiedRef.current);
          const updated = ensured.map((t) => {
            if (!isMandatoryUniversityNoticeThread(t)) return t;
            const existingIds = new Set(t.messages.map((m) => m.id).filter(Boolean));
            const existingTexts = new Set(t.messages.map((m) => m.text));
            const fresh = incomingMsgs.filter((m) => (!m.id || !existingIds.has(m.id)) && !existingTexts.has(m.text));
            if (fresh.length === 0) return t;
            return {
              ...t,
              unread: true,
              time: fresh[fresh.length - 1]?.time || '最新',
              messages: [...t.messages, ...fresh],
            };
          });
          return reconcileThreadReadState({
            threads: updated,
            watermarks: dmWatermarksRef.current,
            deletedIds: dmPrefsRef.current.deleted,
            mutedIds: dmPrefsRef.current.muted,
            blockedIds: blockedAuthorsRef.current,
            activeThreadId: activeDmIdRef.current,
            protectedIds: updated.filter((t) => t.category === '公式・通知').map((t) => t.id),
          });
        });
      },
      onOfficialVerifiedDetected: (orgName, deptRole) => {
        officialAccountVerifiedRef.current = true;
        setOfficialAccountVerified(true);
        setDmThreads((prev) => {
          const ensured = ensureMandatoryUniversityNoticeThread(prev, uni, true);
          return ensured.map((t) => {
            if (!isMandatoryUniversityNoticeThread(t)) return t;
            const switchNotice = `【公式移行完了】ここから「${orgName}（${deptRole}）」公式認証アカウントによる直接配信に切り替わりました。`;
            const alreadyAdded = t.messages.some((m) => m.text === switchNotice);
            return {
              ...t,
              officialTier: 'official_verified',
              sub: `${orgName} · ${deptRole} · 公式認証済`,
              messages: alreadyAdded
                ? t.messages
                : [...t.messages, { id: `uni_official_upgrade_${Date.now()}`, from: 'them', text: switchNotice, time: '公式移行' }],
            };
          });
        });
      },
    });
  }, [uni]);

  // Realtime subscription to user's personal in_app_notifications table
  useEffect(() => {
    if (!sessionUserId || !isSupabaseConfigured) return;
    return subscribeInAppNotifications(sessionUserId, (incoming) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 30);
      });
    });
  }, [sessionUserId]);

  // Generate real in-app notifications when enrolled courses match live cancel notices or transit disruptions occur
  const localAlertedRefsRef = useRef<Set<string>>(new Set());
  const persistedAlertRefsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!hydrated) return;
    const enrolledCourses = plans[activePlan] ?? [];

    for (const row of liveCancelNoticeRows) {
      if (row.notice_type === 'academic') continue;
      const matched = findMatchingEnrolledCourse(enrolledCourses, row.course_title, row.detail);
      if (!matched) continue;
      const sourceRef = `cancel_notice_${row.id}`;
      const actionLabel =
        row.notice_type === 'cancelled' ? '休講' : row.notice_type === 'makeup' ? '補講' : '教室変更';
      const title = `【履修中・${actionLabel}】${matched.name}`;
      const body = row.detail?.trim() || `${row.target_date} ${row.course_title}`;

      if (!localAlertedRefsRef.current.has(sourceRef)) {
        localAlertedRefsRef.current.add(sourceRef);
        setNotifications((prev) => {
          if (prev.some((n) => n.id === sourceRef || n.title === title)) return prev;
          const item: AppNotificationItem = { id: sourceRef, kind: 'cancel', title, body, time: '最新', read: false, targetTab: 1 };
          return [item, ...prev].slice(0, 30);
        });
      }
      if (sessionUserId && !persistedAlertRefsRef.current.has(`${sessionUserId}:${sourceRef}`)) {
        persistedAlertRefsRef.current.add(`${sessionUserId}:${sourceRef}`);
        void insertInAppNotification({
          userId: sessionUserId,
          kind: 'cancel',
          title,
          body,
          targetTab: 1,
          sourceRef,
        });
      }
    }

    for (const n of remoteNotices) {
      if (n.category !== 'transit' || !n.important) continue;
      const sourceRef = `transit_notice_${n.id}`;
      const title = `【交通遅延】${n.title}`;

      if (!localAlertedRefsRef.current.has(sourceRef)) {
        localAlertedRefsRef.current.add(sourceRef);
        setNotifications((prev) => {
          if (prev.some((x) => x.id === sourceRef || x.title === title)) return prev;
          const item: AppNotificationItem = { id: sourceRef, kind: 'system', title, body: n.detail, time: n.time, read: false, targetTab: 0 };
          return [item, ...prev].slice(0, 30);
        });
      }
      if (sessionUserId && !persistedAlertRefsRef.current.has(`${sessionUserId}:${sourceRef}`)) {
        persistedAlertRefsRef.current.add(`${sessionUserId}:${sourceRef}`);
        void insertInAppNotification({
          userId: sessionUserId,
          kind: 'system',
          title,
          body: n.detail,
          targetTab: 0,
          sourceRef,
        });
      }
    }
  }, [hydrated, liveCancelNoticeRows, remoteNotices, plans, activePlan, sessionUserId]);

  useEffect(() => {
    const saved = loadPersistedState();
    if (saved) {
      try {
      if (typeof saved.onboarded === 'boolean') setOnboarded(saved.onboarded);
      if (saved.uni) setUni(getSupportedUniversity(saved.uni)?.name ?? saved.uni);
      if (typeof saved.email === 'string') setEmail(saved.email);
      if (typeof saved.doodleIdx === 'number') setDoodleIdx(saved.doodleIdx);
      else setDoodleIdx(Math.floor(Math.random() * 35));
      if (saved.customPhotoUrl !== undefined) setCustomPhotoUrl(saved.customPhotoUrl);
      if (typeof saved.nickname === 'string') setNickname(saved.nickname);
      if (saved.onboarded && saved.faculty) setFaculty(saved.faculty);
      if (saved.onboarded && saved.year) setYear(normalizeGradeForUni(saved.year, saved.uni ?? '立命館大学'));
      if (typeof saved.permPush === 'boolean') setPermPush(saved.permPush);
      if (typeof saved.permLocation === 'boolean') setPermLocation(saved.permLocation);
      if (typeof saved.permStorage === 'boolean') setPermStorage(saved.permStorage);
      if (typeof saved.permClipboard === 'boolean') setPermClipboard(saved.permClipboard);
      if (typeof saved.permCamera === 'boolean') setPermCamera(saved.permCamera);
      if (typeof saved.permMicrophone === 'boolean') setPermMicrophone(saved.permMicrophone);
      if (typeof saved.permCalendar === 'boolean') setPermCalendar(saved.permCalendar);
      if (typeof saved.firstPeriodReminder === 'boolean') setFirstPeriodReminder(saved.firstPeriodReminder);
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
      if (Array.isArray(saved.blockedAuthors)) setBlockedAuthors(saved.blockedAuthors.filter((x): x is string => typeof x === 'string'));
      if (typeof saved.officialAccountVerified === 'boolean') setOfficialAccountVerified(saved.officialAccountVerified);
      if (saved.fontId && saved.fontId !== 'custom') setFontId(saved.fontId);
      if (typeof saved.exp === 'number') setExp(saved.exp);
      const localBal = loadLocalIineBalance();
      if (localBal.welcomePackPurchased) setWelcomePackPurchased(true);
      if (localBal.paidIineStock > (saved.purchasedLikes ?? 0)) {
        setPurchasedLikes(localBal.paidIineStock);
      }
      if (Array.isArray(saved.boardDirectory)) setBoardDirectory(saved.boardDirectory);
      const allowLocalDemo = shouldUseDemoSeeds(null);
      if (Array.isArray(saved.posts)) {
        const cleanCommunityBadge = (b?: string) =>
          b ? b.replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '').replace(/\s*·?\s*上位\s*[\d.]+%/g, '').trim() : b;
        const seedById = new Map(INITIAL_POSTS.map((sp) => [sp.id, sp]));
        const validSavedPosts = saved.posts.filter((p): p is NonNullable<typeof p> => Boolean(p && typeof p === 'object' && typeof p.id === 'string'));
        const savedIds = new Set(validSavedPosts.map((p) => p.id));
        const upgraded = validSavedPosts.map((p) => {
          const safeComments = Array.isArray(p.comments) ? p.comments.filter((c) => Boolean(c && typeof c === 'object')) : [];
          const seedMatch = allowLocalDemo ? seedById.get(p.id) : undefined;
          if (!seedMatch) {
            return {
              ...p,
              authorRankBadge: cleanCommunityBadge(p.authorRankBadge),
              comments: safeComments.map((c) => ({
                ...c,
                authorRankBadge: cleanCommunityBadge(c.authorRankBadge),
              })),
            };
          }
          const seedCommentIds = new Set(seedMatch.comments.map((c) => c.id));
          const extraComments = safeComments
            .filter((c) => !seedCommentIds.has(c.id))
            .map((c) => ({
              ...c,
              authorRankBadge: cleanCommunityBadge(c.authorRankBadge),
            }));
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
        if (allowLocalDemo) {
          const missingSeeds = INITIAL_POSTS.filter((sp) => !savedIds.has(sp.id));
          setPosts([...upgraded, ...missingSeeds]);
        } else {
          setPosts(filterOutDemoPosts(upgraded));
        }
      }
      if (saved.activePlan === 'A' || saved.activePlan === 'B' || saved.activePlan === 'C') setActivePlan(saved.activePlan);
      if (saved.plans && typeof saved.plans === 'object') {
        setPlans((prev) => ({
          A: Array.isArray(saved.plans?.A) ? saved.plans.A : prev.A,
          B: Array.isArray(saved.plans?.B) ? saved.plans.B : prev.B,
          C: Array.isArray(saved.plans?.C) ? saved.plans.C : prev.C,
        }));
      }
      if (saved.graduationSettings && typeof saved.graduationSettings === 'object') setGraduationSettings(saved.graduationSettings);
      if (typeof saved.myNote === 'string') setMyNote(saved.myNote);
      if (typeof saved.myNoteRemaining === 'number') setMyNoteRemaining(saved.myNoteRemaining);
      if (Array.isArray(saved.readNoteIds)) {
        const cleanReadIds = saved.readNoteIds.filter((id): id is string => typeof id === 'string');
        const readSet = new Set(cleanReadIds);
        setReadNoteIds(cleanReadIds);
        setFriendNotes(
          allowLocalDemo
            ? INITIAL_FRIEND_NOTES.map((n) => (readSet.has(n.id) ? { ...n, unread: false } : n))
            : []
        );
      }
      if (Array.isArray(saved.dmThreads)) {
        const seedDmMap = new Map(INITIAL_DM_THREADS.map((d) => [d.id, d]));
        const validDms = saved.dmThreads.filter((t): t is NonNullable<typeof t> => Boolean(t && typeof t === 'object' && typeof t.id === 'string'));
        const hydratedDms = validDms.map((t) => {
          const sd = allowLocalDemo ? seedDmMap.get(t.id) : undefined;
          const safeMsgs = Array.isArray(t.messages) ? t.messages : sd?.messages ?? [];
          return sd
            ? { ...sd, ...t, messages: safeMsgs, officialTier: t.officialTier ?? sd.officialTier, officialRole: t.officialRole ?? sd.officialRole }
            : { ...t, messages: safeMsgs };
        });
        setDmThreads(
          allowLocalDemo
            ? hydratedDms
            : preserveMandatoryOfficialThread({
                filteredThreads: filterOutDemoDmThreads(hydratedDms),
                previousThreads: hydratedDms,
                uni: saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : uniRef.current,
                officialVerified: officialAccountVerifiedRef.current,
              })
        );
      }
      if (saved.selectedCampus) setSelectedCampus(saved.selectedCampus);
      if (saved.campusData && typeof saved.campusData === 'object') {
        // Ensure persisted campusData has modern polygon boundaries
        const firstKey = Object.keys(saved.campusData)[0];
        if (firstKey && Array.isArray(saved.campusData[firstKey]?.boundary)) {
          setCampusData(allowLocalDemo ? saved.campusData : stripDemoPinsFromCampusData(saved.campusData));
        } else if (saved.uni) {
          setCampusData(buildCampusDataForUniversity(saved.uni, allowLocalDemo));
        }
      }
      if (Array.isArray(saved.komaProfiles)) {
        const validKoma = saved.komaProfiles.filter((p): p is NonNullable<typeof p> => Boolean(p && typeof p === 'object' && p.specs && p.konomiCards));
        if (validKoma.length === saved.komaProfiles.length && validKoma.length > 0) {
          setKomaProfiles(allowLocalDemo ? validKoma : filterOutDemoKomaProfiles(validKoma));
        }
      }
      if (Array.isArray(saved.komaThreads)) {
        setKomaThreads(allowLocalDemo ? saved.komaThreads : filterOutDemoKomaThreads(saved.komaThreads));
      }
      if (saved.themeMode === 'dark' || saved.themeMode === 'light') {
        setThemeMode(saved.themeMode);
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
      } catch {
        clearPersistedState();
      }
    } else {
      setDoodleIdx(Math.floor(Math.random() * 35));
    }
    if (typeof window !== 'undefined') {
      const savedByok =
        localStorage.getItem('komanavi_byok_api_key') ?? localStorage.getItem('komanavi_byok_gemini_key');
      const savedProv = localStorage.getItem('komanavi_byok_provider');
      if (savedByok) {
        setByokGeminiKey(savedByok);
        if (savedProv === 'gemini' || savedProv === 'openai') setByokAiProvider(savedProv);
        else {
          const detected = detectByokProviderFromKey(savedByok);
          if (detected) setByokAiProvider(detected);
        }
      }
      try {
        const tutScope = (saved?.email || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        const tutRaw = localStorage.getItem(`komanavi_tutorial_done_v1_${tutScope}`);
        if (tutRaw) {
          const parsedTut = JSON.parse(tutRaw) as unknown;
          if (Array.isArray(parsedTut)) {
            setTutorialCompletedSteps(parsedTut.filter((x): x is string => typeof x === 'string'));
          }
        }
        const params = new URLSearchParams(window.location.search);
        const friendParam = params.get('add_friend');
        if (friendParam) {
          const decoded = decodeURIComponent(friendParam);
          const parts = decoded.split('|');
          const cleanFriend = decodeURIComponent(parts[0] || '').trim().slice(0, 24);
          const cleanFac = parts[2] ? decodeURIComponent(parts[2]).trim().slice(0, 24) : '';
          if (cleanFriend) {
            const newId = `qr_link_${Date.now()}`;
            setFriendNotes((prev) => [
              {
                id: newId,
                threadId: `dm_qr_${Date.now()}`,
                name: cleanFriend,
                doodleIdx: (cleanFriend.length % 6) as 0 | 1 | 2 | 3 | 4 | 5,
                text: cleanFac ? `${cleanFac} · リンク経由で友だち追加！` : 'リンク経由で友だちになりました！',
                remaining: 86400,
                unread: true,
                friendsOnly: true,
              },
              ...prev,
            ]);
          }
        }
      } catch {
        // Ignore query / tutorial restore error
      }
    }
    setHydrated(true);
  }, []);

  const offlineQueueScope = sessionUserId || email || 'local-student';
  const pendingSyncCount = usePendingOfflineSyncCount(offlineQueueScope);

  // Keep "read" state of app notifications across reloads so the unread badge never reappears after checking
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem('komanavi_read_notif_ids_v1');
      const ids = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(ids) && ids.length > 0) {
        const readIds = new Set(ids.filter((x): x is string => typeof x === 'string'));
        setNotifications((prev) => prev.map((n) => (readIds.has(n.id) ? { ...n, read: true } : n)));
      }
    } catch {
      // ignore broken storage
    }
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem('komanavi_read_notif_ids_v1');
      const prevIds = raw ? (JSON.parse(raw) as unknown) : [];
      const merged = new Set<string>(
        Array.isArray(prevIds) ? prevIds.filter((x): x is string => typeof x === 'string') : []
      );
      notifications.forEach((n) => {
        if (n.read) merged.add(n.id);
      });
      window.localStorage.setItem('komanavi_read_notif_ids_v1', JSON.stringify(Array.from(merged).slice(-200)));
    } catch {
      // ignore storage errors
    }
  }, [notifications, hydrated]);

  // Live/remote refreshes can re-deliver friend notes as unread; honor locally recorded read ids
  useEffect(() => {
    if (readNoteIds.length === 0) return;
    setFriendNotes((prev) =>
      prev.some((n) => n.unread && readNoteIds.includes(n.id))
        ? prev.map((n) => (n.unread && readNoteIds.includes(n.id) ? { ...n, unread: false } : n))
        : prev
    );
  }, [friendNotes, readNoteIds]);

  useEffect(() => {
    void registerKomaNaviServiceWorker();
  }, []);

  useEffect(() => {
    const scope = (sessionUserId || email || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (typeof window !== 'undefined' && hydrated) {
      try {
        window.localStorage.setItem(`komanavi_tutorial_done_v1_${scope}`, JSON.stringify(tutorialCompletedSteps));
      } catch {
        // Ignore storage errors
      }
    }
  }, [tutorialCompletedSteps, sessionUserId, email, hydrated]);

  useEffect(() => {
    if (!sessionUserId || !isSupabaseConfigured) return;
    const runFlush = () => {
      void flushOfflineMutations(offlineQueueScope, async (item) => {
        if (item.type === 'delete_post') {
          return deleteRemotePost(String(item.payload.postId ?? ''), sessionUserId);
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
  }, [exp, uni, peerDriftPts, sessionUserId, hydrated]);

  // Phase 2: Load live university-isolated Board / KomaTomo / Friend Notes + Realtime subscription
  useEffect(() => {
    if (!isSupabaseConfigured || !onboarded) return;
    let cancelled = false;
    const activeUniId = getUniversityId(uni);
    const activeUid = sessionUserId || email || 'local-student';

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
        setKomaThreads(
          reconcileThreadReadState({
            threads: liveThreads,
            watermarks: komaWatermarksRef.current,
            deletedIds: komaPrefsRef.current.deleted,
            mutedIds: komaPrefsRef.current.muted,
            blockedIds: blockedAuthorsRef.current,
          })
        );
      } else {
        if (livePosts.length > 0) setPosts(livePosts);
        if (liveKoma.length > 0) setKomaProfiles(liveKoma);
        if (liveNotes.length > 0) setFriendNotes(liveNotes);
        if (liveThreads.length > 0) {
          setKomaThreads(
            reconcileThreadReadState({
              threads: liveThreads,
              watermarks: komaWatermarksRef.current,
              deletedIds: komaPrefsRef.current.deleted,
              mutedIds: komaPrefsRef.current.muted,
              blockedIds: blockedAuthorsRef.current,
            })
          );
        }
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
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [uni, onboarded, sessionUserId, email, asiatoNotifEnabled]);

  // Foreground resume & network recovery: refresh local watermarks and pull REST delta safely
  useEffect(() => {
    if (!onboarded) return;
    let lastResumeSyncAt = 0;
    const unsubResume = subscribeForegroundResume(() => {
      reloadLocalReadPreferences();
      const now = Date.now();
      if (now - lastResumeSyncAt < 3000) return;
      lastResumeSyncAt = now;
      if (sessionUserId && isSupabaseConfigured) {
        void syncFromSupabase(sessionUserId, uni);
        void fetchLiveKomaThreads(getUniversityId(uni), sessionUserId).then((liveThreads) => {
          if (liveThreads.length === 0) return;
          setKomaThreads(
            reconcileThreadReadState({
              threads: liveThreads,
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
  }, [onboarded, sessionUserId, uni, reloadLocalReadPreferences, syncFromSupabase]);

  // Phase 3: Native iOS ATT Pre-Prompt, Google AdMob Banner, & Native Push Token Registration
  useEffect(() => {
    if (!onboarded || tutorialIntroPending || showTutorial || tutorialLiveActive || !isAdsEnabled()) return;
    if (shouldShowIosAttPrePrompt()) {
      const t = setTimeout(() => setShowAttModal(true), 700);
      return () => clearTimeout(t);
    }
    void initializeNativeAdMob();
  }, [onboarded, tutorialIntroPending, showTutorial, tutorialLiveActive]);

  useEffect(() => {
    if (!onboarded || tutorialIntroPending || showTutorial || tutorialLiveActive) return;
    const activeUid = sessionUserId || email || '';
    if (!activeUid) return;
    if (isIapEnabled()) {
      void initRevenueCat(activeUid);
      void fetchReviewRewardStatus(sessionUserId).then((st) => {
        if (st.paidIineStock > 0) setPurchasedLikes((prev) => Math.max(prev, st.paidIineStock));
      });
    }
    const onBalChange = (ev: Event) => {
      const nextStock = Number((ev as CustomEvent<{ paidIineStock?: number }>).detail?.paidIineStock ?? 0);
      if (nextStock > 0) {
        setPurchasedLikes((prev) => Math.max(prev, nextStock));
      }
    };
    window.addEventListener('komanavi-iine-balance-changed', onBalChange);
    if (permPush) void registerNativePushToken({
      userId: activeUid,
      universityId: getUniversityId(uni),
      asiatoEnabled: asiatoNotifEnabled,
      firstPeriodEnabled: firstPeriodReminder,
    });
    return () => {
      window.removeEventListener('komanavi-iine-balance-changed', onBalChange);
    };
  }, [onboarded, sessionUserId, email, uni, permPush, tutorialIntroPending, showTutorial, tutorialLiveActive, asiatoNotifEnabled, firstPeriodReminder]);

  useEffect(() => {
    const activeUid = sessionUserId || email || '';
    if (!activeUid) return;
    void syncPushPreferences({
      userId: activeUid,
      asiatoEnabled: asiatoNotifEnabled,
      firstPeriodEnabled: firstPeriodReminder,
    });
  }, [asiatoNotifEnabled, firstPeriodReminder, sessionUserId, email]);

  const catalogStudentRef = useRef({ faculty, year });
  catalogStudentRef.current = { faculty, year };

  useEffect(() => {
    let cancelled = false;
    const university = getSupportedUniversity(uni);
    const liveCatalog = isSupabaseConfigured && university
      ? fetchLiveV6CoursesByUniversity(university.id).catch(() => null)
      : null;
    void loadAndMergeUniversityDatabase(ALL_INITIAL_COURSE_CATALOG, RITSUMEI_SYLLABUS, uni).then(async (merged) => {
      if (cancelled) return;
      setCatalogAvailability({ university: uni, hasR2Catalog: merged.hasR2Catalog });
      let nextCatalog = merged.catalog;
      setSyllabusCourses(merged.syllabus);
      if (merged.uniRule) {
        const { faculty, year } = catalogStudentRef.current;
        const capSpec = getSemesterCapForStudent(uni, faculty, year);
        setGraduationSettings((prev) => ({
          ...prev,
          capLimit: capSpec.capLimit || merged.uniRule?.capLimit || prev.capLimit,
          requiredTotalCredits: merged.uniRule?.requiredTotalCredits ?? prev.requiredTotalCredits,
          gpaScale: merged.uniRule?.gpaScale ?? prev.gpaScale,
        }));
      }

      if (liveCatalog && university) {
        const activeRes = await liveCatalog;
        if (cancelled) return;
        const liveItems = activeRes ? mapLiveCoursesToCatalogItems(activeRes.courses, university.name) : [];
        if (liveItems.length > 0) {
          const byCode = new Map<string, CourseCatalogItem>();
          for (const item of nextCatalog) byCode.set(item.courseCode, item);
          for (const item of liveItems) byCode.set(item.courseCode, item);
          nextCatalog = Array.from(byCode.values());
        }
      }

      const cachedTipsMap = loadSavedCourseAiTipsCache();
      if (Object.keys(cachedTipsMap).length > 0) {
        nextCatalog = nextCatalog.map((item) => {
          const hit = cachedTipsMap[buildCourseAiCacheKey(item.universityName || uni, item.courseCode)];
          if (!hit || !Array.isArray(hit.aiStudyTips) || hit.aiStudyTips.length < 8) return item;
          return {
            ...item,
            aiStudyTips: hit.aiStudyTips,
            ...(hit.summaryJp ? { summary: { ...item.summary, jp: hit.summaryJp } } : {}),
            ...(hit.tags && hit.tags.length > 0 ? { tags: hit.tags } : {}),
            ...(hit.sampleReview ? { sampleReview: hit.sampleReview } : {}),
            copyrightSafeNotice: hit.attribution,
            lastAiSyncedAt: '保存済 · 8項目',
          };
        });
      }

      if (!cancelled) setCourseCatalog(nextCatalog);
    });
    return () => {
      cancelled = true;
    };
  }, [uni]);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    syncSystemBarsTheme(themeMode === 'dark');
  }, [themeMode]);

  useEffect(() => {
    if (fontId === 'custom') return;
    const preset = FONT_PRESETS.find((x) => x.id === fontId) ?? FONT_PRESETS[0];
    document.documentElement.style.setProperty('--font-sans', preset.stack);
    document.body.style.fontFamily = preset.stack;
  }, [fontId]);

  const uniRef = useRef(uni);
  useEffect(() => {
    uniRef.current = uni;
  }, [uni]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthBootSettled(true);
      return;
    }
    let active = true;
    void getActiveSession()
      .then(async (session) => {
        if (!active) return;
        if (session?.user) {
          setSessionUserId(session.user.id);
          if (session.user.email) setEmail(session.user.email);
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
        setSessionUserId(session.user.id);
        if (session.user.email) setEmail(session.user.email);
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
  }, [syncFromSupabase]);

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

  useEffect(() => {
    if (!hydrated || tutorialLiveActive) return;
    savePersistedState({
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
      myNote,
      myNoteRemaining,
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
    }, sessionUserId || email || null);
  }, [
    hydrated,
    tutorialLiveActive,
    sessionUserId,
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
    myNote,
    myNoteRemaining,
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

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const swipeState = useRef<{
    mode: 'idle' | 'pending' | 'horizontal' | 'vertical';
    sx: number;
    sy: number;
    dx: number;
    t0: number;
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
    mapEdge?: boolean;
  }>({
    mode: 'idle',
    sx: 0,
    sy: 0,
    dx: 0,
    t0: 0,
    pointerId: null,
    source: null,
    mapEdge: false,
  });
  const didSwipeDragRef = useRef(false);
  const wheelSwipeRef = useRef<{ dx: number; lastTs: number; cooldownUntil: number }>({
    dx: 0,
    lastTs: 0,
    cooldownUntil: 0,
  });

  const showToast = useCallback((_message: string) => {}, []);

  const handleRefreshHomeBoards = useCallback(async () => {
    if (sessionUserId) {
      await syncFromSupabase(sessionUserId, uni);
    } else {
      const livePosts = await fetchLiveBoardPosts(getUniversityId(uni));
      if (livePosts.length > 0) {
        setPosts(livePosts);
      }
    }
  }, [sessionUserId, syncFromSupabase, uni]);

  const snapTrack = useCallback((idx: number, animate = true) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = animate ? 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    track.style.transform = `translate3d(${-idx * 20}%, 0, 0)`;
  }, []);

  const switchChapter = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(4, idx));
    setActiveChapter(clamped);
    snapTrack(clamped, !tutorialLiveRef.current);
    if (!tutorialLiveRef.current) reloadLocalReadPreferences();
  }, [snapTrack, reloadLocalReadPreferences]);

  const requestTutorialIntro = useCallback((source: 'signup' | 'manual') => {
    closeAllOverlays();
    setShowMyPage(false);
    setTutorialCompleteBanner(false);
    if (source === 'signup') {
      setActiveChapter(0);
      setTutorialSeen(false);
      setTutorialCompletedSteps([]);
    }
    setTutorialIntroPending(source);
  }, []);

  useEffect(() => {
    if (!onboarded || !hydrated || !tutorialIntroPending) return;
    const frame = window.requestAnimationFrame(() => {
      if (tutorialIntroPending === 'signup') snapTrack(0, false);
      setTutorialIntroPending(null);
      setShowTutorial(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [onboarded, hydrated, tutorialIntroPending, snapTrack]);

  const tutorialStateSnapshotRef = useRef<{
    plansJson: string;
    dmThreadsJson: string;
    storageSnap: Record<string, string | null>;
  } | null>(null);

  const captureTutorialAbsencesSnapshot = useCallback(() => {
    const storageSnap: Record<string, string | null> = {};
    if (typeof window !== 'undefined') {
      for (const k of TUTORIAL_SCOPED_STORAGE_KEYS) {
        try {
          storageSnap[k] = window.localStorage.getItem(k);
        } catch {
          storageSnap[k] = null;
        }
      }
    }
    tutorialStateSnapshotRef.current = {
      plansJson: JSON.stringify(plans),
      dmThreadsJson: JSON.stringify(dmThreads),
      storageSnap,
    };
  }, [plans, dmThreads]);

  const restoreTutorialAbsencesSnapshot = useCallback(() => {
    const snap = tutorialStateSnapshotRef.current;
    if (!snap) return;
    tutorialStateSnapshotRef.current = null;

    try {
      const restoredPlans = JSON.parse(snap.plansJson) as Record<PlanCode, TimetableCourse[]>;
      setPlans(restoredPlans);
    } catch {
      // ignore
    }

    try {
      const restoredDms = JSON.parse(snap.dmThreadsJson) as typeof dmThreads;
      setDmThreads(restoredDms);
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      for (const k of TUTORIAL_SCOPED_STORAGE_KEYS) {
        try {
          const orig = snap.storageSnap[k];
          if (orig === null || orig === undefined) {
            window.localStorage.removeItem(k);
          } else {
            window.localStorage.setItem(k, orig);
          }
        } catch {
          // ignore
        }
      }
    }

    showToast('チュートリアル中に試した設定・時間割・カウンターを元の状態に初期化しました');
  }, [showToast]);

  const recoveryFrameRef = useRef<number | null>(null);
  const recoverStepContext = useCallback((stepId: string) => {
    if (recoveryFrameRef.current !== null) window.cancelAnimationFrame(recoveryFrameRef.current);
    closeAllOverlays();
    recoveryFrameRef.current = window.requestAnimationFrame(() => {
      recoveryFrameRef.current = null;
      if (!tutorialLiveRef.current || INTERACTIVE_TUTORIAL_STEPS[tutorialStepRef.current]?.id !== stepId) return;
      window.dispatchEvent(new CustomEvent('komanavi-tutorial-recover', { detail: { stepId } }));
    });
  }, []);

  useEffect(() => {
    if (!tutorialLiveActive) return;
    const step = INTERACTIVE_TUTORIAL_STEPS[tutorialLiveStepIdx];
    if (!step?.needsRecovery) return;
    const frame = window.requestAnimationFrame(() => {
      const shell = document.getElementById('komanavi-modal-root')?.parentElement;
      if (!shell) return;
      const bounds = shell.getBoundingClientRect();
      const found = Array.from(shell.querySelectorAll<HTMLElement>(`[data-tutorial-target="${step.targetId}"]`)).some((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.right > bounds.left && rect.left < bounds.right;
      });
      if (!found) recoverStepContext(step.id);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (recoveryFrameRef.current !== null) window.cancelAnimationFrame(recoveryFrameRef.current);
      recoveryFrameRef.current = null;
    };
  }, [tutorialLiveActive, tutorialLiveStepIdx, recoverStepContext]);

  const endTutorialTour = (completed: boolean) => {
    tutorialLiveRef.current = false;
    closeAllOverlays();
    restoreTutorialAbsencesSnapshot();
    setTutorialLiveActive(false);
    setTutorialSeen(true);
    if (completed) {
      switchChapter(0);
      setTutorialCompleteBanner(true);
    }
    if (tutorialDeferredSyncRef.current && sessionUserId) {
      tutorialDeferredSyncRef.current = false;
      void syncFromSupabase(sessionUserId, uni);
    }
  };

  // Unified LIFO overlay back-button & chapter-swipe lock
  useOverlayLock(Boolean(activeDmId), () => setActiveDmId(null));
  useOverlayLock(showMyPage, () => setShowMyPage(false));
  useOverlayLock(showRankSheet, () => setShowRankSheet(false));
  useOverlayLock(showNotificationInbox, () => setShowNotificationInbox(false));
  useOverlayLock(courseSearchOpen, () => {
    setCourseSearchOpen(false);
    setCourseSearchTargetCode(null);
  });
  useOverlayLock(showTutorial, () => {
    setShowTutorial(false);
    setTutorialSeen(true);
  });
  useOverlayLock(showAttModal, () => {
    markIosAttPrompted();
    setShowAttModal(false);
  });
  useOverlayLock(Boolean(legalCenterState), () => setLegalCenterState(null));

  const activeChapterRef = useRef(activeChapter);
  useEffect(() => {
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
      if (isOverlaySwipeBlocked() && swipeState.current.mode !== 'idle') {
        swipeState.current = {
          mode: 'idle',
          sx: 0,
          sy: 0,
          dx: 0,
          t0: 0,
          pointerId: null,
          source: null,
        };
        didSwipeDragRef.current = false;
        snapTrack(activeChapterRef.current, true);
      }
    });
    return () => {
      unsubOverlay();
      setRootBackFallback(null);
    };
  }, [snapTrack, switchChapter]);

  const rollRandomDoodle = () => {
    setDoodleIdx((prev) => {
      let next = Math.floor(Math.random() * 35);
      if (next === prev) next = (next + 1) % 35;
      if (sessionUserId) {
        void updateRemoteUserSettings(sessionUserId, { doodle_no: next + 1 });
      }
      return next;
    });
    setCustomPhotoUrl(null);
  };

  const handleSelectFontPreset = (id: Exclude<FontPresetId, 'custom'>) => {
    const f = FONT_PRESETS.find((x) => x.id === id) ?? FONT_PRESETS[0];
    setFontId(f.id);
    document.documentElement.style.setProperty('--font-sans', f.stack);
    document.body.style.fontFamily = f.stack;
  };

  const handleLoadCustomFont = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const familyName = 'KomaNaviUserCustomFont';
      const fontFace = new FontFace(familyName, buffer);
      const loaded = await fontFace.load();
      document.fonts.add(loaded);
      const stack = `"${familyName}", "Noto Serif JP", "Noto Sans JP", serif`;
      setFontId('custom');
      setCustomFontName(file.name.replace(/\.(ttf|otf|woff2?)$/i, ''));
      document.documentElement.style.setProperty('--font-sans', stack);
      document.body.style.fontFamily = stack;
      showToast(`フォント「${file.name}」を適用しました`);
    } catch {
      showToast('フォントの読み込みに失敗しました');
    }
  };

  const handleAddSingleCourse = (course: Omit<TimetableCourse, 'id'>) => {
    const tempId = `tc_${crypto.randomUUID()}`;
    const remainingOnDay = plans[activePlan].filter((x) => !(x.day === course.day && x.period === course.period));
    const colorTakenOnDay = remainingOnDay.some((x) => x.day === course.day && x.colorIdx === course.colorIdx);
    const assignedColor =
      !course.colorLocked && colorTakenOnDay ? pickDistinctDayColor(remainingOnDay, course.day) : course.colorIdx;
    const newCourse: TimetableCourse = { ...course, colorIdx: assignedColor, id: tempId };
    setPlans((prev) => ({
      ...prev,
      [activePlan]: [...prev[activePlan].filter((x) => !(x.day === course.day && x.period === course.period)), newCourse],
    }));
    showToast(`「${course.name}」を追加しました`);
    const remotePlanId = remotePlanIds[activePlan];
    if (!tutorialLiveRef.current && sessionUserId && remotePlanId) {
      void addRemoteTimetableCourse(remotePlanId, course).then((created) => {
        if (!created) return;
        setPlans((prev) => ({
          ...prev,
          [activePlan]: prev[activePlan].map((c) => (c.id === tempId ? { ...c, id: created.id } : c)),
        }));
      });
    }
    return tempId;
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
        const localResult = await atomicReplaceTimetablePlan({ plans, activePlan: targetPlan, nextCourses: stamped });
        if (!localResult.ok) {
          showToast(localResult.error ?? '時間割の事前検証に失敗しました');
          return false;
        }

        if (tutorialLiveActive) {
          setPlans((previous) => ({ ...previous, [targetPlan]: stamped }));
          return true;
        }

        let savedCourses = stamped;
        if (sessionUserId && isSupabaseConfigured && !showTutorial) {
          const planId = remotePlanIds[targetPlan];
          if (!planId) {
            showToast('時間割を同期しています。時間をおいて再試行してください。');
            return false;
          }
          const result = await replaceRemoteTimetablePlanAtomic({ planId, nextCourses: stamped });
          if (!result.ok) {
            showToast(result.error);
            return false;
          }
          savedCourses = stamped.map((course) => ({
            ...course,
            id: result.idBySlot.get(`${course.day}-${course.period}`) ?? course.id,
          }));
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
        showToast(`Plan ${targetPlan} を新しい時間割（${savedCourses.length}科目）で更新しました`);
        return true;
      } finally {
        importingPlanRef.current = false;
      }
    },
    [activePlan, plans, uni, remotePlanIds, sessionUserId, showToast, showTutorial, tutorialLiveActive]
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
    }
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
    if (sessionUserId) {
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
    showToast('レビューを削除しました');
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
    [courseCatalog, uni, byokGeminiKey]
  );

  const unreadSummary = useMemo(
    () =>
      aggregateUnreadState({
        dmThreads,
        friendNotes,
        readNoteIds,
        dmPrefs,
        dmWatermarks,
        activeDmId,
        blockedAuthorLabels: blockedAuthors,
        komaThreads,
        komaWatermarks,
        komaPrefs,
        notifications,
        currentUserId: sessionUserId,
      }),
    [
      dmThreads,
      friendNotes,
      readNoteIds,
      dmPrefs,
      dmWatermarks,
      activeDmId,
      blockedAuthors,
      komaThreads,
      komaWatermarks,
      komaPrefs,
      notifications,
      sessionUserId,
    ]
  );

  const hasUnreadDm = unreadSummary.hasUnreadMessages;
  const hasUnreadKoma = unreadSummary.hasUnreadKoma;
  const syncStatusLabel = remoteSynced
    ? 'オンライン同期済'
    : isSupabaseConfigured
      ? 'オンライン待機'
      : '端末保存中';

  return (
    <div className="komanavi-app-frame relative flex flex-col overflow-hidden bg-white text-[#111111]">
      {!onboarded ? (
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[#FFFFFF] pb-[var(--sab)]">
          <OnboardingView
            uni={uni}
            email={email}
            doodleIdx={doodleIdx}
            customPhotoUrl={customPhotoUrl}
            nickname={nickname}
            faculty={faculty}
            year={year}
            accountRoleMode={accountRoleMode}
            onChangeAccountRoleMode={setAccountRoleMode}
            permPush={permPush}
            permLocation={permLocation}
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
            onUploadPhoto={(url) => setCustomPhotoUrl(url)}
            onChangeNickname={setNickname}
            onChangeFaculty={setFaculty}
            onChangeYear={setYear}
            onTogglePush={() => setPermPush((v) => !v)}
            onToggleLocation={() => setPermLocation((v) => !v)}
            onToggleStorage={() => setPermStorage((v) => !v)}
            onToggleClipboard={() => setPermClipboard((v) => !v)}
            onToggleCamera={() => setPermCamera((v) => !v)}
            onToggleMicrophone={() => setPermMicrophone((v) => !v)}
            onToggleCalendar={() => setPermCalendar((v) => !v)}
            onSetPermission={(key, allow) => {
              if (key === 'push') setPermPush(allow);
              else if (key === 'location') setPermLocation(allow);
              else if (key === 'storage') setPermStorage(allow);
              else if (key === 'camera') setPermCamera(allow);
              else if (key === 'microphone') setPermMicrophone(allow);
              else if (key === 'clipboard') setPermClipboard(allow);
              else if (key === 'calendar') setPermCalendar(allow);
            }}
            onComplete={() => {
              setOnboarded(true);
              requestTutorialIntro('signup');
              if (sessionUserId) {
                void upsertRemoteProfile({
                  uni,
                  nickname,
                  faculty,
                  year,
                  doodleIdx,
                  permLocation,
                  permPush,
                }).then((res) => {
                  if (res.ok) void syncFromSupabase(sessionUserId, uni);
                });
              }
            }}
            onToast={showToast}
          />
        </div>
      ) : (
        <>
          <OfflineStatusBanner pendingSyncCount={pendingSyncCount} />
          <main
            ref={viewportRef}
            style={{ touchAction: 'pan-y' }}
            className="flex-1 overflow-hidden bg-[#FFFFFF] relative select-none sm:select-text"
            onScroll={(e) => {
              if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
            }}
            onClickCapture={(e) => {
              if (didSwipeDragRef.current) {
                e.preventDefault();
                e.stopPropagation();
                didSwipeDragRef.current = false;
              }
            }}
            onWheel={(e) => {
              if (
                isOverlaySwipeBlocked() ||
                showMyPage ||
                showRankSheet ||
                activeDmId ||
                courseSearchOpen ||
                showTutorial ||
                showAttModal ||
                legalCenterState
              ) {
                return;
              }
              const target = e.target as HTMLElement;
              const allowChapterSwipe = Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
              if (!allowChapterSwipe && target.closest('[data-no-chapter-swipe="strict"], .leaflet-container, .gm-style, input, textarea, select, option')) {
                return;
              }
              const hScroll = target.closest('[data-no-chapter-swipe]') as HTMLElement | null;
              if (hScroll) {
                const canScrollRight = e.deltaX > 0 && hScroll.scrollLeft + hScroll.clientWidth < hScroll.scrollWidth - 2;
                const canScrollLeft = e.deltaX < 0 && hScroll.scrollLeft > 2;
                if (canScrollRight || canScrollLeft) return;
              }
              if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.35 || Math.abs(e.deltaX) < 6) return;
              const now = Date.now();
              const w = wheelSwipeRef.current;
              if (now < w.cooldownUntil) return;
              if (now - w.lastTs > 260) w.dx = 0;
              w.lastTs = now;
              w.dx += e.deltaX;
              if (Math.abs(w.dx) >= 52) {
                const dir = w.dx > 0 ? 1 : -1;
                w.dx = 0;
                w.cooldownUntil = now + 420;
                switchChapter(activeChapter + dir);
              }
            }}
            onTouchStart={(e) => {
              if (
                e.touches.length !== 1 ||
                isOverlaySwipeBlocked() ||
                showMyPage ||
                showRankSheet ||
                activeDmId ||
                courseSearchOpen ||
                showTutorial ||
                showAttModal ||
                legalCenterState
              ) {
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = e.touches[0].clientX - rect.left;
              const target = e.target as HTMLElement;
              const isMapEdge = Boolean(target.closest('[data-map-edge-swipe]'));
              // Guard screen left/right 10px edges for OS back gesture (except intentional map edge rail inside viewport)
              if (!isMapEdge && (relX < 12 || relX > rect.width - 12)) return;
              const allowChapterSwipe = isMapEdge || Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
              if (!allowChapterSwipe && target.closest('input, textarea, select, option, [data-no-chapter-swipe="strict"], .leaflet-container, .gm-style')) return;
              const noSwipeEl = target.closest('[data-no-chapter-swipe]') as HTMLElement | null;
              if (!isMapEdge && noSwipeEl && noSwipeEl.scrollWidth > noSwipeEl.clientWidth + 2) return;
              swipeState.current = {
                mode: 'pending',
                sx: e.touches[0].clientX,
                sy: e.touches[0].clientY,
                dx: 0,
                t0: Date.now(),
                pointerId: null,
                source: 'touch',
                mapEdge: isMapEdge,
              };
            }}
            onTouchMove={(e) => {
              if (isOverlaySwipeBlocked()) {
                if (swipeState.current.mode !== 'idle') {
                  swipeState.current.mode = 'idle';
                  swipeState.current.source = null;
                  snapTrack(activeChapter, true);
                }
                return;
              }
              const st = swipeState.current;
              if (st.source !== 'touch' || st.mode === 'idle' || st.mode === 'vertical' || e.touches.length !== 1) return;
              const deltaX = e.touches[0].clientX - st.sx;
              const deltaY = e.touches[0].clientY - st.sy;
              if (st.mode === 'pending') {
                if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
                if (Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
                  st.mode = 'horizontal';
                  st.sx = e.touches[0].clientX;
                  if (trackRef.current) trackRef.current.style.transition = 'none';
                } else {
                  st.mode = 'vertical';
                  return;
                }
              }
              if (st.mode === 'horizontal' && trackRef.current && viewportRef.current) {
                const rawDx = e.touches[0].clientX - st.sx;
                st.dx =
                  (activeChapter === 0 && rawDx > 0) || (activeChapter === 4 && rawDx < 0) ? rawDx * 0.28 : rawDx;
                const frameW = viewportRef.current.clientWidth || 430;
                trackRef.current.style.transform = `translate3d(${-activeChapter * frameW + st.dx}px, 0, 0)`;
              }
            }}
            onTouchEnd={() => {
              const st = swipeState.current;
              if (st.source !== 'touch') return;
              if (st.mode !== 'horizontal') {
                st.mode = 'idle';
                st.source = null;
                return;
              }
              st.mode = 'idle';
              st.source = null;
              const frameW = viewportRef.current?.clientWidth || 430;
              const isFlick = !st.mapEdge && Date.now() - st.t0 < 260 && Math.abs(st.dx) > 36;
              const threshold = st.mapEdge ? Math.max(120, frameW * 0.42) : isFlick ? 36 : Math.max(48, frameW * 0.16);
              if (st.dx < -threshold && activeChapter < 4) switchChapter(activeChapter + 1);
              else if (st.dx > threshold && activeChapter > 0) switchChapter(activeChapter - 1);
              else switchChapter(activeChapter);
              st.mapEdge = false;
            }}
            onTouchCancel={() => {
              const st = swipeState.current;
              if (st.source !== 'touch') return;
              st.mode = 'idle';
              st.source = null;
              st.mapEdge = false;
              switchChapter(activeChapter);
            }}
            onPointerDown={(e) => {
              if (
                e.pointerType === 'touch' ||
                e.button !== 0 ||
                isOverlaySwipeBlocked() ||
                showMyPage ||
                showRankSheet ||
                activeDmId ||
                courseSearchOpen ||
                showTutorial ||
                showAttModal ||
                legalCenterState
              ) {
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = e.clientX - rect.left;
              const target = e.target as HTMLElement;
              const isMapEdge = Boolean(target.closest('[data-map-edge-swipe]'));
              if (!isMapEdge && (relX < 12 || relX > rect.width - 12)) return;
              const allowChapterSwipe = isMapEdge || Boolean(target.closest('[data-allow-chapter-swipe="true"]'));
              if (!allowChapterSwipe && target.closest('input, textarea, select, option, [data-no-chapter-swipe="strict"], .leaflet-container, .gm-style')) return;
              const noSwipeEl = target.closest('[data-no-chapter-swipe]') as HTMLElement | null;
              if (!allowChapterSwipe && noSwipeEl && noSwipeEl.scrollWidth > noSwipeEl.clientWidth + 2) return;
              swipeState.current = {
                mode: 'pending',
                sx: e.clientX,
                sy: e.clientY,
                dx: 0,
                t0: Date.now(),
                pointerId: e.pointerId,
                source: 'pointer',
                mapEdge: isMapEdge,
              };
            }}
            onPointerMove={(e) => {
              if (isOverlaySwipeBlocked()) {
                if (swipeState.current.mode !== 'idle') {
                  swipeState.current.mode = 'idle';
                  swipeState.current.pointerId = null;
                  swipeState.current.source = null;
                  didSwipeDragRef.current = false;
                  snapTrack(activeChapter, true);
                }
                return;
              }
              const st = swipeState.current;
              if (st.source !== 'pointer' || st.pointerId !== e.pointerId || st.mode === 'idle' || st.mode === 'vertical') {
                return;
              }
              const deltaX = e.clientX - st.sx;
              const deltaY = e.clientY - st.sy;
              if (st.mode === 'pending') {
                if (Math.abs(deltaX) < 12 && Math.abs(deltaY) < 12) return;
                if (Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
                  st.mode = 'horizontal';
                  st.sx = e.clientX;
                  didSwipeDragRef.current = true;
                  if (trackRef.current) trackRef.current.style.transition = 'none';
                } else {
                  st.mode = 'vertical';
                  return;
                }
              }
              if (st.mode === 'horizontal' && trackRef.current && viewportRef.current) {
                const rawDx = e.clientX - st.sx;
                st.dx =
                  (activeChapter === 0 && rawDx > 0) || (activeChapter === 4 && rawDx < 0) ? rawDx * 0.28 : rawDx;
                const frameW = viewportRef.current.clientWidth || 430;
                trackRef.current.style.transform = `translate3d(${-activeChapter * frameW + st.dx}px, 0, 0)`;
              }
            }}
            onPointerUp={(e) => {
              const st = swipeState.current;
              if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
              const wasHorizontal = st.mode === 'horizontal';
              st.mode = 'idle';
              st.pointerId = null;
              st.source = null;
              if (!wasHorizontal) {
                didSwipeDragRef.current = false;
                return;
              }
              setTimeout(() => {
                didSwipeDragRef.current = false;
              }, 80);
              const frameW = viewportRef.current?.clientWidth || 430;
              const isFlick = !st.mapEdge && Date.now() - st.t0 < 260 && Math.abs(st.dx) > 36;
              const threshold = st.mapEdge ? Math.max(120, frameW * 0.42) : isFlick ? 36 : Math.max(48, frameW * 0.16);
              if (st.dx < -threshold && activeChapter < 4) switchChapter(activeChapter + 1);
              else if (st.dx > threshold && activeChapter > 0) switchChapter(activeChapter - 1);
              else switchChapter(activeChapter);
              st.mapEdge = false;
            }}
            onPointerCancel={(e) => {
              const st = swipeState.current;
              if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
              st.mode = 'idle';
              st.pointerId = null;
              st.source = null;
              didSwipeDragRef.current = false;
              switchChapter(activeChapter);
            }}
          >
            <div
              ref={trackRef}
              style={{
                display: 'flex',
                width: '500%',
                height: '100%',
                willChange: 'transform',
                transition: 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)',
                transform: `translate3d(${-activeChapter * 20}%, 0, 0)`,
              }}
            >
              <section className="w-[20%] h-full overflow-y-auto overflow-x-hidden no-scrollbar">
                <HomeBoardChapter
                  uni={uni}
                  userId={offlineQueueScope}
                  nickname={nickname}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  exp={exp}
                  peerDriftPts={peerDriftPts}
                  accountRoleMode={accountRoleMode}
                  boardDirectory={boardDirectory}
                  notices={notices}
                  posts={posts}
                  blockedAuthors={blockedAuthors}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 0 && !dismissedTips.includes('board_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('board_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'board_modal_v1']);
                    }
                  }}
                  onOpenRank={() => setShowRankSheet(true)}
                  onOpenMyPage={() => setShowMyPage(true)}
                  unreadNotificationsCount={unreadSummary.unreadAppNotificationCount}
                  onOpenNotifications={() => setShowNotificationInbox(true)}
                  onApplyNoticeCourseStatus={(notice) => {
                    if (!notice.matchedCourseId || !notice.noticeAction) return;
                    const currentCourses = plans[activePlan] ?? [];
                    const matched = currentCourses.find((c) => c.id === notice.matchedCourseId);
                    if (!matched) {
                      showToast('該当講義が現在のPlanに見つかりませんでした');
                      return;
                    }
                    if (notice.noticeAction === 'cancelled' || notice.noticeAction === 'makeup') {
                      const nextStatus = notice.noticeAction;
                      setPlans((prev) => ({
                        ...prev,
                        [activePlan]: (prev[activePlan] ?? []).map((c) =>
                          c.id === matched.id ? { ...c, status: nextStatus } : c
                        ),
                      }));
                      if (!tutorialLiveRef.current && sessionUserId && UUID_RE.test(matched.id)) {
                        void updateRemoteTimetableCourse(matched.id, { status: nextStatus });
                      }
                      switchChapter(1);
                      showToast(
                        `「${matched.name}」に${nextStatus === 'cancelled' ? '休講' : '補講'}ステータスを反映しました`
                      );
                    } else {
                      switchChapter(1);
                      showToast(`「${matched.name}」の教室・時間割を確認してください`);
                    }
                  }}
                  onRefresh={handleRefreshHomeBoards}
                  onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
                  onBlockAuthor={(authorLabel) => {
                    setBlockedAuthors((prev) => (prev.includes(authorLabel) ? prev : [...prev, authorLabel]));
                    if (sessionUserId) void blockAuthorRemote(sessionUserId, getUniversityId(uni), authorLabel);
                  }}
                  onOpenCourseSearch={(q) => {
                    setCourseSearchQuery(q ?? '');
                    setCourseSearchTargetCode(null);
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
                    const target = boardDirectory.find((b) => b.id === id);
                    const nextFav = target ? !target.fav : true;
                    setBoardDirectory((prev) => prev.map((b) => (b.id === id ? { ...b, fav: nextFav } : b)));
                    if (sessionUserId && UUID_RE.test(id)) {
                      void setRemoteBoardFavorite(sessionUserId, id, nextFav);
                    }
                  }}
                  onCreateMiniBoard={(name) => {
                    const tempId = `bm_${Date.now()}`;
                    setBoardDirectory((prev) => [{ id: tempId, name, minor: true, fav: true }, ...prev]);
                    setExp((v) => v + 15);
                    showToast(`ミニ掲示板「${name}」を作成しました · +15 EXP`);
                    if (sessionUserId) {
                      void createRemoteMinorBoard(uni, sessionUserId, name).then((created) => {
                        if (!created) return;
                        setBoardDirectory((prev) => prev.map((b) => (b.id === tempId ? created : b)));
                      });
                    }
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
                    const order: ('募集中' | '取引中' | '手渡し完了')[] = ['募集中', '取引中', '手渡し完了'];
                    let nextFlea: '募集中' | '取引中' | '手渡し完了' | null = null;
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== postId) return p;
                        const cur = p.fleaStatus ?? '募集中';
                        nextFlea = order[(order.indexOf(cur) + 1) % order.length];
                        return { ...p, fleaStatus: nextFlea };
                      })
                    );
                    if (nextFlea) void updatePostFleaStatusRemote(postId, nextFlea);
                  }}
                  onReportPost={(id) => {
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== id || p.reportedByMe) return p;
                        const nextRep = p.reports + 1;
                        const blinded = nextRep >= 3;
                        if (blinded && p.isMine) {
                          setUserStrikes((s) => s + 1);
                        }
                        showToast(blinded ? '通報が3件に達したため自動非表示になりました' : `通報を受け付けました · ${nextRep}/3`);
                        return { ...p, reportedByMe: true, reports: nextRep, blinded };
                      })
                    );
                    if (sessionUserId && UUID_RE.test(id)) {
                      void submitRemotePostReport(id, sessionUserId).then((res) => {
                        if (!res) return;
                        setPosts((prev) =>
                          prev.map((p) =>
                            p.id === id ? { ...p, reports: res.reportCount, blinded: res.blinded } : p
                          )
                        );
                      });
                    }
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
                    const tempId = `c_${Date.now()}`;
                    let computedIsOp = false;
                    let computedLabel = '匿名';
                    const formattedBody = replyToLabel ? `@${replyToLabel} ${text}` : text;
                    const myRankLabel = formatCommunityRankLabel(exp, uni, peerDriftPts);
                    const targetPost = posts.find((x) => x.id === postId);
                    if (targetPost && !targetPost.isMine) {
                      setNotifications((prev) => [
                        {
                          id: `notif_comment_${Date.now()}`,
                          kind: 'reply',
                          title: `「${targetPost.board}」の投稿にコメントしました`,
                          body: text.slice(0, 60),
                          time: 'たった今',
                          read: true,
                          targetTab: 0,
                        },
                        ...prev.slice(0, 29),
                      ]);
                    }
                    setPosts((prev) =>
                      prev.map((p) => {
                        if (p.id !== postId) return p;
                        const isOp = Boolean(p.isMine);
                        computedIsOp = isOp;
                        if (isOp) {
                          computedLabel = '匿名 · 主';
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
                              },
                            ],
                          };
                        }
                        const maxAnon = p.comments.reduce((mx, c) => Math.max(mx, c.anonNum ?? 0), 0);
                        const myNum = p.myAnonIndex ?? maxAnon + 1;
                        computedLabel = `匿名${myNum}`;
                        return {
                          ...p,
                          myAnonIndex: myNum,
                          comments: [
                            ...p.comments,
                            {
                              id: tempId,
                              author: computedLabel,
                              authorRankBadge: myRankLabel,
                              anonNum: myNum,
                              isMine: true,
                              ...(replyToLabel ? { replyToLabel } : {}),
                              text,
                              time: 'たった今',
                            },
                          ],
                        };
                      })
                    );
                    setExp((v) => v + 5);
                    if (sessionUserId && UUID_RE.test(postId)) {
                      void addRemotePostComment({
                        postId,
                        userId: sessionUserId,
                        isAnonymous: true,
                        anonLabel: computedIsOp ? '主' : computedLabel,
                        body: formattedBody,
                      }).then((created) => {
                        if (!created) return;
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
                      });
                    }
                  }}
                  onCreatePost={(board, anon, title, body, fleaSpot) => {
                    if (userStrikes >= 3) {
                      showToast('警告ストライク累積（3回）のため一時的に投稿が制限されています');
                      return;
                    }
                    const rankLabel = formatCommunityRankLabel(exp, uni, peerDriftPts);
                    const tempId = `p_${Date.now()}`;
                    setPosts((prev) => [
                      {
                        id: tempId,
                        board,
                        author: anon ? '匿名' : `${nickname || 'ゲスト'}`,
                        authorRankBadge: rankLabel,
                        isObOg: accountRoleMode === 'obog',
                        anon,
                        isMine: true,
                        time: 'たった今',
                        createdMinutesAgo: 0,
                        title,
                        body,
                        likes: 1,
                        liked: true,
                        reports: 0,
                        reportedByMe: false,
                        blinded: false,
                        hidden: false,
                        ...(board === 'フリマ・譲ります'
                          ? { fleaStatus: '募集中' as const, fleaSpot: fleaSpot ?? '正門前' }
                          : {}),
                        comments: [],
                      },
                      ...prev,
                    ]);
                    setExp((v) => v + 20);

                    const targetBoard = boardDirectory.find((b) => b.name === board);
                    if (sessionUserId && targetBoard && UUID_RE.test(targetBoard.id)) {
                      void createRemotePost({
                        uni,
                        userId: sessionUserId,
                        boardId: targetBoard.id,
                        isAnonymous: anon,
                        title,
                        body,
                      }).then((created) => {
                        if (!created) return;
                        setPosts((prev) => prev.map((p) => (p.id === tempId ? { ...p, id: created.id } : p)));
                      });
                    }
                  }}
                  onHidePost={(id) => {
                    setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, hidden: true } : p)));
                  }}
                  onDeletePost={(postId) => {
                    setPosts((prev) => prev.filter((p) => p.id !== postId));
                    showToast('投稿を削除しました');
                    if (sessionUserId && UUID_RE.test(postId)) {
                      void deleteRemotePost(postId, sessionUserId).then((ok) => {
                        if (!ok) enqueueOfflineMutation(offlineQueueScope, 'delete_post', { postId });
                      });
                    }
                  }}
                  onDeleteComment={(postId, commentId) => {
                    setPosts((prev) =>
                      prev.map((p) =>
                        p.id === postId
                          ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
                          : p
                      )
                    );
                    showToast('コメントを削除しました');
                    if (sessionUserId && UUID_RE.test(commentId)) {
                      void deleteRemotePostComment(commentId, sessionUserId).then((ok) => {
                        if (!ok) enqueueOfflineMutation(offlineQueueScope, 'delete_comment', { commentId });
                      });
                    }
                  }}
                  onRestoreHiddenPosts={() => setPosts((prev) => prev.map((p) => ({ ...p, hidden: false })))}
                  onToast={showToast}
                />
              </section>

              <section className="w-[20%] h-full overflow-y-auto overflow-x-hidden no-scrollbar">
                <TimetableChapter
                  uni={uni}
                  faculty={faculty}
                  year={year}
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
                    const cr = currentCourses.reduce((s, c) => s + (Number(c.credits) || 2), 0);
                    const rec: SemesterArchiveRecord = {
                      id: `arch_${Date.now()}`,
                      semesterLabel,
                      savedAt: new Date().toISOString(),
                      courses: currentCourses.map((c) => ({ ...c })),
                      earnedCredits: cr,
                      termGpa: 3.9,
                    };
                    setSemesterArchives((prev) => [rec, ...prev]);
                    showToast(`「${semesterLabel}」の時間割をアーカイブしました`);
                  }}
                  permCalendar={permCalendar}
                  onOpenCalendarSettings={() => setShowMyPage(true)}
                  byokAiProvider={byokAiProvider}
                  byokGeminiKey={byokGeminiKey}
                  userId={sessionUserId}
                  userEmail={email}
                  authorLabel={`匿名 · ${formatCommunityRankLabel(exp, uni, peerDriftPts)}`}
                  onAddCourseReview={handleAddCourseReview}
                  onDeleteCourseReview={handleDeleteCourseReview}
                  themeMode={themeMode}
                  onToast={showToast}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 1 && !dismissedTips.includes('timetable_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('timetable_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'timetable_modal_v1']);
                    }
                  }}
                  onUpdateCourseTips={handleUpdateCourseTips}
                  onNavigateToAiSettings={() => {
                    setFocusMyPageSection('byok');
                    setShowMyPage(true);
                  }}
                  onOpenLegalReport={(target) => setLegalCenterState({ tab: 'copyright', reportTarget: target })}
                  onSelectPlan={setActivePlan}
                  onImportCourses={handleReplaceActivePlanCourses}
                  onUpdateCourse={(courseId, patch) => {
                    setPlans((prev) => ({
                      ...prev,
                      [activePlan]: prev[activePlan].map((c) => (c.id === courseId ? { ...c, ...patch } : c)),
                    }));
                    if (!tutorialLiveRef.current && sessionUserId && UUID_RE.test(courseId)) {
                      void updateRemoteTimetableCourse(courseId, patch);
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
                    setPlans((prev) => ({
                      ...prev,
                      [activePlan]: prev[activePlan].filter((c) => c.id !== courseId),
                    }));
                    showToast('講義を削除しました');
                    if (!tutorialLiveRef.current && sessionUserId && UUID_RE.test(courseId)) {
                      void deleteRemoteTimetableCourse(courseId);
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

              <section className="w-[20%] h-full overflow-y-auto overflow-x-hidden no-scrollbar">
                <MessagesChapter
                  uni={uni}
                  userId={sessionUserId}
                  mapCenter={campusData[selectedCampus]?.center}
                  myCourseNames={Array.from(
                    new Set((plans[activePlan] ?? []).map((c) => c.name).filter(Boolean))
                  )}
                  myDoodleIdx={doodleIdx}
                  myCustomPhotoUrl={customPhotoUrl}
                  myNote={myNote}
                  myNoteRemaining={myNoteRemaining}
                  friendNotes={friendNotes}
                  dmThreads={unreadSummary.reconciledDmThreads}
                  komaProfiles={komaProfiles}
                  activeThreadId={activeDmId}
                  onDeleteThread={(threadId) => {
                    const target = dmThreads.find((t) => t.id === threadId);
                    if (target && isMandatoryUniversityNoticeThread(target)) {
                      showToast('大学の教務・学事通知は削除できません（長押しで通知オフ可能）');
                      return;
                    }
                    markDmThreadRead(threadId);
                    setDmThreads((prev) => prev.filter((t) => t.id !== threadId));
                    if (activeDmId === threadId) setActiveDmId(null);
                    showToast('トークを削除しました');
                  }}
                  officialAccountVerified={officialAccountVerified}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 2 && !dismissedTips.includes('messages_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('messages_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'messages_modal_v1']);
                    }
                  }}
                  onApplyOfficialAccount={(payload) => {
                    setOfficialAccountVerified(true);
                    setDmThreads((prev) =>
                      prev.map((t) =>
                        t.category === '公式・通知'
                          ? {
                              ...t,
                              officialTier: 'official_verified',
                              sub: `${payload.organizationName} · ${payload.departmentRole} · 公式認証済`,
                              messages: [
                                ...t.messages,
                                {
                                  from: 'them',
                                  text: `【公式認証完了】${payload.organizationName}が公式アカウントとして登録されました。今後の学事・休講情報を直接配信します。`,
                                  time: 'たった今',
                                },
                              ],
                            }
                          : t
                      )
                    );
                    showToast('大学公式アカウント認証を反映しました');
                    void applyRemoteOfficialAccount({
                      userId: sessionUserId,
                      uni,
                      organizationName: payload.organizationName,
                      departmentRole: payload.departmentRole,
                      officialEmail: payload.officialEmail,
                      badgeTier: 'official_verified',
                    });
                  }}
                  onUpdateMyNote={(text) => {
                    setMyNote(text);
                    setMyNoteRemaining(text ? 60 : 0);
                    if (sessionUserId) {
                      void upsertMyStatusNoteRemote({ userId: sessionUserId, universityId: getUniversityId(uni), body: text });
                    }
                  }}
                  onMarkNoteRead={(noteId) => {
                    setReadNoteIds((prev) => (prev.includes(noteId) ? prev : [...prev, noteId]));
                    setFriendNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, unread: false } : n)));
                    if (sessionUserId) void markStatusNoteReadRemote(noteId, sessionUserId);
                  }}
                  onOpenThread={(id) => {
                    if (id) {
                      markDmThreadRead(id);
                    }
                    setActiveDmId(id);
                  }}
                  onMarkThreadRead={(id) => markDmThreadRead(id)}
                  onSendDm={(threadId, text, extra) => {
                    const sentIso = new Date().toISOString();
                    markDmThreadRead(threadId);
                    setDmThreads((prev) =>
                      prev.map((t) =>
                        t.id === threadId
                          ? {
                              ...t,
                              unread: false,
                              time: 'たった今',
                              messages: [
                                ...t.messages,
                                {
                                  id: `dm_${Date.now()}`,
                                  from: 'me',
                                  text,
                                  time: 'たった今',
                                  createdAtIso: sentIso,
                                  ...(extra ?? {}),
                                },
                              ],
                            }
                          : t
                      )
                    );
                    if (sessionUserId && UUID_RE.test(threadId)) {
                      void sendRemoteDmMessage(threadId, sessionUserId, text);
                    }
                  }}
                  onApplyCancelNoticeToTimetable={(noticeText) => {
                    const isCancel = noticeText.includes('休講');
                    const nextStatus = isCancel ? 'cancelled' : 'makeup';
                    const currentCourses = plans[activePlan] ?? [];
                    const matched = findMatchingEnrolledCourse(currentCourses, noticeText);
                    if (matched) {
                      setPlans((prev) => ({
                        ...prev,
                        [activePlan]: (prev[activePlan] ?? []).map((c) =>
                          c.id === matched.id ? { ...c, status: nextStatus } : c
                        ),
                      }));
                      if (!tutorialLiveRef.current && sessionUserId && UUID_RE.test(matched.id)) {
                        void updateRemoteTimetableCourse(matched.id, { status: nextStatus });
                      }
                      setActiveDmId(null);
                      switchChapter(1);
                      showToast(
                        `「${matched.name}」に${nextStatus === 'cancelled' ? '休講' : '補講'}ステータスを反映しました`
                      );
                    } else {
                      showToast('該当講義が現在のPlanに見つかりませんでした');
                    }
                  }}
                  onJumpToMap={() => switchChapter(3)}
                />
              </section>

              <section className="w-[20%] h-full overflow-y-auto overflow-x-hidden no-scrollbar flex flex-col">
                <MapChapter
                  uni={uni}
                  userId={sessionUserId || email || 'local-student'}
                  isAuthenticatedUser={Boolean(sessionUserId)}
                  nickname={nickname}
                  myStatusText={myNote}
                  locationSharing={permLocation}
                  selectedCampus={selectedCampus}
                  campusData={campusData}
                  radiusMeters={mapRadiusMeters}
                  friendNotes={friendNotes}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 3 && !dismissedTips.includes('map_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('map_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'map_modal_v1']);
                    }
                  }}
                  onChangeRadius={(r) => {
                    setMapRadiusMeters(r);
                  }}
                  onToggleLocation={() => {
                    const next = !permLocation;
                    setPermLocation(next);
                    if (!next && (sessionUserId || email)) {
                      void clearCampusLocationPing(sessionUserId || email);
                    }
                    if (sessionUserId) {
                      void updateRemoteUserSettings(sessionUserId, { location_sharing_enabled: next });
                    }
                  }}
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
                  onSendMessageFromMap={(threadId, _friendName, areaLabel) => {
                    switchChapter(2);
                    setTimeout(() => {
                      if (dmThreads.some((t) => t.id === threadId)) {
                        setActiveDmId(threadId);
                      }
                    }, 220);
                    if (areaLabel) {
                      showToast(`${areaLabel}エリア周辺からDMを開きました`);
                    }
                  }}
                />
              </section>

              <section className="w-[20%] h-full overflow-y-auto overflow-x-hidden no-scrollbar flex flex-col">
                <KomaTomoChapter
                  uni={uni}
                  userId={sessionUserId}
                  userEmail={email}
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
                  blockedUserIds={blockedAuthors}
                  onBlockProfile={(profileId, name) => {
                    setBlockedAuthors((prev) => (prev.includes(profileId) ? prev : [...prev, profileId]));
                    showToast(`${name}さんをブロックしました`);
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
                  dailyLikeLimit={getActiveDailyFreeLikeLimit()}
                  purchasedLikes={purchasedLikes}
                  welcomePackPurchased={welcomePackPurchased}
                  onOpenLegalCenter={(tab) => setLegalCenterState({ tab: tab ?? 'terms' })}
                  onPurchaseLikePack={(cnt, _priceLabel, productId) => {
                    const activeUid = sessionUserId || email || 'local-student';
                    const pid = productId || `komanavi_iine_${cnt}`;
                    void purchaseLikePackNative({
                      userId: activeUid,
                      productId: pid,
                      likesGranted: cnt,
                    }).then((res) => {
                      if (res.ok) {
                        const nextStock = typeof res.paidIineStock === 'number' ? res.paidIineStock : purchasedLikes + cnt;
                        setPurchasedLikes(nextStock);
                        if (pid === 'komanavi_iine_welcome_15') setWelcomePackPurchased(true);
                        saveLocalIineBalance(
                          {
                            paidIineStock: nextStock,
                            welcomePackPurchased: welcomePackPurchased || pid === 'komanavi_iine_welcome_15',
                          },
                          activeUid
                        );
                        showToast(`+${cnt} リクエスト枠を追加しました`);
                      } else if (res.error) {
                        showToast(res.error);
                      }
                    });
                  }}
                  profiles={komaProfiles}
                  threads={unreadSummary.reconciledKomaThreads}
                  myKonomiCards={myKonomiCards}
                  mySpecs={mySpecs}
                  myPhotos={myPhotos}
                  asiatoNotifEnabled={false}
                  onToggleAsiatoNotif={() => {
                    setAsiatoNotifEnabled(false);
                  }}
                  doodleIdx={doodleIdx}
                  customPhotoUrl={customPhotoUrl}
                  quickActionSignal={komaShortcutSeq}
                  showDelayedTip={!showTutorial && !tutorialLiveActive && onboarded && activeChapter === 4 && !dismissedTips.includes('komatomo_modal_v1')}
                  onDismissTip={() => {
                    if (!dismissedTips.includes('komatomo_modal_v1')) {
                      setDismissedTips((prev) => [...prev, 'komatomo_modal_v1']);
                    }
                  }}
                  onToggleLike={(profileId, likeMessage, isFreePick) => {
                    const target = komaProfiles.find((p) => p.id === profileId);
                    if (target?.liked && !likeMessage) {
                      showToast('送信済みのリクエストは取り消せません');
                      return;
                    }
                    const nextLiked = true;
                    const consumesQuota = Boolean(target && !target.liked && (!isFreePick || likeMessage));
                    const isMutualMatch = Boolean(target?.receivedLike);
                    if (consumesQuota) {
                      void consumeIineAtomic({
                        targetUserId: profileId,
                        message: likeMessage,
                        currentFreeUsed: dailyLikesUsed,
                        currentPaidStock: purchasedLikes,
                      }).then((res) => {
                        if (res.ok) {
                          setDailyLikesUsed(res.dailyFreeUsed);
                          setPurchasedLikes(res.paidIineStock);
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
                      showToast(`${target.name}さんとトークできるようになりました`);
                    }
                    if (sessionUserId && UUID_RE.test(profileId)) {
                      void toggleRemoteKomaLike(sessionUserId, profileId, nextLiked);
                    }
                  }}
                  onCreatePrivateKonomiCard={(label) => {
                    setMyPrivateCustomCards((prev) => (prev.includes(label) ? prev : [label, ...prev]));
                    showToast(`個人メモ「${label}」を非公開で追加しました`);
                  }}
                  onUpdateMyKomaProfile={(next) => {
                    setMyKonomiCards(next.konomiCards);
                    setMySpecs(next.specs);
                    setMyPhotos(next.photos);
                    setKomaGenderSelf(next.gender);
                    setKomaPurposeBadge(next.purposeBadge);
                    setKomaShowGender(next.showGender);
                    setKomaShowFaculty(next.showFaculty);
                    setKomaShowGrade(next.showGrade);
                    showToast('マイコマ友プロフィールを保存しました');

                    const activeUid = sessionUserId || email || 'local-student';
                    const activeUniId = getUniversityId(uni);
                    const yearNum = Number(year.match(/^(\d)/)?.[1] ?? '2');
                    void syncKomaPhotosToStorage(activeUid, next.photos).then((uploadedPhotos) => {
                      setMyPhotos(uploadedPhotos);
                      void upsertLiveKomaProfile({
                        userId: activeUid,
                        universityId: activeUniId,
                        nickname: nickname || '学生',
                        faculty,
                        yearNum,
                        gender: next.gender,
                        showGender: next.showGender,
                        showFaculty: next.showFaculty,
                        showGrade: next.showGrade,
                        purposeBadge: next.purposeBadge,
                        konomiCards: next.konomiCards,
                        specs: next.specs,
                        photos: uploadedPhotos,
                        freeSlots: [],
                        asiatoNotifEnabled,
                      });
                    });
                  }}
                  onToast={showToast}
                  onStartChat={(profileId, peerFallback) => {
                    const existing = komaThreads.find((t) => t.profileId === profileId);
                    if (existing) {
                      if (peerFallback?.initialMessage) {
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
                                      text: peerFallback.initialMessage!,
                                      time: 'たった今',
                                    },
                                  ],
                                }
                              : t
                          )
                        );
                      }
                      return existing.id;
                    }
                    const prof = komaProfiles.find((p) => p.id === profileId);
                    const newId = `kth_${Date.now()}`;
                    const resolvedName = prof?.name ?? peerFallback?.name ?? 'キャンパスメンバー';
                    const resolvedSub = prof?.sub ?? peerFallback?.sub ?? '在学生';
                    const resolvedDoodle = prof?.doodleIdx ?? peerFallback?.doodleIdx ?? 0;
                    const initText =
                      peerFallback?.initialMessage ?? 'フィード投稿を見ました！よかったらお話ししましょう';

                    setKomaThreads((prev) => [
                      {
                        id: newId,
                        profileId,
                        name: resolvedName,
                        sub: resolvedSub,
                        doodleIdx: resolvedDoodle,
                        unread: false,
                        time: 'たった今',
                        messages: [
                          {
                            id: `km_init_${Date.now()}`,
                            from: 'me',
                            type: 'text',
                            text: initText,
                            time: 'たった今',
                          },
                        ],
                      },
                      ...prev,
                    ]);
                    if (sessionUserId && UUID_RE.test(profileId)) {
                      void createOrGetLiveKomaThread({
                        universityId: getUniversityId(uni),
                        myUserId: sessionUserId,
                        peerUserId: profileId,
                      }).then((remoteId) => {
                        if (!remoteId) return;
                        setKomaThreads((prev) => prev.map((t) => (t.id === newId ? { ...t, id: remoteId } : t)));
                      });
                    }
                    return newId;
                  }}
                  onSendText={(kthId, text, extra) => {
                    const tempMsgId = `km_${Date.now()}`;
                    const sentIso = new Date().toISOString();
                    markKomaThreadRead(kthId);
                    setKomaThreads((prev) =>
                      prev.map((t) =>
                        t.id === kthId
                          ? {
                              ...t,
                              unread: false,
                              time: 'たった今',
                              messages: [
                                ...t.messages,
                                {
                                  id: tempMsgId,
                                  from: 'me',
                                  type: 'text',
                                  text,
                                  time: 'たった今',
                                  createdAtIso: sentIso,
                                  ...(extra ?? {}),
                                },
                              ],
                            }
                          : t
                      )
                    );
                    if (sessionUserId && UUID_RE.test(kthId)) {
                      void sendLiveKomaMessageRemote({ threadId: kthId, senderId: sessionUserId, msgType: 'text', body: text });
                    }
                  }}
                  onSendOneTimePhoto={(kthId, mediaUrl) => {
                    const tempMsgId = `km_ot_${Date.now()}`;
                    const sentIso = new Date().toISOString();
                    markKomaThreadRead(kthId);
                    setKomaThreads((prev) =>
                      prev.map((t) =>
                        t.id === kthId
                          ? {
                              ...t,
                              unread: false,
                              time: 'たった今',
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
                    if (sessionUserId && UUID_RE.test(kthId)) {
                      void sendLiveKomaMessageRemote({
                        threadId: kthId,
                        senderId: sessionUserId,
                        msgType: 'onetime',
                        scene: 'campus_coffee',
                      }).then((createdId) => {
                        if (!createdId) return;
                        setKomaThreads((prev) =>
                          prev.map((t) =>
                            t.id === kthId
                              ? { ...t, messages: t.messages.map((m) => (m.id === tempMsgId ? { ...m, id: createdId } : m)) }
                              : t
                          )
                        );
                      });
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
                      showToast(`${prof.name}はすでにマップ友だちに追加済みです`);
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
                              messages: [{ from: 'them', text: 'マップ友だち承認しました！キャンパス周辺にいるとき合流しよう〜', time: 'たった今' }],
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
                    showToast(`${prof.name}をマップ友だち＆メインDMに追加しました`);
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
              onPrev={() => {
                const prevIdx = Math.max(0, tutorialLiveStepIdx - 1);
                const targetStep = INTERACTIVE_TUTORIAL_STEPS[prevIdx];
                tutorialStepRef.current = prevIdx;
                setTutorialLiveStepIdx(prevIdx);
                switchChapter(targetStep?.chapterIdx ?? 0);
                closeAllOverlays();
              }}
              onMarkStepCompleted={(stepId) => {
                setTutorialCompletedSteps((prev) => (prev.includes(stepId) ? prev : [...prev, stepId]));
              }}
              onRecoverStepContext={recoverStepContext}
              onCompleteStepAndNext={() => {
                const curStep = INTERACTIVE_TUTORIAL_STEPS[tutorialLiveStepIdx];
                if (curStep && !tutorialCompletedSteps.includes(curStep.id)) {
                  setTutorialCompletedSteps((prev) => [...prev, curStep.id]);
                }
                const nextIdx = tutorialLiveStepIdx + 1;
                if (nextIdx >= INTERACTIVE_TUTORIAL_STEPS.length) {
                  endTutorialTour(true);
                } else {
                  const nextStep = INTERACTIVE_TUTORIAL_STEPS[nextIdx];
                  if (!curStep?.keepOverlayOnAdvance) {
                    closeAllOverlays();
                  }
                  tutorialStepRef.current = nextIdx;
                  setTutorialLiveStepIdx(nextIdx);
                  if (nextStep) switchChapter(nextStep.chapterIdx);
                }
              }}
              onSkip={() => endTutorialTour(false)}
            />
          )}

          {tutorialCompleteBanner && (
            <TutorialCompleteBanner
              doodleIdx={doodleIdx}
              customPhotoUrl={customPhotoUrl}
              onClose={() => setTutorialCompleteBanner(false)}
            />
          )}

          {/* Frosted Glass Bottom Navigation: 5 Soft-Rounded Icons (Instagram DM Paper-Plane on Tab 2) */}
          <nav className="glass-bar border-t border-[#E4E4E7] px-3 pt-2 pb-[calc(0.5rem+var(--sab))] flex items-center justify-around shrink-0 z-30">
            {[
              {
                idx: 0,
                label: 'ホーム・掲示板',
                unreadCount: 0,
                svg: (active: boolean) => (
                  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill={active ? 'rgba(17,17,17,0.10)' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 10.5L12 4l8 6.5" />
                    <path d="M6 9.5V18a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V9.5" />
                    <path d="M10 20v-4a2 2 0 0 1 4 0v4" />
                  </svg>
                ),
              },
              {
                idx: 1,
                label: '時間割',
                unreadCount: 0,
                svg: (active: boolean) => (
                  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill={active ? 'rgba(17,17,17,0.10)' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4" y="5" width="16" height="15" rx="4" />
                    <path d="M4 10h16" />
                    <path d="M9.5 10v10" />
                    <path d="M14.5 10v10" />
                  </svg>
                ),
              },
              {
                idx: 2,
                label: 'メッセージ',
                unreadCount: unreadSummary.messageTabUnreadCount,
                svg: (active: boolean) => (
                  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill={active ? 'rgba(17,17,17,0.12)' : 'none'} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20.2 5.4 C20.7 4.0 19.8 3.1 18.4 3.6 L4.6 8.8 C3.1 9.4 3.1 11.4 4.6 12.1 L9.2 14.1 C9.6 14.3 9.9 14.6 10.1 15.0 L12.1 19.4 C12.8 20.9 14.8 20.8 15.4 19.3 L20.2 5.4 Z" />
                    <path d="M9.9 14.1 C12.2 11.8 14.4 9.7 16.4 7.7" />
                  </svg>
                ),
              },
              {
                idx: 3,
                label: 'マップ',
                unreadCount: 0,
                svg: (active: boolean) => (
                  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill={active ? 'rgba(17,17,17,0.10)' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20.5s-6-5.2-6-10.2a6 6 0 1 1 12 0c0 5-6 10.2-6 10.2Z" />
                    <circle cx="12" cy="10.2" r="2.2" />
                  </svg>
                ),
              },
              {
                idx: 4,
                label: 'コマ友',
                unreadCount: unreadSummary.komaTabUnreadCount,
                svg: (active: boolean) => (
                  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill={active ? 'rgba(17,17,17,0.10)' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="8.5" />
                    <path d="M12 7.5l1.35 2.75 3.05.44-2.2 2.15.52 3.03L12 14.44l-2.72 1.43.52-3.03-2.2-2.15 3.05-.44L12 7.5Z" />
                  </svg>
                ),
              },
            ].map((nav) => {
              const active = activeChapter === nav.idx;
              return (
                <button
                  key={nav.idx}
                  data-tutorial-target={nav.idx === 4 ? 'tutorial-komatomo-entry' : undefined}
                  onClick={() => {
                    void hapticLight();
                    if (nav.idx === 4 && activeChapter === 4) {
                      setKomaShortcutSeq((s) => s + 1);
                    } else {
                      switchChapter(nav.idx);
                    }
                  }}
                  aria-label={nav.unreadCount > 0 ? `${nav.label}（未読${nav.unreadCount}件）` : nav.label}
                  className={`relative p-2.5 rounded-xl transition-colors duration-150 active:scale-[0.95] ${
                    active ? 'text-[#111111]' : 'text-[#8E8E93] hover:text-[#111111]'
                  }`}
                >
                  {nav.svg(active)}
                  {nav.unreadCount > 0 && (
                    <span
                      className="absolute top-2 right-2 w-[7px] h-[7px] rounded-full bg-[#EF4444] ring-[1.5px] ring-[#FFFFFF]"
                      aria-label={`未読${nav.unreadCount}件`}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </>
      )}

      {/* Desktop Preview Home Indicator */}
      <div className="hidden sm:flex justify-center pb-2 pt-0.5 bg-[#FFFFFF] shrink-0">
        <div className="w-28 h-1 bg-[#111111]/15 rounded-full" />
      </div>

      {courseSearchOpen && (
        <CourseSearchSheet
          uni={uni}
          activePlan={activePlan}
          initialQuery={courseSearchQuery}
          initialCourseCode={courseSearchTargetCode}
          catalog={courseCatalog}
          r2CatalogUnavailable={catalogAvailability?.university === uni && !catalogAvailability.hasR2Catalog}
          byokAiProvider={byokAiProvider}
          byokApiKey={byokGeminiKey}
          currentUserId={sessionUserId}
          userEmail={email}
          onToast={showToast}
          onClose={() => {
            setCourseSearchOpen(false);
            setCourseSearchTargetCode(null);
          }}
          onNavigateToAiSettings={() => {
            setCourseSearchOpen(false);
            setCourseSearchTargetCode(null);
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

      {showMyPage && (
        <MyPageOverlay
          uni={uni}
          email={email}
          nickname={nickname}
          faculty={faculty}
          year={year}
          doodleIdx={doodleIdx}
          customPhotoUrl={customPhotoUrl}
          exp={exp}
          peerDriftPts={peerDriftPts}
          fontId={fontId}
          customFontName={customFontName}
          themeMode={themeMode}
          accountRoleMode={accountRoleMode}
          byokAiProvider={byokAiProvider}
          byokGeminiKey={byokGeminiKey}
          onChangeByokProvider={(p) => {
            setByokAiProvider(p);
            if (typeof window !== 'undefined') localStorage.setItem('komanavi_byok_provider', p);
          }}
          permLocation={permLocation}
          permPush={permPush}
          permStorage={permStorage}
          permClipboard={permClipboard}
          permCamera={permCamera}
          permMicrophone={permMicrophone}
          permCalendar={permCalendar}
          firstPeriodReminder={firstPeriodReminder}
          syncStatusLabel={syncStatusLabel}
          isRemoteSynced={remoteSynced}
          blockedAuthorsCount={blockedAuthors.length}
          onClose={() => setShowMyPage(false)}
          onOpenRank={() => setShowRankSheet(true)}
          onToggleTheme={() => {
            const next: ThemeMode = themeMode === 'dark' ? 'light' : 'dark';
            setThemeMode(next);
            showToast(next === 'dark' ? 'ダークモードへ切り替えました' : 'ライトモードへ切り替えました');
          }}
          onToggleAccountRoleMode={() => {
            const next: AccountRoleMode = accountRoleMode === 'student' ? 'obog' : 'student';
            setAccountRoleMode(next);
            showToast(next === 'obog' ? 'OB/OG・就活相談モードに切り替えました' : '在学生モードに戻しました');
          }}
          onSaveByokGeminiKey={(key) => {
            setByokGeminiKey(key);
            const detected = detectByokProviderFromKey(key);
            const provToSave = detected ?? byokAiProvider;
            if (detected) setByokAiProvider(detected);
            if (typeof window !== 'undefined') {
              if (key) {
                localStorage.setItem('komanavi_byok_api_key', key);
                localStorage.setItem('komanavi_byok_provider', provToSave);
              } else {
                localStorage.removeItem('komanavi_byok_api_key');
                localStorage.removeItem('komanavi_byok_gemini_key');
              }
            }
          }}
          onRollRandomDoodle={rollRandomDoodle}
          onSelectDoodle={(idx) => {
            setDoodleIdx(idx);
            setCustomPhotoUrl(null);
            if (sessionUserId) {
              void updateRemoteUserSettings(sessionUserId, { doodle_no: idx + 1 });
            }
          }}
          onUploadPhoto={(url) => setCustomPhotoUrl(url)}
          onRemovePhoto={() => setCustomPhotoUrl(null)}
          onSaveNickname={(nick) => {
            setNickname(nick);
            showToast('ニックネームを保存しました');
            if (sessionUserId) {
              void updateRemoteUserSettings(sessionUserId, { nickname: nick });
            }
          }}
          focusSection={focusMyPageSection}
          onClearFocusSection={() => setFocusMyPageSection(null)}
          onChangeFaculty={(f) => {
            setFaculty(f);
            showToast(`学部を「${f}」に変更しました`);
            if (sessionUserId) {
              void updateRemoteUserSettings(sessionUserId, { faculty: f });
            }
          }}
          onChangeYear={(y) => {
            setYear(y);
            showToast(`学年を「${y}」に変更しました`);
            if (sessionUserId) {
              void updateRemoteUserSettings(sessionUserId, { grade: y });
            }
          }}
          onSelectFontPreset={handleSelectFontPreset}
          onLoadCustomFont={handleLoadCustomFont}
          onToggleLocation={() => {
            const next = !permLocation;
            if (!next) {
              setPermLocation(false);
              if (sessionUserId) void updateRemoteUserSettings(sessionUserId, { location_sharing_enabled: false });
              return;
            }
            void requestRealOsPermission('location').then((res) => {
              setPermLocation(res.granted);
              if (sessionUserId) void updateRemoteUserSettings(sessionUserId, { location_sharing_enabled: res.granted });
              if (!res.granted && res.message) showToast(res.message);
            });
          }}
          onTogglePush={() => {
            const next = !permPush;
            if (!next) {
              setPermPush(false);
              if (sessionUserId) void updateRemoteUserSettings(sessionUserId, { push_enabled: false });
              return;
            }
            void requestRealOsPermission('push').then((res) => {
              setPermPush(res.granted);
              if (sessionUserId) void updateRemoteUserSettings(sessionUserId, { push_enabled: res.granted });
              if (!res.granted && res.message) showToast(res.message);
            });
          }}
          onToggleStorage={() => {
            const next = !permStorage;
            if (!next) {
              setPermStorage(false);
              return;
            }
            void requestRealOsPermission('storage').then((res) => {
              setPermStorage(res.granted);
              if (!res.granted && res.message) showToast(res.message);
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
          onToggleMicrophone={() => {
            const next = !permMicrophone;
            if (!next) {
              setPermMicrophone(false);
              return;
            }
            void requestRealOsPermission('microphone').then((res) => {
              setPermMicrophone(res.granted);
              if (!res.granted && res.message) showToast(res.message);
            });
          }}
          onToggleCalendar={() => setPermCalendar((v) => !v)}
          onToggleFirstPeriodReminder={() => {
            const next = !firstPeriodReminder;
            const firstCourse = (plans[activePlan] ?? []).find((c) => c.period === 1);
            const firstPeriodStart = getClassHours(uni, faculty)?.[0]?.[0];
            void scheduleFirstPeriodReminder(next, firstCourse?.name, firstCourse?.room, firstPeriodStart).then((res) => {
              if (res.ok) setFirstPeriodReminder(next);
              showToast(res.message);
            });
          }}
          onOpenLegalCenter={(tab) => setLegalCenterState({ tab: tab ?? 'terms' })}
          pendingSyncCount={pendingSyncCount}
          tutorialCompletedCount={tutorialCompletedSteps.length}
          tutorialTotalCount={INTERACTIVE_TUTORIAL_STEPS.length}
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
              themeMode,
              accountRoleMode,
              tutorialCompletedSteps,
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `komanavi-backup-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            showToast('バックアップJSONを書き出しました');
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
                themeMode: ThemeMode;
                accountRoleMode: AccountRoleMode;
                tutorialCompletedSteps: string[];
              }>;
              if (parsed.uni) applyUniversityContext(parsed.uni);
              if (typeof parsed.nickname === 'string') setNickname(parsed.nickname);
              if (typeof parsed.faculty === 'string') setFaculty(parsed.faculty);
              if (typeof parsed.year === 'string') setYear(parsed.year);
              if (parsed.plans) setPlans(parsed.plans);
              if (parsed.graduationSettings) setGraduationSettings(parsed.graduationSettings);
              if (parsed.themeMode === 'dark' || parsed.themeMode === 'light') setThemeMode(parsed.themeMode);
              if (parsed.accountRoleMode === 'student' || parsed.accountRoleMode === 'obog') {
                setAccountRoleMode(parsed.accountRoleMode);
              }
              if (Array.isArray(parsed.tutorialCompletedSteps)) {
                setTutorialCompletedSteps(parsed.tutorialCompletedSteps);
              }
              showToast('バックアップから時間割・設定を復元しました');
            } catch {
              showToast('バックアップファイルの形式が正しくありません');
            }
          }}
          onClearBlockedAuthors={() => {
            setBlockedAuthors([]);
            if (sessionUserId) void clearBlockedAuthorsRemote(sessionUserId);
          }}
          onLogout={() => {
            setShowMyPage(false);
            setOnboarded(false);
            if (sessionUserId) {
              setSessionUserId(null);
              void signOutSupabase();
            }
          }}
          onDeleteAccount={() => {
            const prevUid = sessionUserId;
            if (prevUid) {
              setSessionUserId(null);
              void deleteRemoteUserAccount(prevUid, email);
            }
            saveKomaVerificationRecord(prevUid, { aiStatus: 'unsubmitted', adminStatus: 'unsubmitted' });
            saveKomaVerificationRecord(null, { aiStatus: 'unsubmitted', adminStatus: 'unsubmitted' });
            clearPersistedState();
            setExp(0);
            setPeerDriftPts(0);
            setPurchasedLikes(0);
            setWelcomePackPurchased(false);
            setLastRankDelta('steady');
            setEmail('');
            setNickname('');
            setUni('立命館大学');
            setFaculty('');
            setYear('');
            setDoodleIdx(0);
            setCustomPhotoUrl(null);
            setThemeMode('light');
            setAccountRoleMode('student');
            setPermCalendar(false);
            setPermLocation(false);
            setPermPush(false);
            setPermStorage(false);
            setPermClipboard(false);
            setPermCamera(false);
            setPermMicrophone(false);
            setFirstPeriodReminder(false);
            setAsiatoNotifEnabled(false);
            setKomaGenderSelf('男性');
            setKomaPurposeBadge('友だち探し');
            setMyPrivateCustomCards([]);
            setDailyLikesUsed(0);
            setKomaShowGender(true);
            setKomaShowFaculty(true);
            setKomaShowGrade(true);
            setMyPhotos([]);
            setMyKonomiCards([]);
            setMySpecs({
              height: '165cm',
              birthplace: '東京都',
              bloodType: 'A型',
              mbti: 'ENFJ',
              alcohol: '飲まない',
              smoking: '吸わない',
              holiday: '土日休み',
              replyPace: '1日に数回',
              meetPref: 'まずはカフェでお茶したい',
              bio: '',
            });
            setKomaProfiles(getInitialDemoKomaProfiles());
            setKomaThreads(getInitialDemoKomaThreads());
            setBoardDirectory(INITIAL_BOARD_DIRECTORY);
            setPosts(getInitialDemoPosts());
            setPlans(getInitialDemoPlans());
            setFriendNotes(getInitialDemoFriendNotes());
            setReadNoteIds([]);
            setDmThreads(getInitialDemoDmThreads());
            setCampusData(buildCampusDataForUniversity('立命館大学', IS_DEMO_SEED_ENABLED));
            setBlockedAuthors([]);
            setRemoteNotices([]);
            setLiveCancelNoticeRows([]);
            localAlertedRefsRef.current.clear();
            persistedAlertRefsRef.current.clear();
            setNotifications([]);
            setOfficialAccountVerified(false);
            officialAccountVerifiedRef.current = false;
            setDismissedTips([]);
            setMapRadiusMeters(500);
            setTutorialSeen(false);
            setTutorialIntroPending(null);
            tutorialLiveRef.current = false;
            tutorialDeferredSyncRef.current = false;
            setTutorialLiveActive(false);
            setTutorialCompletedSteps([]);
            setShowTutorial(false);
            setShowMyPage(false);
            setOnboarded(false);
            if (email && !isMasterUniversityEmail(email)) {
              void recordAccountDeletionCooldown(email);
            }
            showToast(
              isMasterUniversityEmail(email)
                ? 'マスター管理初期化：全データを初期状態に戻しました'
                : 'アカウントデータを即時削除しました（30日間は再登録できません）'
            );
          }}
          onStartInteractiveTutorial={() => requestTutorialIntro('manual')}
          onReplayTutorial={() => requestTutorialIntro('manual')}
          onQrFriendAdded={(friendInfo) => {
            setExp((v) => v + 50);
            const nextIdx = friendNotes.filter((f) => f.id.startsWith('qr_')).length + 1;
            const qrFriendId = `qr_friend_${Date.now()}`;
            const qrThreadId = `dm_qr_${Date.now()}`;
            const friendLabel = friendInfo?.name?.trim() || `QR友だち #${nextIdx}`;
            setFriendNotes((prev) => [
              {
                id: qrFriendId,
                threadId: qrThreadId,
                name: friendLabel,
                doodleIdx: (nextIdx % 6) as 0 | 1 | 2 | 3 | 4 | 5,
                text: friendInfo?.faculty ? `${friendInfo.faculty} · QR友だち追加！` : 'QRコードで友だちになりました！',
                remaining: 86400,
                unread: true,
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
                doodleIdx: (nextIdx % 6) as 0 | 1 | 2 | 3 | 4 | 5,
                unread: true,
                time: 'たった今',
                messages: [
                  {
                    id: `m_qr_${Date.now()}`,
                    from: 'them',
                    text: `${friendLabel}です！QRコードで追加ありがとう！`,
                    time: 'たった今',
                  },
                ],
              },
              ...prev,
            ]);
            showToast(`${friendLabel}さんを友だちに追加しました（+50 EXP）`);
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
          completedIds={tutorialCompletedSteps}
          onStartLiveTour={(startIdx = 0) => {
            closeAllOverlays();
            setShowTutorial(false);
            captureTutorialAbsencesSnapshot();
            const targetStep = INTERACTIVE_TUTORIAL_STEPS[startIdx];
            tutorialStepRef.current = startIdx;
            tutorialLiveRef.current = true;
            setTutorialLiveStepIdx(startIdx);
            setTutorialLiveActive(true);
            switchChapter(targetStep?.chapterIdx ?? 0);
          }}
          onFinish={() => {
            setShowTutorial(false);
            setTutorialSeen(true);
          }}
        />
      )}
      {showNotificationInbox && (
        <NotificationInboxModal
          items={notifications}
          onMarkAllRead={() => {
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
            setReadNoteIds((prev) => Array.from(new Set([...prev, ...friendNotes.map((n) => n.id)])));
            setFriendNotes((prev) => prev.map((n) => (n.unread ? { ...n, unread: false } : n)));
            if (sessionUserId) {
              void markAllInAppNotificationsReadRemote(sessionUserId);
            }
          }}
          onSelectItem={(item) => {
            setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
            if (sessionUserId) {
              void markInAppNotificationReadRemote(item.id, sessionUserId);
            }
            setShowNotificationInbox(false);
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
          onSubmitTakedown={(payload) => {
            showToast('権利侵害・訂正申告を受け付けました');
            void submitRemoteTakedownReport({
              userId: sessionUserId,
              uni,
              category: payload.category,
              target: payload.target,
              detail: payload.detail,
              contactEmail: payload.contactEmail,
            });
          }}
        />
      )}
      <div id="komanavi-modal-root" />
      {splashPhase !== 'done' && (
        <div
          aria-live="polite"
          aria-busy={splashPhase === 'showing'}
          aria-label="コマナビを読み込み中"
          className={`absolute inset-0 z-[90] bg-[#FFFFFF] flex flex-col items-center justify-center overflow-hidden select-none transition-[opacity,transform] duration-[240ms] ease-out motion-reduce:transition-none ${
            splashPhase === 'exiting' ? 'opacity-0 scale-[0.985] pointer-events-none' : 'opacity-100 scale-100'
          }`}
        >
          <div className="flex flex-col items-center">
            <div className="komanavi-splash-pop w-20 h-20 rounded-[22px] overflow-hidden bg-[#F9F8F6] border border-[#E4E4E7] shadow-[0_12px_28px_-12px_rgba(17,17,17,0.14)] flex items-center justify-center">
              <Image
                src="/assets/brand/komanavi-logo.jpg"
                alt="コマナビ"
                width={80}
                height={80}
                priority
                className="w-full h-full object-cover"
              />
            </div>

            <span className="komanavi-splash-wordmark mt-3.5 text-[18px] font-bold text-[#111111] font-brand-serif">
              コマナビ
            </span>

            <div
              aria-hidden="true"
              className="komanavi-splash-wordmark mt-3.5 w-14 h-[2px] rounded-full bg-[#E4E4E7] overflow-hidden"
            >
              <div className="komanavi-splash-progress-bar w-6 h-full rounded-full bg-[#111111]" />
            </div>
          </div>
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
