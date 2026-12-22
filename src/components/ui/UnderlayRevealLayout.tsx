'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import {
  DEFAULT_UNDERLAY_LIFT_HEIGHT_PX,
  type UnderlaySuggestion,
} from '@/lib/underlayReveal';

export interface UnderlayRevealLayoutProps {
  /** Active suggestion to display in the revealed bottom underlay dock. */
  suggestion: UnderlaySuggestion | null;
  /** Optional explicit open override (defaults to `Boolean(suggestion)`). */
  open?: boolean;
  /** Invoked when the user taps the revealed suggestion row. */
  onAction: (suggestion: UnderlaySuggestion) => void;
  /** Invoked when the underlay is dismissed via gesture, empty-area tap, close button, or Escape. */
  onDismiss: () => void;
  /** Optional callback to pause auto-dismiss while the user touches or focuses the dock. */
  onInteractionStart?: () => void;
  /** Optional callback to resume auto-dismiss after focus/pointer leaves the dock. */
  onInteractionEnd?: () => void;
  /** Vertical lift distance in px when revealed (default 80px, recommended 76px–84px). */
  liftHeight?: number;
  /** Optional bottom offset in px (e.g. above a fixed footer bar). */
  bottomOffset?: number;
  /** Adds `env(safe-area-inset-bottom)` padding inside the underlay dock (use inside bottom sheets). */
  useSafeAreaBottom?: boolean;
  /** Extra classes for the outer layout container. */
  className?: string;
  /** Extra classes for the lifted foreground surface container. */
  foregroundClassName?: string;
  children: React.ReactNode;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="switch"], [role="tab"], [contenteditable="true"]';

/**
 * Toss-style Underlay Reveal Layout:
 * Instead of covering content with a popup or toast, gently lifts the entire foreground surface
 * (`translate3d` + `rounded-b-[24px]`) to reveal a calm matte-dark next-action dock underneath.
 */
