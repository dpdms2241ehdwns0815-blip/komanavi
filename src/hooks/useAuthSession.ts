'use client';

import type React from 'react';
import { useCallback, useRef } from 'react';
import { getCurrentSemester } from '@/config/appMode';
import type { MapRadiusMeters } from '@/components/MapChapter';
import type { GuestEntryPopupVariant } from '@/components/GuestEntryPopup';
import {
  clearInitialSetupDone,
  markInitialSetupDone,
  type InitialSetupCompletionPayload,
} from '@/components/InitialSetupModal';
import { normalizeGradeForUni } from '@/data/constants';
import {
  IS_DEMO_SEED_ENABLED,
  filterOutDemoDmThreads,
  filterOutDemoFriendNotes,
  filterOutDemoKomaProfiles,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  getInitialGraduationSettings,
  getInitialReleaseNotifications,
} from '@/data/seedCore';
import { getSemesterCapForStudent, getUniversityMeta } from '@/data/universities';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import { fetchGuestBoardList } from '@/lib/guestBoardService';
import { getOrCreateGuestDeviceId, loadGuestSessionState, saveGuestSessionState } from '@/lib/guestSession';
import {
  getUniversityId,
  loadPersistedState,
  saveMemberUserPrefs,
  savePersistedState,
  saveRemoteIdentityProfile,
  updateRemoteUserSettings,
  upsertRemoteProfile,
  type RemoteUserAppPrefs,
} from '@/lib/komanaviService';
import { uploadImageToBucket } from '@/lib/liveSocialService';
import { consumeLastMediaBlockMessage } from '@/lib/media/mediaUploadClient';
import { ensureFriendNotesExpiresAt } from '@/lib/statusNoteTimer';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { setAppInstallAnchorIso } from '@/lib/universityNoticeService';
import { buildCampusDataForUniversity } from '@/stores/timetableCatalogStore';
import { userAccountStore } from '@/stores/userAccountStore';
import type {
  AccountRoleMode,
  AppNotificationItem,
  BoardDirectoryItem,
  ByokAiProvider,
  CampusConveniencePushPrefs,
  CampusMapData,
  CampusName,
  DmThread,
  FontPresetId,
  FriendNote,
  GraduationSettings,
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  KomaThread,
  PlanCode,
  PostItem,
  SemesterArchiveRecord,
  ThemeMode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseAuthSessionParams {
  // Session & Identity state
  sessionUserId: string | null;
  uni: UniversityName;
  email: string;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  guestAdmissionYear?: number;
  isMasterEmail: boolean;

  // Permissions & Preferences state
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
  myKonomiCards: string[];
  mySpecs: KomaSpecs;
  myPhotos: KomaPhotoItem[];
  tutorialSeen: boolean;
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  campusData: Record<CampusName, CampusMapData>;
  selectedCampus: CampusName;
  favoriteStations: string[];
  favoriteLines: string[];
  guestEntryPopup: {
    open: boolean;
    variant: GuestEntryPopupVariant;
    initialSubStep: 'prompt' | 'uni_picker';
  };
  currentUserPrefsSnapshot: RemoteUserAppPrefs;

  // Refs
  isGuestRef: React.MutableRefObject<boolean>;
  tourSnapshot: React.MutableRefObject<{
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
  } | null>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  guestPlansBeforeAuthRef: React.MutableRefObject<{
    wasGuest: boolean;
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
    uni: UniversityName;
  }>;
  remoteUserRowExistsRef: React.MutableRefObject<boolean>;
  pendingProfileFieldLockRef: React.MutableRefObject<{
    uid: string;
    faculty?: { value: string; updatedAt: number };
    year?: { value: string; updatedAt: number };
  }>;
  lastSyncedRemotePrefsJsonRef: React.MutableRefObject<string>;

  // Helpers & Callbacks
  applyUniversityContext: (nextUni: UniversityName, overrideFaculty?: string, overrideYear?: string) => void;
  requestTutorialIntro: (source: 'signup' | 'guest' | 'manual') => void;
  syncFromSupabase: (uid: string, fallbackUni: UniversityName) => Promise<void>;
  flushPendingPersistedState: () => void;
  maybeOpenInitialSetup: () => boolean;
  maybeOpenPostTutorialGuestPopup: () => boolean;
  showToast: (message: string) => void;

  // Setters
  setSessionUserId: StateSetter<string | null>;
  setIsGuest: StateSetter<boolean>;
  setGuestAdmissionYear: StateSetter<number | undefined>;
  setOnboarded: StateSetter<boolean>;
  setActiveChapter: StateSetter<number>;
  setNickname: StateSetter<string>;
  setCustomPhotoUrl: StateSetter<string | null>;
  setFaculty: StateSetter<string>;
  setYear: StateSetter<string>;
  setSelectedCampus: StateSetter<CampusName>;
  setPosts: StateSetter<PostItem[]>;
  setFriendNotes: StateSetter<FriendNote[]>;
  setDmThreads: StateSetter<DmThread[]>;
  setKomaProfiles: StateSetter<KomaProfile[]>;
  setKomaThreads: StateSetter<KomaThread[]>;
  setCampusData: StateSetter<Record<CampusName, CampusMapData>>;
  setNotifications: StateSetter<AppNotificationItem[]>;
  setPlans: StateSetter<Record<PlanCode, TimetableCourse[]>>;
  setActivePlan: StateSetter<PlanCode>;
  setGraduationSettings: StateSetter<GraduationSettings>;
  setSemesterArchives: StateSetter<SemesterArchiveRecord[]>;
  setShowTutorial: StateSetter<boolean>;
  setTutorialLiveActive: StateSetter<boolean>;
  setShowMyPage: StateSetter<boolean>;
  setShowInitialSetup: StateSetter<boolean>;
  setAuthGate: StateSetter<{
    open: boolean;
    title?: string;
    reasonText: string | null;
  }>;
  setGuestEntryPopup: StateSetter<{
    open: boolean;
    variant: GuestEntryPopupVariant;
    initialSubStep: 'prompt' | 'uni_picker';
  }>;
  setAuthPrefill: StateSetter<{
    seq: number;
    mode: 'login' | 'signup';
    signupStep: 1 | 2 | 3;
    uniPreselected?: UniversityName;
    admissionYear?: number;
  }>;
}

export function useAuthSession(params: UseAuthSessionParams) {
  const latestRef = useRef(params);
  latestRef.current = params;
  const onboardingPhotoUploadSeqRef = useRef(0);

  const openAuthFromGuest = useCallback(
    (opts?: {
      mode?: 'login' | 'signup';
      signupStep?: 1 | 2;
      uniOverride?: UniversityName;
      admissionYearOverride?: number;
    }) => {
      const p = latestRef.current;
      const targetUni = opts?.uniOverride ?? p.uni;
      const targetYear = opts?.admissionYearOverride ?? p.guestAdmissionYear;
      if ((opts?.mode ?? 'signup') === 'signup' && ((opts?.signupStep ?? 2) === 2 || p.nickname === 'ゲストユーザー')) {
        p.setNickname('');
      }
      if (p.isGuestRef.current || loadGuestSessionState().isGuest) {
        const persistedGuestPlans = loadPersistedState('guest')?.plans;
        const sourcePlans = p.tourSnapshot.current?.plans ?? (p.isGuestRef.current ? p.plans : persistedGuestPlans ?? p.plans);
        p.guestPlansBeforeAuthRef.current = {
          wasGuest: true,
          plans: {
            A: (sourcePlans.A ?? []).map((c) => ({ ...c })),
            B: (sourcePlans.B ?? []).map((c) => ({ ...c })),
            C: (sourcePlans.C ?? []).map((c) => ({ ...c })),
          },
          activePlan: p.tourSnapshot.current?.activePlan ?? p.activePlan,
          uni: targetUni,
        };
      }
      saveGuestSessionState({
        hasCompletedGuestTutorial: true,
        hasDismissedPostTutorialPopup: true,
      });
      p.setAuthGate({ open: false, reasonText: null });
      p.setGuestEntryPopup((prev) => ({ ...prev, open: false }));
      p.setShowTutorial(false);
      p.setTutorialLiveActive(false);
      if (p.tourSnapshot.current) {
        p.setPlans(p.tourSnapshot.current.plans);
        p.setActivePlan(p.tourSnapshot.current.activePlan);
        p.tourSnapshot.current = null;
      }
      p.tutorialLiveRef.current = false;
      p.setShowMyPage(false);
      p.setIsGuest(false);
      p.setOnboarded(false);
      p.setAuthPrefill((prev) => ({
        seq: prev.seq + 1,
        mode: opts?.mode ?? 'signup',
        signupStep: opts?.signupStep ?? 2,
        uniPreselected: targetUni,
        admissionYear: targetYear,
      }));
    },
    []
  );

  const handleChooseAuthFromGuest = useCallback(
    (prefill?: { uni: UniversityName; admissionYear?: number; year: string }) => {
      const p = latestRef.current;
      if (p.guestEntryPopup.variant === 'entry') {
        saveGuestSessionState({ entryPopupSeen: true });
        p.setGuestEntryPopup((prev) => ({ ...prev, open: false }));
        p.setAuthPrefill((prev) => ({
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
          uniOverride: prefill?.uni ?? p.uni,
          admissionYearOverride: prefill?.admissionYear ?? p.guestAdmissionYear,
        });
      }
    },
    [openAuthFromGuest]
  );

  const handleEnterGuest = useCallback((selected: { uni: UniversityName; admissionYear: number; grade: string }) => {
    const p = latestRef.current;
    const uniId = getUniversityId(selected.uni);
    saveGuestSessionState({
      isGuest: true,
      universityId: uniId,
      admissionYear: selected.admissionYear,
      grade: selected.grade,
      entryPopupSeen: true,
    });
    p.isGuestRef.current = true;
    p.setIsGuest(true);
    p.setGuestAdmissionYear(selected.admissionYear);
    p.setGuestEntryPopup((prev) => ({ ...prev, open: false }));
    const nextCampuses = buildCampusDataForUniversity(selected.uni, false);
    const nextCampus = resolveCampusForFaculty(selected.uni, '', Object.keys(nextCampuses), selected.grade);
    p.setPosts(filterOutDemoPosts);
    p.setFriendNotes(filterOutDemoFriendNotes);
    p.setDmThreads((prev) => filterOutDemoDmThreads(prev));
    p.setKomaProfiles(filterOutDemoKomaProfiles);
    p.setKomaThreads(filterOutDemoKomaThreads);
    p.setCampusData(nextCampuses);
    p.setNotifications(getInitialReleaseNotifications());
    p.applyUniversityContext(selected.uni, '', selected.grade);
    p.setOnboarded(true);
    p.setActiveChapter(1);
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
    p.setNickname(guestNickname);
    p.setCustomPhotoUrl(null);
    savePersistedState(
      {
        ...(existingGuest ?? {}),
        onboarded: true,
        nickname: guestNickname,
        uni: selected.uni,
        email: '',
        doodleIdx: p.doodleIdx,
        customPhotoUrl: null,
        faculty: '',
        year: selected.grade,
        permPush: p.permPush,
        permLocation: p.permLocation,
        permStorage: p.permStorage,
        permClipboard: p.permClipboard,
        permCamera: p.permCamera,
        permMicrophone: p.permMicrophone,
        permCalendar: p.permCalendar,
        firstPeriodReminder: p.firstPeriodReminder,
        academicNoticePush: p.academicNoticePush,
        convenienceNoticePush: p.conveniencePushPrefs,
        mapRadiusMeters: p.mapRadiusMeters,
        fontId: p.fontId,
        themeMode: p.themeMode,
        accountRoleMode: p.accountRoleMode,
        exp: p.exp,
        peerDriftPts: p.peerDriftPts,
        purchasedLikes: p.purchasedLikes,
        byokAiProvider: p.byokAiProvider,
        boardDirectory: p.boardDirectory,
        posts: filterOutDemoPosts(p.posts),
        activePlan: nextGuestActivePlan,
        plans: nextGuestPlans,
        graduationSettings: nextGuestGradSettings,
        semesterArchives: nextGuestArchives,
        myNote: p.myNote,
        myNoteRemaining: p.myNoteRemaining,
        myNoteExpiresAt: p.myNoteExpiresAt,
        readNoteIds: p.readNoteIds,
        dismissedTips: p.dismissedTips,
        blockedAuthors: p.blockedAuthors,
        officialAccountVerified: p.officialAccountVerified,
        komaPurposeBadge: p.komaPurposeBadge,
        myPrivateCustomCards: p.myPrivateCustomCards,
        dailyLikesUsed: p.dailyLikesUsed,
        komaGenderSelf: p.komaGenderSelf,
        komaShowGender: p.komaShowGender,
        komaShowFaculty: p.komaShowFaculty,
        komaShowGrade: p.komaShowGrade,
        dmThreads: filterOutDemoDmThreads(p.dmThreads),
        selectedCampus: nextCampus,
        campusData: nextCampuses,
        komaProfiles: [],
        komaThreads: [],
        myKonomiCards: p.myKonomiCards,
        mySpecs: p.mySpecs,
        myPhotos: p.myPhotos,
        tutorialSeen: p.tutorialSeen,
      },
      'guest'
    );
    p.setPlans(nextGuestPlans);
    p.setActivePlan(nextGuestActivePlan);
    p.setGraduationSettings(nextGuestGradSettings);
    p.setSemesterArchives(nextGuestArchives);
    void fetchGuestBoardList(uniId).then((guestPosts) => {
      if (guestPosts.length > 0) latestRef.current.setPosts(guestPosts);
    });
    if (!loadGuestSessionState().hasCompletedGuestTutorial) {
      clearInitialSetupDone(`guest_${getOrCreateGuestDeviceId()}`);
      p.requestTutorialIntro('guest');
    }
  }, []);

  const handleContinueGuest = useCallback(() => {
    const p = latestRef.current;
    saveGuestSessionState({
      hasCompletedGuestTutorial: true,
      hasDismissedPostTutorialPopup: true,
    });
    p.setGuestEntryPopup((prev) => ({ ...prev, open: false }));
    p.maybeOpenInitialSetup();
  }, []);

  const handleOnboardingUploadPhoto = useCallback((url: string) => {
    const uploadSeq = ++onboardingPhotoUploadSeqRef.current;
    const p = latestRef.current;
    const previousPhotoUrl = p.customPhotoUrl;
    p.setCustomPhotoUrl(url);
    if (!p.sessionUserId) {
      p.showToast('プロフィール写真を適用しました');
      return;
    }
    void uploadImageToBucket('avatars', p.sessionUserId, url, 'profile').then((publicUrl) => {
      if (onboardingPhotoUploadSeqRef.current !== uploadSeq) return;
      const cur = latestRef.current;
      if (!publicUrl) {
        cur.setCustomPhotoUrl(previousPhotoUrl);
        return cur.showToast(consumeLastMediaBlockMessage() || 'プロフィール写真の同期に失敗しました');
      }
      cur.setCustomPhotoUrl(publicUrl);
      void saveRemoteIdentityProfile({
        nickname: cur.nickname,
        avatarType: 'photo',
        customPhotoUrl: publicUrl,
        doodleIdx: cur.doodleIdx,
      })
        .then((result) => {
          if (onboardingPhotoUploadSeqRef.current !== uploadSeq) return;
          latestRef.current.showToast(result.ok ? 'プロフィール写真を適用しました' : result.error || 'プロフィール写真を同期できませんでした');
        })
        .catch(() => latestRef.current.showToast('プロフィール写真を同期できませんでした'));
    });
  }, []);

  const handleOnboardingComplete = useCallback(() => {
    const p = latestRef.current;
    const onboardingUni = p.uni;
    const onboardingFaculty = p.faculty;
    const onboardingYear = p.year;
    const onboardingCampusData = p.campusData;
    const onboardingSessionUserId = p.sessionUserId;
    const onboardingCustomPhotoUrl = p.customPhotoUrl;
    const onboardingPermLocation = p.permLocation;
    const onboardingPermPush = p.permPush;

    p.setOnboarded(true);
    p.requestTutorialIntro('signup');
    setAppInstallAnchorIso(new Date().toISOString());
    const mappedCamp = resolveCampusForFaculty(
      onboardingUni,
      onboardingFaculty,
      Object.keys(onboardingCampusData),
      onboardingYear
    );
    if (mappedCamp && onboardingCampusData[mappedCamp]) {
      p.setSelectedCampus(mappedCamp);
    }
    if (IS_DEMO_SEED_ENABLED && !onboardingSessionUserId && p.isMasterEmail) {
      void import('@/data/seed').then((seedMod) => {
        const cur = latestRef.current;
        cur.setPosts((prev) => (prev.length > 0 ? prev : seedMod.getInitialDemoPosts(true)));
        cur.setFriendNotes((prev) =>
          prev.length > 0 ? prev : ensureFriendNotesExpiresAt(seedMod.getInitialDemoFriendNotes(true))
        );
        cur.setKomaProfiles((prev) => (prev.length > 0 ? prev : seedMod.getInitialDemoKomaProfiles(true)));
        cur.setKomaThreads((prev) => (prev.length > 0 ? prev : seedMod.getInitialDemoKomaThreads(true)));
      });
      p.setCampusData((prev) => {
        const totalPins = Object.values(prev).reduce((sum, entry) => sum + (entry.pins?.length ?? 0), 0);
        return totalPins > 0 ? prev : buildCampusDataForUniversity(onboardingUni, true);
      });
    }
    void (async () => {
      const latestUid =
        (isSupabaseConfigured && supabase
          ? (await supabase.auth.getUser().catch(() => null))?.data?.user?.id
          : null) || onboardingSessionUserId;
      if (latestUid) {
        const cur = latestRef.current;
        if (latestUid !== onboardingSessionUserId) cur.setSessionUserId(latestUid);
        const customPhotoUrl = onboardingCustomPhotoUrl;
        let resolvedAvatarUrl = customPhotoUrl;
        let resolvedAvatarType: 'photo' | 'doodle' = customPhotoUrl ? 'photo' : 'doodle';
        if (customPhotoUrl && customPhotoUrl.startsWith('data:')) {
          const uploadedUrl = await uploadImageToBucket('avatars', latestUid, customPhotoUrl, 'profile').catch(() => null);
          if (uploadedUrl) {
            resolvedAvatarUrl = uploadedUrl;
            latestRef.current.setCustomPhotoUrl(uploadedUrl);
          } else {
            resolvedAvatarUrl = null;
            resolvedAvatarType = 'doodle';
            latestRef.current.showToast('プロフィール画像のアップロードに失敗しました。あとからマイページで再設定できます');
          }
        }
        const latestAcc = userAccountStore.getState();
        const signupUni = latestAcc.uni;
        const signupNickname = latestAcc.nickname;
        const signupFaculty = latestAcc.faculty;
        const signupYear = latestAcc.year ? normalizeGradeForUni(latestAcc.year, signupUni) : '';
        const signupDoodle = latestAcc.doodleIdx;
        if (signupYear && signupYear !== latestAcc.year) {
          latestRef.current.setYear(signupYear);
        }
        void upsertRemoteProfile({
          uni: signupUni,
          nickname: signupNickname,
          faculty: signupFaculty,
          year: signupYear,
          doodleIdx: signupDoodle,
          permLocation: onboardingPermLocation,
          permPush: onboardingPermPush,
        })
          .then(async (res) => {
            if (!res.ok) return latestRef.current.showToast(res.error || 'プロフィール同期に失敗しました');
            latestRef.current.remoteUserRowExistsRef.current = true;
            const identity = await saveRemoteIdentityProfile({
              nickname: signupNickname,
              avatarType: resolvedAvatarType,
              customPhotoUrl: resolvedAvatarUrl,
              doodleIdx: signupDoodle,
            });
            if (!identity.ok) latestRef.current.showToast(identity.error || 'プロフィール同期に失敗しました');
            else void latestRef.current.syncFromSupabase(latestUid, signupUni);
          })
          .catch(() => latestRef.current.showToast('プロフィールを同期できませんでした'));
      }
    })();
  }, []);

  const handleCompleteInitialSetup = useCallback(async (payload?: InitialSetupCompletionPayload) => {
    const p = latestRef.current;
    // Persist completion before closing setup; permissions are requested contextually per feature.
    const resolvedFaculty = (payload?.faculty ?? p.faculty).trim();
    const rawResolvedYear = (payload?.year ?? p.year).trim();
    const resolvedYear = rawResolvedYear ? normalizeGradeForUni(rawResolvedYear, p.uni) : '';
    const resolvedCampus = (payload?.selectedCampus ?? p.selectedCampus).trim();
    const resolvedStations = payload?.favoriteStations ?? p.favoriteStations;
    const resolvedLines = payload?.favoriteLines ?? p.favoriteLines;
    const resolvedFirstPeriod = payload?.firstPeriodReminder ?? p.firstPeriodReminder;
    const resolvedAcademicPush = payload?.academicNoticePush ?? p.academicNoticePush;
    const resolvedLocation = payload?.locationSharing ?? p.permLocation;
    if (resolvedFaculty) p.setFaculty(resolvedFaculty);
    if (resolvedYear) p.setYear(resolvedYear);
    const scope = p.isGuestRef.current
      ? `guest_${getOrCreateGuestDeviceId()}`
      : p.sessionUserId || p.email || 'member_local';
    const aliases = p.isGuestRef.current ? [] : [p.email, p.email.trim().toLowerCase()].filter(Boolean);
    markInitialSetupDone(scope, aliases);
    if (p.isGuestRef.current) {
      if (resolvedYear) {
        saveGuestSessionState({
          universityId: getUniversityId(p.uni),
          grade: resolvedYear,
        });
      }
      if (typeof window !== 'undefined') {
        window.setTimeout(() => latestRef.current.flushPendingPersistedState(), 0);
      }
    } else {
      const activeUid =
        (isSupabaseConfigured && supabase
          ? (await supabase.auth.getUser().catch(() => null))?.data?.user?.id
          : null) || p.sessionUserId;
      if (activeUid) {
        const cur = latestRef.current;
        cur.pendingProfileFieldLockRef.current = {
          uid: activeUid,
          ...(resolvedFaculty ? { faculty: { value: resolvedFaculty, updatedAt: Date.now() } } : {}),
          ...(resolvedYear ? { year: { value: resolvedYear, updatedAt: Date.now() } } : {}),
        };
        const nextAppPrefs: RemoteUserAppPrefs = {
          ...cur.currentUserPrefsSnapshot,
          ...(resolvedFaculty ? { faculty: resolvedFaculty } : {}),
          ...(resolvedYear ? { year: resolvedYear } : {}),
          selectedCampus: (resolvedCampus || cur.selectedCampus) as CampusName,
          firstPeriodReminder: resolvedFirstPeriod,
          academicNoticePush: resolvedAcademicPush,
          tutorialSeen: true,
        };
        saveMemberUserPrefs(activeUid, nextAppPrefs);
        if (typeof window !== 'undefined') {
          window.setTimeout(() => latestRef.current.flushPendingPersistedState(), 0);
        }
        if (isSupabaseConfigured) {
          const remotePayload = {
            selected_campus: resolvedCampus || cur.selectedCampus,
            first_period_reminder: resolvedFirstPeriod,
            academic_notice_push: resolvedAcademicPush,
            app_prefs: nextAppPrefs,
          };
          cur.lastSyncedRemotePrefsJsonRef.current = JSON.stringify(remotePayload);
          const latestSnap = userAccountStore.getState();
          if (!cur.remoteUserRowExistsRef.current) {
            const upRes = await upsertRemoteProfile({
              uni: latestSnap.uni,
              nickname: latestSnap.nickname,
              faculty: resolvedFaculty || latestSnap.faculty,
              year: resolvedYear || latestSnap.year,
              doodleIdx: latestSnap.doodleIdx,
              permLocation: resolvedLocation,
              permPush: cur.permPush,
            });
            if (upRes.ok) {
              cur.remoteUserRowExistsRef.current = true;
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
              permPush: cur.permPush,
            });
          }
        }
      }
    }
    latestRef.current.setShowInitialSetup(false);
    latestRef.current.maybeOpenPostTutorialGuestPopup();
  }, []);

  return {
    openAuthFromGuest,
    handleChooseAuthFromGuest,
    handleEnterGuest,
    handleContinueGuest,
    handleOnboardingUploadPhoto,
    handleOnboardingComplete,
    handleCompleteInitialSetup,
  };
}
