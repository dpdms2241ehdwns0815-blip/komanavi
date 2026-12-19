'use client';

import type React from 'react';
import { useCallback } from 'react';
import { loadGuestSessionState } from '@/lib/guestSession';
import { fetchRemoteWorkspace, getUniversityId, loadPersistedState } from '@/lib/komanaviService';
import type { PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

export type WorkspaceMigrationOutcome =
  | 'applied_empty'
  | 'mismatch_reset'
  | 'conflict_modal'
  | 'pass_through';

export type AuthenticatedSyncHandler = (args: {
  userId: string;
  authUniversityId: string;
  guestPlansSnapshot: Record<PlanCode, TimetableCourse[]>;
  guestActivePlan: PlanCode;
  remotePlans: Record<PlanCode, TimetableCourse[]>;
  remotePlanIds: Partial<Record<PlanCode, string>>;
  wasGuestOverride?: boolean;
}) => Promise<WorkspaceMigrationOutcome>;

interface WorkspaceConflictContext {
  guestPlansBeforeAuthRef: React.MutableRefObject<{
    wasGuest: boolean;
    plans: Record<PlanCode, TimetableCourse[]>;
    activePlan: PlanCode;
    uni: UniversityName;
  }>;
  plansRef: React.MutableRefObject<Record<PlanCode, TimetableCourse[]>>;
  activePlanRef: React.MutableRefObject<PlanCode>;
}

type RemoteWorkspace = NonNullable<Awaited<ReturnType<typeof fetchRemoteWorkspace>>>;

export function useWorkspaceConflictHandler(
  latestRef: React.MutableRefObject<WorkspaceConflictContext>
) {
  const handleSyncConflict = useCallback((
    uid: string,
    fallbackUni: UniversityName,
    remote: RemoteWorkspace
  ): Parameters<AuthenticatedSyncHandler>[0] | null => {
    const current = latestRef.current;
    const persistedGuest = loadGuestSessionState();
    const snappedGuest = current.guestPlansBeforeAuthRef.current;
    const hadGuestAuth = snappedGuest.wasGuest || persistedGuest.isGuest;
    if (!hadGuestAuth) return null;

    const fallbackGuestPlans = loadPersistedState('guest')?.plans ?? current.plansRef.current;
    const guestPlansSnapshot = snappedGuest.wasGuest
      ? snappedGuest.plans
      : {
          A: [...(fallbackGuestPlans.A ?? [])],
          B: [...(fallbackGuestPlans.B ?? [])],
          C: [...(fallbackGuestPlans.C ?? [])],
        };
    const guestActivePlan = snappedGuest.wasGuest ? snappedGuest.activePlan : current.activePlanRef.current;
    return {
      userId: uid,
      authUniversityId: getUniversityId(remote.profile?.uni ?? fallbackUni),
      guestPlansSnapshot,
      guestActivePlan,
      remotePlans: remote.plans,
      remotePlanIds: remote.planIds,
      wasGuestOverride: true,
    };
  }, [latestRef]);

  return { handleSyncConflict };
}