export function UnderlayRevealLayout({
  suggestion,
  open,
  onAction,
  onDismiss,
  onInteractionStart,
  onInteractionEnd,
  liftHeight = DEFAULT_UNDERLAY_LIFT_HEIGHT_PX,
  bottomOffset = 0,
  useSafeAreaBottom = false,
  className = '',
  foregroundClassName = 'bg-[var(--kn-surface)]',
  children,
}: UnderlayRevealLayoutProps) {
  const isOpen = (open ?? Boolean(suggestion)) && suggestion !== null;
  const [renderedSuggestion, setRenderedSuggestion] = useState<UnderlaySuggestion | null>(
    suggestion
  );
  const [reducedMotion, setReducedMotion] = useState(false);
  const [keepTransformLayer, setKeepTransformLayer] = useState(isOpen);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (suggestion) {
      setRenderedSuggestion(suggestion);
    }
  }, [suggestion]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // Release the foreground transform layer once the settle animation finishes so idle state has zero stacking side-effects.
  useEffect(() => {
    if (isOpen) {
      setKeepTransformLayer(true);
      return;
    }
    const timer = window.setTimeout(
      () => {
        setKeepTransformLayer(false);
        if (!suggestion) setRenderedSuggestion(null);
      },
      reducedMotion ? 20 : 440
    );
    return () => window.clearTimeout(timer);
  }, [isOpen, reducedMotion, suggestion]);

  // Escape key closes the underlay cleanly for keyboard accessibility.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onDismiss]);

  const safeLiftPx = Math.max(64, Math.min(112, Math.round(liftHeight)));
  const totalLiftExpr =
    useSafeAreaBottom
      ? `calc(-${safeLiftPx + bottomOffset}px - env(safe-area-inset-bottom, 0px))`
      : `-${safeLiftPx + bottomOffset}px`;

  const foregroundStyle: React.CSSProperties = {
    transform: isOpen
      ? `translate3d(0, ${totalLiftExpr}, 0)`
      : keepTransformLayer
        ? 'translate3d(0, 0, 0)'
        : 'none',
    borderBottomLeftRadius: isOpen ? '24px' : '0px',
    borderBottomRightRadius: isOpen ? '24px' : '0px',
    boxShadow: isOpen ? '0 10px 24px -8px rgba(0, 0, 0, 0.30)' : 'none',
    transition: reducedMotion
      ? 'none'
      : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 360ms ease',
    willChange: keepTransformLayer ? 'transform' : undefined,
  };

  const dockStyle: React.CSSProperties = {
    bottom: bottomOffset > 0 ? `${bottomOffset}px` : '0px',
    minHeight: `${safeLiftPx}px`,
    paddingBottom: useSafeAreaBottom
      ? 'calc(14px + env(safe-area-inset-bottom, 0px))'
      : '14px',
  };

  const handleForegroundTouchStartCapture = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isOpen || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleForegroundTouchMoveCapture = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isOpen || !touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = Math.abs(t.clientX - touchStartRef.current.x);
    const dy = Math.abs(t.clientY - touchStartRef.current.y);
    if (dx >= 10 || dy >= 10) {
      touchStartRef.current = null;
      onDismiss();
    }
  };

  const handleForegroundTouchEndCapture = () => {
    touchStartRef.current = null;
  };

  const handleForegroundScrollCapture = () => {
    if (isOpen) {
      onDismiss();
    }
  };

  const handleForegroundClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isOpen) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target && target.closest(INTERACTIVE_SELECTOR)) return;
    onDismiss();
  };

  return (
    <div
      className={`relative w-full h-full min-h-0 overflow-hidden ${
        keepTransformLayer ? 'bg-[var(--kn-underlay-surface)]' : ''
      } ${className}`}
    >
      {/* Bottom Underlay Layer (Revealed beneath the lifted foreground, never covers content) */}
      <div
        role="region"
        aria-live="polite"
        aria-label="次のアクションの提案"
        aria-hidden={!isOpen}
        data-underlay-dock="true"
        data-underlay-open={isOpen ? 'true' : 'false'}
        data-no-sheet-drag="true"
        data-no-chapter-swipe="strict"
        style={dockStyle}
        onPointerEnter={onInteractionStart}
        onPointerLeave={onInteractionEnd}
        onTouchStart={onInteractionStart}
        onFocus={onInteractionStart}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            onInteractionEnd?.();
          }
        }}
        className={`absolute inset-x-0 z-0 bg-[var(--kn-underlay-surface)] px-4 pt-3 flex items-center justify-between gap-2 overflow-hidden ${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Subtle top-edge ambient glow & hairline (opacity-only compositor animation) */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-10 transition-opacity ${
            reducedMotion ? 'duration-0' : 'duration-300'
          } ${isOpen ? 'opacity-100' : 'opacity-0'}`}
          style={{
            background: 'var(--kn-underlay-glow)',
          }}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-4 top-0 h-px transition-opacity ${
            reducedMotion ? 'duration-0' : 'duration-300'
          } ${isOpen ? 'opacity-100' : 'opacity-0'}`}
          style={{
            background:
              'linear-gradient(90deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.22) 50%, rgba(255, 255, 255, 0) 100%)',
          }}
        />

        {renderedSuggestion && (
          <div
            className={`relative z-10 w-full min-w-0 flex items-center justify-between gap-2 transition-opacity ${
              reducedMotion ? 'duration-0' : 'duration-300'
            } ${isOpen ? 'opacity-100' : 'opacity-0'}`}
          >
            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              onClick={() => onAction(renderedSuggestion)}
              className="min-w-0 flex-1 min-h-[44px] py-1 flex items-center justify-between gap-2.5 text-left rounded-[14px] kn-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-brand)]"
            >
              <span className="min-w-0 flex-1 flex flex-col">
                {renderedSuggestion.eyebrow && (
                  <span className="text-[12px] font-semibold text-[var(--kn-underlay-muted)] leading-tight truncate">
                    {renderedSuggestion.eyebrow}
                  </span>
                )}
                <span className="text-[14px] font-semibold text-[var(--kn-underlay-ink)] leading-snug truncate mt-0.5">
                  {renderedSuggestion.label}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="w-7 h-7 rounded-full bg-white/10 text-[var(--kn-underlay-ink)] flex items-center justify-center shrink-0"
              >
                <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              aria-label="提案を閉じる"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              className="w-9 h-9 min-w-[36px] min-h-[36px] -mr-1 rounded-full text-[var(--kn-underlay-muted)] hover:text-[var(--kn-underlay-ink)] hover:bg-white/10 flex items-center justify-center shrink-0 transition-colors kn-press"
            >
              <AppIcon name="close" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Lifted Foreground Layer */}
      <div
        style={foregroundStyle}
        onTouchStartCapture={handleForegroundTouchStartCapture}
        onTouchMoveCapture={handleForegroundTouchMoveCapture}
        onTouchEndCapture={handleForegroundTouchEndCapture}
        onTouchCancelCapture={handleForegroundTouchEndCapture}
        onScrollCapture={handleForegroundScrollCapture}
        onClickCapture={handleForegroundClickCapture}
        className={`relative z-10 w-full h-full min-h-0 flex flex-col overflow-hidden ${foregroundClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
