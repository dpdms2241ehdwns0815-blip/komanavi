'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { ModalPortal } from '@/components/ModalPortal';
import { TutorialStepRenderer, type SpotlightBox } from '@/components/tutorial/TutorialStepRenderer';
import { TutorialNavigationControls } from '@/components/TutorialNavigationControls';
import { UserAvatar } from '@/components/UserAvatar';
import { getInteractiveTutorialSteps, INTERACTIVE_TUTORIAL_STEPS, TUTORIAL_CHAPTER_LABELS, type TutorialStepDef } from '@/components/tutorial/TutorialStepDefinitions';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { getTutorialChapterDirection } from '@/lib/tutorialTransitionMachine';

export { getInteractiveTutorialSteps, INTERACTIVE_TUTORIAL_STEPS, KOMA_POST_ONBOARDING_STEPS } from '@/components/tutorial/TutorialStepDefinitions';
export type { TutorialSubAction, TutorialSequentialPopupCard, TutorialStepDef } from '@/components/tutorial/TutorialStepDefinitions';

function prefetchTutorialSheets() {
  void import('@/components/CourseSearchSheet');
  void import('@/components/TimetableImportModal');
  void import('@/components/ProfessorProfileModal');
}

interface TutorialOverlayProps {
  nickname: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  completedIds?: string[];
  isGuest?: boolean;
  onStartLiveTour: (startStepIdx?: number) => void;
  onFinish: () => void;
}

function useTutorialPopOut() {
  const [exiting, setExiting] = useState(false);
  const [maskExiting, setMaskExiting] = useState(false);
  const nextRef = useRef<(() => void) | null>(null);
  const lockKeyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const finish = useCallback(() => {
    const next = nextRef.current;
    if (!next) return;
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setExiting(false);
    setMaskExiting(false);
    next();
  }, []);

  const cancel = useCallback(() => {
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setExiting(false);
    setMaskExiting(false);
  }, []);

  const popOut = useCallback(
    (
      next: () => void,
      opts?: { lockKey?: string; withMask?: boolean; force?: boolean }
    ) => {
      const key = opts?.lockKey ?? '__default__';
      if (nextRef.current) {
        // Prevent double-tap from firing transitions twice or swallowing in-flight step advances
        if (lockKeyRef.current === key || !opts?.force) return;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = null;
        nextRef.current = null;
        lockKeyRef.current = null;
        setExiting(false);
        setMaskExiting(false);
        next();
        return;
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        next();
        return;
      }
      nextRef.current = next;
      lockKeyRef.current = key;
      setExiting(true);
      setMaskExiting(opts?.withMask ?? true);
      timerRef.current = window.setTimeout(finish, 145);
    },
    [finish]
  );

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    nextRef.current = null;
    lockKeyRef.current = null;
  }, []);

  const onAnimationEnd = (event: React.AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget && event.animationName === 'tutorialCardPopOut') finish();
  };

  return { exiting, maskExiting, popOut, cancel, onAnimationEnd };
}

function useTutorialBeatPop() {
  const [beatExiting, setBeatExiting] = useState(false);
  const nextRef = useRef<(() => void) | null>(null);
  const lockKeyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const finishBeat = useCallback(() => {
    const next = nextRef.current;
    if (!next) return;
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setBeatExiting(false);
    next();
  }, []);

  const cancelBeatPop = useCallback(() => {
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setBeatExiting(false);
  }, []);

  const triggerBeatPop = useCallback(
    (next: () => void, lockKey?: string) => {
      const key = lockKey ?? '__beat__';
      if (nextRef.current) {
        // Ignore duplicate rapid taps while beat exit animation is already running
        return;
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        next();
        return;
      }
      nextRef.current = next;
      lockKeyRef.current = key;
      setBeatExiting(true);
      timerRef.current = window.setTimeout(finishBeat, 170);
    },
    [finishBeat]
  );

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    nextRef.current = null;
    lockKeyRef.current = null;
  }, []);

  const onBeatAnimationEnd = (event: React.AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget && event.animationName === 'tutorialBeatPopOut') finishBeat();
  };

  return { beatExiting, triggerBeatPop, cancelBeatPop, onBeatAnimationEnd };
}

