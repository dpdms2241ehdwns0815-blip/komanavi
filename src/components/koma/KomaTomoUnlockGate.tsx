'use client';

import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { showAppToast } from '@/lib/appToast';
import type { KomatomoUnlockStatus } from '@/lib/komatomoUnlockService';

export interface KomaTomoUnlockGateProps {
  universityName: string;
  status: KomatomoUnlockStatus;
  isGuest?: boolean;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
  onToast?: (msg: string) => void;
}

const SHARE_APP_URL = 'https://komanavi.app';

export function KomaTomoUnlockGate({
  universityName,
  status,
  isGuest = false,
  onRequireAuthGate,
  onToast,
}: KomaTomoUnlockGateProps) {
  const [sharing, setSharing] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const shareText = `${universityName}のコマナビでコマ友をオープンしよう！現在 ${status.verifiedCount}/${status.threshold}人（あと${status.remainingCount}人） ${SHARE_APP_URL}`;

  const handleShareInvite = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      if (Capacitor.isNativePlatform()) {
        try {
          await Share.share({
            title: `${universityName}のコマ友`,
            text: shareText,
            url: SHARE_APP_URL,
            dialogTitle: '共有先を選択',
          });
          return;
        } catch {
          // Fall back to Web Share / clipboard if native share sheet cancels or errors
        }
      }

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: `${universityName}のコマ友`,
            text: shareText,
            url: SHARE_APP_URL,
          });
          return;
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
        }
      }

      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(shareText);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied && typeof document !== 'undefined') {
        try {
          const ta = document.createElement('textarea');
          ta.value = shareText;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          copied = false;
        }
      }
      if (copied) {
        setCopiedFeedback(true);
        window.setTimeout(() => setCopiedFeedback(false), 2200);
        (onToast ?? showAppToast)('招待リンクをコピーしました');
      } else {
        (onToast ?? showAppToast)('招待文を共有できませんでした');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="w-full min-h-full bg-[var(--kn-bg)] px-4 py-7 flex items-center justify-center">
      <section
        aria-label={`${universityName}のコマ友開放状況`}
        className="w-full max-w-[348px] bg-[var(--kn-surface)] rounded-[24px] overflow-hidden shadow-[var(--kn-shadow-sm)]"
      >
        <div className="kn-toss-credit-card p-6 space-y-4">
          <div className="space-y-2.5 text-center">
            <div className="w-12 h-12 rounded-[16px] bg-white/20 mx-auto flex items-center justify-center text-[var(--kn-brand-ink)]">
              <CampusIcon name="users" className="w-5 h-5" />
            </div>
            <div className="inline-flex items-center px-2.5 py-1 rounded-full bg-white/20 text-[11px] font-bold text-[var(--kn-brand-ink)]">
              先行オープン待ち
            </div>
            <h2 className="text-[19px] font-extrabold tracking-tight text-[var(--kn-brand-ink)] [overflow-wrap:anywhere]">
              {universityName}のコマ友
            </h2>
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 min-w-0 tabular-nums">
              <span className="text-[15px] font-extrabold text-[var(--kn-brand-ink)] truncate">
                現在 {status.verifiedCount} / {status.threshold}人
              </span>
              <span className="text-[12px] font-bold text-white/90 shrink-0">
                あと {status.remainingCount}人でオープン
              </span>
            </div>

            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={status.threshold}
              aria-valuenow={Math.min(status.verifiedCount, status.threshold)}
              aria-label={`${universityName}の在学生認証進捗`}
              className="h-2.5 w-full rounded-full bg-white/25 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[var(--kn-brand-ink)] transition-[width] duration-300 ease-out"
                style={{
                  width: `${status.progressPercent}%`,
                  minWidth: status.verifiedCount > 0 && status.progressPercent < 4 ? '8px' : undefined,
                }}
              />
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4 bg-[var(--kn-surface)]">
          <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6] text-center break-words tabular-nums">
            在学生認証{status.threshold}人で開放されます
          </p>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={sharing}
              onClick={() => void handleShareInvite()}
              className="kn-toss-btn-gradient w-full min-h-[48px] px-4 rounded-[var(--kn-radius-md)] text-[14px] font-bold inline-flex items-center justify-center gap-2 tabular-nums kn-press smooth-tap disabled:opacity-60"
            >
              <span>
                {copiedFeedback
                  ? 'コピーしました'
                  : status.remainingCount <= 1
                    ? '同期にシェアしてあと1人集める'
                    : `同期にシェアしてあと${status.remainingCount}人集める`}
              </span>
            </button>

            {isGuest && (
              <button
                type="button"
                onClick={() =>
                  onRequireAuthGate?.(
                    '在学生認証（.ac.jp）を完了すると、キャンパスの開放人数に+1人カウントされます。',
                    '.ac.jp認証して参加'
                  )
                }
                className="w-full min-h-[44px] px-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold transition-colors tabular-nums kn-press smooth-tap"
              >
                .ac.jp認証して+1人カウントする
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
