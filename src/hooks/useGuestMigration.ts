'use client';

import type React from 'react';
import { useCallback, useState } from 'react';
import { getCurrentSemester } from '@/config/appMode';
import {
  buildCourseRoutineStorageKey,
  createEmptyCourseRoutineStore,
  parseCourseRoutineStore,
  serializeCourseRoutineStore,
} from '@/lib/courseRoutine';
import {
  clearGuestSessionFlagsAfterAuth,
  loadGuestSessionState,
} from '@/lib/guestSession';
import { removeCachedStorageKey, readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

export type GuestMigrationDecision =
  | 'not_in_guest_mode'
  | 'university_mismatch'
  | 'auto_migrate_to_empty_account'
  | 'prompt_conflict'
  | 'no_guest_data';

export function hasAnyTimetableCourses(
  plans: Partial<Record<PlanCode, readonly TimetableCourse[]>> | null | undefined
): boolean {
  if (!plans) return false;
  return (plans.A?.length ?? 0) > 0 || (plans.B?.length ?? 0) > 0 || (plans.C?.length ?? 0) > 0;
}

export function evaluateGuestMigrationDecision(params: {
  wasGuest: boolean;
  guestUniversityId: string;
  authUniversityId: string;
  guestPlans: Record<PlanCode, TimetableCourse[]>;
  remotePlans: Record<PlanCode, TimetableCourse[]>;
}): GuestMigrationDecision {
  if (!params.wasGuest) return 'not_in_guest_mode';
  const gUni = params.guestUniversityId.trim().toLowerCase();
  const aUni = params.authUniversityId.trim().toLowerCase();
  if (gUni && aUni && gUni !== aUni) {
    return 'university_mismatch';
  }
  const guestHasCourses = hasAnyTimetableCourses(params.guestPlans);
  const remoteHasCourses = hasAnyTimetableCourses(params.remotePlans);
  if (guestHasCourses && remoteHasCourses) {
    return 'prompt_conflict';
  }
  if (guestHasCourses && !remoteHasCourses) {
    return 'auto_migrate_to_empty_account';
  }
  return 'no_guest_data';
}

export function mergeGuestCoursesAsSeparatePlan(
  remotePlans: Record<PlanCode, TimetableCourse[]>,
  guestPlans: Record<PlanCode, TimetableCourse[]>,
  guestActivePlan: PlanCode = 'A'
): { merged: Record<PlanCode, TimetableCourse[]>; targetPlan: PlanCode } {
  const activeGuestCourses =
    (guestPlans[guestActivePlan]?.length ?? 0) > 0
      ? guestPlans[guestActivePlan]
      : (guestPlans.A?.length ?? 0) > 0
        ? guestPlans.A
        : (guestPlans.B?.length ?? 0) > 0
          ? guestPlans.B
          : guestPlans.C ?? [];

  const targetPlan: PlanCode =
    (remotePlans.B?.length ?? 0) === 0
      ? 'B'
      : (remotePlans.C?.length ?? 0) === 0
        ? 'C'
        : (remotePlans.A?.length ?? 0) === 0
          ? 'A'
          : 'C';

  return {
    targetPlan,
    merged: {
      A: [...(remotePlans.A ?? [])],
      B: [...(remotePlans.B ?? [])],
      C: [...(remotePlans.C ?? [])],
      [targetPlan]: activeGuestCourses.map((c) => ({ ...c })),
    },
  };
}

export function migrateGuestCourseRoutineToUser(
  targetUserId: string,
  options?: { discardGuestRoutine?: boolean; semester?: string }
): void {
  if (typeof window === 'undefined' || !targetUserId) return;
  const semesters = Array.from(
    new Set([options?.semester ?? getCurrentSemester(), '2026_spring', '2026_fall'])
  );

  for (const sem of semesters) {
    const guestKey = buildCourseRoutineStorageKey('guest', sem);
    const guestRaw = readCachedJson<unknown>(guestKey, null);
    if (!guestRaw) continue;

    if (!options?.discardGuestRoutine) {
      const parsedGuest = parseCourseRoutineStore(JSON.stringify(guestRaw));
      const userKey = buildCourseRoutineStorageKey(targetUserId, sem);
      const existingRaw = readCachedJson<unknown>(userKey, null);
      const parsedUser = existingRaw
        ? parseCourseRoutineStore(JSON.stringify(existingRaw))
        : createEmptyCourseRoutineStore();

      const mergedAttendance = {
        ...parsedGuest.attendanceByCourse,
        ...parsedUser.attendanceByCourse,
      };
      const existingTaskIds = new Set(parsedUser.tasks.map((t) => t.id));
      const mergedTasks = [
        ...parsedUser.tasks,
        ...parsedGuest.tasks.filter((t) => !existingTaskIds.has(t.id)),
      ];
      const nextStore = JSON.parse(
        serializeCourseRoutineStore({
          version: 1,
          attendanceByCourse: mergedAttendance,
          tasks: mergedTasks,
        })
      );
      writeCachedJson(userKey, nextStore, { debounceMs: 0 });
    }

    removeCachedStorageKey(guestKey);
    try {
      window.localStorage.removeItem(guestKey);
    } catch {
      // ignore
    }
  }
}

export interface GuestMigrationConflict {
  userId: string;
  authUniversityId: string;
  guestPlans: Record<PlanCode, TimetableCourse[]>;
  guestActivePlan: PlanCode;
  remotePlans: Record<PlanCode, TimetableCourse[]>;
  remoteActivePlan: PlanCode;
}

export function useGuestMigration(params: {
  setPlans: React.Dispatch<React.SetStateAction<Record<PlanCode, TimetableCourse[]>>>;
  setActivePlan: React.Dispatch<React.SetStateAction<PlanCode>>;
  syncPlanCoursesToRemote: (planCode: PlanCode, list: TimetableCourse[]) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const { setPlans, setActivePlan, syncPlanCoursesToRemote, onToast } = params;
  const [conflict, setConflict] = useState<GuestMigrationConflict | null>(null);

  const handleAuthenticatedSync = useCallback(
    async (args: {
      userId: string;
      authUniversityId: string;
      guestPlansSnapshot: Record<PlanCode, TimetableCourse[]>;
      guestActivePlan: PlanCode;
      remotePlans: Record<PlanCode, TimetableCourse[]>;
      remotePlanIds: Partial<Record<PlanCode, string>>;
      wasGuestOverride?: boolean;
    }): Promise<'applied_empty' | 'mismatch_reset' | 'conflict_modal' | 'pass_through'> => {
      const guestState = loadGuestSessionState();
      const wasGuest = Boolean(args.wasGuestOverride ?? guestState.isGuest);
      if (!wasGuest) return 'pass_through';

      const decision = evaluateGuestMigrationDecision({
        wasGuest,
        guestUniversityId: guestState.universityId,
        authUniversityId: args.authUniversityId,
        guestPlans: args.guestPlansSnapshot,
        remotePlans: args.remotePlans,
      });

      if (decision === 'university_mismatch') {
        migrateGuestCourseRoutineToUser(args.userId, { discardGuestRoutine: true });
        clearGuestSessionFlagsAfterAuth();
        if (hasAnyTimetableCourses(args.remotePlans)) {
          setPlans(args.remotePlans);
        } else {
          setPlans({ A: [], B: [], C: [] });
          setActivePlan('A');
        }
        onToast('認証した大学に合わせて時間割を新しく開始します');
        return 'mismatch_reset';
      }

      if (decision === 'prompt_conflict') {
        setConflict({
          userId: args.userId,
          authUniversityId: args.authUniversityId,
          guestPlans: args.guestPlansSnapshot,
          guestActivePlan: args.guestActivePlan,
          remotePlans: args.remotePlans,
          remoteActivePlan: 'A',
        });
        return 'conflict_modal';
      }

      if (decision === 'auto_migrate_to_empty_account') {
        setPlans(args.guestPlansSnapshot);
        migrateGuestCourseRoutineToUser(args.userId, { discardGuestRoutine: false });
        clearGuestSessionFlagsAfterAuth();
        for (const pCode of ['A', 'B', 'C'] as const) {
          if ((args.guestPlansSnapshot[pCode]?.length ?? 0) > 0) {
            await syncPlanCoursesToRemote(pCode, args.guestPlansSnapshot[pCode]);
          }
        }
        onToast('ゲスト中に作成した時間割・出席・課題をアカウントへ引き継ぎました');
        return 'applied_empty';
      }

      migrateGuestCourseRoutineToUser(args.userId, { discardGuestRoutine: false });
      clearGuestSessionFlagsAfterAuth();
      return 'pass_through';
    },
    [onToast, setActivePlan, setPlans, syncPlanCoursesToRemote]
  );

  const chooseServerTimetable = useCallback(() => {
    if (!conflict) return;
    setPlans(conflict.remotePlans);
    setActivePlan(conflict.remoteActivePlan);
    migrateGuestCourseRoutineToUser(conflict.userId, { discardGuestRoutine: true });
    clearGuestSessionFlagsAfterAuth();
    setConflict(null);
    onToast('サーバーに保存されていた時間割を読み込みました');
  }, [conflict, onToast, setActivePlan, setPlans]);

  const chooseAddGuestAsSeparatePlan = useCallback(async () => {
    if (!conflict) return;
    const { merged, targetPlan } = mergeGuestCoursesAsSeparatePlan(
      conflict.remotePlans,
      conflict.guestPlans,
      conflict.guestActivePlan
    );
    setPlans(merged);
    setActivePlan(targetPlan);
    migrateGuestCourseRoutineToUser(conflict.userId, { discardGuestRoutine: false });
    clearGuestSessionFlagsAfterAuth();
    const targetCourses = merged[targetPlan] ?? [];
    setConflict(null);
    await syncPlanCoursesToRemote(targetPlan, targetCourses);
    onToast(`ゲスト時の時間割を Plan ${targetPlan} に追加しました`);
  }, [conflict, onToast, setActivePlan, setPlans, syncPlanCoursesToRemote]);

  return {
    migrationConflict: conflict,
    handleAuthenticatedSync,
    chooseServerTimetable,
    chooseAddGuestAsSeparatePlan,
    clearMigrationConflict: () => setConflict(null),
  };
}
