'use client';

import type React from 'react';
import { useEffect } from 'react';
import { useMapActions, type UseMapActionsParams } from './useMapActions';
import { useProfileActions } from './useProfileActions';
import { isIapEnabled } from '@/config/appMode';
import type { LegalDocTab } from '@/data/legalDocuments';
import { initRevenueCat, fetchReviewRewardStatus } from '@/lib/iapService';
import { getUniversityId, type RemoteUserAppPrefs } from '@/lib/komanaviService';
import {
  ensureNativePushChannel,
  registerNativePushToken,
  resolveNativePushPermissionGranted,
  setAcademicNoticePushPreference,
  setConveniencePushPreferences,
  syncNativeAppBadge,
  syncPushPreferences,
} from '@/lib/liveLocationAndPush';
import type { HomeNoticeDeepLinkTarget } from '@/lib/pushNavigation';
import { checkRealOsPermissions } from '@/lib/nativePermissions';
import type {
  AccountRoleMode,
  AppNotificationItem,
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

export interface UseProfileAndMapActionsParams extends UseMapActionsParams {
  onboarded: boolean;
  isAdminUser: boolean;
  tutorialIntroPending: 'signup' | 'manual' | null;
  showTutorial: boolean;
  tutorialLiveActive: boolean;
  showMyPage: boolean;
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

  const { sharingPending, sharingDisplay, changeSharing, handleChangeMapRadius, handleToggleLocationSharing, handleOpenCourseSearchForUni } = useMapActions(params);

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

  const profileActions = useProfileActions(params);

  return {
    sharingPending,
    sharingDisplay,
    changeSharing,
    handleChangeMapRadius,
    handleToggleLocationSharing,
    handleOpenCourseSearchForUni,
    ...profileActions,
  };
}
