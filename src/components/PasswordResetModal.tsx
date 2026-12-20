'use client';

import React, { type Dispatch, type SetStateAction } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { TurnstileWidget, isTurnstileConfigured } from '@/components/TurnstileWidget';
import { MIN_PASSWORD_LENGTH, OTP_LENGTH } from '@/lib/komanaviService';

export function PasswordEyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  ) : (
    <svg
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export interface PasswordResetModalProps {
  forgotPwSent: boolean;
  forgotPwSending: boolean;
  forgotPwError: string | null;
  forgotPwEmail: string;
  forgotPwCode: string;
  forgotPwNewPassword: string;
  forgotPwConfirmPassword: string;
  forgotPwConfirming: boolean;
  forgotPwResendLeft: number;
  forgotPwTurnstileToken: string | null;
  forgotPwTurnstileResetSignal: number;
  showForgotPwNewPassword: boolean;
  setForgotPwOpen: Dispatch<SetStateAction<boolean>>;
  setForgotPwEmail: Dispatch<SetStateAction<string>>;
  setForgotPwCode: Dispatch<SetStateAction<string>>;
  setForgotPwNewPassword: Dispatch<SetStateAction<string>>;
  setForgotPwConfirmPassword: Dispatch<SetStateAction<string>>;
  setForgotPwError: Dispatch<SetStateAction<string | null>>;
  setForgotPwSent: Dispatch<SetStateAction<boolean>>;
  setForgotPwTurnstileToken: Dispatch<SetStateAction<string | null>>;
  setShowForgotPwNewPassword: Dispatch<SetStateAction<boolean>>;
  handleSendPasswordReset: React.FormEventHandler<HTMLFormElement>;
  triggerSendPasswordResetCode: () => Promise<void>;
  tryClipboardAutoPaste: (target?: 'signup' | 'reset') => Promise<void>;
}

export function PasswordResetModal({
  forgotPwSent,
  forgotPwSending,
  forgotPwError,
  forgotPwEmail,
  forgotPwCode,
  forgotPwNewPassword,
  forgotPwConfirmPassword,
  forgotPwConfirming,
  forgotPwResendLeft,
  forgotPwTurnstileToken,
  forgotPwTurnstileResetSignal,
  showForgotPwNewPassword,
  setForgotPwOpen,
  setForgotPwEmail,
  setForgotPwCode,
  setForgotPwNewPassword,
  setForgotPwConfirmPassword,
  setForgotPwError,
  setForgotPwSent,
  setForgotPwTurnstileToken,
  setShowForgotPwNewPassword,
  handleSendPasswordReset,
  triggerSendPasswordResetCode,
  tryClipboardAutoPaste,
}: PasswordResetModalProps) {
  return (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-pw-title"
            className="absolute inset-0 z-40 flex flex-col items-center justify-end sm:justify-center p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
          >
            <div onClick={() => setForgotPwOpen(false)} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <form
              onSubmit={(e) => void handleSendPasswordReset(e)}
              className="relative min-h-0 w-full max-w-[min(100%,352px)] max-h-[88dvh] overflow-y-auto no-scrollbar rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-pop-burst"
            >
              <div className="flex items-start justify-between gap-2.5 min-w-0">
                <div className="min-w-0 flex-1">
                  <h2 id="reset-pw-title" className="text-[17px] font-bold tracking-[-0.02em] leading-[1.3] text-[var(--kn-text-primary)]">
                    パスワード再設定
                  </h2>
                  <p className="font-num tabular-nums text-[12px] text-[var(--kn-text-secondary)] mt-1 leading-relaxed break-words [word-break:normal] whitespace-normal">
                    {forgotPwSent
                      ? '6桁のコードを送りました（有効期限10分）'
                      : '登録済みの大学メールに6桁のコードを送ります'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => setForgotPwOpen(false)}
                  className="w-9 h-9 -mr-1 flex items-center justify-center shrink-0 kn-press group"
                >
                  <span className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] group-hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center transition-colors">
                    <AppIcon name="close" className="w-4 h-4" />
                  </span>
                </button>
              </div>

              {!forgotPwSent ? (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="forgot-pw-email"
                      className="block text-[12px] font-semibold text-[var(--kn-text-secondary)]"
                    >
                      大学メールアドレス
                    </label>
                    <input
                      id="forgot-pw-email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={forgotPwEmail}
                      onChange={(e) => {
                        setForgotPwEmail(e.target.value);
                        if (forgotPwError) setForgotPwError(null);
                      }}
                      placeholder="name@ed.ritsumei.ac.jp"
                      className="kn-input w-full min-h-[44px] px-3.5 py-2.5 font-num"
                    />
                  </div>

                  <p className="text-[11px] leading-relaxed text-[var(--kn-text-muted)]">
                    入力アドレスは認証とメール配信のため処理されます。登録の有無にかかわらず同じ受付画面を表示します。
                  </p>

                  {isTurnstileConfigured() && (
                    <TurnstileWidget
                      action="auth_otp"
                      theme="light"
                      resetSignal={forgotPwTurnstileResetSignal}
                      onToken={setForgotPwTurnstileToken}
                    />
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div className="px-0.5 text-[12px] font-semibold text-[var(--kn-status-success)] space-y-1">
                    <div className="break-all font-num tabular-nums">
                      コードを送りました（10分以内に入力）。届かない場合は迷惑メールを確認してください。
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setForgotPwSent(false);
                          setForgotPwCode('');
                          setForgotPwError(null);
                        }}
                        className="min-h-[36px] inline-flex items-center text-[12px] font-bold underline underline-offset-2 text-[var(--kn-status-success)] kn-press"
                      >
                        メールアドレスを変更
                      </button>
                      <button
                        type="button"
                        disabled={forgotPwSending || forgotPwResendLeft > 0 || (isTurnstileConfigured() && !forgotPwTurnstileToken)}
                        onClick={() => void triggerSendPasswordResetCode()}
                        className="min-h-[36px] inline-flex items-center text-[12px] font-bold font-num tabular-nums underline underline-offset-2 text-[var(--kn-status-success)] disabled:opacity-50 kn-press"
                      >
                        {forgotPwSending
                          ? '送信中...'
                          : forgotPwResendLeft > 0
                            ? `再送 (${forgotPwResendLeft}s)`
                            : 'コードを再送'}
                      </button>
                    </div>
                  </div>

                  {isTurnstileConfigured() && forgotPwResendLeft <= 0 && (
                    <TurnstileWidget
                      action="auth_otp"
                      theme="light"
                      resetSignal={forgotPwTurnstileResetSignal}
                      onToken={setForgotPwTurnstileToken}
                    />
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="forgot-pw-code"
                        className="text-[12px] font-semibold text-[var(--kn-text-secondary)] font-num tabular-nums"
                      >
                        確認コード（{OTP_LENGTH}桁）
                      </label>
                      <button
                        type="button"
                        onClick={() => void tryClipboardAutoPaste('reset')}
                        className="min-h-[36px] px-3 py-1 kn-btn-secondary !rounded-full !text-[12px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 kn-press"
                      >
                        <AppIcon name="clipboard" className="w-3.5 h-3.5" />
                        <span>貼り付け</span>
                      </button>
                    </div>
                    <input
                      id="forgot-pw-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={OTP_LENGTH}
                      value={forgotPwCode}
                      onChange={(e) => {
                        setForgotPwCode(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH));
                        if (forgotPwError) setForgotPwError(null);
                      }}
                      placeholder="000000"
                      className="kn-input w-full min-h-[44px] px-3.5 py-2.5 !text-[15px] font-num tabular-nums tracking-[0.28em] text-center font-bold"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="forgot-pw-new"
                      className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] font-num tabular-nums"
                    >
                      新しいパスワード（{MIN_PASSWORD_LENGTH}文字以上）
                    </label>
                    <div className="relative">
                      <input
                        id="forgot-pw-new"
                        type={showForgotPwNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={forgotPwNewPassword}
                        onChange={(e) => {
                          setForgotPwNewPassword(e.target.value);
                          if (forgotPwError) setForgotPwError(null);
                        }}
                        placeholder={`${MIN_PASSWORD_LENGTH}文字以上の新しいパスワード`}
                        className="kn-input w-full min-h-[44px] pl-3.5 pr-11 py-2.5"
                      />
                      <button
                        type="button"
                        aria-label={showForgotPwNewPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                        onClick={() => setShowForgotPwNewPassword((v) => !v)}
                        className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] transition-colors kn-press"
                      >
                        <PasswordEyeIcon visible={showForgotPwNewPassword} />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="forgot-pw-confirm"
                      className="block text-[12px] font-semibold text-[var(--kn-text-secondary)]"
                    >
                      新しいパスワード（確認用）
                    </label>
                    <input
                      id="forgot-pw-confirm"
                      type={showForgotPwNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={forgotPwConfirmPassword}
                      onChange={(e) => {
                        setForgotPwConfirmPassword(e.target.value);
                        if (forgotPwError) setForgotPwError(null);
                      }}
                      placeholder="もう一度入力"
                      className="kn-input w-full min-h-[44px] px-3.5 py-2.5"
                    />
                  </div>
                </div>
              )}

              {forgotPwError && (
                <p role="alert" className="text-[12px] font-semibold text-[var(--kn-status-danger)] break-words [word-break:normal] leading-relaxed">
                  {forgotPwError}
                </p>
              )}

              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={forgotPwSent ? forgotPwConfirming : forgotPwSending}
                  className="w-full min-h-[48px] px-4 py-3 kn-btn-primary !text-[14px] disabled:opacity-50 kn-press"
                >
                  {forgotPwSent
                    ? forgotPwConfirming
                      ? '変更中...'
                      : 'パスワードを変更してログイン'
                    : forgotPwSending
                      ? '送信中...'
                      : '確認コードを送信'}
                </button>
                <button
                  type="button"
                  onClick={() => setForgotPwOpen(false)}
                  className="w-full min-h-[44px] px-4 py-2.5 kn-btn-secondary whitespace-nowrap kn-press"
                >
                  閉じる
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
  );
}
