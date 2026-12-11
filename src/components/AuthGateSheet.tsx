'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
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
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/45 anim-fade" />
        <div className="relative w-full max-w-[min(100%,360px)] rounded-3xl bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-up">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1 space-y-1">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[10.5px] font-bold text-[var(--kn-text-secondary)]">
                在学生認証（.ac.jp）限定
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
              className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[12px] flex items-center justify-center shrink-0"
            >
              ✕
            </button>
          </div>

          {reasonText && (
            <p className="text-[12.5px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal] whitespace-normal">
              {reasonText}
            </p>
          )}

          <div className="rounded-2xl bg-[var(--kn-surface-subtle)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--kn-text-primary)] leading-relaxed">
            時間割・出欠・課題のデータは登録後も引き継がれます
          </div>

          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              onClick={onRegisterClick}
              className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-sm)] smooth-tap"
            >
              会員登録する
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 px-4 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[13px] font-semibold smooth-tap"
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
        <div onClick={() => finish(null)} className="absolute inset-0 bg-[#111111]/40 anim-fade" />
        <div className="relative w-full max-w-[min(100%,350px)] rounded-3xl bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-3.5 anim-up">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-bold text-[var(--kn-text-primary)]">
                AI機能のセキュリティ確認
              </h3>
              <p className="text-[11.5px] text-[var(--kn-text-secondary)] mt-0.5">
                認証後にAI解析を開始します
              </p>
            </div>
            <button
              type="button"
              onClick={() => finish(null)}
              aria-label="キャンセル"
              className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[12px] flex items-center justify-center shrink-0"
            >
              ✕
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
        <div className="absolute inset-0 bg-[#111111]/45 anim-fade" />
        <div className="relative w-full max-w-[min(100%,360px)] rounded-3xl bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-up">
          <div className="space-y-1">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[10.5px] font-bold text-[var(--kn-text-secondary)]">
              時間割データの引き継ぎ
            </span>
            <h2
              id="guest-migration-conflict-title"
              className="text-[17px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] leading-[1.35]"
            >
              サーバーにも登録済みの時間割があります
            </h2>
            <p className="text-[12.5px] text-[var(--kn-text-secondary)] leading-[1.6]">
              大切なデータが消えないよう、どちらを残すかお選びください。
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={onChooseServer}
              className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13.5px] font-bold smooth-tap"
            >
              サーバーの時間割を読み込む（推奨）
            </button>
            <button
              type="button"
              onClick={onChooseKeepAsPlan}
              className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[13px] font-bold smooth-tap"
            >
              今のゲスト時間割を別プランとして追加する
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
