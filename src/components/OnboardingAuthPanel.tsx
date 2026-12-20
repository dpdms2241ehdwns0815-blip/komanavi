'use client';

import React from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { OnboardingStepRenderer } from '@/components/OnboardingStepRenderer';
import type { OnboardingStepRendererProps } from '@/components/OnboardingStepRenderer';
import { PasswordEyeIcon } from '@/components/PasswordResetModal';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { PROVISIONAL_INTAKE_YEAR } from '@/lib/freshmanAdmission';
import type { LegalDocTab } from '@/data/legalDocuments';
import type { OnboardingViewProps } from '@/components/OnboardingView.types';

type StateSetter<T> = React.Dispatch<React.SetStateAction<T>>;

interface OnboardingAuthPanelProps {
  authMode: 'login' | 'signup';
  props: OnboardingViewProps;
  rendererProps: OnboardingStepRendererProps;
  signupStep: 1 | 2 | 3;
  isFreshmanTrack: boolean;
  setAuthMode: StateSetter<'login' | 'signup'>;
  setSignupStep: StateSetter<1 | 2 | 3>;
  setSignupTrack: StateSetter<'current_student' | 'freshman_2027'>;
  handleLoginSubmit: (event: React.FormEvent) => Promise<void>;
  loginEmail: string;
  setLoginEmail: StateSetter<string>;
  loginError: string | null;
  setLoginError: StateSetter<string | null>;
  loginPassword: string;
  setLoginPassword: StateSetter<string>;
  showLoginPassword: boolean;
  setShowLoginPassword: StateSetter<boolean>;
  loginLoading: boolean;
  setForgotPwEmail: StateSetter<string>;
  setForgotPwError: StateSetter<string | null>;
  setForgotPwSent: StateSetter<boolean>;
  setForgotPwCode: StateSetter<string>;
  setForgotPwNewPassword: StateSetter<string>;
  setForgotPwConfirmPassword: StateSetter<string>;
  setShowForgotPwNewPassword: StateSetter<boolean>;
  setForgotPwResendLeft: StateSetter<number>;
  setForgotPwTurnstileToken: StateSetter<string | null>;
  setForgotPwOpen: StateSetter<boolean>;
  turnstileResetSignal: number;
  setTurnstileToken: StateSetter<string | null>;
  setAdmissionYear: StateSetter<string>;
  setAdmissionYearError: StateSetter<string | null>;
  setOtpSent: StateSetter<boolean>;
  setOtpVerified: StateSetter<boolean>;
  setOtp: StateSetter<string>;
  setOtpError: StateSetter<string | null>;
  setOtpDeliveryHint: StateSetter<string | null>;
  setSignupError: StateSetter<string | null>;
  setCertError: StateSetter<string | null>;
  setCertImageDataUrl: StateSetter<string | null>;
  setCertImageName: StateSetter<string | null>;
  setLegalModalTab: StateSetter<LegalDocTab | null>;
  hasValidAdmissionSelection: boolean;
  handleProceedToStep2: () => void;
  handleProceedFromProfile: () => void;
  canCompleteSignup: boolean;
  completingSignup: boolean;
  handleCompleteSignup: () => Promise<void>;
}