export function TutorialOverlay({
  nickname,
  doodleIdx,
  customPhotoUrl,
  completedIds = [],
  isGuest = false,
  onStartLiveTour,
  onFinish,
}: TutorialOverlayProps) {
  const [selectedQuest, setSelectedQuest] = useState(0);
  const stepList = useMemo(() => getInteractiveTutorialSteps(isGuest), [isGuest]);
  const activeStep = stepList[selectedQuest] ?? stepList[0] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const { exiting, popOut, onAnimationEnd } = useTutorialPopOut();

  useEffect(() => {
    prefetchTutorialSheets();
  }, []);

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-4" data-tutorial-hud="true">
        <div onClick={() => popOut(onFinish, { lockKey: 'intro:close' })} className={`absolute inset-0 bg-[#191F28]/45 ${exiting ? 'tutorial-mask-leave' : 'anim-fade'}`} />
        <div onAnimationEnd={onAnimationEnd} className={`relative w-full max-w-[390px] md:max-w-[440px] bg-[var(--kn-surface)] rounded-3xl border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] max-h-[88dvh] overflow-y-auto no-scrollbar ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}>
          <div className="flex items-center justify-between">
            <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag">
              {isGuest ? 'ゲスト向けガイド' : '使い方ガイド'} · 全{stepList.length}ステップ
            </span>
            <button
              type="button"
              onClick={() => popOut(onFinish, { lockKey: 'intro:close' })}
              className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
            >
              スキップ
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 text-left p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)]">
            <UserAvatar doodleIdx={customPhotoUrl ? 0 : doodleIdx} sizeClass="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">
                {isGuest ? 'ゲストモード' : `${nickname.trim() || '学生'}さん`}
              </div>
              <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
                {`${stepList.length}ステップで操作を確認できます`}
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 max-h-[176px] overflow-y-auto no-scrollbar pr-0.5">
              {stepList.map((step, i) => {
                const active = selectedQuest === i;
                const done = completedIds.includes(step.id);
                const spanFull = stepList.length % 2 === 1 && i === stepList.length - 1;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSelectedQuest(i)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold text-left truncate flex items-center justify-between gap-1 transition-colors smooth-tap ${
                      spanFull ? 'col-span-2 ' : ''
                    }${
                      active
                        ? 'crayon-green-badge border-transparent'
                        : done
                          ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border-transparent text-[var(--kn-text-primary)]'
                          : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border-transparent text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    <span className="truncate">{i + 1}. {step.tag}</span>
                    {done && <span className="shrink-0">✓</span>}
                  </button>
                );
              })}
            </div>

            <div key={activeStep.id} className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] space-y-1.5 tutorial-beat-pop-in">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{activeStep.title}</span>
                <span className="px-2 py-0.5 kn-tag crayon-neutral-badge shrink-0">
                  {activeStep.chapterTag}
                </span>
              </div>
              <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55]">{activeStep.speech}</p>
            </div>
          </div>

          <TutorialNavigationControls
            variant="intro"
            onSkip={() => popOut(onFinish, { lockKey: 'intro:close' })}
            onNext={() => popOut(() => onStartLiveTour(selectedQuest), { lockKey: 'intro:start' })}
          />
        </div>
      </div>
    </ModalPortal>
  );
}

interface TutorialLiveCoachHudProps {
  steps?: TutorialStepDef[];
  isGuest?: boolean;
  stepIdx: number;
  chapterIdx?: number;
  completedIds: string[];
  doodleIdx: number;
  customPhotoUrl: string | null;
  finishButtonLabel?: string;
  onPrev: () => void;
  onMarkStepCompleted: (stepId: string) => void;
  onCompleteStepAndNext: () => void;
  onRecoverStepContext?: (stepId: string, targetId?: string) => void;
  onSkip: () => void;
}

export function TutorialLiveCoachHud({
  steps,
  isGuest = false,
  stepIdx,
  chapterIdx,
  doodleIdx,
  customPhotoUrl,
  finishButtonLabel = '完了して始める ✓',
  onPrev,
  onMarkStepCompleted,
  onCompleteStepAndNext,
  onRecoverStepContext,
  onSkip,
}: TutorialLiveCoachHudProps) {
  useOverlayLock(true, onSkip, { blockSwipe: false, tag: 'tutorial-hud' });
  const effectiveSteps = useMemo(
    () => steps ?? getInteractiveTutorialSteps(isGuest),
    [steps, isGuest]
  );
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];

  const [position, setPosition] = useState({ stepIdx, subIdx: 0 });
  if (position.stepIdx !== stepIdx) {
    setPosition({ stepIdx, subIdx: 0 });
  }
  const displayedSubIdx = position.stepIdx === stepIdx ? position.subIdx : 0;
  const [dialogueBeatIdx, setDialogueBeatIdx] = useState(0);
  const [explainBeatIdx, setExplainBeatIdx] = useState(0);
  const [box, setBox] = useState<SpotlightBox | null>(null);
  const boxRef = useRef<SpotlightBox | null>(null);
  boxRef.current = box;
  const [shellHeight, setShellHeight] = useState(0);
  const [safeAreaInsets, setSafeAreaInsets] = useState({ top: 0, bottom: 0 });
  const [hudMeasuredH, setHudMeasuredH] = useState(184);
  const hudCardRef = useRef<HTMLDivElement | null>(null);
  const [placementReady, setPlacementReady] = useState(false);
  const [isEmptyTimetableSlot, setIsEmptyTimetableSlot] = useState(false);
  const [phase, setPhase] = useState<'prompt' | 'explain_popup'>('prompt');
  const [popupSubIdx, setPopupSubIdx] = useState(0);
  const [peekScreen, setPeekScreen] = useState(false);
  const [tapBurst, setTapBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  const { exiting, maskExiting, popOut, cancel: cancelPopOut, onAnimationEnd } = useTutorialPopOut();
  const { beatExiting, triggerBeatPop, cancelBeatPop, onBeatAnimationEnd } = useTutorialBeatPop();
  const autoRecoveredKeyRef = useRef<string | null>(null);
  const onRecoverRef = useRef(onRecoverStepContext);
  onRecoverRef.current = onRecoverStepContext;
  const previousChapterRef = useRef(chapterIdx);
  const [chapterEffect, setChapterEffect] = useState<{
    key: number;
    direction: 'forward' | 'back';
    label: string | null;
  } | null>(null);

  useEffect(() => {
    prefetchTutorialSheets();
  }, []);

  useLayoutEffect(() => {
    const el = hudCardRef.current;
    if (!el || el.offsetHeight <= 0) return;
    if (Math.abs(el.offsetHeight - hudMeasuredH) > 4) {
      setHudMeasuredH(el.offsetHeight);
    }
  }, [placementReady, phase, stepIdx, displayedSubIdx, dialogueBeatIdx, hudMeasuredH]);

  useLayoutEffect(() => {
    const direction = getTutorialChapterDirection(previousChapterRef.current, chapterIdx);
    previousChapterRef.current = chapterIdx;
    if (direction) {
      const label = chapterIdx !== undefined ? (TUTORIAL_CHAPTER_LABELS[chapterIdx] ?? null) : null;
      setChapterEffect((effect) => ({ key: (effect?.key ?? 0) + 1, direction, label }));
    }
  }, [chapterIdx]);

  useEffect(() => {
    if (!chapterEffect) return;
    const timer = window.setTimeout(() => setChapterEffect(null), 920);
    return () => window.clearTimeout(timer);
  }, [chapterEffect]);

  const step = effectiveSteps[stepIdx] ?? effectiveSteps[0] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const isLast = stepIdx >= effectiveSteps.length - 1;
  const currentSubAction = step.subActions[displayedSubIdx] ?? step.subActions[0];
  const activeTargetId = currentSubAction?.targetId ?? step.targetId;

  const tappedGuardRef = useRef(false);

  // Scroll-lock refs: prevent manual user scroll during prompt phase while allowing programmatic auto-scroll
  const scrollLockedRef = useRef(false);
  const lockedScrollerRef = useRef<HTMLElement | null>(null);
  const lockedScrollTopRef = useRef<number>(0);

  const onNextRef = useRef(onCompleteStepAndNext);
  const onMarkRef = useRef(onMarkStepCompleted);
  onNextRef.current = onCompleteStepAndNext;
  onMarkRef.current = onMarkStepCompleted;

  const dialogueBeats = useMemo(() => {
    const raw =
      currentSubAction?.dialogueLines && currentSubAction.dialogueLines.length > 0
        ? currentSubAction.dialogueLines
        : [currentSubAction?.prompt || step.speech];
    if (step.id === 'timetable_course' && isEmptyTimetableSlot) {
      return ['時間割の「＋」枠をタップして、\n講義を追加する画面を開いてみましょう。'];
    }
    return raw;
  }, [currentSubAction, step.id, step.speech, isEmptyTimetableSlot]);

  const activeDialogueBeat = dialogueBeats[Math.min(dialogueBeatIdx, dialogueBeats.length - 1)] ?? '';
  const hasMoreDialogueBeats = dialogueBeatIdx < dialogueBeats.length - 1;
  const readyForTargetTap = phase === 'prompt' && !hasMoreDialogueBeats && !exiting && placementReady;
  const sampleDialogStep = activeTargetId === 'tutorial-import-sample-read';

  const prevStepTargetKeyRef = useRef<string>('');

  useLayoutEffect(() => {
    const stepTargetKey = `${stepIdx}:${displayedSubIdx}:${activeTargetId}`;
    const stepTargetChanged = prevStepTargetKeyRef.current !== stepTargetKey;
    prevStepTargetKeyRef.current = stepTargetKey;

    if (stepTargetChanged) {
      // Clear previous scrim/spotlight immediately so every step & sub-action fades out cleanly and reveals fresh
      cancelPopOut();
      cancelBeatPop();
      setDialogueBeatIdx(0);
      setExplainBeatIdx(0);
      setPopupSubIdx(0);
      setPeekScreen(false);
      setPhase('prompt');
      setBox(null);
      setPlacementReady(false);
      setIsEmptyTimetableSlot(false);
      tappedGuardRef.current = false;
      autoRecoveredKeyRef.current = null;
      window.dispatchEvent(
        new CustomEvent('komanavi-tutorial-subaction', {
          detail: { stepId: step.id, targetId: activeTargetId, subIdx: displayedSubIdx },
        })
      );
    }

    scrollLockedRef.current = false;
    lockedScrollerRef.current = null;

    const shell = document.getElementById('komanavi-modal-root')?.parentElement;
    if (!shell) return;
    const selector = `[data-tutorial-target="${activeTargetId}"]`;
    let frame = 0;
    let observedTarget: HTMLElement | null = null;
    let observedScroller: HTMLElement | null = null;
    let aligned = false;
    let smoothScrollUntilMs = 0;
    let smoothScrollStableFrames = 0;
    let previousRect: DOMRect | null = null;
    let motionStartedAt = 0;
    let stableFrames = 0;
    let missingStartedAt = 0;
    let animStartedAt = 0;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure);
    resize?.observe(shell);

    const measure = () => {
      frame = 0;
      const origin = shell.getBoundingClientRect();
      const shellW = shell.clientWidth;
      const shellH = shell.clientHeight;
      setShellHeight((prev) => (prev === shellH ? prev : shellH));
      const rootStyle = getComputedStyle(document.documentElement);
      const nextSat = Number.parseFloat(rootStyle.getPropertyValue('--sat') || '0') || 0;
      const nextSab = Number.parseFloat(rootStyle.getPropertyValue('--sab') || '0') || 0;
      setSafeAreaInsets((prev) => (prev.top === nextSat && prev.bottom === nextSab ? prev : { top: nextSat, bottom: nextSab }));
      const modalRoot = document.getElementById('komanavi-modal-root');
      const candidates = Array.from(shell.querySelectorAll<HTMLElement>(selector)).filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        if (rect.left >= origin.right || rect.right <= origin.left) return false;
        return getComputedStyle(element).visibility !== 'hidden';
      });
      const target =
        candidates
          .slice()
          .reverse()
          .find((el) => Boolean(modalRoot && modalRoot.contains(el))) ?? candidates[0];
      if (!target) {
        if (!missingStartedAt) missingStartedAt = performance.now();
        const missingElapsed = performance.now() - missingStartedAt;
        if (
          missingElapsed >= 750 &&
          step.needsRecovery &&
          onRecoverRef.current &&
          autoRecoveredKeyRef.current !== stepTargetKey
        ) {
          autoRecoveredKeyRef.current = stepTargetKey;
          onRecoverRef.current(step.id, activeTargetId);
        }
        if (missingElapsed < 1850) {
          scheduleMeasure();
          return;
        }
        setBox(null);
        setPlacementReady(true);
        return;
      }
      const probeRect = target.getBoundingClientRect();
      const probeX = Math.max(origin.left + 2, Math.min(origin.right - 2, probeRect.left + probeRect.width / 2));
      const probeY = Math.max(origin.top + 2, Math.min(origin.bottom - 2, probeRect.top + probeRect.height / 2));
      const stack = typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(probeX, probeY)
        : [];
      const topNonHud = stack.find(
        (el) => !el.closest('#komanavi-tutorial-layer') && !el.closest('[data-tutorial-hud="true"]')
      );
      const blockingModal =
        topNonHud && !target.contains(topNonHud) && !topNonHud.contains(target)
          ? topNonHud.closest('[role="dialog"], [data-editor], [data-chat-drawer], .kn-overlay-scrim, .ocr-dialog-scrim')
          : null;
      if (blockingModal && !blockingModal.contains(target)) {
        if (!missingStartedAt) missingStartedAt = performance.now();
        const blockedElapsed = performance.now() - missingStartedAt;
        if (
          blockedElapsed >= 280 &&
          step.needsRecovery &&
          onRecoverRef.current &&
          autoRecoveredKeyRef.current !== stepTargetKey
        ) {
          autoRecoveredKeyRef.current = stepTargetKey;
          onRecoverRef.current(step.id, activeTargetId);
        }
        if (blockedElapsed < 1400) {
          scheduleMeasure();
          return;
        }
        setBox(null);
        setPlacementReady(true);
        return;
      }
      missingStartedAt = 0;

      let scroller = target.parentElement;
      while (scroller && scroller !== shell) {
        if (scroller.scrollHeight > scroller.clientHeight + 4 &&
            /^(auto|scroll)$/.test(getComputedStyle(scroller).overflowY)) break;
        scroller = scroller.parentElement;
      }
      if (scroller === shell) scroller = null;
      if (observedTarget !== target || observedScroller !== scroller) {
        resize?.disconnect();
        resize?.observe(shell);
        resize?.observe(target);
        if (scroller) resize?.observe(scroller);
        observedTarget = target;
        observedScroller = scroller;
        aligned = false;
        smoothScrollUntilMs = 0;
        previousRect = null;
        motionStartedAt = 0;
        stableFrames = 0;
      }

      const rect = target.getBoundingClientRect();
      const clip = scroller?.getBoundingClientRect() ?? origin;
      const needsScrollAlign =
        Boolean(scroller) && (rect.top < clip.top + 12 || rect.bottom > clip.bottom - 12);
      if (scroller && needsScrollAlign && (!aligned || !scrollLockedRef.current)) {
        scrollLockedRef.current = false;
        aligned = true;
        smoothScrollUntilMs = performance.now() + 420;
        smoothScrollStableFrames = 0;
        const targetTop = scroller.scrollTop + rect.top - clip.top - (clip.height - rect.height) / 2;
        scroller.scrollTo({
          top: Math.max(0, targetTop),
          behavior: 'smooth',
        });
        scheduleMeasure();
        return;
      }
      aligned = true;

      // Hold coordinate placement while smooth scroll settles, releasing immediately once stationary for 2 frames
      if (smoothScrollUntilMs > 0) {
        if (performance.now() < smoothScrollUntilMs) {
          const movedDuringScroll =
            previousRect !== null && Math.abs(rect.top - previousRect.top) >= 0.5;
          previousRect = rect;
          if (movedDuringScroll) {
            smoothScrollStableFrames = 0;
            scheduleMeasure();
            return;
          }
          smoothScrollStableFrames += 1;
          if (smoothScrollStableFrames < 2) {
            scheduleMeasure();
            return;
          }
        }
        smoothScrollUntilMs = 0;
        smoothScrollStableFrames = 0;
        previousRect = null;
        motionStartedAt = 0;
        stableFrames = 0;
      }

      // Hold placement while an entrance or chapter-slide animation is running on the target or its ancestors
      let entranceAnimating = false;
      let animCursor: HTMLElement | null = target;
      while (animCursor && animCursor !== shell) {
        const runningAnims = animCursor.getAnimations?.() ?? [];
        if (
          runningAnims.some((anim) => {
            if (anim.playState !== 'running') return false;
            const timing = anim.effect?.getComputedTiming();
            return timing?.iterations !== Infinity;
          })
        ) {
          entranceAnimating = true;
          break;
        }
        animCursor = animCursor.parentElement;
      }
      if (entranceAnimating) {
        if (!animStartedAt) animStartedAt = performance.now();
        if (performance.now() - animStartedAt < 450) {
          stableFrames = 0;
          scheduleMeasure();
          return;
        }
      }
      animStartedAt = 0;

      if (!waitRectStable(rect)) return;

      // Leave 8px inside container edges so outer spotlight outline & halo never clip (e.g. bottom nav in Step 10)
      const edgeInset = 8;
      const left = Math.max(origin.left + edgeInset, clip.left, rect.left - 2);
      const top = Math.max(origin.top + edgeInset, clip.top, rect.top - 2);
      const right = Math.min(origin.right - edgeInset, clip.right, rect.right + 2);
      const bottom = Math.min(origin.bottom - edgeInset, clip.bottom, rect.bottom + 2);
      if (right <= left || bottom <= top) {
        scrollLockedRef.current = false;
        setBox(null);
        setPlacementReady(true);
        return;
      }
      setIsEmptyTimetableSlot(target.dataset.tutorialEmptySlot === 'true');
      const sheetContainer = target.closest('.kn-expandable-sheet, [role="dialog"], .anim-up') as HTMLElement | null;
      const sheetRelTop = sheetContainer ? Math.round(sheetContainer.getBoundingClientRect().top - origin.top) : undefined;
      const next: SpotlightBox = {
        left: Math.round(left - origin.left - shell.clientLeft),
        top: Math.round(top - origin.top - shell.clientTop),
        width: Math.round(right - left),
        height: Math.round(bottom - top),
        shellW,
        shellH,
        sheetTop: sheetRelTop !== undefined && sheetRelTop > 120 ? sheetRelTop : undefined,
      };
      setBox((previous) => previous && previous.left === next.left && previous.top === next.top &&
        previous.width === next.width && previous.height === next.height &&
        previous.shellW === next.shellW && previous.shellH === next.shellH &&
        previous.sheetTop === next.sheetTop ? previous : next);
      setPlacementReady(true);
      lockedScrollerRef.current = scroller;
      lockedScrollTopRef.current = scroller?.scrollTop ?? 0;
      scrollLockedRef.current = true;
    };
    function scheduleMeasure() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    function waitRectStable(rect: DOMRect) {
      const delta = previousRect
        ? Math.max(
            Math.abs(rect.left - previousRect.left),
            Math.abs(rect.top - previousRect.top),
            Math.abs(rect.width - previousRect.width),
            Math.abs(rect.height - previousRect.height)
          )
        : 999;
      previousRect = rect;
      if (delta < 1) {
        stableFrames += 1;
        motionStartedAt = 0;
        if (stableFrames >= 1) return true;
      } else {
        stableFrames = 0;
        if (!motionStartedAt) motionStartedAt = performance.now();
        if (performance.now() - motionStartedAt >= 550) {
          motionStartedAt = 0;
          return true;
        }
      }
      scheduleMeasure();
      return false;
    }
    const updateOnShellChange = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest('#komanavi-tutorial-layer')) {
        scheduleMeasure();
      }
    };
    const updateOnScrollerMove = () => {
      if (!scrollLockedRef.current) scheduleMeasure();
    };
    const mutations = new MutationObserver((records) => {
      const affectsTarget = records.some(({ target }) =>
        target instanceof Element && !target.closest('#komanavi-tutorial-layer') &&
        (!observedTarget?.isConnected || target.contains(observedTarget) || observedScroller?.contains(target))
      );
      if (affectsTarget) scheduleMeasure();
    });
    mutations.observe(shell, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'disabled', 'data-tutorial-target'],
    });
    shell.addEventListener('animationend', updateOnShellChange);
    shell.addEventListener('transitionend', updateOnShellChange);
    shell.addEventListener('scroll', updateOnScrollerMove, { capture: true, passive: true });
    window.addEventListener('resize', scheduleMeasure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations.disconnect();
      shell.removeEventListener('animationend', updateOnShellChange);
      shell.removeEventListener('transitionend', updateOnShellChange);
      shell.removeEventListener('scroll', updateOnScrollerMove, true);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [stepIdx, displayedSubIdx, chapterIdx, activeTargetId, step.id, step.needsRecovery, cancelPopOut, cancelBeatPop]);

  // Strict Tutorial Input & Scroll Isolation Lock:
  // Blocks all wrong-button clicks & wheel/touch scrolling outside HUD + target while preserving touch tap jitter on the allowed target.
  useEffect(() => {
    const canTapTarget = phase === 'prompt' && !hasMoreDialogueBeats;
    const isInsideHudOrAllowedTarget = (node: EventTarget | null) => {
      const el = node as HTMLElement | null;
      if (!el || typeof el.closest !== 'function') return false;
      if (el.closest('[data-tutorial-hud="true"]')) return true;
      if (el.closest('[aria-labelledby="guest-entry-popup-title"]')) return true;
      if (canTapTarget && activeTargetId === 'tutorial-import-sample-read' && el.closest('[data-tutorial-sample-back]')) {
        return true;
      }
      if (canTapTarget && el.closest(`[data-tutorial-target="${activeTargetId}"]`)) {
        return true;
      }
      return false;
    };

    const onBlockPointerOrClick = (ev: Event) => {
      if (isInsideHudOrAllowedTarget(ev.target)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof (ev as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation === 'function') {
        (ev as Event & { stopImmediatePropagation: () => void }).stopImmediatePropagation();
      }
    };

    const onBlockWheelOrTouchMove = (ev: Event) => {
      const el = ev.target as HTMLElement | null;
      if (el && typeof el.closest === 'function') {
        if (el.closest('[data-tutorial-hud="true"]')) return;
        if (ev.type === 'touchmove' && canTapTarget && el.closest(`[data-tutorial-target="${activeTargetId}"]`)) {
          return;
        }
      }
      ev.preventDefault();
      ev.stopPropagation();
    };

    const onLockScrollPosition = (ev: Event) => {
      if (!scrollLockedRef.current) return;
      const scroller = lockedScrollerRef.current;
      if (scroller && ev.target === scroller && Math.abs(scroller.scrollTop - lockedScrollTopRef.current) > 1) {
        scroller.scrollTop = lockedScrollTopRef.current;
      }
    };

    const onBlockScrollKeys = (ev: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(ev.key)) {
        const el = ev.target as HTMLElement | null;
        if (el?.closest('[data-tutorial-hud="true"]')) return;
        ev.preventDefault();
        ev.stopPropagation();
      }
    };

    document.addEventListener('pointerdown', onBlockPointerOrClick, true);
    document.addEventListener('mousedown', onBlockPointerOrClick, true);
    document.addEventListener('touchstart', onBlockPointerOrClick, { capture: true, passive: false });
    document.addEventListener('click', onBlockPointerOrClick, true);
    document.addEventListener('wheel', onBlockWheelOrTouchMove, { capture: true, passive: false });
    document.addEventListener('touchmove', onBlockWheelOrTouchMove, { capture: true, passive: false });
    document.addEventListener('scroll', onLockScrollPosition, { capture: true, passive: true });
    document.addEventListener('keydown', onBlockScrollKeys, true);

    return () => {
      document.removeEventListener('pointerdown', onBlockPointerOrClick, true);
      document.removeEventListener('mousedown', onBlockPointerOrClick, true);
      document.removeEventListener('touchstart', onBlockPointerOrClick, true);
      document.removeEventListener('click', onBlockPointerOrClick, true);
      document.removeEventListener('wheel', onBlockWheelOrTouchMove, true);
      document.removeEventListener('touchmove', onBlockWheelOrTouchMove, true);
      document.removeEventListener('scroll', onLockScrollPosition, true);
      document.removeEventListener('keydown', onBlockScrollKeys, true);
    };
  }, [activeTargetId, phase, hasMoreDialogueBeats]);

  useEffect(() => {
    let advanceFrame: number | null = null;
    let safetyResetTimer: number | null = null;
    const clearPending = () => {
      if (advanceFrame !== null) {
        window.cancelAnimationFrame(advanceFrame);
        advanceFrame = null;
      }
      if (safetyResetTimer !== null) {
        window.clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
      }
    };
    const clearSafetyTimer = () => {
      if (safetyResetTimer !== null) {
        window.clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
      }
    };
    const finish = () => {
      tappedGuardRef.current = true;
      onMarkRef.current(step.id);
      if (step.mode === 'chain') {
        onNextRef.current();
      } else {
        cancelPopOut();
        setPhase('explain_popup');
      }
    };
    const advanceStepAction = () => {
      clearSafetyTimer();
      if (displayedSubIdx + 1 < step.subActions.length) {
        setPosition({ stepIdx, subIdx: displayedSubIdx + 1 });
      } else {
        finish();
      }
    };
    const onSampleReadDone = () => {
      if (activeTargetId === 'tutorial-import-sample-read' && !tappedGuardRef.current) {
        tappedGuardRef.current = true;
        popOut(advanceStepAction, { lockKey: `sample-read:${step.id}`, force: true });
      }
    };
    const onSampleApplied = () => {
      if (activeTargetId === 'tutorial-import-apply-btn' && !tappedGuardRef.current) {
        tappedGuardRef.current = true;
        popOut(finish, { lockKey: `sample-apply:${step.id}`, force: true });
      }
    };
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || phase !== 'prompt' || hasMoreDialogueBeats || tappedGuardRef.current) return;
      if (sampleDialogStep && event.target.closest('[data-tutorial-sample-back]')) {
        window.dispatchEvent(new Event('komanavi-tutorial-sample-back'));
        setPosition({ stepIdx, subIdx: Math.max(0, displayedSubIdx - 1) });
        return;
      }
      if (
        activeTargetId === 'tutorial-import-apply-btn' ||
        activeTargetId === 'tutorial-import-sample-read' ||
        !event.target.closest(`[data-tutorial-target="${activeTargetId}"]`)
      ) {
        return;
      }

      tappedGuardRef.current = true;
      const curBox = boxRef.current;
      if (curBox) {
        setTapBurst({
          key: Date.now(),
          x: curBox.left + curBox.width / 2,
          y: curBox.top + curBox.height / 2,
        });
      }

      safetyResetTimer = window.setTimeout(() => {
        safetyResetTimer = null;
        tappedGuardRef.current = false;
      }, 1500);
      advanceFrame = window.requestAnimationFrame(() => {
        advanceFrame = null;
        popOut(advanceStepAction, {
          lockKey: `target:${step.id}:${displayedSubIdx}`,
          force: true,
        });
      });
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('komanavi-tutorial-sample-read-done', onSampleReadDone);
    window.addEventListener('komanavi-tutorial-sample-applied', onSampleApplied);
    return () => {
      clearPending();
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('komanavi-tutorial-sample-read-done', onSampleReadDone);
      window.removeEventListener('komanavi-tutorial-sample-applied', onSampleApplied);
    };
  }, [activeTargetId, cancelPopOut, displayedSubIdx, hasMoreDialogueBeats, phase, popOut, sampleDialogStep, step, stepIdx]);

  const explainBeats = useMemo(() => {
    const raw =
      step.explainLines && step.explainLines.length > 0
        ? step.explainLines
        : [step.speechAfter || step.whatIsIt];
    return raw;
  }, [step]);

  const seqPopups = step.sequentialPopups ?? [];
  const totalPopupStages = 1 + seqPopups.length;
  const hasMorePopups = popupSubIdx < totalPopupStages - 1;
  const activeSubPopup = popupSubIdx > 0 ? seqPopups[popupSubIdx - 1] : null;
  const activeExplainBeat = explainBeats[Math.min(explainBeatIdx, explainBeats.length - 1)] ?? '';
  const hasMoreExplainBeats = popupSubIdx === 0 && explainBeatIdx < explainBeats.length - 1;
  const totalExplainSlides = explainBeats.length + seqPopups.length;
  const currentExplainSlideNum =
    popupSubIdx === 0 ? Math.min(explainBeatIdx + 1, explainBeats.length) : explainBeats.length + popupSubIdx;


  return (
    <ModalPortal>
      <div
        id="komanavi-tutorial-layer"
        className="absolute inset-0 z-[500] overflow-hidden pointer-events-none sm:rounded-[40px] lg:rounded-none"
        style={{ contain: 'layout style paint' }}
      >
        {chapterEffect && (
          <>
            <div
              key={`sweep:${chapterEffect.key}`}
              aria-hidden="true"
              data-direction={chapterEffect.direction}
              className="absolute inset-0 pointer-events-none tutorial-chapter-transition"
            />
            {chapterEffect.label && (
              <div
                key={`pill:${chapterEffect.key}`}
                aria-hidden="true"
                onAnimationEnd={() => setChapterEffect(null)}
                className="absolute inset-x-0 top-[max(14px,calc(var(--sat)+8px))] flex justify-center pointer-events-none z-20"
              >
                <span className="tutorial-chapter-pill px-3.5 py-1.5 rounded-full bg-[#191F28] text-white text-[12px] font-bold shadow-[0_8px_20px_rgba(25,31,40,0.22)] inline-flex items-center gap-1.5">
                  <span>{chapterEffect.direction === 'forward' ? '→' : '←'}</span>
                  <span>{chapterEffect.label}へ移動</span>
                </span>
              </div>
            )}
          </>
        )}
        <TutorialStepRenderer
          tapBurst={tapBurst}
          onTapBurstEnd={() => setTapBurst(null)}
          phase={phase}
          step={step}
          effectiveSteps={effectiveSteps}
          stepIdx={stepIdx}
          displayedSubIdx={displayedSubIdx}
          activeTargetId={activeTargetId}
          box={box}
          placementReady={placementReady}
          sampleDialogStep={sampleDialogStep}
          shellHeight={shellHeight}
          safeAreaInsets={safeAreaInsets}
          hudMeasuredH={hudMeasuredH}
          hudCardRef={hudCardRef}
          exiting={exiting}
          maskExiting={maskExiting}
          beatExiting={beatExiting}
          dialogueBeatIdx={dialogueBeatIdx}
          dialogueBeats={dialogueBeats}
          activeDialogueBeat={activeDialogueBeat}
          hasMoreDialogueBeats={hasMoreDialogueBeats}
          explainBeatIdx={explainBeatIdx}
          popupSubIdx={popupSubIdx}
          peekScreen={peekScreen}
          activeSubPopup={activeSubPopup}
          activeExplainBeat={activeExplainBeat}
          hasMoreExplainBeats={hasMoreExplainBeats}
          hasMorePopups={hasMorePopups}
          currentExplainSlideNum={currentExplainSlideNum}
          totalExplainSlides={totalExplainSlides}
          mascotIdx={mascotIdx}
          mascot={mascot}
          isLast={isLast}
          finishButtonLabel={finishButtonLabel}
          onPrev={onPrev}
          onSkip={onSkip}
          onMarkStepCompleted={onMarkStepCompleted}
          onCompleteStepAndNext={onCompleteStepAndNext}
          onRecoverStepContext={onRecoverStepContext}
          popOut={popOut}
          cancelPopOut={cancelPopOut}
          triggerBeatPop={triggerBeatPop}
          cancelBeatPop={cancelBeatPop}
          onAnimationEnd={onAnimationEnd}
          onBeatAnimationEnd={onBeatAnimationEnd}
          setDialogueBeatIdx={setDialogueBeatIdx}
          setExplainBeatIdx={setExplainBeatIdx}
          setPopupSubIdx={setPopupSubIdx}
          setPeekScreen={setPeekScreen}
        />
      </div>
    </ModalPortal>
  );
}

interface TutorialCompleteBannerProps {
  doodleIdx: number;
  customPhotoUrl: string | null;
  totalSteps?: number;
  onClose: () => void;
}

export function TutorialCompleteBanner({
  doodleIdx,
  customPhotoUrl,
  totalSteps = INTERACTIVE_TUTORIAL_STEPS.length,
  onClose,
}: TutorialCompleteBannerProps) {
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const timer = setTimeout(() => onCloseRef.current(), 4500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 z-[75] flex justify-center px-3 pointer-events-none">
      <div className="w-full max-w-[370px] pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5 tutorial-card-spring-up">
        <div className="flex items-center gap-2.5 min-w-0">
          <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">全{totalSteps}ステップ完了</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] text-[11px] shrink-0 transition-colors smooth-tap"
          aria-label="閉じる"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
