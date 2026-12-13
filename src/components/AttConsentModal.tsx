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
      <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
        <div onClick={onLater} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
        <div className="relative w-full max-w-[340px] rounded-3xl bg-[#FFFFFF] border border-line-subtle p-5 shadow-xl anim-pop space-y-4 text-center">
          <div className="w-11 h-11 rounded-2xl bg-[#F9FAFB] border border-line-subtle mx-auto flex items-center justify-center text-ink-primary">
            <AppIcon name="sparkles" className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-[15.5px] font-bold text-ink-primary">大学生活に合う情報を表示</h3>
            <p className="text-[11.5px] text-[var(--kn-text-muted)] leading-[1.65]">
              許可すると大学生向けの案内が表示されます。
            </p>
          </div>
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={onContinue}
              className="w-full py-3 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
            >
              次へ進む
            </button>
            <button
              type="button"
              onClick={onLater}
              className="w-full py-2 rounded-2xl text-[11.5px] font-semibold text-[var(--kn-text-muted)] hover:text-ink-primary smooth-tap"
            >
              あとで設定する
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
