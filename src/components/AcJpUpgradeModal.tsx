'use client';

import React, { useEffect, useState } from 'react';
import { getSupportedUniversity } from '@/data/universities';
import {
  PROVISIONAL_UPGRADE_BANNER_TEXT,
  confirmAcJpUpgradeOtp,
  requestAcJpUpgradeOtp,
} from '@/lib/freshmanAdmission';
import { OTP_LENGTH, OTP_RESEND_COOLDOWN_SEC, isValidAcademicEmail } from '@/lib/komanaviService';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass, useExpandableSheet } from '@/lib/useSwipeToClose';
import { AppIcon } from '@/components/AppIcon';
import { TurnstileWidget, isTurnstileConfigured } from '@/components/TurnstileWidget';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { ProvisionalStatus, UniversityName } from '@/types/komanavi';

export function ProvisionalUpgradeBanner(props: {
  provisionalStatus?: ProvisionalStatus;
  readOnly?: boolean;
  onClick: () => void;
  className?: string;
}) {
  const statusBadge =
    props.readOnly || props.provisionalStatus === 'expired'
      ? { label: '閲覧専用・本認証が必要', tone: 'crayon-pink-badge' }
      : props.provisionalStatus === 'rejected'
        ? { label: '書類再確認が必要', tone: 'crayon-pink-badge' }
        : props.provisionalStatus === 'pending_review'
          ? { label: '仮登録 · 書類確認中', tone: 'crayon-blue-badge' }
          : { label: '2027新入生 仮登録中', tone: 'crayon-blue-badge' };

  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`w-full text-left kn-section-card px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--kn-surface-subtle)] transition-colors kn-press ${props.className ?? ''}`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusBadge.tone}`}>
            {statusBadge.label}
          </span>
        </div>
        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] leading-[1.45] break-words">
          {PROVISIONAL_UPGRADE_BANNER_TEXT}
        </div>
      </div>
      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
    </button>
  );
}

interface AcJpUpgradeModalProps {
  open: boolean;
  uni: UniversityName;
  reasonHint?: string | null;
  onClose: () => void;
  onUpgraded: (verifiedEmail: string) => void;
}

export function AcJpUpgradeModal({
  open,
  uni,
  reasonHint,
  onClose,
  onUpgraded,
}: AcJpUpgradeModalProps) {
  useOverlayLock(open, onClose);
  const sheet = useExpandableSheet({ onClose });
  const uniMeta = getSupportedUniversity(uni);
  const universityDomain = uniMeta?.domain ? `@${uniMeta.domain.replace(/^@/, '')}` : '@university.ac.jp';

  const [acJpEmail, setAcJpEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resendLeft, setResendLeft] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = window.setInterval(() => setResendLeft((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(t);
  }, [resendLeft]);

  if (!open) return null;

  const handleSendOtp = async () => {
    const clean = acJpEmail.trim().toLowerCase();
    if (!isValidAcademicEmail(clean, uni)) {
      setErrorMsg(`${uni}の公式メールアドレス（${universityDomain}）を入力してください。`);
      return;
    }
    if (isTurnstileConfigured() && !turnstileToken) {
      setErrorMsg('セキュリティ確認（CAPTCHA）のチェックを完了してから送信してください。');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setSending(true);
    const res = await requestAcJpUpgradeOtp({
      acJpEmail: clean,
      turnstileToken,
    });
    setSending(false);
    if (!res.ok) {
      if (isTurnstileConfigured()) {
        setTurnstileToken(null);
        setTurnstileReset((n) => n + 1);
      }
      setErrorMsg(res.error ?? '認証コードの送信に失敗しました。');
      return;
    }
    setOtpSent(true);
    setResendLeft(OTP_RESEND_COOLDOWN_SEC);
    setInfoMsg('6桁の本認証コードを送信しました。大学メールの受信箱をご確認ください。');
  };

  const handleConfirm = async () => {
    const clean = acJpEmail.trim().toLowerCase();
    const digits = otp.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (digits.length !== OTP_LENGTH) {
      setErrorMsg(`${OTP_LENGTH}桁の認証コードを入力してください。`);
      return;
    }
    setErrorMsg(null);
    setConfirming(true);
    const res = await confirmAcJpUpgradeOtp({ acJpEmail: clean, code: digits });
    setConfirming(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? '認証コードの確認に失敗しました。');
      return;
    }
    onUpgraded(res.email ?? clean);
    onClose();
  };

  return (
    <ModalPortal>
      <div
        ref={sheet.overlayRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="acjp-upgrade-title"
        className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[95]')}
      >
        <div onClick={sheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[72dvh] sm:max-w-md')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-5 pt-2.5 pb-3.5 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1 space-y-1">
                <h2 id="acjp-upgrade-title" className="text-[17px] font-bold tracking-[-0.02em] leading-[1.3] text-[var(--kn-text-primary)]">
                  大学メール（.ac.jp）本認証
                </h2>
                <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed break-words">
                  {reasonHint ||
                    '本認証を完了しても、今の友だち・トーク・投稿・時間割はそのまま引き継がれます。'}
                </p>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={sheet.animateClose}
                className="w-9 h-9 -mr-1 flex items-center justify-center shrink-0 kn-press group"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--kn-surface)] group-hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center transition-colors">
                  <AppIcon name="close" className="w-4 h-4" />
                </span>
              </button>
            </div>
          </div>
          <div
            ref={sheet.scrollRef}
            className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-4 space-y-4 ${
              sheet.isFullscreen ? 'pb-5' : 'pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]'
            }`}
          >

          <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
            <div className="px-4 py-3 space-y-1.5">
              <label htmlFor="upgrade-acjp-email" className="block text-[11px] font-semibold text-[var(--kn-text-muted)]">
                {uni}の公式メールアドレス（{universityDomain}）
              </label>
              <div className="flex items-center gap-2 min-w-0">
                <input
                  id="upgrade-acjp-email"
                  type="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={acJpEmail}
                  onChange={(e) => {
                    setAcJpEmail(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder={`name${universityDomain}`}
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={sending || resendLeft > 0}
                  onClick={() => void handleSendOtp()}
                  className="px-3 py-1.5 kn-btn-secondary !rounded-full !text-[12px] font-bold font-num tabular-nums whitespace-nowrap shrink-0 disabled:opacity-45 kn-press"
                >
                  {sending ? '送信中...' : resendLeft > 0 ? `再送(${resendLeft}s)` : otpSent ? '再送信' : 'コード送信'}
                </button>
              </div>
            </div>

            <div className="px-4 py-3 space-y-1.5">
              <label htmlFor="upgrade-acjp-otp" className="block text-[11px] font-semibold text-[var(--kn-text-muted)] font-num tabular-nums">
                認証コード（{OTP_LENGTH}桁）
              </label>
              <input
                id="upgrade-acjp-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={OTP_LENGTH}
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH));
                  setErrorMsg(null);
                }}
                placeholder="000000"
                className="w-full bg-transparent text-[15px] font-num tabular-nums tracking-[0.24em] font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
              />
            </div>
          </div>

          {isTurnstileConfigured() && (
            <div className="flex justify-center">
              <TurnstileWidget
                action="auth_otp"
                theme="light"
                resetSignal={turnstileReset}
                onToken={setTurnstileToken}
              />
            </div>
          )}

          {infoMsg && <p className="px-1 text-[12px] font-medium text-[var(--kn-status-success)]">{infoMsg}</p>}
          {errorMsg && (
            <p role="alert" className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)]">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={confirming || otp.length !== OTP_LENGTH}
            onClick={() => void handleConfirm()}
            className="w-full min-h-[48px] px-4 py-3 kn-btn-primary !text-[14px] whitespace-nowrap disabled:opacity-45 kn-press"
          >
            {confirming ? '本認証を完了しています...' : '本認証を完了して切り替える'}
          </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
