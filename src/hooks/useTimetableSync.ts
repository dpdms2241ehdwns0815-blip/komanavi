'use client';

import type React from 'react';
import { useCallback } from 'react';
import { filterOutDemoPlans } from '@/data/seedCore';
import {
  loadMemberUserPrefs,
  type PersistedAppState,
} from '@/lib/komanaviService';
import { getCourseCoveredPeriods } from '@/lib/timetableSpan';
import type { PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;
type Plans = Record<PlanCode, TimetableCourse[]>;
type RemoteTimetable = {
  planIds: Partial<Record<PlanCode, string>>;
  plans: Plans;
  profile: { appPrefs?: { activePlan?: PlanCode | null } | null } | null;
};

export interface UseTimetableSyncParams {
  sessionUserIdRef: React.MutableRefObject<string | null>;
  remotePlanIdsRef: React.MutableRefObject<Partial<Record<PlanCode, string>>>;
  syncUniRef: React.MutableRefObject<UniversityName>;
  setRemotePlanIds: StateSetter<Partial<Record<PlanCode, string>>>;
  setPlans: StateSetter<Plans>;
  setActivePlan: StateSetter<PlanCode>;
}

export function useTimetableSync({
  setRemotePlanIds,
  setPlans,
  setActivePlan,
}: UseTimetableSyncParams) {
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

  const applyRemotePlanIds = useCallback((planIds: RemoteTimetable['planIds']) => {
    if (Object.keys(planIds).length > 0) setRemotePlanIds(planIds);
  }, [setRemotePlanIds]);

  const applyRemoteTimetable = useCallback((uid: string, remote: RemoteTimetable, tutorialLiveRef: React.MutableRefObject<boolean>, tutorialDeferredSyncRef: React.MutableRefObject<boolean>) => {
    if (tutorialLiveRef.current) {
      tutorialDeferredSyncRef.current = true;
    } else if (Object.keys(remote.planIds).length > 0) {
      setPlans(remote.plans);
    }
    const savedActivePlan = remote.profile?.appPrefs?.activePlan ?? loadMemberUserPrefs(uid)?.activePlan;
    if (savedActivePlan === 'A' || savedActivePlan === 'B' || savedActivePlan === 'C') {
      setActivePlan(savedActivePlan);
    }
  }, [setActivePlan, setPlans]);

  const restoreLocalTimetable = useCallback((saved: Partial<PersistedAppState>, allowLocalDemo: boolean) => {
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
  }, [setActivePlan, setPlans]);

  return {
    applySyncedPlanSlotIds,
    applyRemotePlanIds,
    applyRemoteTimetable,
    restoreLocalTimetable,
  };
}
