'use client';

import React, { useMemo } from 'react';
import { UserAvatar } from '@/components/UserAvatar';
import type { TutorialSequentialPopupCard, TutorialStepDef } from '@/components/TutorialOverlay';

/** Splits a 1-2 line beat and renders each line with staggered left-to-right wipe motion */
function SequentialLineReveal({
  text,
  revealKey,
  className = 'text-[12px] font-semibold text-ink-primary leading-[1.58]',
}: {
  text: string;
  revealKey: string;
  className?: string;
}) {
  const lines = useMemo(() => {
    const manual = text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (manual.length >= 2) return manual.slice(0, 3);
    const flat = manual[0] ?? text.trim();
    if (!flat) return [];
    // Split only at a real Japanese sentence boundary (`。`) when both halves are substantial
    // so words are never chopped mid-token and single-character orphans never occur.
    const periodIdx = flat.indexOf('。');
    if (periodIdx >= 7 && flat.length - (periodIdx + 1) >= 8) {
      return [flat.slice(0, periodIdx + 1).trim(), flat.slice(periodIdx + 1).trim()].filter(Boolean);
    }
    return [flat];
  }, [text]);

  return (
    <div key={revealKey} className="space-y-0.5 overflow-hidden">
      {lines.map((line, i) => (
        <span
          key={`${revealKey}:${i}`}
          className={`tutorial-line-wipe ${className}`}
          style={{
            animationDelay: `${i * 75}ms`,
            lineBreak: 'strict',
            wordBreak: 'normal',
            overflowWrap: 'break-word',
          }}
        >
          {line}
        </span>
      ))}
    </div>
  );
}

export interface SpotlightBox {
  top: number;
  left: number;
  width: number;
  height: number;
  shellW: number;
  shellH: number;
  sheetTop?: number;
}

