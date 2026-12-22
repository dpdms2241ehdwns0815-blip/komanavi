'use client';

import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { MapRadiusMeters } from '@/components/MapChapter';
import type { SyllabusCourseEntry } from '@/data/syllabus';
import type { CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import type { IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import {
  useWorkspaceConflictHandler,
  type AuthenticatedSyncHandler,
} from '@/hooks/useWorkspaceConflictHandler';
import {
  ensureRemoteTimetablePlanId,
  replaceRemoteTimetablePlanAtomic,
  savePersistedState,
  type PersistedAppState,
} from '@/lib/komanaviService';
import { useProfileSync } from '@/hooks/useProfileSync';
import { useKomaSync } from '@/hooks/useKomaSync';
import { useTimetableSync } from '@/hooks/useTimetableSync';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  type DmThreadPrefs,
  type RoomReadWatermark,
} from '@/lib/unreadState';
import {
  createWorkspaceSyncGuard,
} from '@/lib/workspaceSyncGuard';
import {
  type AccountRoleMode,
  type AppNotificationItem,
  type BoardDirectoryItem,
  type ByokAiProvider,
  type CampusConveniencePushPrefs,
  type CampusMapData,
  type CampusName,
  type DmThread,
  type FontPresetId,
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
  type ThemeMode,
  type TimetableCourse,
  type UniversityName,
  type VerificationTier,
} from '@/types/komanavi';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseWorkspaceSyncParams {
  // Core flags & identity
  hydrated: boolean;
  sessionUserId: string | null;
  isGuest: boolean;
  onboarded: boolean;
  isAdminUser: boolean;
  uni: UniversityName;
  email: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  nickname: string;
  faculty: string;
  year: string;

  // Persisted app state fields
  permPush: boolean;
  permLocation: boolean;
  permStorage: boolean;
  permClipboard: boolean;
  permCamera: boolean;
  permMicrophone: boolean;
  permCalendar: boolean;
  firstPeriodReminder: boolean;
  academicNoticePush: boolean;
  conveniencePushPrefs: CampusConveniencePushPrefs;
  cafeteriaPrefs: CafeteriaUserPrefs;
  mapRadiusMeters: MapRadiusMeters;
  fontId: FontPresetId;
  themeMode: ThemeMode;
  accountRoleMode: AccountRoleMode;
  exp: number;
  peerDriftPts: number;
  purchasedLikes: number;
  byokAiProvider: ByokAiProvider;
  boardDirectory: BoardDirectoryItem[];
  posts: PostItem[];
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  graduationSettings: GraduationSettings;
  semesterArchives: SemesterArchiveRecord[];
  myNote: string;
  myNoteRemaining: number;
  myNoteExpiresAt: string | null;
  readNoteIds: string[];
  dismissedTips: string[];
  blockedAuthors: string[];
  officialAccountVerified: boolean;
  komaPurposeBadge: KomaPurposeBadge;
  myPrivateCustomCards: string[];
  dailyLikesUsed: number;
  komaGenderSelf: '男性' | '女性' | '非公開';
  komaShowGender: boolean;
  komaShowFaculty: boolean;
  komaShowGrade: boolean;
  dmThreads: DmThread[];
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  komaProfiles: KomaProfile[];
  komaThreads: KomaThread[];
  myKonomiCards: string[];
  mySpecs: KomaSpecs;
  myPhotos: KomaPhotoItem[];
  tutorialSeen: boolean;

  // Refs
  sessionUserIdRef: React.MutableRefObject<string | null>;
  remoteSyncGenerationRef: React.MutableRefObject<number>;
  remotePlanIdsRef: React.MutableRefObject<Partial<Record<PlanCode, string>>>;
  syncUniRef: React.MutableRefObject<UniversityName>;
  uniRef: React.MutableRefObject<UniversityName>;
  adminPreviewUniRef: React.MutableRefObject<UniversityName | null>;
  officialAccountVerifiedRef: React.MutableRefObject<boolean>;
  locationBusy: React.MutableRefObject<boolean>;
  pushToggleBusyRef: React.MutableRefObject<boolean>;
  explicitCampusOverrideRef: React.MutableRefObject<boolean>;
  hydrateRemoteTransitFavoritesRef: React.MutableRefObject<(stations: string[], lines: string[]) => void>;
  lastSyncedRemotePrefsJsonRef: React.MutableRefObject<string>;
  remoteUserRowExistsRef: React.MutableRefObject<boolean>;
  lastSyncedProfileUidRef: React.MutableRefObject<string | null>;
  pendingProfileFieldLockRef: React.MutableRefObject<{
    uid: string;
    faculty?: { value: string; updatedAt: number };
    year?: { value: string; updatedAt: number };
  }>;
  hiddenPostIdsRef: React.MutableRefObject<string[]>;
  guestPlansBeforeAuthRef: React.MutableRefObject<{
    wasGuest: boolean;
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
    uni: UniversityName;
  }>;
  plansRef: React.MutableRefObject<Record<PlanCode, TimetableCourse[]>>;
  activePlanRef: React.MutableRefObject<PlanCode>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  tutorialDeferredSyncRef: React.MutableRefObject<boolean>;
  tourSnapshot: React.MutableRefObject<{
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
  } | null>;
  dmWatermarksRef: React.MutableRefObject<Record<string, RoomReadWatermark>>;
  dmPrefsRef: React.MutableRefObject<DmThreadPrefs>;
  blockedAuthorsRef: React.MutableRefObject<string[]>;
  activeDmIdRef: React.MutableRefObject<string | null>;
  myLocalKomaRef: React.MutableRefObject<{
    myPhotos: KomaPhotoItem[];
    myKonomiCards: string[];
    mySpecs: KomaSpecs;
    komaGenderSelf: '男性' | '女性' | '非公開';
    komaPurposeBadge: KomaPurposeBadge;
    komaShowGender: boolean;
    komaShowFaculty: boolean;
    komaShowGrade: boolean;
    myQaAnswers: Array<{ q: string; a: string }>;
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
    nickname: string;
    faculty: string;
    year: string;
  }>;

  // External helpers
  handleAuthenticatedSync: AuthenticatedSyncHandler;
  hydrateByokFromCache: () => void;

  // Setters
  setHydrated: StateSetter<boolean>;
  setRemoteSynced: StateSetter<boolean>;
  setRemoteSyncInFlight: StateSetter<boolean>;
  setIncomingIcebreakerRequests: StateSetter<IncomingIcebreakerRequest[]>;
  setBlockedAuthors: StateSetter<string[]>;
  setUni: StateSetter<UniversityName>;
  setEmail: StateSetter<string>;
  setNickname: StateSetter<string>;
  setCustomPhotoUrl: StateSetter<string | null>;
  setFaculty: StateSetter<string>;
  setYear: StateSetter<string>;
  setDoodleIdx: StateSetter<number>;
  setExp: StateSetter<number>;
  setPeerDriftPts: StateSetter<number>;
  setPurchasedLikes: StateSetter<number>;
  setWelcomePackPurchased: StateSetter<boolean>;
  setByokAiProvider: StateSetter<ByokAiProvider>;
  setVerificationTier: StateSetter<VerificationTier>;
  setProvisionalStatus: StateSetter<ProvisionalStatus>;
  setAcJpUpgradeDeadline: StateSetter<string | null>;
  setSharingAccount: StateSetter<string | null>;
  setPermLocation: StateSetter<boolean>;
  setPermPush: StateSetter<boolean>;
  setPermStorage: StateSetter<boolean>;
  setPermClipboard: StateSetter<boolean>;
  setPermCamera: StateSetter<boolean>;
  setPermMicrophone: StateSetter<boolean>;
  setPermCalendar: StateSetter<boolean>;
  setOnboarded: StateSetter<boolean>;
  setIsGuest: StateSetter<boolean>;
  setCampusData: StateSetter<Record<CampusName, CampusMapData>>;
  setSelectedCampus: StateSetter<CampusName>;
  setFirstPeriodReminder: StateSetter<boolean>;
  setAcademicNoticePush: StateSetter<boolean>;
  setConveniencePushPrefs: StateSetter<CampusConveniencePushPrefs>;
  setCafeteriaPrefs: StateSetter<CafeteriaUserPrefs>;
  setAccountRoleMode: StateSetter<AccountRoleMode>;
  setGraduationSettings: StateSetter<GraduationSettings>;
  setSemesterArchives: StateSetter<SemesterArchiveRecord[]>;
  setMapRadiusMeters: StateSetter<MapRadiusMeters>;
  setDismissedTips: StateSetter<string[]>;
  setTutorialCompletedSteps: StateSetter<string[]>;
  setShowInitialSetup: StateSetter<boolean>;
  setTutorialSeen: StateSetter<boolean>;
  setBoardDirectory: StateSetter<BoardDirectoryItem[]>;
  setRemoteNotices: StateSetter<NoticeItem[]>;
  setHiddenPostIds: StateSetter<string[]>;
  setPosts: StateSetter<PostItem[]>;
  setFriendNotes: StateSetter<FriendNote[]>;
  setKomaThreads: StateSetter<KomaThread[]>;
  setSyllabusCourses: StateSetter<SyllabusCourseEntry[]>;
  setMyNote: StateSetter<string>;
  setMyNoteRemaining: StateSetter<number>;
  setMyNoteExpiresAt: StateSetter<string | null>;
  setReadNoteIds: StateSetter<string[]>;
  setNotifications: StateSetter<AppNotificationItem[]>;
  setRemotePlanIds: StateSetter<Partial<Record<PlanCode, string>>>;
  setPlans: StateSetter<Record<PlanCode, TimetableCourse[]>>;
  setActivePlan: StateSetter<PlanCode>;
  setDmThreads: StateSetter<DmThread[]>;
  setKomaProfiles: StateSetter<KomaProfile[]>;
  setMyPhotos: StateSetter<KomaPhotoItem[]>;
  setMyKonomiCards: StateSetter<string[]>;
  setMySpecs: StateSetter<KomaSpecs>;
  setKomaGenderSelf: StateSetter<'男性' | '女性' | '非公開'>;
  setKomaPurposeBadge: StateSetter<KomaPurposeBadge>;
  setKomaShowGender: StateSetter<boolean>;
  setKomaShowFaculty: StateSetter<boolean>;
  setKomaShowGrade: StateSetter<boolean>;
  setMyQaAnswers: StateSetter<Array<{ q: string; a: string }>>;
  setMyPrivateCustomCards: StateSetter<string[]>;
  setDailyLikesUsed: StateSetter<number>;
  setOfficialAccountVerified: StateSetter<boolean>;
  setPendingGroupInviteId: StateSetter<string | null>;
  setPendingMiniSlug: StateSetter<string | null>;
  setActiveChapter: StateSetter<number>;
}

export function useWorkspaceSync(params: UseWorkspaceSyncParams) {
  const latestRef = useRef(params);
  latestRef.current = params;
  const { handleSyncConflict } = useWorkspaceConflictHandler(latestRef);

  const {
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
    sessionUserIdRef,
    remotePlanIdsRef,
    syncUniRef,
    tourSnapshot,
    setPlans,
    setRemotePlanIds,
  } = params;

  const {
    applySyncedPlanSlotIds,
    applyRemotePlanIds,
    applyRemoteTimetable,
    restoreLocalTimetable,
  } = useTimetableSync(params);

  // Ref-based fixed dependencies prevent INITIAL_SESSION <-> setRemotePlanIds({}) <-> useGuestMigration boot loops.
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
    [applySyncedPlanSlotIds, remotePlanIdsRef, sessionUserIdRef, setPlans, setRemotePlanIds, syncUniRef]
  );

  const syncGuardRef = useRef(createWorkspaceSyncGuard());
  const prevObservedSessionUidRef = useRef<string | null>(sessionUserId);
  if (prevObservedSessionUidRef.current !== sessionUserId) {
    const prevUid = prevObservedSessionUidRef.current;
    prevObservedSessionUidRef.current = sessionUserId;
    if (!sessionUserId) {
      syncGuardRef.current.invalidate();
    } else if (prevUid && prevUid !== sessionUserId && syncGuardRef.current.getTargetUid() !== sessionUserId) {
      syncGuardRef.current.invalidate();
    }
  }

  const syncProfile = useProfileSync();
  const { syncFromSupabase } = useKomaSync(latestRef, restoreLocalTimetable, {
    syncGuardRef,
    syncProfile,
    handleSyncConflict,
    applyRemotePlanIds,
    applyRemoteTimetable,
  });

  // Debounced persisted snapshot management & lifecycle flush listeners
  const pendingPersistedRef = useRef<{
    snapshot: PersistedAppState;
    scope: string | null;
  } | null>(null);
  const persistTimerRef = useRef<number | null>(null);
  const persistIdleRef = useRef<number | null>(null);

  const clearPersistTimers = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (persistIdleRef.current !== null) {
      const cancelIdle = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (typeof cancelIdle === 'function') {
        cancelIdle(persistIdleRef.current);
      } else {
        window.clearTimeout(persistIdleRef.current);
      }
      persistIdleRef.current = null;
    }
  }, []);

  const cancelPendingPersistedState = useCallback(() => {
    syncGuardRef.current.invalidate();
    clearPersistTimers();
    pendingPersistedRef.current = null;
  }, [clearPersistTimers]);

  const flushPendingPersistedState = useCallback(() => {
    clearPersistTimers();
    const pending = pendingPersistedRef.current;
    if (!pending) return;
    pendingPersistedRef.current = null;
    savePersistedState(pending.snapshot, pending.scope);
  }, [clearPersistTimers]);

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
    clearPersistTimers();
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      const reqIdle = (
        window as unknown as {
          requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof reqIdle === 'function') {
        persistIdleRef.current = reqIdle(
          () => {
            persistIdleRef.current = null;
            flushPendingPersistedState();
          },
          { timeout: 2500 }
        );
      } else {
        flushPendingPersistedState();
      }
    }, 1500);
    return () => {
      clearPersistTimers();
    };
  }, [
    clearPersistTimers,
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
    tourSnapshot,
  ]);

  return {
    applySyncedPlanSlotIds,
    syncPlanCoursesToRemote,
    syncFromSupabase,
    cancelPendingPersistedState,
    flushPendingPersistedState,
  };
}
