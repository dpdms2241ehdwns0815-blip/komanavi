'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';

interface AttConsentModalProps {
  onContinue: () => void;
  onLater: () => void;
}

/**
 * Minimalist, Komanavi-unified iOS App Tracking Transparency (ATT) pre-prompt.
 * Shown once on iOS before Apple's official system ATT dialog for clean UX & higher opt-in clarity.
 */
export function AttConsentModal({ onContinue, onLater }: AttConsentModalProps) {
  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="att-consent-title"
        className="absolute inset-0 z-50 flex items-center justify-center p-4"
      >
        <div onClick={onLater} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div className="relative w-full max-w-[340px] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-4 text-center">
          <div className="w-11 h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
            <AppIcon name="sparkles" className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h3
              id="att-consent-title"
              className="text-[17px] font-bold tracking-[-0.02em] leading-[1.35] text-[var(--kn-text-primary)]"
            >
              大学生活に合う情報を表示
            </h3>
            <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.55]">
              許可すると大学生向けの案内が表示されます。
            </p>
          </div>
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={onContinue}
              className="w-full min-h-[48px] px-4 py-3 kn-btn-primary !text-[14px] whitespace-nowrap kn-press"
            >
              次へ進む
            </button>
            <button
              type="button"
              onClick={onLater}
              className="w-full min-h-[44px] px-4 py-2.5 kn-btn-secondary whitespace-nowrap kn-press"
            >
              あとで設定する
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