interface TutorialStepRendererProps {
  tapBurst: { key: number; x: number; y: number } | null;
  onTapBurstEnd: () => void;
  phase: 'prompt' | 'explain_popup';
  step: TutorialStepDef;
  effectiveSteps: TutorialStepDef[];
  stepIdx: number;
  displayedSubIdx: number;
  activeTargetId: string;
  box: SpotlightBox | null;
  placementReady: boolean;
  sampleDialogStep: boolean;
  shellHeight: number;
  hudMeasuredH: number;
  hudCardRef: React.Ref<HTMLDivElement>;
  exiting: boolean;
  maskExiting: boolean;
  beatExiting: boolean;
  dialogueBeatIdx: number;
  dialogueBeats: string[];
  activeDialogueBeat: string;
  hasMoreDialogueBeats: boolean;
  explainBeatIdx: number;
  popupSubIdx: number;
  peekScreen: boolean;
  activeSubPopup: TutorialSequentialPopupCard | null;
  activeExplainBeat: string;
  hasMoreExplainBeats: boolean;
  hasMorePopups: boolean;
  currentExplainSlideNum: number;
  totalExplainSlides: number;
  mascotIdx: number;
  mascot: { name: string };
  isLast: boolean;
  finishButtonLabel: string;
  onPrev: () => void;
  onSkip: () => void;
  onMarkStepCompleted: (stepId: string) => void;
  onCompleteStepAndNext: () => void;
  onRecoverStepContext?: (stepId: string, targetId?: string) => void;
  popOut: (next: () => void, opts?: { lockKey?: string; withMask?: boolean; force?: boolean }) => void;
  cancelPopOut: () => void;
  triggerBeatPop: (next: () => void, lockKey?: string) => void;
  cancelBeatPop: () => void;
  onAnimationEnd: (event: React.AnimationEvent<HTMLElement>) => void;
  onBeatAnimationEnd: (event: React.AnimationEvent<HTMLElement>) => void;
  setDialogueBeatIdx: React.Dispatch<React.SetStateAction<number>>;
  setExplainBeatIdx: React.Dispatch<React.SetStateAction<number>>;
  setPopupSubIdx: React.Dispatch<React.SetStateAction<number>>;
  setPeekScreen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function TutorialStepRenderer({
  tapBurst, onTapBurstEnd,
  phase, step, effectiveSteps, stepIdx, displayedSubIdx, activeTargetId, box,
  placementReady, sampleDialogStep, shellHeight, hudMeasuredH, hudCardRef,
  exiting, maskExiting, beatExiting, dialogueBeatIdx, dialogueBeats,
  activeDialogueBeat, hasMoreDialogueBeats, explainBeatIdx, popupSubIdx,
  peekScreen, activeSubPopup, activeExplainBeat, hasMoreExplainBeats,
  hasMorePopups, currentExplainSlideNum, totalExplainSlides, mascotIdx,
  mascot, isLast, finishButtonLabel, onPrev, onSkip, onMarkStepCompleted,
  onCompleteStepAndNext, onRecoverStepContext, popOut, cancelPopOut,
  triggerBeatPop, cancelBeatPop, onAnimationEnd, onBeatAnimationEnd,
  setDialogueBeatIdx, setExplainBeatIdx, setPopupSubIdx, setPeekScreen,
}: TutorialStepRendererProps) {
  return (
    <>
        {tapBurst && (
          <div
            key={tapBurst.key}
            aria-hidden="true"
            onAnimationEnd={onTapBurstEnd}
            className="tutorial-tap-ripple"
            style={{ left: `${tapBurst.x}px`, top: `${tapBurst.y}px` }}
          />
        )}
        {/* Soft 4-panel spotlight focus scrim + crisp brand ring (disappears and re-reveals on each step & sub-action) */}
        {phase === 'prompt' && box && placementReady && (
          <>
            <div
              key={`scrim:${step.id}:${displayedSubIdx}:${activeTargetId}`}
              aria-hidden="true"
              className={`absolute inset-0 pointer-events-none ${exiting ? 'tutorial-mask-leave' : 'tutorial-mask-reveal'}`}
            >
              <div
                className="absolute inset-x-0 top-0 tutorial-scrim-panel"
                style={{ height: `${Math.max(0, box.top)}px` }}
              />
              <div
                className="absolute left-0 tutorial-scrim-panel"
                style={{
                  top: `${Math.max(0, box.top)}px`,
                  width: `${Math.max(0, box.left)}px`,
                  height: `${Math.max(0, box.height)}px`,
                }}
              />
              <div
                className="absolute right-0 tutorial-scrim-panel"
                style={{
                  top: `${Math.max(0, box.top)}px`,
                  left: `${Math.max(0, box.left + box.width)}px`,
                  height: `${Math.max(0, box.height)}px`,
                }}
              />
              <div
                className="absolute inset-x-0 bottom-0 tutorial-scrim-panel"
                style={{ top: `${Math.max(0, box.top + box.height)}px` }}
              />
            </div>
            <div
              key={`spot:${step.id}:${displayedSubIdx}:${activeTargetId}`}
              className={`absolute pointer-events-none rounded-2xl tutorial-ring-static tutorial-fade-layer ${
                exiting ? 'tutorial-spot-leave' : 'tutorial-spot-enter'
              }`}
              style={{
                left: `${box.left}px`,
                top: `${box.top}px`,
                width: `${box.width}px`,
                height: `${box.height}px`,
                willChange: 'opacity, scale',
                backfaceVisibility: 'hidden',
              }}
            >
              <span aria-hidden="true" className="tutorial-ring-halo" />
            </div>
          </>
        )}

        {/* Compact top progress chrome during Sample Timetable preview dialog */}
        {phase === 'prompt' && sampleDialogStep && placementReady && (
          <div
            data-tutorial-hud="true"
            className="absolute inset-x-3 top-[max(14px,calc(var(--sat)+8px))] flex justify-center pointer-events-none z-20"
          >
            <div
              className={`pointer-events-auto w-full max-w-[366px] rounded-2xl bg-[#FFFFFF] ring-1 ring-[#191F28]/10 shadow-[0_10px_28px_rgba(25,31,40,0.16)] px-3.5 py-2 flex items-center justify-between gap-2 ${
                exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag shrink-0">
                  ステップ {stepIdx + 1}/{effectiveSteps.length}
                </span>
                <span className="font-num text-[11px] font-bold text-[#191F28] shrink-0">
                  操作 {displayedSubIdx + 1}/{step.subActions.length}
                </span>
                <span className="text-[11px] font-semibold text-[#4E5968] truncate">
                  「読み取る」をタップ
                </span>
              </div>
              <button
                type="button"
                onClick={() => popOut(onSkip, { lockKey: 'hud:skip', force: true })}
                className="px-2.5 py-1 kn-control bg-[#F2F4F6] hover:bg-[#E5E8EB] text-[11px] font-semibold text-[#4E5968] hover:text-[#191F28] shrink-0 transition-colors smooth-tap"
              >
                終了
              </button>
            </div>
          </div>
        )}

        {phase === 'prompt' && !sampleDialogStep && (
          <div
            key="tutorial-hud-dock"
            data-tutorial-hud="true"
            style={(() => {
              const shellH = box?.shellH || shellHeight || 640;
              const hudH = Math.max(152, hudMeasuredH);
              const rootStyle = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
              const satPx = Number.parseFloat(rootStyle?.getPropertyValue('--sat') || '0') || 0;
              const sabPx = Number.parseFloat(rootStyle?.getPropertyValue('--sab') || '0') || 0;
              const topMargin = Math.max(24, Math.round(satPx) + 14);
              const bottomFloor = Math.max(92, Math.round(sabPx) + 84);
              const maxBottom = Math.max(bottomFloor, shellH - hudH - topMargin);
              const preferredBottom = Math.max(bottomFloor, Math.min(maxBottom, Math.round(shellH * 0.18)));
              let computedBottom = preferredBottom;
              if (box) {
                const fullTop = box.top;
                const fullBottom = box.top + box.height;
                const fullBottomFromFloor = shellH - fullBottom;
                const fullTopFromFloor = shellH - fullTop;
                const gap = 20;

                const hudIntersects = (candidateBottomPx: number) =>
                  fullBottomFromFloor < candidateBottomPx + hudH + gap &&
                  fullTopFromFloor > candidateBottomPx - gap;

                const sheetTop = box.sheetTop;
                const aboveSheetBottom = sheetTop !== undefined ? shellH - sheetTop + 14 : undefined;
                const sheetHeaderHit = (candidateBottomPx: number) => {
                  if (sheetTop === undefined) return false;
                  const hudTopY = shellH - (candidateBottomPx + hudH);
                  const hudBotY = shellH - candidateBottomPx;
                  return hudBotY > sheetTop - 6 && hudTopY < sheetTop + 62;
                };

                if (
                  aboveSheetBottom !== undefined &&
                  aboveSheetBottom <= maxBottom &&
                  (hudIntersects(preferredBottom) || sheetHeaderHit(preferredBottom))
                ) {
                  computedBottom = aboveSheetBottom;
                } else if (hudIntersects(preferredBottom) || sheetHeaderHit(preferredBottom)) {
                  const aboveBox = fullTopFromFloor + gap;
                  const belowBox = fullBottomFromFloor - hudH - gap;
                  const canPlaceAbove = aboveBox <= maxBottom;
                  const canPlaceBelow = belowBox >= bottomFloor;
                  if (fullTop >= shellH * 0.45 && canPlaceAbove && !sheetHeaderHit(aboveBox)) {
                    computedBottom = aboveBox;
                  } else if (canPlaceBelow && !hudIntersects(belowBox) && !sheetHeaderHit(belowBox)) {
                    computedBottom = belowBox;
                  } else if (aboveSheetBottom !== undefined && aboveSheetBottom <= maxBottom) {
                    computedBottom = aboveSheetBottom;
                  } else if (canPlaceAbove && !hudIntersects(aboveBox)) {
                    computedBottom = aboveBox;
                  } else {
                    const spaceAbove = fullTop - topMargin;
                    const spaceBelow = shellH - bottomFloor - fullBottom;
                    computedBottom =
                      spaceAbove >= spaceBelow
                        ? Math.min(maxBottom, aboveBox)
                        : Math.max(bottomFloor, belowBox);
                  }
                }
              }
              const clampedBottom = Math.max(bottomFloor, Math.min(maxBottom, computedBottom));
              const hudVisible = placementReady;
              return {
                position: 'absolute' as const,
                left: '12px',
                right: '12px',
                bottom: '0px',
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none' as const,
                opacity: hudVisible ? 1 : 0,
                transform: `translate3d(0, ${-clampedBottom}px, 0)`,
                transition: hudVisible ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease' : 'none',
                willChange: 'transform, opacity',
                backfaceVisibility: 'hidden' as const,
              };
            })()}
          >
            {placementReady && (
            <div
              key={`card:${step.id}:${displayedSubIdx}`}
              ref={hudCardRef}
              onAnimationEnd={onAnimationEnd}
              className={`pointer-events-auto w-full max-w-[366px] rounded-[18px] bg-[#FFFFFF] ring-1 ring-[#191F28]/10 shadow-[0_14px_38px_rgba(25,31,40,0.16),0_2px_8px_rgba(25,31,40,0.06)] px-3.5 py-3 space-y-2.5 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag shrink-0">
                    ステップ {stepIdx + 1}/{effectiveSteps.length}
                  </span>
                  <span className="font-num text-[11px] font-bold text-[#191F28] shrink-0">
                    操作 {displayedSubIdx + 1}/{step.subActions.length}
                  </span>
                  <span className="text-[11px] font-semibold text-[#4E5968] truncate">
                    {step.tag}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => popOut(onSkip, { lockKey: 'hud:skip', force: true })}
                  className="px-2.5 py-1 kn-control bg-[#F2F4F6] hover:bg-[#E5E8EB] text-[11px] font-semibold text-[#4E5968] hover:text-[#191F28] shrink-0 transition-colors smooth-tap"
                >
                  終了
                </button>
              </div>

              <div className="min-h-[38px] py-0.5 flex items-center justify-between gap-2.5">
                <div className="flex-1 min-w-0 overflow-hidden">
                  <p
                    key={`beat:${step.id}:${displayedSubIdx}:${dialogueBeatIdx}`}
                    onAnimationEnd={onBeatAnimationEnd}
                    style={{ lineBreak: 'strict', wordBreak: 'normal', overflowWrap: 'break-word' }}
                    className={`whitespace-pre-line text-[13px] font-bold leading-[1.55] text-[#191F28] ${beatExiting ? 'tutorial-beat-pop-out' : dialogueBeatIdx > 0 || displayedSubIdx > 0 ? 'tutorial-beat-pop-in' : ''}`}
                  >
                    {
                      !box && step.needsRecovery && displayedSubIdx === 0 && !hasMoreDialogueBeats
                        ? '下の「画面を開く」をタップすると表示されます。'
                        : activeDialogueBeat}
                  </p>
                </div>
                {hasMoreDialogueBeats && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBeatPop(
                        () => setDialogueBeatIdx((b) => b + 1),
                        `dlg:${step.id}:${displayedSubIdx}:${dialogueBeatIdx}`
                      )
                    }
                    className="px-3.5 py-1.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 smooth-tap inline-flex items-center gap-1 tutorial-next-bounce"
                  >
                    <span>次へ ›</span>
                    <span className="font-num opacity-90">
                      ({dialogueBeatIdx + 1}/{dialogueBeats.length})
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 pt-0.5" aria-hidden="true">
                {effectiveSteps.map((st, idx) => (
                  <span
                    key={st.id}
                    className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                      idx < stepIdx
                        ? 'bg-[#03B26C]'
                        : idx === stepIdx
                          ? 'bg-[var(--kn-brand)]'
                          : 'bg-[var(--kn-border-subtle)]'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                {stepIdx > 0 ? (
                  <button
                    type="button"
                    onClick={() => popOut(onPrev, { lockKey: 'hud:prev', force: true })}
                    className="px-2.5 py-1.5 -ml-1 rounded-xl text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
                  >
                    ‹ 前のステップ
                  </button>
                ) : (
                  <span />
                )}
                {!hasMoreDialogueBeats && (
                  <div className="flex items-center gap-2">
                    {!box && onRecoverStepContext && (
                      <button
                        type="button"
                        onClick={() => onRecoverStepContext(step.id, activeTargetId)}
                        className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                      >
                        画面を開く
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onMarkStepCompleted(step.id);
                        popOut(onCompleteStepAndNext, { lockKey: `hud:skip-step:${step.id}`, force: true });
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors smooth-tap ${
                        !box
                          ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] tutorial-next-bounce'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]'
                      }`}
                    >
                      {!box ? (isLast ? finishButtonLabel : '次へ進む ›') : 'このステップを飛ばす ›'}
                    </button>
                  </div>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {phase === 'explain_popup' && !peekScreen && (
          <div
            data-tutorial-hud="true"
            className={`absolute inset-0 bg-[#191F28]/35 flex items-center justify-center p-4 pt-[max(1rem,var(--sat))] pb-[max(1rem,var(--sab))] pointer-events-auto ${maskExiting ? 'tutorial-mask-leave' : 'tutorial-mask-reveal'}`}
          >
            <div
              key={`popup:${step.id}`}
              onAnimationEnd={onAnimationEnd}
              className={`w-full max-w-[358px] rounded-[24px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sheet)] p-5 space-y-3.5 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-popup-spring'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                    {activeSubPopup ? activeSubPopup.badge : '✓ できました'}
                  </span>
                  <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag">
                    STEP {stepIdx + 1} / {effectiveSteps.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => popOut(onSkip, { lockKey: 'popup:skip', force: true })}
                  className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                >
                  終了
                </button>
              </div>

              <div
                key={`popbody:${step.id}:${popupSubIdx}:${explainBeatIdx}`}
                onAnimationEnd={onBeatAnimationEnd}
                className={`space-y-3.5 ${beatExiting ? 'tutorial-beat-pop-out' : popupSubIdx > 0 || explainBeatIdx > 0 ? 'tutorial-beat-pop-in' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <UserAvatar doodleIdx={mascotIdx} sizeClass="w-10 h-10 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">{mascot.name} · 使い方</div>
                    <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug">
                      {activeSubPopup ? activeSubPopup.heading : step.title}
                    </h3>
                  </div>
                </div>

                <div className="py-1 min-h-[52px] flex flex-col justify-center">
                  {activeSubPopup ? (
                    <SequentialLineReveal
                      revealKey={`subpop:${step.id}:${popupSubIdx}`}
                      text={activeSubPopup.detail}
                      className="text-[13px] font-semibold text-[#191F28] leading-[1.68]"
                    />
                  ) : (
                    <SequentialLineReveal
                      revealKey={`exp:${step.id}:${explainBeatIdx}`}
                      text={activeExplainBeat}
                      className="text-[13px] font-semibold text-[#191F28] leading-[1.68]"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => popOut(() => setPeekScreen(true), { lockKey: 'popup:peek', force: true })}
                  className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
                >
                  画面を見る
                </button>
                {hasMoreExplainBeats ? (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBeatPop(
                        () => setExplainBeatIdx((b) => b + 1),
                        `exp:${step.id}:${explainBeatIdx}`
                      )
                    }
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
                  >
                    次の説明 › ({currentExplainSlideNum}/{totalExplainSlides})
                  </button>
                ) : hasMorePopups ? (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBeatPop(
                        () => setPopupSubIdx((p) => p + 1),
                        `sub:${step.id}:${popupSubIdx}`
                      )
                    }
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
                  >
                    補足を見る › ({currentExplainSlideNum}/{totalExplainSlides})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => popOut(onCompleteStepAndNext, { lockKey: `popup:next:${step.id}`, force: true })}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
                  >
                    {isLast ? finishButtonLabel : '次へ進む ›'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Minimized Bar when user clicks "画面を見る" */}
        {phase === 'explain_popup' && peekScreen && (
          <div
            data-tutorial-hud="true"
            className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-3 pointer-events-none"
          >
            <div
              onAnimationEnd={onAnimationEnd}
              className={`w-full max-w-[390px] pointer-events-auto p-2.5 rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] flex items-center justify-between gap-2 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}
            >
              <button
                type="button"
                onClick={() => {
                  cancelPopOut();
                  cancelBeatPop();
                  setPeekScreen(false);
                }}
                className="px-3.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
              >
                説明に戻る
              </button>
              <button
                type="button"
                onClick={
                  hasMoreExplainBeats
                    ? () => {
                        cancelPopOut();
                        setPeekScreen(false);
                        setExplainBeatIdx((b) => b + 1);
                      }
                    : hasMorePopups
                      ? () => {
                          cancelPopOut();
                          setPeekScreen(false);
                          setPopupSubIdx((p) => p + 1);
                        }
                      : () => popOut(onCompleteStepAndNext, { lockKey: `peek:next:${step.id}`, force: true })
                }
                className="flex-1 py-2 px-3 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
              >
                {hasMoreExplainBeats || hasMorePopups ? '次の説明 ›' : isLast ? finishButtonLabel : '次へ進む ›'}
              </button>
            </div>
          </div>
        )}

    </>
  );
}
