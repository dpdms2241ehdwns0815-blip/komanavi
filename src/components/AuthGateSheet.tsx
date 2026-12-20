'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import {
  isClientTurnstileConfigured,
  primeGuestTurnstileToken,
  registerGuestTurnstileRequester,
} from '@/lib/guestSession';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { GuestMigrationConflict } from '@/hooks/useGuestMigration';

interface AuthGateSheetProps {
  open: boolean;
  title?: string;
  reasonText?: string | null;
  onClose: () => void;
  onRegisterClick: () => void;
}

export function AuthGateSheet({
  open,
  title = '在学生認証が必要です',
  reasonText,
  onClose,
  onRegisterClick,
}: AuthGateSheetProps) {
  useOverlayLock(open, onClose);

  if (!open) return null;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-gate-sheet-title"
        className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div onClick={onClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div className="relative w-full max-w-[min(100%,360px)] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-up">
          <div className="flex items-start justify-between gap-2.5 min-w-0">
            <div className="min-w-0 flex-1 space-y-1">
              <span className="inline-block px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                在学生限定
              </span>
              <h2
                id="auth-gate-sheet-title"
                className="text-[17px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] leading-[1.35]"
              >
                {title}
              </h2>
            </div>
            <button
              type="button"
              aria-label="閉じる"
              onClick={onClose}
              className="w-9 h-9 -mr-1 flex items-center justify-center shrink-0 kn-press group"
            >
              <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] group-hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center transition-colors">
                <AppIcon name="close" className="w-4 h-4" />
              </span>
            </button>
          </div>

          {reasonText && (
            <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal] whitespace-normal">
              {reasonText}
            </p>
          )}

          <div className="rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--kn-text-primary)] leading-relaxed">
            時間割・出欠・課題のデータは登録後も引き継がれます
          </div>

          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              onClick={onRegisterClick}
              className="w-full min-h-[48px] px-4 py-3 kn-btn-primary bg-[var(--kn-brand)] !text-[14px] whitespace-nowrap kn-press"
            >
              会員登録する
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] px-4 py-2.5 kn-btn-secondary whitespace-nowrap kn-press"
            >
              あとで
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

/**
 * Lightweight on-demand Turnstile verification host for unauthenticated guest live AI calls.
 * When `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is unset (local dev), no modal is ever shown.
 */
export function GuestTurnstileHost({ disabled = false }: { disabled?: boolean }) {
  const [pending, setPending] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const resolverRef = useRef<((tok: string | null) => void) | null>(null);

  const finish = useCallback((tok: string | null) => {
    if (tok) primeGuestTurnstileToken(tok);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setPending(false);
    resolve?.(tok);
  }, []);

  useEffect(() => {
    if (!isClientTurnstileConfigured() || disabled) {
      registerGuestTurnstileRequester(null);
      if (resolverRef.current) {
        resolverRef.current(null);
        resolverRef.current = null;
      }
      setPending(false);
      return;
    }
    registerGuestTurnstileRequester(
      () =>
        new Promise<string | null>((resolve) => {
          if (resolverRef.current) {
            resolverRef.current(null);
          }
          resolverRef.current = resolve;
          setResetSignal((s) => s + 1);
          setPending(true);
        })
    );
    return () => {
      registerGuestTurnstileRequester(null);
      if (resolverRef.current) {
        resolverRef.current(null);
        resolverRef.current = null;
      }
    };
  }, [disabled]);

  if (!pending || disabled || !isClientTurnstileConfigured()) return null;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="セキュリティ確認"
        className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div onClick={() => finish(null)} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div className="relative w-full max-w-[min(100%,350px)] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-3.5 anim-up">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-bold tracking-[-0.01em] text-[var(--kn-text-primary)] truncate">
                セキュリティ確認
              </h3>
            </div>
            <button
              type="button"
              onClick={() => finish(null)}
              aria-label="キャンセル"
              className="w-9 h-9 -mr-1 flex items-center justify-center shrink-0 kn-press group"
            >
              <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] group-hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center transition-colors">
                <AppIcon name="close" className="w-4 h-4" />
              </span>
            </button>
          </div>
          <TurnstileWidget
            action="guest_ai"
            theme="light"
            language="ja"
            resetSignal={resetSignal}
            onToken={(tok) => {
              if (tok) finish(tok);
            }}
          />
        </div>
      </div>
    </ModalPortal>
  );
}

export function GuestMigrationConflictModal({
  conflict,
  onChooseServer,
  onChooseKeepAsPlan,
}: {
  conflict: GuestMigrationConflict | null;
  onChooseServer: () => void;
  onChooseKeepAsPlan: () => void;
}) {
  useOverlayLock(Boolean(conflict), onChooseServer);
  if (!conflict) return null;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-migration-conflict-title"
        className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div className="relative w-full max-w-[min(100%,360px)] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-up">
          <div className="space-y-1">
            <span className="inline-block px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
              時間割データの引き継ぎ
            </span>
            <h2
              id="guest-migration-conflict-title"
              className="text-[17px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] leading-[1.35]"
            >
              アカウントに保存済みの時間割があります
            </h2>
            <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6]">
              残す時間割を選んでください
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={onChooseServer}
              className="w-full min-h-[48px] px-4 py-3 kn-btn-primary !text-[14px] kn-press"
            >
              保存済みの時間割を読み込む
            </button>
            <button
              type="button"
              onClick={onChooseKeepAsPlan}
              className="w-full min-h-[44px] px-4 py-3 kn-btn-secondary leading-snug kn-press"
            >
              今のゲスト時間割を別プランとして追加する
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
