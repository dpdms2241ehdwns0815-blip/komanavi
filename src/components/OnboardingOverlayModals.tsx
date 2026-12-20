'use client';

import React, { type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { LegalDocTab } from '@/data/legalDocuments';
import { AppIcon } from '@/components/AppIcon';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { LegalCenterModal } from '@/components/LegalCenterModal';
import { ModalPortal } from '@/components/ModalPortal';
import { PasswordResetModal, type PasswordResetModalProps } from '@/components/PasswordResetModal';
import { UserAvatar } from '@/components/UserAvatar';
import type { OnboardingViewProps } from '@/components/OnboardingView.types';
import type { OsPermissionKey, OsPermissionState } from '@/lib/native';
import { submitRemoteTakedownReport } from '@/lib/komanaviService';
import type { PendingImagePreviewTask } from '@/hooks/useImageUploadPreview';
const PERMISSION_ITEMS = [
  {
    key: 'push' as const,
    icon: 'bell' as const,
    title: '通知',
    desc: '休講・DM・1限開始前通知',
  },
  {
    key: 'storage' as const,
    icon: 'image' as const,
    title: '写真・ファイル',
    desc: '画像の添付・保存',
  },
  {
    key: 'location' as const,
    icon: 'pin' as const,
    title: '位置情報',
    desc: '近くの友だち表示（時間指定・使用中）',
  },
  {
    key: 'camera' as const,
    icon: 'camera' as const,
    title: 'カメラ',
    desc: 'QRコード・写真撮影',
  },
  {
    key: 'microphone' as const,
    icon: 'mic' as const,
    title: 'マイク',
    desc: 'ボイスメッセージの録音',
  },
];

interface OnboardingOverlayModalsProps {
  props: OnboardingViewProps;
  defaultIconNoticeIdx: number | null;
  setDefaultIconNoticeIdx: Dispatch<SetStateAction<number | null>>;
  profilePhotoInputRef: RefObject<HTMLInputElement | null>;
  setProfileImageMode: Dispatch<SetStateAction<'photo' | 'doodle'>>;
  setHasChosenBasicIcon: Dispatch<SetStateAction<boolean>>;
  setProfileStepError: Dispatch<SetStateAction<string | null>>;
  forgotPwOpen: boolean;
  passwordResetModalProps: PasswordResetModalProps;
  permModalOpen: boolean;
  setPermModalOpen: Dispatch<SetStateAction<boolean>>;
  osPermStates: Record<OsPermissionKey, OsPermissionState>;
  requestingPerm: OsPermissionKey | 'all' | null;
  runBatchPermissionRequest: () => Promise<void>;
  handleDirectPermissionToggle: (key: OsPermissionKey) => Promise<void>;
  otpVerifiedPopupOpen: boolean;
  setOtpVerifiedPopupOpen: Dispatch<SetStateAction<boolean>>;
  isFreshmanTrack: boolean;
  legalModalTab: LegalDocTab | null;
  setLegalModalTab: Dispatch<SetStateAction<LegalDocTab | null>>;
  imagePreviewTask: PendingImagePreviewTask | null;
  confirmImagePreview: (editedFiles: File[]) => void | Promise<void>;
  closeImagePreview: () => void;
}

export function OnboardingOverlayModals({
  props,
  defaultIconNoticeIdx,
  setDefaultIconNoticeIdx,
  profilePhotoInputRef,
  setProfileImageMode,
  setHasChosenBasicIcon,
  setProfileStepError,
  forgotPwOpen,
  passwordResetModalProps,
  permModalOpen,
  setPermModalOpen,
  osPermStates,
  requestingPerm,
  runBatchPermissionRequest,
  handleDirectPermissionToggle,
  otpVerifiedPopupOpen,
  setOtpVerifiedPopupOpen,
  isFreshmanTrack,
  legalModalTab,
  setLegalModalTab,
  imagePreviewTask,
  confirmImagePreview,
  closeImagePreview,
}: OnboardingOverlayModalsProps) {
  const {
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
  } = passwordResetModalProps;

  return (
    <>
      {defaultIconNoticeIdx !== null && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="default-icon-notice-title"
            className="absolute inset-0 z-[60] flex items-center justify-center p-5"
          >
            <div className="absolute inset-0 bg-black/45 anim-fade" />
            <div className="relative w-full max-w-[320px] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-6 shadow-[var(--kn-shadow-sheet)] flex flex-col items-center gap-3 anim-pop-burst">
              <UserAvatar doodleIdx={defaultIconNoticeIdx} sizeClass="w-20 h-20" />
              <h2 id="default-icon-notice-title" className="text-[16px] font-bold text-[var(--kn-text-primary)] text-center">
                基本アイコンを選択しました
              </h2>
              <div className="w-full flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    profilePhotoInputRef.current?.click();
                    setDefaultIconNoticeIdx(null);
                    setProfileImageMode('photo');
                    setHasChosenBasicIcon(false);
                  }}
                  className="w-full py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                >
                  写真を登録する
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDefaultIconNoticeIdx(null);
                    setProfileStepError(null);
                    setProfileImageMode('doodle');
                    setHasChosenBasicIcon(true);
                  }}
                  className="w-full py-3 rounded-2xl bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[13px] font-bold smooth-tap"
                >
                  アイコンを確認する
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* ======================== PASSWORD RESET MODAL ======================== */}
      {forgotPwOpen && (
        <PasswordResetModal
          forgotPwSent={forgotPwSent}
          forgotPwSending={forgotPwSending}
          forgotPwError={forgotPwError}
          forgotPwEmail={forgotPwEmail}
          forgotPwCode={forgotPwCode}
          forgotPwNewPassword={forgotPwNewPassword}
          forgotPwConfirmPassword={forgotPwConfirmPassword}
          forgotPwConfirming={forgotPwConfirming}
          forgotPwResendLeft={forgotPwResendLeft}
          forgotPwTurnstileToken={forgotPwTurnstileToken}
          forgotPwTurnstileResetSignal={forgotPwTurnstileResetSignal}
          showForgotPwNewPassword={showForgotPwNewPassword}
          setForgotPwOpen={setForgotPwOpen}
          setForgotPwEmail={setForgotPwEmail}
          setForgotPwCode={setForgotPwCode}
          setForgotPwNewPassword={setForgotPwNewPassword}
          setForgotPwConfirmPassword={setForgotPwConfirmPassword}
          setForgotPwError={setForgotPwError}
          setForgotPwSent={setForgotPwSent}
          setForgotPwTurnstileToken={setForgotPwTurnstileToken}
          setShowForgotPwNewPassword={setShowForgotPwNewPassword}
          handleSendPasswordReset={handleSendPasswordReset}
          triggerSendPasswordResetCode={triggerSendPasswordResetCode}
          tryClipboardAutoPaste={tryClipboardAutoPaste}
        />
      )}
      {/* ======================== OPTIONAL DEVICE PERMISSIONS MODAL ======================== */}
      {permModalOpen && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="onboarding-perm-title"
            className="absolute inset-0 z-40 flex items-end sm:items-center justify-center p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
          >
            <div onClick={() => setPermModalOpen(false)} className="absolute inset-0 bg-black/45 anim-fade" />
            <div className="relative w-full max-w-[min(100%,352px)] overflow-hidden rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-3.5 anim-pop-burst">
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <h2 id="onboarding-perm-title" className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                    アプリ権限設定
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={Boolean(requestingPerm)}
                  onClick={() => void runBatchPermissionRequest()}
                  className="px-3 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
                >
                  {requestingPerm === 'all' ? '確認中...' : 'まとめて許可'}
                </button>
              </div>

              <div className="rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                {PERMISSION_ITEMS.map((item) => {
                  const granted =
                    item.key === 'push'
                      ? props.permPush && osPermStates.push === 'granted'
                      : item.key === 'storage'
                        ? Boolean(props.permStorage) && osPermStates.storage === 'granted'
                        : item.key === 'location'
                          ? props.permLocation && osPermStates.location === 'granted'
                          : item.key === 'camera'
                            ? props.permCamera && osPermStates.camera === 'granted'
                            : Boolean(props.permMicrophone) && osPermStates.microphone === 'granted';
                  const isDenied = osPermStates[item.key] === 'denied';
                  const isBusy = requestingPerm === item.key || requestingPerm === 'all';
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={granted}
                      disabled={isBusy}
                      onClick={() => void handleDirectPermissionToggle(item.key)}
                      className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--kn-surface-hover)] disabled:opacity-60 transition smooth-tap"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-[var(--kn-surface)] flex items-center justify-center shrink-0 text-[var(--kn-text-primary)]">
                          <AppIcon name={item.icon} className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">{item.desc}</div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 kn-tag ${
                          isDenied
                            ? 'crayon-pink-badge'
                            : granted
                              ? 'crayon-green-badge'
                              : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {isDenied ? '設定で許可' : granted ? '許可済' : '未許可'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setPermModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[13px] font-semibold smooth-tap"
              >
                閉じる
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {otpVerifiedPopupOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-[70] flex items-center justify-center p-5">
            <div
              className="absolute inset-0 bg-[#191F28]/45 anim-fade"
              onClick={() => setOtpVerifiedPopupOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="メール認証完了"
              className="relative w-full max-w-[320px] rounded-[24px] bg-[var(--kn-surface)] p-6 text-center shadow-[0_20px_50px_rgba(25,31,40,0.22)] kn-lightbox-enter"
            >
              <div className="mx-auto w-14 h-14 rounded-full bg-[#E8F3FF] text-[#2563EB] flex items-center justify-center mb-4">
                <AppIcon name="check" className="w-7 h-7" />
              </div>
              <h3 className="text-[18px] font-extrabold text-[var(--kn-text-primary)] tracking-tight">
                メール認証が完了しました
              </h3>
              <p className="mt-2 text-[13px] text-[var(--kn-text-secondary)] leading-relaxed">
                {isFreshmanTrack
                  ? 'パスワードと合格通知書を設定して仮登録を完了してください'
                  : 'パスワードを設定して登録を完了してください'}
              </p>
              <button
                type="button"
                onClick={() => setOtpVerifiedPopupOpen(false)}
                className="mt-5 w-full h-12 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[15px] font-bold smooth-tap"
              >
                次へ進む
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {legalModalTab && (
        <LegalCenterModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
          onSubmitTakedown={async (payload) => {
            const receiptId = await submitRemoteTakedownReport({
              userId: null,
              uni: props.uni,
              category: payload.category,
              target: payload.target,
              detail: payload.detail,
              contactEmail: payload.contactEmail,
            });
            props.onToast('窓口で受け付けました');
            return receiptId;
          }}
        />
      )}

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}
    </>
  );
}