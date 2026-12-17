'use client';

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapRadiusMeters } from '@/components/MapChapter';
import { FIRST_RELEASE_FEATURE_FLAGS, isIapEnabled } from '@/config/appMode';
import { getClassHours } from '@/data/classHours';
import { normalizeGradeForUni } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { LegalDocTab } from '@/data/legalDocuments';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { deriveGradeFromAdmissionYear, getSemesterCapForStudent, getSupportedUniversity } from '@/data/universities';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import { fetchGuestBoardList } from '@/lib/guestBoardService';
import { saveGuestSessionState } from '@/lib/guestSession';
import { initRevenueCat, fetchReviewRewardStatus } from '@/lib/iapService';
import {
  deleteAllInAppNotificationsRemote,
  deleteInAppNotificationRemote,
  getUniversityId,
  mapLiveCoursesToCatalogItems,
  markAllInAppNotificationsReadRemote,
  markInAppNotificationReadRemote,
  saveMemberUserPrefs,
  updateRemoteUserSettings,
  upsertRemoteProfile,
  type LiveCourseV6,
  type RemoteUserAppPrefs,
} from '@/lib/komanaviService';
import {
  clearCampusLocationPing,
  ensureNativePushChannel,
  registerNativePushToken,
  resolveNativePushPermissionGranted,
  setAcademicNoticePushPreference,
  setConveniencePushPreferences,
  syncNativeAppBadge,
  syncPushPreferences,
} from '@/lib/liveLocationAndPush';
import { saveRemoteIdentityProfile } from '@/lib/komanaviService';
import { uploadImageToBucket } from '@/lib/liveSocialService';
import { consumeLastMediaBlockMessage } from '@/lib/media/mediaUploadClient';
import { requestRealOsPermission, scheduleFirstPeriodReminder } from '@/lib/native';
import { saveTextOrBlobFile } from '@/lib/nativeFileSaver';
import { checkRealOsPermissions, openNativeAppSettings } from '@/lib/nativePermissions';
import { resolveHomeNoticeDeepLinkForPush, type HomeNoticeDeepLinkTarget } from '@/lib/pushNavigation';
import { createStatusNoteExpiresAt } from '@/lib/statusNoteTimer';
import { isNativeTimedLocationSupported, stopTimedLocationShare } from '@/lib/timedLocationShare';
import { userAccountStore } from '@/stores/userAccountStore';
import type {
  AccountRoleMode,
  AppNotificationItem,
  CampusConveniencePushKind,
  CampusConveniencePushPrefs,
  CampusMapData,
  CampusName,
  DmThread,
  FriendNote,
  GraduationSettings,
  PlanCode,
  PostItem,
  SemesterArchiveRecord,
  ThemeMode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface ExternalKomaTargetLike {
  seq: number;
  kind: 'koma_dm' | 'koma_match' | 'talk_request' | 'feed_comment';
  threadId?: string;
  profileId?: string;
  postId?: string;
}

export interface UseProfileAndMapActionsParams {
  onboarded: boolean;
  isGuest: boolean;
  isAdminUser: boolean;
  tutorialIntroPending: 'signup' | 'manual' | null;
  showTutorial: boolean;
  tutorialLiveActive: boolean;
  showMyPage: boolean;
  sessionUserId: string | null;
  uni: UniversityName;
  email: string;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  guestAdmissionYear: number | undefined;
  accountRoleMode: AccountRoleMode;
  themeMode: ThemeMode;
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  graduationSettings: GraduationSettings;
  semesterArchives: SemesterArchiveRecord[];
  tutorialCompletedSteps: string[];
  permPush: boolean;
  permLocation: boolean;
  locationEnabled: boolean;
  sharingAccount: string | null;
  permStorage: boolean;
  permClipboard: boolean;
  permCamera: boolean;
  permMicrophone: boolean;
  firstPeriodReminder: boolean;
  academicNoticePush: boolean;
  conveniencePushPrefs: CampusConveniencePushPrefs;
  posts: PostItem[];
  dmThreads: DmThread[];
  friendNotes: FriendNote[];
  visibleNotifications: AppNotificationItem[];
  unreadSummary: {
    messageTabUnreadCount: number;
    komaTabUnreadCount: number;
    unreadAppNotificationCount: number;
  };
  currentUserPrefsSnapshot: RemoteUserAppPrefs;
  isGuestRef: React.MutableRefObject<boolean>;
  sessionUserIdRef: React.MutableRefObject<string | null>;
  locationBusy: React.MutableRefObject<boolean>;
  pushToggleBusyRef: React.MutableRefObject<boolean>;
  adminPreviewUniRef: React.MutableRefObject<UniversityName | null>;
  explicitCampusOverrideRef: React.MutableRefObject<boolean>;
  lastCapContextRef: React.MutableRefObject<string>;
  remoteUserRowExistsRef: React.MutableRefObject<boolean>;
  pendingProfileFieldLockRef: React.MutableRefObject<{
    uid: string;
    faculty?: { value: string; updatedAt: number };
    year?: { value: string; updatedAt: number };
  }>;
  dmTempIdMapRef: React.MutableRefObject<Map<string, string>>;
  qrHandledNamesRef: React.MutableRefObject<Set<string>>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  setPermLocation: StateSetter<boolean>;
  setSharingAccount: React.Dispatch<React.SetStateAction<string | null>>;
  setDeviceLocationAllowed: React.Dispatch<React.SetStateAction<boolean>>;
  setPermPush: StateSetter<boolean>;
  setPermStorage: StateSetter<boolean>;
  setPermClipboard: StateSetter<boolean>;
  setPermCamera: StateSetter<boolean>;
  setPermMicrophone: StateSetter<boolean>;
  setPermCalendar: StateSetter<boolean>;
  setFirstPeriodReminder: StateSetter<boolean>;
  setAcademicNoticePush: StateSetter<boolean>;
  setConveniencePushPrefs: StateSetter<CampusConveniencePushPrefs>;
  setPurchasedLikes: StateSetter<number>;
  setDoodleIdx: StateSetter<number>;
  setCustomPhotoUrl: StateSetter<string | null>;
  setNickname: StateSetter<string>;
  setFaculty: StateSetter<string>;
  setYear: StateSetter<string>;
  setSelectedCampus: StateSetter<CampusName>;
  setAccountRoleMode: StateSetter<AccountRoleMode>;
  setPlans: StateSetter<Record<PlanCode, TimetableCourse[]>>;
  setGraduationSettings: StateSetter<GraduationSettings>;
  setMapRadiusMeters: StateSetter<MapRadiusMeters>;
  setCourseCatalog: StateSetter<CourseCatalogItem[]>;
  setCourseSearchQuery: StateSetter<string>;
  setCourseSearchTargetCode: StateSetter<string | null>;
  setCourseSearchOpen: StateSetter<boolean>;
  setGuestAdmissionYear: React.Dispatch<React.SetStateAction<number | undefined>>;
  setAuthGate: React.Dispatch<React.SetStateAction<{ open: boolean; title?: string; reasonText: string | null }>>;
  setPosts: StateSetter<PostItem[]>;
  setExp: StateSetter<number>;
  setFriendNotes: StateSetter<FriendNote[]>;
  setDmThreads: StateSetter<DmThread[]>;
  setActiveDmId: StateSetter<string | null>;
  setNotifications: StateSetter<AppNotificationItem[]>;
  setReadNoteIds: StateSetter<string[]>;
  setTutorialCompletedSteps: StateSetter<string[]>;
  setAiLiveSimEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setShowMyPage: React.Dispatch<React.SetStateAction<boolean>>;
  setShowRankSheet: React.Dispatch<React.SetStateAction<boolean>>;
  setShowNotificationInbox: React.Dispatch<React.SetStateAction<boolean>>;
  setLegalCenterState: React.Dispatch<React.SetStateAction<{ tab: LegalDocTab; reportTarget?: string | null } | null>>;
  setFocusMyPageSection: React.Dispatch<React.SetStateAction<'byok' | 'support' | null>>;
  setPendingBoardPostId: StateSetter<string | null>;
  setPendingGroupInviteId: StateSetter<string | null>;
  setExternalKomaTarget: React.Dispatch<React.SetStateAction<ExternalKomaTargetLike | null>>;
  setPendingTimetableCourseTarget: React.Dispatch<React.SetStateAction<{ courseName?: string; token: string } | null>>;
  setPendingHomeNoticeTarget: React.Dispatch<React.SetStateAction<(HomeNoticeDeepLinkTarget & { token: string }) | null>>;
  applyUniversityContext: (nextUni: UniversityName, nextFaculty?: string, nextYear?: string) => void;
  syncFromSupabase: (uid: string, fallbackUni: UniversityName) => Promise<void>;
  flushPendingPersistedState: () => void;
  dismissNotifications: (items: AppNotificationItem[]) => void;
  markDmThreadRead: (threadId: string) => void;
  switchChapter: (targetIdx: number, durationMs?: number) => void;
  showToast: (msg: string) => void;
}

export function useProfileAndMapActions(params: UseProfileAndMapActionsParams) {
  const {
    onboarded,
    isGuest,
    tutorialIntroPending,
    showTutorial,
    tutorialLiveActive,
    showMyPage,
    sessionUserId,
    uni,
    email,
    permPush,
    permLocation,
    firstPeriodReminder,
    academicNoticePush,
    conveniencePushPrefs,
    unreadSummary,
    pushToggleBusyRef,
    setPermPush,
    setPermStorage,
    setPermCamera,
    setPermMicrophone,
    setDeviceLocationAllowed,
    setPurchasedLikes,
  } = params;

  const latestRef = useRef(params);
  latestRef.current = params;

  const [sharingIntent, setSharingIntent] = useState<{ uid: string; enabled: boolean } | null>(null);
  const sharingPending = !!sharingIntent && sharingIntent.uid === sessionUserId;
  const sharingDisplay = sharingPending ? sharingIntent.enabled : permLocation;

  const changeSharing = useCallback(async (next: boolean): Promise<boolean> => {
    const p = latestRef.current;
    const uid = p.sessionUserId;
    if (!uid || p.isGuest) {
      p.showToast('位置共有の利用にはログインが必要です');
      return false;
    }
    if (p.locationBusy.current || p.tutorialLiveRef.current || !FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation) {
      return false;
    }
    const prevLocation = p.permLocation;
    if (!next) {
      p.setPermLocation(false);
      p.setSharingAccount(null);
      setSharingIntent(null);
      void stopTimedLocationShare('user_stopped');
      void clearCampusLocationPing(uid);
      localStorage.removeItem('kn.location.optIn.' + uid);
      void updateRemoteUserSettings(uid, { location_sharing_enabled: false }).then((result) => {
        if (latestRef.current.sessionUserIdRef.current !== uid || result.ok) return;
        latestRef.current.setPermLocation(prevLocation);
        if (prevLocation) latestRef.current.setSharingAccount(uid);
        latestRef.current.showToast(result.error || '共有設定を保存できませんでした');
      }).catch(() => {
        if (latestRef.current.sessionUserIdRef.current !== uid) return;
        latestRef.current.setPermLocation(prevLocation);
        if (prevLocation) latestRef.current.setSharingAccount(uid);
        latestRef.current.showToast('共有設定を保存できませんでした');
      });
      return true;
    }

    p.locationBusy.current = true;
    setSharingIntent({ uid, enabled: true });
    try {
      const permission = await requestRealOsPermission('location');
      if (latestRef.current.sessionUserIdRef.current !== uid) return false;
      if (!permission.granted) {
        latestRef.current.showToast(permission.message || '設定から位置情報を許可してください');
        return false;
      }
      if (isNativeTimedLocationSupported()) {
        // Best-effort notification permission so Android 13+ displays the ongoing FGS stop control
        await requestRealOsPermission('push').catch(() => undefined);
      }
      localStorage.setItem('kn.location.optIn.' + uid, '1');
      latestRef.current.setSharingAccount(uid);
      latestRef.current.setPermLocation(true);
      setSharingIntent(null);
      latestRef.current.locationBusy.current = false;
      void updateRemoteUserSettings(uid, { location_sharing_enabled: true }).then((result) => {
        if (latestRef.current.sessionUserIdRef.current !== uid || result.ok) return;
        localStorage.removeItem('kn.location.optIn.' + uid);
        latestRef.current.setSharingAccount(null);
        latestRef.current.setPermLocation(false);
        void stopTimedLocationShare('settings_save_failed');
        latestRef.current.showToast(result.error || '共有設定を保存できませんでした');
      }).catch(() => {
        if (latestRef.current.sessionUserIdRef.current !== uid) return;
        localStorage.removeItem('kn.location.optIn.' + uid);
        latestRef.current.setSharingAccount(null);
        latestRef.current.setPermLocation(false);
        void stopTimedLocationShare('settings_save_failed');
        latestRef.current.showToast('共有設定を保存できませんでした');
      });
      return true;
    } finally {
      latestRef.current.locationBusy.current = false;
      setSharingIntent(null);
    }
  }, []);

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
  }, [onboarded, isGuest, sessionUserId, email, uni, permPush, setPermPush, setPurchasedLikes, pushToggleBusyRef, tutorialIntroPending, showTutorial, tutorialLiveActive, firstPeriodReminder, academicNoticePush, conveniencePushPrefs]);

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
  }, [showMyPage, pushToggleBusyRef, setPermStorage, setPermCamera, setPermMicrophone, setPermPush, setDeviceLocationAllowed]);

  const rollRandomDoodle = useCallback(() => {
    const p = latestRef.current;
    p.setDoodleIdx((prev) => {
      let next = Math.floor(Math.random() * 35);
      if (next === prev) next = (next + 1) % 35;
      if (p.sessionUserId) {
        void saveRemoteIdentityProfile({
          nickname: p.nickname,
          avatarType: 'doodle',
          customPhotoUrl: null,
          doodleIdx: next,
        })
          .then((result) => {
            if (!result.ok) latestRef.current.showToast(result.error || 'プロフィールを同期できませんでした');
          })
          .catch(() => latestRef.current.showToast('プロフィールを同期できませんでした'));
      }
      return next;
    });
    p.setCustomPhotoUrl(null);
  }, []);

  const handleChangeMapRadius = useCallback((r: MapRadiusMeters) => {
    latestRef.current.setMapRadiusMeters(r);
  }, []);

  const handleToggleLocationSharing = useCallback(() => {
    void changeSharing(!latestRef.current.permLocation);
  }, [changeSharing]);

  const handleOpenCourseSearchForUni = useCallback((uniName: string, liveCourses: LiveCourseV6[]) => {
    const p = latestRef.current;
    if (!getSupportedUniversity(uniName)) return;
    const mapped = mapLiveCoursesToCatalogItems(liveCourses, uniName);
    if (mapped.length > 0) {
      p.setCourseCatalog((prev) => {
        const byCode = new Map<string, CourseCatalogItem>();
        for (const item of prev) byCode.set(item.courseCode, item);
        for (const item of mapped) byCode.set(item.courseCode, item);
        return Array.from(byCode.values());
      });
    }
    p.setCourseSearchQuery(uniName);
    p.setCourseSearchTargetCode(null);
    p.setCourseSearchOpen(true);
  }, []);

  const handleChangeGuestProfileMeta = useCallback(
    (nextUni: UniversityName, nextAdmYear: number, nextYearLabel: string) => {
      const p = latestRef.current;
      p.setGuestAdmissionYear(nextAdmYear);
      saveGuestSessionState({
        universityId: getUniversityId(nextUni),
        admissionYear: nextAdmYear,
        grade: nextYearLabel,
      });
      p.applyUniversityContext(nextUni, nextUni === p.uni ? p.faculty : '', nextYearLabel);
      void fetchGuestBoardList(getUniversityId(nextUni)).then((guestPosts) => {
        latestRef.current.setPosts(guestPosts);
      });
    },
    []
  );

  const handleRequestRegisterFromGuest = useCallback(() => {
    latestRef.current.setAuthGate({
      open: true,
      title: 'クラウドバックアップには会員登録が必要です',
      reasonText:
        '大学メール（.ac.jp）で登録すると、時間割・出欠・課題のデータをクラウドに保存できます。',
    });
  }, []);

  const handleAdminChangeUni = useCallback((nextUni: UniversityName) => {
    const p = latestRef.current;
    p.adminPreviewUniRef.current = nextUni;
    try {
      window.sessionStorage.setItem('komanavi_admin_preview_uni', nextUni);
    } catch {
      // Keep the in-memory preview active if storage is unavailable.
    }
    p.applyUniversityContext(nextUni);
    if (p.sessionUserId) void p.syncFromSupabase(p.sessionUserId, nextUni);
  }, []);

  const handleCloseMyPage = useCallback(() => {
    latestRef.current.setShowMyPage(false);
  }, []);

  const handleOpenRankSheet = useCallback(() => {
    latestRef.current.setShowRankSheet(true);
  }, []);

  const handleToggleAccountRoleMode = useCallback(() => {
    const p = latestRef.current;
    const next: AccountRoleMode = p.accountRoleMode === 'student' ? 'obog' : 'student';
    p.setAccountRoleMode(next);
  }, []);

  const handleSelectDoodle = useCallback((idx: number) => {
    const p = latestRef.current;
    p.setDoodleIdx(idx);
    p.setCustomPhotoUrl(null);
    if (p.sessionUserId) {
      void saveRemoteIdentityProfile({ nickname: p.nickname, avatarType: 'doodle', customPhotoUrl: null, doodleIdx: idx })
        .then((result) => {
          if (!result.ok) latestRef.current.showToast(result.error || 'プロフィールを同期できませんでした');
        })
        .catch(() => latestRef.current.showToast('プロフィールを同期できませんでした'));
    }
  }, []);

  const handleUploadProfilePhoto = useCallback((url: string) => {
    const p = latestRef.current;
    const previousPhotoUrl = p.customPhotoUrl;
    p.setCustomPhotoUrl(url);
    if (p.sessionUserId) {
      const uid = p.sessionUserId;
      void uploadImageToBucket('avatars', uid, url, 'profile').then((publicUrl) => {
        if (!publicUrl) {
          latestRef.current.setCustomPhotoUrl(previousPhotoUrl);
          latestRef.current.showToast(consumeLastMediaBlockMessage() || 'プロフィール写真のアップロードに失敗しました');
          return;
        }
        latestRef.current.setCustomPhotoUrl(publicUrl);
        void saveRemoteIdentityProfile({
          nickname: latestRef.current.nickname,
          avatarType: 'photo',
          customPhotoUrl: publicUrl,
          doodleIdx: latestRef.current.doodleIdx,
        })
          .then((result) => {
            if (!result.ok) latestRef.current.showToast(result.error || 'プロフィール写真を同期できませんでした');
          })
          .catch(() => latestRef.current.showToast('プロフィール写真を同期できませんでした'));
      });
    }
  }, []);

  const handleRemoveProfilePhoto = useCallback(() => {
    const p = latestRef.current;
    p.setCustomPhotoUrl(null);
    if (p.sessionUserId) {
      void saveRemoteIdentityProfile({
        nickname: p.nickname,
        avatarType: 'doodle',
        customPhotoUrl: null,
        doodleIdx: p.doodleIdx,
      })
        .then((result) => {
          if (!result.ok) latestRef.current.showToast(result.error || 'プロフィール写真を同期できませんでした');
        })
        .catch(() => latestRef.current.showToast('プロフィール写真を同期できませんでした'));
    }
  }, []);

  const handleSaveNickname = useCallback(async (nick: string) => {
    const p = latestRef.current;
    const cleanName = nick.trim();
    if (!cleanName) throw new Error('ニックネームを入力してください');
    if (p.sessionUserId) {
      const result = await saveRemoteIdentityProfile({
        nickname: cleanName,
        avatarType: p.customPhotoUrl ? 'photo' : 'doodle',
        customPhotoUrl: p.customPhotoUrl,
        doodleIdx: p.doodleIdx,
      });
      if (!result.ok) throw new Error(result.error || 'ニックネームを同期できませんでした');
    }
    latestRef.current.setNickname(cleanName);
    if (latestRef.current.sessionUserId) {
      void latestRef.current.syncFromSupabase(latestRef.current.sessionUserId, latestRef.current.uni);
    }
  }, []);

  const handleClearMyPageFocusSection = useCallback(() => {
    latestRef.current.setFocusMyPageSection(null);
  }, []);

  const handleChangeFaculty = useCallback(async (f: string) => {
    const p = latestRef.current;
    const cleanFaculty = f.trim();
    p.setFaculty(cleanFaculty);
    const resolvedYear =
      p.isGuestRef.current && p.guestAdmissionYear
        ? deriveGradeFromAdmissionYear(p.guestAdmissionYear, p.uni, undefined, cleanFaculty)
        : p.year;
    if (p.isGuestRef.current && p.guestAdmissionYear && resolvedYear !== p.year) {
      p.setYear(resolvedYear);
      saveGuestSessionState({ grade: resolvedYear });
    }
    p.explicitCampusOverrideRef.current = false;
    const mappedCamp = resolveCampusForFaculty(p.uni, cleanFaculty, Object.keys(p.campusData), resolvedYear);
    if (mappedCamp && p.campusData[mappedCamp]) {
      p.setSelectedCampus(mappedCamp);
    }
    const nextCapSpec = getSemesterCapForStudent(p.uni, cleanFaculty, resolvedYear);
    p.lastCapContextRef.current = `${p.uni}|${cleanFaculty}|${resolvedYear}`;
    const nextGradSettings = {
      ...p.graduationSettings,
      capLimit: nextCapSpec.capLimit,
    };
    p.setGraduationSettings(nextGradSettings);
    if (typeof window !== 'undefined') {
      // Flush after React commits the updated faculty & graduationSettings into pendingPersistedRef
      window.setTimeout(() => latestRef.current.flushPendingPersistedState(), 120);
    }
    if (p.sessionUserId && !p.isGuestRef.current) {
      p.pendingProfileFieldLockRef.current = {
        ...p.pendingProfileFieldLockRef.current,
        uid: p.sessionUserId,
        faculty: { value: cleanFaculty, updatedAt: Date.now() },
      };
      const basePrefs: RemoteUserAppPrefs = { ...p.currentUserPrefsSnapshot };
      if (cleanFaculty && cleanFaculty !== '未設定') {
        basePrefs.faculty = cleanFaculty;
      } else {
        delete basePrefs.faculty;
      }
      if (mappedCamp && p.campusData[mappedCamp]) {
        basePrefs.selectedCampus = mappedCamp as CampusName;
      }
      basePrefs.graduationSettings = nextGradSettings;
      saveMemberUserPrefs(p.sessionUserId, basePrefs);
      const latestSnap = userAccountStore.getState();
      if (!p.remoteUserRowExistsRef.current) {
        const upRes = await upsertRemoteProfile({
          uni: latestSnap.uni,
          nickname: latestSnap.nickname,
          faculty: cleanFaculty,
          year: latestSnap.year,
          doodleIdx: latestSnap.doodleIdx,
          permLocation: p.permLocation,
          permPush: p.permPush,
        });
        if (upRes.ok) {
          latestRef.current.remoteUserRowExistsRef.current = true;
          await updateRemoteUserSettings(p.sessionUserId, { app_prefs: basePrefs });
          latestRef.current.showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
        } else {
          latestRef.current.showToast(upRes.error || '学部を保存できませんでした');
        }
        return;
      }
      const result = await updateRemoteUserSettings(p.sessionUserId, {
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
          permLocation: p.permLocation,
          permPush: p.permPush,
        });
        if (retryRes.ok) {
          latestRef.current.remoteUserRowExistsRef.current = true;
          await updateRemoteUserSettings(p.sessionUserId, { app_prefs: basePrefs });
          latestRef.current.showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
        } else {
          latestRef.current.showToast(result.error || '学部を保存できませんでした');
        }
      } else {
        latestRef.current.showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
      }
    } else {
      p.showToast(cleanFaculty ? `学部を「${cleanFaculty}」に変更しました` : '学部設定を解除しました');
    }
  }, []);

  const handleChangeYear = useCallback(async (y: string) => {
    const p = latestRef.current;
    if (!y.trim()) return;
    const normY = normalizeGradeForUni(y, p.uni);
    p.setYear(normY);
    if (p.isGuestRef.current) {
      saveGuestSessionState({ grade: normY });
    }
    const mappedCamp = resolveCampusForFaculty(p.uni, p.faculty, Object.keys(p.campusData), normY);
    if (mappedCamp && p.campusData[mappedCamp]) {
      p.setSelectedCampus(mappedCamp);
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => latestRef.current.flushPendingPersistedState(), 0);
    }
    if (p.sessionUserId && !p.isGuestRef.current) {
      p.pendingProfileFieldLockRef.current = {
        ...p.pendingProfileFieldLockRef.current,
        uid: p.sessionUserId,
        year: { value: normY, updatedAt: Date.now() },
      };
      const nextAppPrefs: RemoteUserAppPrefs = {
        ...p.currentUserPrefsSnapshot,
        year: normY,
        ...(mappedCamp && p.campusData[mappedCamp] ? { selectedCampus: mappedCamp as CampusName } : {}),
      };
      saveMemberUserPrefs(p.sessionUserId, nextAppPrefs);
      const latestSnap = userAccountStore.getState();
      if (!p.remoteUserRowExistsRef.current) {
        const upRes = await upsertRemoteProfile({
          uni: latestSnap.uni,
          nickname: latestSnap.nickname,
          faculty: latestSnap.faculty,
          year: normY,
          doodleIdx: latestSnap.doodleIdx,
          permLocation: p.permLocation,
          permPush: p.permPush,
        });
        if (upRes.ok) {
          latestRef.current.remoteUserRowExistsRef.current = true;
          await updateRemoteUserSettings(p.sessionUserId, { app_prefs: nextAppPrefs });
        } else {
          latestRef.current.showToast(upRes.error || '学年を保存できませんでした');
        }
        return;
      }
      const result = await updateRemoteUserSettings(p.sessionUserId, {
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
          permLocation: p.permLocation,
          permPush: p.permPush,
        });
        if (retryRes.ok) {
          latestRef.current.remoteUserRowExistsRef.current = true;
        } else {
          latestRef.current.showToast(result.error || '学年を保存できませんでした');
        }
      }
    }
  }, []);

  const handleTogglePush = useCallback(async () => {
    const p = latestRef.current;
    if (p.pushToggleBusyRef.current) return;
    const prevPermPush = p.permPush;
    const next = !prevPermPush;
    let granted = next;
    if (next) {
      const permission = await requestRealOsPermission('push');
      granted = permission.granted;
      if (!granted) {
        if (permission.state === 'denied') {
          const opened = await openNativeAppSettings();
          if (opened) {
            latestRef.current.showToast('端末の設定画面から通知を許可してお戻りください');
            return;
          }
        }
        if (permission.message) latestRef.current.showToast(permission.message);
        return;
      }
    }
    p.pushToggleBusyRef.current = true;
    p.setPermPush(granted);
    try {
      const cur = latestRef.current;
      if (!cur.isGuest && cur.sessionUserId) {
        const result = await updateRemoteUserSettings(cur.sessionUserId, { push_enabled: granted });
        if (!result.ok) {
          latestRef.current.setPermPush(prevPermPush);
          latestRef.current.showToast(result.error || '通知設定を保存できませんでした');
          return;
        }
        const preferenceResult = await syncPushPreferences({
          userId: cur.sessionUserId,
          firstPeriodEnabled: cur.firstPeriodReminder,
          academicNoticeEnabled: cur.academicNoticePush,
          conveniencePushPrefs: cur.conveniencePushPrefs,
          pushEnabled: granted,
        });
        if (!preferenceResult.ok) {
          await updateRemoteUserSettings(cur.sessionUserId, { push_enabled: prevPermPush });
          latestRef.current.setPermPush(prevPermPush);
          latestRef.current.showToast(preferenceResult.error || '通知設定を同期できませんでした');
          return;
        }
      }
      if (granted && !cur.isGuest && cur.sessionUserId) {
        void registerNativePushToken({
          userId: cur.sessionUserId,
          universityId: getUniversityId(cur.uni),
          firstPeriodEnabled: cur.firstPeriodReminder,
          academicNoticeEnabled: cur.academicNoticePush,
          conveniencePushPrefs: cur.conveniencePushPrefs,
          pushEnabled: true,
        });
      }
    } finally {
      latestRef.current.pushToggleBusyRef.current = false;
    }
  }, []);

  const handleToggleStorage = useCallback(() => {
    const p = latestRef.current;
    const next = !p.permStorage;
    if (!next) {
      p.setPermStorage(false);
      return;
    }
    void requestRealOsPermission('storage').then(async (res) => {
      latestRef.current.setPermStorage(res.granted);
      if (!res.granted) {
        if (res.state === 'denied') {
          const opened = await openNativeAppSettings();
          if (opened) {
            latestRef.current.showToast('端末の設定画面から写真・メディアのアクセスを許可してお戻りください');
            return;
          }
        }
        if (res.message) latestRef.current.showToast(res.message);
      }
    });
  }, []);

  const handleToggleClipboard = useCallback(() => {
    const p = latestRef.current;
    const next = !p.permClipboard;
    if (!next) {
      p.setPermClipboard(false);
      return;
    }
    void requestRealOsPermission('clipboard').then((res) => {
      latestRef.current.setPermClipboard(res.granted);
      if (!res.granted && res.message) latestRef.current.showToast(res.message);
    });
  }, []);

  const handleToggleCamera = useCallback(() => {
    const p = latestRef.current;
    const next = !p.permCamera;
    if (!next) {
      p.setPermCamera(false);
      return;
    }
    void requestRealOsPermission('camera').then((res) => {
      latestRef.current.setPermCamera(res.granted);
      if (!res.granted && res.message) latestRef.current.showToast(res.message);
    });
  }, []);

  const handleToggleMicrophone = useCallback(() => {
    const p = latestRef.current;
    const next = !p.permMicrophone;
    if (!next) {
      p.setPermMicrophone(false);
      return;
    }
    void requestRealOsPermission('microphone').then((res) => {
      latestRef.current.setPermMicrophone(res.granted);
      if (!res.granted && res.message) latestRef.current.showToast(res.message);
    });
  }, []);

  const handleToggleCalendar = useCallback(() => {
    latestRef.current.setPermCalendar((v) => !v);
  }, []);

  const handleToggleFirstPeriodReminder = useCallback(() => {
    const p = latestRef.current;
    const next = !p.firstPeriodReminder;
    const firstCourse = (p.plans[p.activePlan] ?? []).find((c) => c.period === 1);
    const firstPeriodStart = getClassHours(p.uni, p.faculty)?.[0]?.[0];
    void scheduleFirstPeriodReminder(next, firstCourse?.name, firstCourse?.room, firstPeriodStart).then((res) => {
      if (res.ok) latestRef.current.setFirstPeriodReminder(next);
      else latestRef.current.showToast(res.message);
    });
  }, []);

  const handleToggleAcademicNoticePush = useCallback(async () => {
    const p = latestRef.current;
    const next = !p.academicNoticePush;
    if (!p.isGuest && p.sessionUserId) {
      const result = await syncPushPreferences({
        userId: p.sessionUserId,
        firstPeriodEnabled: p.firstPeriodReminder,
        academicNoticeEnabled: next,
        conveniencePushPrefs: p.conveniencePushPrefs,
        pushEnabled: p.permPush,
      });
      if (!result.ok) {
        latestRef.current.showToast(result.error || '通知設定を保存できませんでした');
        return;
      }
    }
    latestRef.current.setAcademicNoticePush(next);
    setAcademicNoticePushPreference(next);
  }, []);

  const handleToggleConveniencePushKind = useCallback(async (kind: CampusConveniencePushKind) => {
    const p = latestRef.current;
    const nextPrefs = {
      ...p.conveniencePushPrefs,
      [kind]: p.conveniencePushPrefs[kind] === false,
    };
    if (!p.isGuest && p.sessionUserId) {
      const result = await syncPushPreferences({
        userId: p.sessionUserId,
        firstPeriodEnabled: p.firstPeriodReminder,
        academicNoticeEnabled: p.academicNoticePush,
        conveniencePushPrefs: nextPrefs,
        pushEnabled: p.permPush,
      });
      if (!result.ok) {
        latestRef.current.showToast(result.error || '通知設定を保存できませんでした');
        return;
      }
    }
    latestRef.current.setConveniencePushPrefs(nextPrefs);
    setConveniencePushPreferences(nextPrefs);
  }, []);

  const handleToggleAiLiveSim = useCallback(() => {
    if (!IS_DEMO_SEED_ENABLED) return;
    latestRef.current.setAiLiveSimEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('komanavi_mock_ai_live_v1', next ? 'true' : 'false');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleOpenLegalCenter = useCallback((tab?: LegalDocTab) => {
    latestRef.current.setLegalCenterState({ tab: tab ?? 'terms' });
  }, []);

  const handleExportBackup = useCallback(() => {
    if (typeof window === 'undefined') return;
    const p = latestRef.current;
    const payload = {
      exportedAt: new Date().toISOString(),
      uni: p.uni,
      nickname: p.nickname,
      faculty: p.faculty,
      year: p.year,
      plans: p.plans,
      graduationSettings: p.graduationSettings,
      semesterArchives: p.semesterArchives,
      themeMode: p.themeMode,
      accountRoleMode: p.accountRoleMode,
      tutorialCompletedSteps: p.tutorialCompletedSteps,
    };
    void saveTextOrBlobFile({
      content: JSON.stringify(payload, null, 2),
      filename: `komanavi-backup-${new Date().toISOString().slice(0, 10)}.json`,
      mimeType: 'application/json',
      showNativeToast: false,
    });
  }, []);

  const handleImportBackup = useCallback((jsonText: string) => {
    const p = latestRef.current;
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
      if (parsed.uni) p.applyUniversityContext(parsed.uni);
      if (typeof parsed.nickname === 'string') p.setNickname(parsed.nickname);
      if (typeof parsed.faculty === 'string') p.setFaculty(parsed.faculty);
      if (typeof parsed.year === 'string') p.setYear(parsed.year);
      if (parsed.plans) p.setPlans(parsed.plans);
      if (parsed.graduationSettings) p.setGraduationSettings(parsed.graduationSettings);
      if (parsed.accountRoleMode === 'student' || parsed.accountRoleMode === 'obog') {
        p.setAccountRoleMode(parsed.accountRoleMode);
      }
      if (Array.isArray(parsed.tutorialCompletedSteps)) {
        p.setTutorialCompletedSteps(parsed.tutorialCompletedSteps);
      }
    } catch {
      p.showToast('バックアップファイルの形式が正しくありません');
    }
  }, []);

  const handleQrFriendAdded = useCallback(
    (friendInfo?: { name: string; doodleIdx?: number; uni?: string; faculty?: string; uid?: string }) => {
      const p = latestRef.current;
      const nextIdx = p.friendNotes.filter((f) => f.id.startsWith('qr_')).length + 1;
      const friendLabel = friendInfo?.name?.trim() || `QR友だち #${nextIdx}`;
      const alreadyFriend =
        p.qrHandledNamesRef.current.has(friendLabel) ||
        p.dmThreads.some((t) => t.name === friendLabel && t.category === '友だち') ||
        p.friendNotes.some((n) => n.name === friendLabel && n.id.startsWith('qr_'));
      if (alreadyFriend) {
        return;
      }
      p.qrHandledNamesRef.current.add(friendLabel);
      p.setExp((v) => v + 50);
      const qrFriendId = `qr_friend_${Date.now()}`;
      const qrThreadId = `dm_qr_${Date.now()}`;
      const resolvedDoodle = (
        typeof friendInfo?.doodleIdx === 'number'
          ? friendInfo.doodleIdx
          : nextIdx % 6
      ) as 0 | 1 | 2 | 3 | 4 | 5;
      p.setFriendNotes((prev) => [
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
      p.setDmThreads((prev) => [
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
    },
    []
  );

  const handleNotificationGroupInviteAccepted = useCallback(() => {
    const p = latestRef.current;
    if (p.sessionUserId) void p.syncFromSupabase(p.sessionUserId, p.uni);
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    const p = latestRef.current;
    p.setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    p.setReadNoteIds((prev) => Array.from(new Set([...prev, ...p.friendNotes.map((n) => n.id)])));
    p.setFriendNotes((prev) => prev.map((n) => (n.unread ? { ...n, unread: false } : n)));
    if (p.sessionUserId) {
      void markAllInAppNotificationsReadRemote(p.sessionUserId);
    }
  }, []);

  const handleDeleteNotificationItem = useCallback((item: AppNotificationItem) => {
    const p = latestRef.current;
    p.dismissNotifications([item]);
    if (p.sessionUserId) {
      void deleteInAppNotificationRemote(item.id, p.sessionUserId);
    }
  }, []);

  const handleClearAllNotifications = useCallback(() => {
    const p = latestRef.current;
    p.dismissNotifications(p.visibleNotifications);
    if (p.sessionUserId) {
      void deleteAllInAppNotificationsRemote(p.sessionUserId);
    }
  }, []);

  const handleSelectNotificationItem = useCallback((item: AppNotificationItem) => {
    const p = latestRef.current;
    p.setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    if (p.sessionUserId) {
      void markInAppNotificationReadRemote(item.id, p.sessionUserId);
    }
    p.setShowNotificationInbox(false);
    if (item.targetPostId) {
      p.switchChapter(0);
      p.setPendingBoardPostId(item.targetPostId);
      return;
    }
    if (item.targetThreadId) {
      p.switchChapter(2);
      const resolvedId = p.dmTempIdMapRef.current.get(item.targetThreadId) ?? item.targetThreadId;
      p.markDmThreadRead(resolvedId);
      p.setActiveDmId(resolvedId);
      return;
    }
    if (item.targetGroupId) {
      p.switchChapter(4);
      p.setPendingGroupInviteId(item.targetGroupId);
      return;
    }
    if (item.targetFeedId) {
      p.switchChapter(4);
      p.setExternalKomaTarget((prev) => ({
        seq: (prev?.seq ?? 0) + 1,
        kind: 'feed_comment',
        postId: item.targetFeedId,
      }));
      return;
    }
    if (item.targetTicketId) {
      p.setShowMyPage(true);
      return;
    }
    if (item.kind === 'reply') {
      const titleSnippet = item.title.match(/「([^」]{2,18})/)?.[1]?.replace(/…$/, '') ?? '';
      const matchedPost =
        p.posts.find((post) => post.title.includes(titleSnippet) || post.board === titleSnippet) ??
        (item.body ? p.posts.find((post) => post.comments.some((c) => c.text.includes(item.body.slice(0, 12)))) : undefined);
      p.switchChapter(0);
      if (matchedPost) {
        p.setPendingBoardPostId(matchedPost.id);
      }
      return;
    }
    if (item.kind === 'koma_msg') {
      const senderName = item.title.replace(/からメッセージ$/, '').trim();
      const matchedThread = p.dmThreads.find((t) => t.name === senderName);
      p.switchChapter(2);
      if (matchedThread) {
        p.markDmThreadRead(matchedThread.id);
        p.setActiveDmId(matchedThread.id);
      }
      return;
    }
    if (item.kind === 'cancel') {
      const derivedCourse = item.title.includes('·')
        ? item.title.split('·').slice(1).join('·').trim()
        : item.title.trim();
      p.switchChapter(1);
      p.setPendingTimetableCourseTarget({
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
      p.switchChapter(0);
      p.setPendingHomeNoticeTarget({
        ...inboxNoticeTarget,
        token: String(Date.now()),
      });
      return;
    }
    if (typeof item.targetTab === 'number') {
      p.switchChapter(item.targetTab);
    }
  }, []);

  const handleCloseNotificationInbox = useCallback(() => {
    latestRef.current.setShowNotificationInbox(false);
  }, []);

  return {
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
  };
}
