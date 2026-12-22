'use client';

import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { closeAllOverlays } from '@/lib/overlayNavigation';
import { getOrCreateGuestDeviceId, loadGuestSessionState, saveGuestSessionState } from '@/lib/guestSession';
import { isInitialSetupDone } from '@/components/InitialSetupModal';
import { GUEST_TUTORIAL_STEP_META, INTERACTIVE_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';
import type { UniversityName } from '@/types/komanavi';
import { useAuthSession } from '@/hooks/useAuthSession';
import { useChapterSwipe } from '@/hooks/useChapterSwipe';
import { useAppShellPreferences } from '@/hooks/useAppShellPreferences';
import { useCommunityFeedStore } from '@/stores/communityFeedStore';
import { useTimetableCatalogStore } from '@/stores/timetableCatalogStore';

type AuthOptions = Parameters<typeof useAuthSession>[0];
type ShellState = ReturnType<typeof useAppShellPreferences>;
type CommunityState = ReturnType<typeof useCommunityFeedStore>;
type TimetableState = ReturnType<typeof useTimetableCatalogStore>;

interface TutorialFlowOptions {
  setShowMyPage: ShellState['setShowMyPage'];
  setTutorialCompleteBanner: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveChapter: AuthOptions['setActiveChapter'];
  setTutorialSeen: React.Dispatch<React.SetStateAction<boolean>>;
  setTutorialCompletedSteps: React.Dispatch<React.SetStateAction<string[]>>;
  setTutorialIntroPending: React.Dispatch<React.SetStateAction<'signup' | 'manual' | null>>;
  onboarded: boolean;
  hydrated: boolean;
  tutorialIntroPending: 'signup' | 'manual' | null;
  snapTrack: ReturnType<typeof useChapterSwipe>['snapTrack'];
  tutorialLiveRef: AuthOptions['tutorialLiveRef'];
  tutorialStepRef: React.MutableRefObject<number>;
  isGuestRef: AuthOptions['isGuestRef'];
  tutorialLiveActive: boolean;
  tutorialLiveStepIdx: number;
  isGuest: boolean;
  setGuestEntryPopup: AuthOptions['setGuestEntryPopup'];
  authBootSettled: boolean;
  sessionUserId: string | null;
  remoteSynced: boolean;
  email: string;
  setShowInitialSetup: AuthOptions['setShowInitialSetup'];
  tourSnapshot: AuthOptions['tourSnapshot'];
  setPlans: AuthOptions['setPlans'];
  setActivePlan: AuthOptions['setActivePlan'];
  setSearchTriggeredImportOpen: TimetableState['setSearchTriggeredImportOpen'];
  setCourseSearchOpen: TimetableState['setCourseSearchOpen'];
  setCourseSearchTargetCode: TimetableState['setCourseSearchTargetCode'];
  setActiveDmId: CommunityState['setActiveDmId'];
  setShowRankSheet: ShellState['setShowRankSheet'];
  setShowNotificationInbox: ShellState['setShowNotificationInbox'];
  setLegalCenterState: ShellState['setLegalCenterState'];
  setShowTutorial: React.Dispatch<React.SetStateAction<boolean>>;
  setTutorialLiveActive: React.Dispatch<React.SetStateAction<boolean>>;
  switchChapter: ReturnType<typeof useChapterSwipe>['switchChapter'];
  tutorialDeferredSyncRef: React.MutableRefObject<boolean>;
  syncFromSupabase: AuthOptions['syncFromSupabase'];
  uni: UniversityName;
}

export function useTutorialFlow({
  setShowMyPage, setTutorialCompleteBanner, setActiveChapter, setTutorialSeen,
  setTutorialCompletedSteps, setTutorialIntroPending, onboarded, hydrated,
  tutorialIntroPending, snapTrack, tutorialLiveRef, tutorialStepRef, isGuestRef,
  tutorialLiveActive, tutorialLiveStepIdx, isGuest, setGuestEntryPopup,
  authBootSettled, sessionUserId, remoteSynced, email, setShowInitialSetup,
  tourSnapshot, setPlans, setActivePlan, setSearchTriggeredImportOpen,
  setCourseSearchOpen, setCourseSearchTargetCode, setActiveDmId, setShowRankSheet,
  setShowNotificationInbox, setLegalCenterState, setShowTutorial,
  setTutorialLiveActive, switchChapter, tutorialDeferredSyncRef, syncFromSupabase, uni,
}: TutorialFlowOptions) {
  const guestTutorialChapterRef = useRef<number | null>(null);

  const requestTutorialIntro = useCallback((source: 'signup' | 'guest' | 'manual') => {
    closeAllOverlays();
    setShowMyPage(false);
    setTutorialCompleteBanner(false);
    if (source === 'signup' || source === 'guest') {
      guestTutorialChapterRef.current = 1;
      setActiveChapter(1);
      setTutorialSeen(false);
      setTutorialCompletedSteps([]);
    }
    setTutorialIntroPending(source === 'guest' ? 'signup' : source);
  }, [setShowMyPage, setTutorialCompleteBanner, setActiveChapter, setTutorialSeen, setTutorialCompletedSteps, setTutorialIntroPending]);

  useEffect(() => {
    if (!onboarded || !hydrated || !tutorialIntroPending) return;
    const frame = window.requestAnimationFrame(() => {
      if (tutorialIntroPending === 'signup') {
        const targetChap = guestTutorialChapterRef.current ?? 0;
        guestTutorialChapterRef.current = null;
        snapTrack(targetChap, false);
      }
      setTutorialIntroPending(null);
      setShowTutorial(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [onboarded, hydrated, tutorialIntroPending, snapTrack, setShowTutorial, setTutorialIntroPending]);

  const recoveryFrameRef = useRef<number | null>(null);
  const recoveryDelayTimerRef = useRef<number | null>(null);
  const clearPendingRecovery = useCallback(() => {
    if (recoveryDelayTimerRef.current !== null) {
      window.clearTimeout(recoveryDelayTimerRef.current);
      recoveryDelayTimerRef.current = null;
    }
    if (recoveryFrameRef.current !== null) {
      window.cancelAnimationFrame(recoveryFrameRef.current);
      recoveryFrameRef.current = null;
    }
  }, []);

  const recoverStepContext = useCallback(
    (stepId: string, opts?: { delayMs?: number; targetId?: string }) => {
      clearPendingRecovery();
      const targetId = opts?.targetId;
      const keepOpenSheetForSubTarget =
        targetId === 'tutorial-prof-profile-btn' ||
        targetId === 'tutorial-prof-style-tag' ||
        targetId === 'tutorial-past-exam-more' ||
        targetId === 'tutorial-ai-tutor-sample' ||
        targetId === 'tutorial-ai-tutor-run' ||
        targetId === 'tutorial-detail-tab-ai' ||
        targetId === 'tutorial-detail-tab-reviews' ||
        targetId === 'tutorial-attendance-plus';
      const dispatchNow = () => {
        if (!keepOpenSheetForSubTarget) {
          closeAllOverlays({ excludeTags: ['tutorial-hud'] });
        }
        recoveryFrameRef.current = window.requestAnimationFrame(() => {
          recoveryFrameRef.current = null;
          const metaList = isGuestRef.current ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
          if (!tutorialLiveRef.current || metaList[tutorialStepRef.current]?.id !== stepId) return;
          window.dispatchEvent(
            new CustomEvent('komanavi-tutorial-recover', { detail: { stepId, targetId } })
          );
        });
      };
      const delay = opts?.delayMs ?? 0;
      if (delay > 0) {
        recoveryDelayTimerRef.current = window.setTimeout(() => {
          recoveryDelayTimerRef.current = null;
          const metaList = isGuestRef.current ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
          if (!tutorialLiveRef.current || metaList[tutorialStepRef.current]?.id !== stepId) return;
          dispatchNow();
        }, delay);
      } else {
        dispatchNow();
      }
    },
    [clearPendingRecovery, isGuestRef, tutorialLiveRef, tutorialStepRef]
  );

  useEffect(() => {
    if (!tutorialLiveActive) return;
    const metaList = isGuest ? GUEST_TUTORIAL_STEP_META : INTERACTIVE_TUTORIAL_STEP_META;
    const step = metaList[tutorialLiveStepIdx];
    if (!step?.needsRecovery) return;
    const timer = window.setTimeout(() => {
      if (recoveryDelayTimerRef.current !== null || recoveryFrameRef.current !== null) return;
      const shell = document.getElementById('komanavi-modal-root')?.parentElement;
      if (!shell) return;
      const bounds = shell.getBoundingClientRect();
      const found = Array.from(shell.querySelectorAll<HTMLElement>(`[data-tutorial-target="${step.targetId}"]`)).some((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.right > bounds.left && rect.left < bounds.right;
      });
      // Do not clobber a user who already progressed to an open sub-action sheet/modal within this step
      const activeModalTargets = shell.querySelectorAll<HTMLElement>(
        '[data-tutorial-target="tutorial-prof-profile-btn"], [data-tutorial-target="tutorial-prof-style-tag"], [data-tutorial-target="tutorial-past-exam-more"], [data-tutorial-target="tutorial-ai-tutor-run"], [data-tutorial-target="tutorial-meetup-send-btn"]'
      ).length > 0;
      if (!found && !activeModalTargets) recoverStepContext(step.id);
    }, 1050);
    return () => {
      window.clearTimeout(timer);
    };
  }, [tutorialLiveActive, tutorialLiveStepIdx, isGuest, recoverStepContext]);

  const maybeOpenPostTutorialGuestPopup = useCallback(() => {
    if (!isGuestRef.current) return false;
    saveGuestSessionState({ hasCompletedGuestTutorial: true });
    if (loadGuestSessionState().hasDismissedPostTutorialPopup) return false;
    setGuestEntryPopup({
      open: true,
      variant: 'post_tutorial',
      initialSubStep: 'prompt',
    });
    return true;
  }, [isGuestRef, setGuestEntryPopup]);

  const maybeOpenInitialSetup = useCallback(() => {
    // Never inspect a temporary email/member scope while auth is restoring or remote profile has not synced yet.
    if (!hydrated || !authBootSettled) return false;
    if (!isGuestRef.current && sessionUserId && !remoteSynced) return false;
    const scope = isGuestRef.current
      ? `guest_${getOrCreateGuestDeviceId()}`
      : sessionUserId || email || 'member_local';
    const aliases = isGuestRef.current ? [] : [email, email.trim().toLowerCase()].filter(Boolean);
    if (isInitialSetupDone(scope, aliases)) {
      setShowInitialSetup(false);
      return false;
    }
    setShowInitialSetup(true);
    return true;
  }, [hydrated, authBootSettled, sessionUserId, email, remoteSynced, isGuestRef, setShowInitialSetup]);

  const suppressTutorialLockPopupRef = useRef(false);

  const endTutorialTour = (completed: boolean) => {
    clearPendingRecovery();
    const snapshot = tourSnapshot.current;
    tourSnapshot.current = null;
    if (snapshot) {
      setPlans(snapshot.plans);
      setActivePlan(snapshot.activePlan);
    }
    tutorialLiveRef.current = false;
    suppressTutorialLockPopupRef.current = true;
    try {
      closeAllOverlays({ excludeTags: ['tutorial-hud'] });
    } finally {
      suppressTutorialLockPopupRef.current = false;
    }
    setSearchTriggeredImportOpen(false);
    setCourseSearchOpen(false);
    setCourseSearchTargetCode(null);
    setActiveDmId(null);
    setShowMyPage(false);
    setShowRankSheet(false);
    setShowNotificationInbox(false);
    setLegalCenterState(null);
    setShowTutorial(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('komanavi-tutorial-recover', { detail: { stepId: '__tutorial_end__' } }));
    }
    setTutorialLiveActive(false);
    setTutorialSeen(true);
    switchChapter(0);
    if (isGuestRef.current) {
      const openedGuestPopup = maybeOpenPostTutorialGuestPopup();
      const openedInitialSetup = openedGuestPopup ? false : maybeOpenInitialSetup();
      if (completed && !openedGuestPopup && !openedInitialSetup) {
        setTutorialCompleteBanner(true);
      }
    } else {
      const openedInitialSetup = maybeOpenInitialSetup();
      if (completed && !openedInitialSetup) {
        setTutorialCompleteBanner(true);
      }
    }
    if (tutorialDeferredSyncRef.current && sessionUserId && !isGuestRef.current) {
      tutorialDeferredSyncRef.current = false;
      void syncFromSupabase(sessionUserId, uni);
    }
  };

  return {
    requestTutorialIntro, clearPendingRecovery, recoverStepContext,
    maybeOpenPostTutorialGuestPopup, maybeOpenInitialSetup,
    suppressTutorialLockPopupRef, endTutorialTour,
  };
}
