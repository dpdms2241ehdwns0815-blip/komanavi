'use client';

import { useCallback, useRef } from 'react';
import type { UseProfileAndMapActionsParams } from './useProfileAndMapActions';
import { getClassHours } from '@/data/classHours';
import { normalizeGradeForUni } from '@/data/constants';
import type { LegalDocTab } from '@/data/legalDocuments';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { deriveGradeFromAdmissionYear, getSemesterCapForStudent } from '@/data/universities';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import { fetchGuestBoardList } from '@/lib/guestBoardService';
import { saveGuestSessionState } from '@/lib/guestSession';
import {
  deleteAllInAppNotificationsRemote,
  deleteInAppNotificationRemote,
  getUniversityId,
  markAllInAppNotificationsReadRemote,
  markInAppNotificationReadRemote,
  saveMemberUserPrefs,
  updateRemoteUserSettings,
  upsertRemoteProfile,
  type RemoteUserAppPrefs,
} from '@/lib/komanaviService';
import {
  registerNativePushToken,
  setAcademicNoticePushPreference,
  setConveniencePushPreferences,
  syncPushPreferences,
} from '@/lib/liveLocationAndPush';
import { saveRemoteIdentityProfile } from '@/lib/komanaviService';
import { uploadImageToBucket } from '@/lib/liveSocialService';
import { consumeLastMediaBlockMessage } from '@/lib/media/mediaUploadClient';
import { startUploadTask } from '@/lib/uploadProgress';
import { requestRealOsPermission, scheduleFirstPeriodReminder } from '@/lib/native';
import { saveTextOrBlobFile } from '@/lib/nativeFileSaver';
import { openNativeAppSettings } from '@/lib/nativePermissions';
import { resolveHomeNoticeDeepLinkForPush } from '@/lib/pushNavigation';
import { createStatusNoteExpiresAt } from '@/lib/statusNoteTimer';
import { userAccountStore } from '@/stores/userAccountStore';
import type {
  AccountRoleMode,
  AppNotificationItem,
  CampusConveniencePushKind,
  CampusName,
  DmThread,
  FriendNote,
  GraduationSettings,
  PlanCode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

export function useProfileActions(params: UseProfileAndMapActionsParams) {
  const latestRef = useRef(params);
  latestRef.current = params;
  const profilePhotoUploadSeqRef = useRef(0);

  const syncProfileAvatar = useCallback(async (
    uploadSeq: number,
    photoUrl: string | null,
    doodleIdx: number,
    successMessage: string,
  ) => {
    const p = latestRef.current;
    if (p.sessionUserId) {
      const errorMessage = photoUrl ? 'プロフィール写真を同期できませんでした' : 'プロフィールを同期できませんでした';
      try {
        const result = await saveRemoteIdentityProfile({
          nickname: p.nickname,
          avatarType: photoUrl ? 'photo' : 'doodle',
          customPhotoUrl: photoUrl,
          doodleIdx,
        });
        if (profilePhotoUploadSeqRef.current !== uploadSeq) return;
        if (!result.ok) {
          latestRef.current.showToast(result.error || errorMessage);
          return;
        }
      } catch {
        if (profilePhotoUploadSeqRef.current === uploadSeq) latestRef.current.showToast(errorMessage);
        return;
      }
    }
    if (profilePhotoUploadSeqRef.current === uploadSeq) latestRef.current.showToast(successMessage);
  }, []);

  const handleSelectDoodle = useCallback((idx: number) => {
    const uploadSeq = ++profilePhotoUploadSeqRef.current;
    const p = latestRef.current;
    p.setDoodleIdx(idx);
    p.setCustomPhotoUrl(null);
    void syncProfileAvatar(uploadSeq, null, idx, 'プロフィールアイコンを変更しました');
  }, [syncProfileAvatar]);

  const rollRandomDoodle = useCallback(() => {
    const currentIndex = latestRef.current.doodleIdx;
    const next = Math.floor(Math.random() * 35);
    handleSelectDoodle(next === currentIndex ? (next + 1) % 35 : next);
  }, [handleSelectDoodle]);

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

  const handleUploadProfilePhoto = useCallback(async (url: string) => {
    const uploadSeq = ++profilePhotoUploadSeqRef.current;
    const p = latestRef.current;
    const previousPhotoUrl = p.customPhotoUrl;
    p.setCustomPhotoUrl(url);

    if (p.sessionUserId) {
      const task = startUploadTask('プロフィール写真を登録中...', 18, { dedupeKey: 'profile-upload' });
      try {
        const publicUrl = await uploadImageToBucket('avatars', p.sessionUserId, url, 'profile').catch(() => null);
        if (profilePhotoUploadSeqRef.current !== uploadSeq || latestRef.current.sessionUserId !== p.sessionUserId) {
          task.done();
          return;
        }
        if (!publicUrl) {
          task.fail();
          latestRef.current.setCustomPhotoUrl(previousPhotoUrl);
          latestRef.current.showToast(consumeLastMediaBlockMessage() || 'プロフィール写真のアップロードに失敗しました');
          return;
        }
        task.update(82, 'プロフィールを保存中...');
        latestRef.current.setCustomPhotoUrl(publicUrl);
        await syncProfileAvatar(uploadSeq, publicUrl, latestRef.current.doodleIdx, 'プロフィール写真を変更しました');
        task.done('プロフィール写真を変更しました');
      } catch {
        task.fail();
        latestRef.current.setCustomPhotoUrl(previousPhotoUrl);
        latestRef.current.showToast('プロフィール写真のアップロードに失敗しました');
      }
      return;
    }

    p.showToast('プロフィール写真を変更しました');
  }, [syncProfileAvatar]);

  const handleRemoveProfilePhoto = useCallback(() => {
    const uploadSeq = ++profilePhotoUploadSeqRef.current;
    const p = latestRef.current;
    p.setCustomPhotoUrl(null);
    void syncProfileAvatar(uploadSeq, null, p.doodleIdx, 'プロフィール写真を削除しました');
  }, [syncProfileAvatar]);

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
          latestRef.current.showToast(`学年を「${normY}」に変更しました`);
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
          latestRef.current.showToast(`学年を「${normY}」に変更しました`);
        } else {
          latestRef.current.showToast(result.error || '学年を保存できませんでした');
        }
      } else {
        latestRef.current.showToast(`学年を「${normY}」に変更しました`);
      }
    } else {
      p.showToast(`学年を「${normY}」に変更しました`);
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
    }).then((saved) => {
      p.showToast(saved ? 'バックアップを保存しました' : 'バックアップを保存できませんでした');
    });
  }, []);

  const handleImportBackup = useCallback((jsonText: string) => {
    const p = latestRef.current;
    try {
      const raw = JSON.parse(jsonText);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('INVALID_BACKUP_ROOT');
      }
      const parsed = raw as Partial<{
        uni: UniversityName;
        nickname: string;
        faculty: string;
        year: string;
        plans: Record<PlanCode, TimetableCourse[]>;
        graduationSettings: GraduationSettings;
        semesterArchives: unknown;
        accountRoleMode: AccountRoleMode;
        tutorialCompletedSteps: unknown[];
      }>;
      if (typeof parsed.uni === 'string' && parsed.uni.trim()) {
        p.applyUniversityContext(parsed.uni);
      }
      if (typeof parsed.nickname === 'string') p.setNickname(parsed.nickname);
      if (typeof parsed.faculty === 'string') p.setFaculty(parsed.faculty);
      if (typeof parsed.year === 'string') p.setYear(parsed.year);
      if (parsed.plans && typeof parsed.plans === 'object' && !Array.isArray(parsed.plans)) {
        const planRecord = parsed.plans as Record<string, unknown>;
        const planCodes: PlanCode[] = ['A', 'B', 'C'];
        const hasValidPlan = planCodes.some((code) => Array.isArray(planRecord[code]));
        if (hasValidPlan) {
          const sanitizedPlans: Record<PlanCode, TimetableCourse[]> = {
            A: Array.isArray(planRecord.A) ? (planRecord.A as TimetableCourse[]) : p.plans.A,
            B: Array.isArray(planRecord.B) ? (planRecord.B as TimetableCourse[]) : p.plans.B,
            C: Array.isArray(planRecord.C) ? (planRecord.C as TimetableCourse[]) : p.plans.C,
          };
          p.setPlans(sanitizedPlans);
        }
      }
      if (
        parsed.graduationSettings &&
        typeof parsed.graduationSettings === 'object' &&
        !Array.isArray(parsed.graduationSettings)
      ) {
        p.setGraduationSettings({ ...p.graduationSettings, ...parsed.graduationSettings });
      }
      if (parsed.accountRoleMode === 'student' || parsed.accountRoleMode === 'obog') {
        p.setAccountRoleMode(parsed.accountRoleMode);
      }
      if (Array.isArray(parsed.tutorialCompletedSteps)) {
        p.setTutorialCompletedSteps(
          parsed.tutorialCompletedSteps.filter((step): step is string => typeof step === 'string')
        );
      }
      p.showToast('バックアップを復元しました');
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
        p.showToast(`${friendLabel}さんはすでに友だちです`);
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
      p.showToast(`${friendLabel}さんを友だち追加しました`);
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
    rollRandomDoodle,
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