export function OnboardingAuthPanel({
  authMode,
  props,
  rendererProps,
  signupStep,
  isFreshmanTrack,
  setAuthMode,
  setSignupStep,
  setSignupTrack,
  handleLoginSubmit,
  loginEmail,
  setLoginEmail,
  loginError,
  setLoginError,
  loginPassword,
  setLoginPassword,
  showLoginPassword,
  setShowLoginPassword,
  loginLoading,
  setForgotPwEmail,
  setForgotPwError,
  setForgotPwSent,
  setForgotPwCode,
  setForgotPwNewPassword,
  setForgotPwConfirmPassword,
  setShowForgotPwNewPassword,
  setForgotPwResendLeft,
  setForgotPwTurnstileToken,
  setForgotPwOpen,
  turnstileResetSignal,
  setTurnstileToken,
  setAdmissionYear,
  setAdmissionYearError,
  setOtpSent,
  setOtpVerified,
  setOtp,
  setOtpError,
  setOtpDeliveryHint,
  setSignupError,
  setCertError,
  setCertImageDataUrl,
  setCertImageName,
  setLegalModalTab,
  hasValidAdmissionSelection,
  handleProceedToStep2,
  handleProceedFromProfile,
  canCompleteSignup,
  completingSignup,
  handleCompleteSignup,
}: OnboardingAuthPanelProps) {
  return (
    <>
      {/* ======================== LOGIN VIEW (DEFAULT) ======================== */}
      {authMode === 'login' && (
        <form onSubmit={(e) => void handleLoginSubmit(e)} className="kn-login-form">
          <div className="kn-login-brand">
            <Image src="/assets/brand/komanavi-logo.png" alt="" width={48} height={48} unoptimized priority />
            <span className="kn-logo-title">コマナビ</span>
          </div>
          <div className="space-y-5">
            <h1 className="text-[clamp(24px,6.4vw,28px)] font-bold tracking-[-0.025em] leading-snug">
              大学メールでログイン
            </h1>
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="login-email-input"
                  className="block mb-2 text-[13px] font-semibold"
                >
                  大学メールアドレス <span className="font-normal text-[var(--kn-text-muted)]">（.ac.jp）</span>
                </label>
                <div className="kn-login-field">
                  <AppIcon name="mail" className="w-[18px] h-[18px] shrink-0" />
                  <input
                    id="login-email-input"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      props.onChangeEmail(e.target.value);
                      if (loginError) setLoginError(null);
                    }}
                    placeholder="name@university.ac.jp"
                    className="min-w-0 flex-1 text-[16px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password-input"
                  className="block mb-2 text-[13px] font-semibold"
                >
                  パスワード
                </label>
                <div className="kn-login-field">
                  <AppIcon name="lock" className="w-[18px] h-[18px] shrink-0" />
                  <input
                    id="login-password-input"
                    type={showLoginPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      if (loginError) setLoginError(null);
                    }}
                    placeholder="8文字以上のパスワード"
                    className="min-w-0 flex-1 text-[16px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showLoginPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                    onClick={() => setShowLoginPassword((v) => !v)}
                    className="-mr-3 w-11 h-11 grid place-items-center text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] kn-press shrink-0"
                  >
                    <PasswordEyeIcon visible={showLoginPassword} />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end !mt-1">
              <button
                type="button"
                onClick={() => {
                  setForgotPwEmail(loginEmail);
                  setForgotPwError(null);
                  setForgotPwSent(false);
                  setForgotPwCode('');
                  setForgotPwNewPassword('');
                  setForgotPwConfirmPassword('');
                  setShowForgotPwNewPassword(false);
                  setForgotPwResendLeft(0);
                  setForgotPwTurnstileToken(null);
                  setForgotPwOpen(true);
                }}
                className="min-h-[36px] py-2 text-[12px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] kn-press"
              >
                パスワードをお忘れですか？
              </button>
            </div>

            <TurnstileWidget
              action="auth_login"
              useLocalTestKey
              resetSignal={turnstileResetSignal}
              onToken={setTurnstileToken}
            />

            {loginError && (
              <p
                role="alert"
                className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)] break-words [word-break:normal] leading-relaxed"
              >
                {loginError}
              </p>
            )}
          </div>

          <div className="space-y-3 mt-4">
            <button
              type="submit"
              disabled={loginLoading}
              className="w-full h-[54px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-50 kn-press"
            >
              {loginLoading ? 'ログイン中...' : 'ログイン'}
            </button>

            {props.onRequestGuestMode && (
              <button
                type="button"
                onClick={props.onRequestGuestMode}
                className="w-full h-[50px] rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[14px] font-semibold kn-press"
              >
                ゲストで試す
              </button>
            )}

            <div className="flex items-center justify-center gap-2 text-[13px] text-[var(--kn-text-secondary)]">
              初めての方は
              <button
                type="button"
                onClick={() => {
                  setLoginError(null);
                  setTurnstileToken(null);
                  setSignupTrack('current_student');
                  setSignupStep(1);
                  setAuthMode('signup');
                }}
                className="min-h-[36px] text-[13px] py-2 font-bold text-[var(--kn-link)] hover:underline kn-press"
              >
                新規登録
              </button>
            </div>

            <button
              type="button"
              data-testid="freshman-provisional-appeal"
              onClick={() => {
                setLoginError(null);
                setTurnstileToken(null);
                setSignupTrack('freshman_2027');
                setAdmissionYear(String(PROVISIONAL_INTAKE_YEAR));
                setAdmissionYearError(null);
                setOtpSent(false);
                setOtpVerified(false);
                setOtp('');
                setOtpError(null);
                setOtpDeliveryHint(null);
                setSignupError(null);
                setCertError(null);
                setSignupStep(1);
                setAuthMode('signup');
              }}
              className="w-full px-3.5 py-2.5 rounded-[var(--kn-radius-md)] crayon-blue-badge hover:opacity-90 text-left flex items-center justify-between gap-2.5 transition-opacity kn-press"
            >
              <div className="min-w-0">
                <div className="text-[12px] font-bold text-[var(--kn-badge-blue-ink)] flex items-center gap-1.5 min-w-0">
                  <span className="font-num px-1.5 py-0.5 rounded-md bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0">
                    2027新入生
                  </span>
                  <span className="truncate">今なら合格通知書で仮登録できます</span>
                </div>
                <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                  大学メール発行前でも、1枚撮るだけで先行スタート
                </p>
              </div>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-badge-blue-ink)] shrink-0" />
            </button>
            <div className="flex items-center justify-center flex-wrap gap-x-2 gap-y-1 text-[11px] text-[var(--kn-text-muted)] pt-3">
              <button
                type="button"
                onClick={() => setLegalModalTab('terms')}
                className="min-h-[36px] px-1 hover:text-[var(--kn-text-primary)] kn-press"
              >
                利用規約
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('privacy')}
                className="min-h-[36px] px-1 hover:text-[var(--kn-text-primary)] kn-press"
              >
                プライバシーポリシー
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('safety')}
                className="min-h-[36px] px-1 hover:text-[var(--kn-text-primary)] kn-press"
              >
                お問い合わせ
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ======================== SIGNUP VIEW (3 STEPS) ======================== */}
      {authMode === 'signup' && (
        <div className="h-full min-h-0 flex flex-col justify-between">
          {/* Apple Navigation Bar */}
          <div className="shrink-0 flex items-center justify-between gap-2 pt-1 pb-2">
            <button
              type="button"
              onClick={() => {
                if (signupStep === 3) {
                  setSignupStep(2);
                } else if (signupStep === 2) {
                  setSignupStep(1);
                } else {
                  setAuthMode('login');
                }
              }}
              className="min-h-[36px] inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--kn-link)] hover:underline py-1 kn-press"
            >
              <AppIcon name="chevronLeft" className="w-4 h-4" />
              <span>{signupStep === 1 ? 'ログイン' : '戻る'}</span>
            </button>
            <span className="font-num text-[12px] font-semibold text-[var(--kn-text-muted)]">
              新規登録 {signupStep} / 3
            </span>
          </div>

          {/* Signup Track Tabs: Current Student (.ac.jp) vs 2027 Incoming Freshman */}
          <div
            role="tablist"
            aria-label="登録区分の選択"
            className="shrink-0 mb-1.5 grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-[var(--kn-surface-subtle)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isFreshmanTrack}
              onClick={() => {
                if (!isFreshmanTrack) return;
                setSignupTrack('current_student');
                setAdmissionYear((prev) => (prev === String(PROVISIONAL_INTAKE_YEAR) ? '' : prev));
                setAdmissionYearError(null);
                setCertImageDataUrl(null);
                setCertImageName(null);
                setOtpSent(false);
                setOtpVerified(false);
                setOtp('');
                setOtpError(null);
                setOtpDeliveryHint(null);
                setSignupError(null);
                setCertError(null);
              }}
              className={`min-h-[36px] px-2 py-2 rounded-[10px] text-[12px] font-bold leading-tight transition-colors kn-press ${
                !isFreshmanTrack
                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              在学生（.ac.jp メール認証）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isFreshmanTrack}
              onClick={() => {
                if (isFreshmanTrack) return;
                setSignupTrack('freshman_2027');
                setAdmissionYear(String(PROVISIONAL_INTAKE_YEAR));
                setAdmissionYearError(null);
                setOtpSent(false);
                setOtpVerified(false);
                setOtp('');
                setOtpError(null);
                setOtpDeliveryHint(null);
                setSignupError(null);
                setCertError(null);
              }}
              className={`min-h-[36px] px-2 py-2 rounded-[10px] text-[12px] font-bold leading-tight transition-colors kn-press ${
                isFreshmanTrack
                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              2027年度 新入生（合格通知書で仮登録）
            </button>
          </div>

          <OnboardingStepRenderer {...rendererProps} />

          {/* Bottom Signup CTA */}
          <div className="shrink-0 pt-2">
            {signupStep === 1 ? (
              <button
                type="button"
                disabled={!hasValidAdmissionSelection}
                onClick={handleProceedToStep2}
                className="w-full py-3.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-40 disabled:cursor-not-allowed kn-press"
              >
                次へ
              </button>
            ) : signupStep === 2 ? (
              <button
                type="button"
                onClick={handleProceedFromProfile}
                className="w-full py-3.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-40 disabled:cursor-not-allowed kn-press"
              >
                {isFreshmanTrack ? '次へ（メール認証・合格通知書）' : '次へ（大学メール認証）'}
              </button>
            ) : (
              <button
                type="button"
                disabled={!canCompleteSignup}
                onClick={() => void handleCompleteSignup()}
                className="w-full py-3.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-40 disabled:cursor-not-allowed kn-press"
              >
                {completingSignup
                  ? isFreshmanTrack
                    ? '合格通知書をAI確認中...'
                    : '登録中...'
                  : isFreshmanTrack
                    ? '仮登録を完了してはじめる'
                    : '登録を完了する'}
              </button>
            )}
          </div>
        </div>
      )}


    </>
  );
}
