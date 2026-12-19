'use client';

import { useCallback } from 'react';
import { isInitialSetupDone, markInitialSetupDone } from '@/components/InitialSetupModal';
import { normalizeGradeForUni } from '@/data/constants';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import type { UseWorkspaceSyncParams } from '@/hooks/useWorkspaceSync';
import { normalizeCafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import { saveLocalCafeteriaUserPrefs } from '@/lib/cafeteriaCrowdService';
import {
  loadMemberUserPrefs,
  updateRemoteUserSettings,
  type RemoteUserAppPrefs,
  type fetchRemoteWorkspace,
} from '@/lib/komanaviService';
import { setAcademicNoticePushPreference, setConveniencePushPreferences } from '@/lib/liveLocationAndPush';
import { readCachedJson } from '@/lib/localJsonCache';
import { buildCampusDataForUniversity } from '@/stores/timetableCatalogStore';
import { userAccountStore } from '@/stores/userAccountStore';
import { normalizeConveniencePushPrefs } from '@/types/komanavi';

type RemoteProfile = NonNullable<Awaited<ReturnType<typeof fetchRemoteWorkspace>>>['profile'];

export function useProfileSync() {
  return useCallback((cur: UseWorkspaceSyncParams, uid: string, profile: RemoteProfile) => {
      cur.remoteUserRowExistsRef.current = Boolean(profile);
      if (profile) {
        const adminPreviewUni = cur.isAdminUser ? cur.adminPreviewUniRef.current : null;
        const profileUni = adminPreviewUni ?? profile.uni;
        const rawRemoteFaculty = adminPreviewUni
          ? ''
          : profile.faculty && profile.faculty !== '未設定'
            ? profile.faculty.trim()
            : '';
        const rawRemoteYear = adminPreviewUni
          ? ''
          : profile.year
            ? normalizeGradeForUni(profile.year, profileUni)
            : '';
        const localMemberPrefs = loadMemberUserPrefs(uid);
        const remoteAppPrefs = profile.appPrefs;
        const effectivePrefs: RemoteUserAppPrefs = {
          ...(localMemberPrefs ?? {}),
          ...(remoteAppPrefs ?? {}),
        };
        if (cur.lastSyncedProfileUidRef.current !== uid) {
          cur.lastSyncedProfileUidRef.current = uid;
          cur.pendingProfileFieldLockRef.current = { uid };
        }
        const lock = cur.pendingProfileFieldLockRef.current;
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
        cur.setUni(profileUni);
        cur.setNickname(profile.nickname);
        cur.setCustomPhotoUrl(profile.customPhotoUrl);
        cur.setFaculty(profileFaculty);
        cur.setYear(profileYear);
        cur.setDoodleIdx(profile.doodleIdx);
        cur.setExp(profile.exp);
        cur.setVerificationTier(profile.verificationTier);
        cur.setProvisionalStatus(profile.provisionalStatus);
        cur.setAcJpUpgradeDeadline(profile.acJpUpgradeDeadline);
        if (!cur.locationBusy.current) {
          const optedIn = profile.permLocation && localStorage.getItem('kn.location.optIn.' + uid) === '1';
          cur.setSharingAccount(optedIn ? uid : null);
          cur.setPermLocation(optedIn);
        }
        if (!cur.pushToggleBusyRef.current) {
          cur.setPermPush(profile.permPush);
        }
        cur.setOnboarded(true);
        const nextCampuses = buildCampusDataForUniversity(profileUni, IS_DEMO_SEED_ENABLED);
        cur.setCampusData(nextCampuses);
        const campusKeys = Object.keys(nextCampuses);
        const preferredCampus =
          (profile.selectedCampus && campusKeys.includes(profile.selectedCampus)
            ? profile.selectedCampus
            : null) ??
          (localMemberPrefs?.selectedCampus && campusKeys.includes(localMemberPrefs.selectedCampus)
            ? localMemberPrefs.selectedCampus
            : null);
        if (preferredCampus) {
          cur.explicitCampusOverrideRef.current = true;
          cur.setSelectedCampus(preferredCampus);
        } else {
          cur.explicitCampusOverrideRef.current = false;
          cur.setSelectedCampus(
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
            ? profile.firstPeriodReminder
            : typeof localMemberPrefs?.firstPeriodReminder === 'boolean'
              ? localMemberPrefs.firstPeriodReminder
              : profile.firstPeriodReminder;
        const nextAcademicPush =
          remoteAppPrefs?.academicNoticePush !== undefined
            ? profile.academicNoticePush
            : typeof localMemberPrefs?.academicNoticePush === 'boolean'
              ? localMemberPrefs.academicNoticePush
              : profile.academicNoticePush;
        const nextConveniencePush = normalizeConveniencePushPrefs(
          remoteAppPrefs?.convenienceNoticePush ?? localMemberPrefs?.convenienceNoticePush
        );
        const nextCafeteriaPrefs = normalizeCafeteriaUserPrefs(
          remoteAppPrefs?.cafeteriaPrefs ?? localMemberPrefs?.cafeteriaPrefs
        );
        cur.setFirstPeriodReminder(nextFirstPeriod);
        cur.setAcademicNoticePush(nextAcademicPush);
        setAcademicNoticePushPreference(nextAcademicPush);
        cur.setConveniencePushPrefs(nextConveniencePush);
        setConveniencePushPreferences(nextConveniencePush);
        cur.setCafeteriaPrefs(nextCafeteriaPrefs);
        saveLocalCafeteriaUserPrefs(uid, nextCafeteriaPrefs);
        cur.hydrateRemoteTransitFavoritesRef.current(
          profile.favoriteStations,
          profile.favoriteLines
        );
        if (effectivePrefs.accountRoleMode) {
          cur.setAccountRoleMode(effectivePrefs.accountRoleMode);
        }
        if (effectivePrefs.graduationSettings) {
          cur.setGraduationSettings(effectivePrefs.graduationSettings);
        }
        if (Array.isArray(effectivePrefs.semesterArchives)) {
          cur.setSemesterArchives(effectivePrefs.semesterArchives);
        }
        if (typeof effectivePrefs.mapRadiusMeters === 'number') {
          cur.setMapRadiusMeters(effectivePrefs.mapRadiusMeters);
        }
        if (Array.isArray(effectivePrefs.dismissedTips)) {
          cur.setDismissedTips(effectivePrefs.dismissedTips.filter((x): x is string => typeof x === 'string'));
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
          cur.setTutorialCompletedSteps(mergedTutSteps);
        }
        const memberAliases = cur.email ? [cur.email, cur.email.trim().toLowerCase()].filter(Boolean) : [];
        const setupAlreadyDone =
          profile.initialSetupDone ||
          (Boolean(localMemberPrefs) && isInitialSetupDone(uid, memberAliases)) ||
          isInitialSetupDone(uid, memberAliases);
        if (setupAlreadyDone) {
          markInitialSetupDone(uid, memberAliases);
          cur.setShowInitialSetup(false);
          cur.setTutorialSeen(true);
        } else if (typeof effectivePrefs.tutorialSeen === 'boolean') {
          cur.setTutorialSeen(effectivePrefs.tutorialSeen);
        }
        if (remoteAppPrefs && profile.selectedCampus) {
          cur.lastSyncedRemotePrefsJsonRef.current = JSON.stringify({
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
  }, []);
}
