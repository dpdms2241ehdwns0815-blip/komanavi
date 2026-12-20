'use client';

import React from 'react';
import { ADMISSION_YEAR_OPTIONS, deriveGradeFromAdmissionYear, getOnboardingUniversities, getSupportedUniversity, getUniversitySchoolColor } from '@/data/universities';
import type { LegalDocTab } from '@/data/legalDocuments';
import { AppIcon } from '@/components/AppIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { DOODLE_LIST } from '@/data/constants';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { processImageForUpload } from '@/lib/media/imageProcessor';
import { blobToDataUrl } from '@/lib/media/mediaUploadClient';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { ADMISSION_CERT_UPLOAD_GUIDE_TEXT } from '@/lib/freshmanAdmission';
import { isValidAcademicEmail, MIN_PASSWORD_LENGTH, OTP_LENGTH } from '@/lib/komanaviService';
import type { OnboardingViewProps } from '@/components/OnboardingView.types';

function PasswordEyeIcon({ visible }: { visible: boolean }) {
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

export interface OnboardingStepRendererProps {
  props: Pick<
    OnboardingViewProps,
    | 'customPhotoUrl'
    | 'doodleIdx'
    | 'email'
    | 'nickname'
    | 'onChangeEmail'
    | 'onChangeNickname'
    | 'onChangeUni'
    | 'onChangeYear'
    | 'onRollRandomDoodle'
    | 'onSelectDoodle'
    | 'onToast'
    | 'onUploadPhoto'
    | 'uni'
  >;
  signupStep: 1 | 2 | 3;
  isFreshmanTrack: boolean;
  admissionYear: string;
  admissionYearError: string | null;
  uniSelected: boolean;
  uniQuery: string;
  visibleUnis: ReturnType<typeof getOnboardingUniversities>;
  selectedUniversity: ReturnType<typeof getSupportedUniversity>;
  universityDomain: string;
  profileImageMode: 'photo' | 'doodle';
  profilePhotoInputRef: React.RefObject<HTMLInputElement | null>;
  profileStepError: string | null;
  openImagePreview: ReturnType<typeof useImageUploadPreview>["openImagePreview"];
  otpSent: boolean;
  otpSending: boolean;
  otpVerifying: boolean;
  otpVerified: boolean;
  otpError: string | null;
  otpDeliveryHint: string | null;
  otp: string;
  cooldownDaysLeft: number | null;
  resendLeft: number;
  turnstileResetSignal: number;
  signupPassword: string;
  showSignupPassword: boolean;
  consentChecked: boolean;
  signupError: string | null;
  certImageDataUrl: string | null;
  certImageName: string | null;
  certError: string | null;
  isEmailExempt: boolean;
  handleSendSignupOtp: () => Promise<void>;
  handleVerifySignupOtp: () => Promise<void>;
  tryClipboardAutoPaste: (target?: 'signup' | 'reset') => Promise<void>;
  setAdmissionYear: React.Dispatch<React.SetStateAction<string>>;
  setAdmissionYearError: React.Dispatch<React.SetStateAction<string | null>>;
  setUniSelected: React.Dispatch<React.SetStateAction<boolean>>;
  setUniQuery: React.Dispatch<React.SetStateAction<string>>;
  setProfileImageMode: React.Dispatch<React.SetStateAction<'photo' | 'doodle'>>;
  setProfileStepError: React.Dispatch<React.SetStateAction<string | null>>;
  setHasChosenBasicIcon: React.Dispatch<React.SetStateAction<boolean>>;
  setOtpSent: React.Dispatch<React.SetStateAction<boolean>>;
  setOtpVerified: React.Dispatch<React.SetStateAction<boolean>>;
  setOtp: React.Dispatch<React.SetStateAction<string>>;
  setOtpError: React.Dispatch<React.SetStateAction<string | null>>;
  setOtpDeliveryHint: React.Dispatch<React.SetStateAction<string | null>>;
  setResendLeft: React.Dispatch<React.SetStateAction<number>>;
  setTurnstileToken: React.Dispatch<React.SetStateAction<string | null>>;
  setSignupPassword: React.Dispatch<React.SetStateAction<string>>;
  setShowSignupPassword: React.Dispatch<React.SetStateAction<boolean>>;
  setConsentChecked: React.Dispatch<React.SetStateAction<boolean>>;
  setSignupError: React.Dispatch<React.SetStateAction<string | null>>;
  setCertImageDataUrl: React.Dispatch<React.SetStateAction<string | null>>;
  setCertImageMime: React.Dispatch<React.SetStateAction<string>>;
  setCertImageName: React.Dispatch<React.SetStateAction<string | null>>;
  setCertError: React.Dispatch<React.SetStateAction<string | null>>;
  setLegalModalTab: React.Dispatch<React.SetStateAction<LegalDocTab | null>>;
  setPermModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function OnboardingStepRenderer({
  props,
  signupStep,
  isFreshmanTrack,
  admissionYear,
  admissionYearError,
  uniSelected,
  uniQuery,
  visibleUnis,
  selectedUniversity,
  universityDomain,
  profileImageMode,
  profilePhotoInputRef,
  profileStepError,
  openImagePreview,
  otpSent,
  otpSending,
  otpVerifying,
  otpVerified,
  otpError,
  otpDeliveryHint,
  otp,
  cooldownDaysLeft,
  resendLeft,
  turnstileResetSignal,
  signupPassword,
  showSignupPassword,
  consentChecked,
  signupError,
  certImageDataUrl,
  certImageName,
  certError,
  isEmailExempt,
  handleSendSignupOtp,
  handleVerifySignupOtp,
  tryClipboardAutoPaste,
  setAdmissionYear,
  setAdmissionYearError,
  setUniSelected,
  setUniQuery,
  setProfileImageMode,
  setProfileStepError,
  setHasChosenBasicIcon,
  setOtpSent,
  setOtpVerified,
  setOtp,
  setOtpError,
  setOtpDeliveryHint,
  setResendLeft,
  setTurnstileToken,
  setSignupPassword,
  setShowSignupPassword,
  setConsentChecked,
  setSignupError,
  setCertImageDataUrl,
  setCertImageMime,
  setCertImageName,
  setCertError,
  setLegalModalTab,
  setPermModalOpen,
}: OnboardingStepRendererProps) {
  return (
    <>
          {/* STEP 1 / 2: 入学年度 & 大学選択 */}
          {signupStep === 1 && (
            <div className="flex-1 min-h-0 flex flex-col py-2 gap-3 anim-fade">
              <div className="shrink-0 px-0.5">
                <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--kn-text-primary)]">
                  {isFreshmanTrack ? '進学先の大学を選択' : '大学・入学年度を選択'}
                </h1>
              </div>

              {/* 1. 入学年度 (iOS Settings Row) */}
              <div className="shrink-0 bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] px-4 py-3 flex items-center justify-between gap-3">
                <label
                  htmlFor="signup-admission-year"
                  className="text-[14px] font-semibold text-[var(--kn-text-primary)] shrink-0"
                >
                  入学年度
                </label>
                {isFreshmanTrack ? (
                  <span className="font-num text-[14px] font-bold text-[var(--kn-brand)]">
                    2027年度入学（新入生仮登録）
                  </span>
                ) : (
                <div className="relative min-w-0">
                  <select
                    id="signup-admission-year"
                    value={admissionYear}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setAdmissionYear(nextVal);
                      setAdmissionYearError(null);
                      const yr = Number(nextVal);
                      if (yr && selectedUniversity) {
                        props.onChangeYear(deriveGradeFromAdmissionYear(yr, selectedUniversity.name));
                      }
                    }}
                    className="min-h-[36px] appearance-none bg-transparent pr-5 py-0.5 text-right font-num text-[14px] font-semibold text-[var(--kn-brand)] focus:outline-none"
                  >
                    <option value="" disabled hidden>
                      選択してください
                    </option>
                    {ADMISSION_YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={String(yr)}>
                        {yr}年度入学
                      </option>
                    ))}
                  </select>
                  <AppIcon
                    name="chevronDown"
                    className="w-3.5 h-3.5 text-[var(--kn-brand)] absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                </div>
                )}
              </div>
              {admissionYearError && (
                <p role="alert" className="shrink-0 px-1 text-[12px] font-semibold text-[var(--kn-status-danger)]">
                  {admissionYearError}
                </p>
              )}

              {/* 2. 大学検索＆選択（iOS Grouped List） */}
              <div className="flex-1 min-h-0 bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] flex flex-col overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-[var(--kn-border-subtle)] flex items-center gap-2 shrink-0">
                  <AppIcon
                    name="search"
                    className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0"
                  />
                  <input
                    id="signup-uni-search"
                    type="text"
                    value={uniQuery}
                    onChange={(e) => setUniQuery(e.target.value)}
                    placeholder="大学名・エリアで検索"
                    className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                  />
                  {uniQuery ? (
                    <button
                      type="button"
                      aria-label="検索をクリア"
                      onClick={() => setUniQuery('')}
                      className="w-9 h-9 -my-2 -mr-1.5 flex items-center justify-center rounded-full text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] kn-press shrink-0"
                    >
                      <AppIcon name="close" className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <span className="font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
                      全55校
                    </span>
                  )}
                </div>

                {visibleUnis.length === 0 ? (
                  <p className="flex-1 px-4 py-8 text-center text-[12px] text-[var(--kn-text-secondary)]">
                    一致する大学がありません
                  </p>
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-[var(--kn-border-subtle)]">
                    {visibleUnis.map((uMeta) => {
                      const isSel = uniSelected && selectedUniversity?.id === uMeta.id;
                      const dotColor = getUniversitySchoolColor(uMeta.id);
                      const campusSummary = `${uMeta.region} · ${uMeta.campusNames.slice(0, 2).join('・')}`;
                      return (
                        <button
                          key={uMeta.id}
                          type="button"
                          onClick={() => {
                            props.onChangeUni(uMeta.name);
                            props.onChangeEmail('');
                            setUniSelected(true);
                            setOtpSent(false);
                            setOtpVerified(false);
                            setOtp('');
                            setOtpDeliveryHint(null);
                            setOtpError(null);
                            if (admissionYear) {
                              props.onChangeYear(
                                deriveGradeFromAdmissionYear(Number(admissionYear), uMeta.name)
                              );
                            }
                          }}
                          className={`min-h-[44px] w-full px-4 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors kn-press ${
                            isSel
                              ? 'crayon-blue-badge'
                              : 'hover:bg-[var(--kn-surface-subtle)]'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                            />
                            <div className="min-w-0">
                              <div className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">
                                {uMeta.name}
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                                {campusSummary}
                              </div>
                            </div>
                          </div>
                          {isSel && (
                            <span className="text-[13px] font-bold text-[var(--kn-brand)] shrink-0">
                              ✓
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2 / 3: プロフィール設定（ニックネーム & アイコン/写真） */}
          {signupStep === 2 && (
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-2 space-y-3.5 anim-fade">
              <div className="px-0.5 space-y-1">
                <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--kn-text-primary)] leading-tight">
                  プロフィール設定
                </h1>
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--kn-text-secondary)]">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: getUniversitySchoolColor(props.uni) }}
                  />
                  <span className="font-num truncate">
                    {props.uni} ・ {admissionYear}年度入学
                  </span>
                </div>
              </div>

              {/* Nickname Card */}
              <div className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] px-4 py-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="signup-nickname-input"
                    className="text-[12px] font-bold text-[var(--kn-text-secondary)]"
                  >
                    ニックネーム
                  </label>
                  <span className="font-num text-[11px] text-[var(--kn-text-muted)]">
                    {props.nickname.trim().length} / 12
                  </span>
                </div>
                <input
                  id="signup-nickname-input"
                  type="text"
                  maxLength={12}
                  value={props.nickname}
                  onChange={(e) => {
                    props.onChangeNickname(e.target.value.slice(0, 12));
                    if (profileStepError) setProfileStepError(null);
                  }}
                  placeholder="ニックネームを入力"
                  className="kn-input w-full px-3.5 py-2.5 text-[14px] font-semibold rounded-[12px]"
                />
                <p className="text-[11px] text-[var(--kn-text-muted)] leading-relaxed">
                  匿名投稿では表示されません
                </p>
              </div>

              {/* Avatar / Photo Picker Card (Photo-first, then Basic 35 Icons with random initial pick) */}
              <div className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[var(--kn-text-secondary)]">
                    プロフィール画像
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
                    <button
                      type="button"
                      onClick={() => setProfileImageMode('photo')}
                      className={`min-h-[36px] px-3 py-1 kn-control text-[11px] font-bold transition-colors kn-press ${
                        profileImageMode === 'photo'
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      写真を選ぶ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileImageMode('doodle');
                        setHasChosenBasicIcon(true);
                        props.onSelectDoodle(Math.floor(Math.random() * DOODLE_LIST.length));
                      }}
                      className={`min-h-[36px] px-3 py-1 kn-control text-[11px] font-bold transition-colors kn-press ${
                        profileImageMode === 'doodle'
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      基本アイコン
                    </button>
                  </div>
                </div>

                {profileImageMode === 'photo' ? (
                  <div className="space-y-2.5">
                    <label className="w-full rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-dashed border-[var(--kn-border-strong)] p-4 flex items-center gap-3.5 cursor-pointer transition-colors">
                      {props.customPhotoUrl ? (
                        <UserAvatar
                          doodleIdx={props.doodleIdx}
                          customPhotoUrl={props.customPhotoUrl}
                          sizeClass="w-16 h-16"
                        />
                      ) : (
                        <span className="w-16 h-16 rounded-full bg-[var(--kn-surface)] flex items-center justify-center text-[var(--kn-status-success)] shrink-0 shadow-[var(--kn-shadow-xs)]">
                          <AppIcon name="camera" className="w-6 h-6" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">
                          {props.customPhotoUrl ? '写真を変更する' : 'ライブラリから写真を選ぶ'}
                        </div>
                      </div>
                      <input
                        ref={profilePhotoInputRef}
                        type="file"
                        accept={UNIVERSAL_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          const pickedFile = e.target.files?.[0];
                          e.target.value = '';
                          if (!pickedFile) return;
                          void openImagePreview(
                            pickedFile,
                            async (edited) => {
                              const file = edited[0] ?? pickedFile;
                              const avatarDataUrl = await processImageForUpload(file, 'avatar', 'standard')
                                .then((res) => blobToDataUrl(res.blob))
                                .catch(() => compressImageFileToDataUrl(file, 800).catch(() => ''));
                              if (avatarDataUrl) {
                                props.onUploadPhoto(avatarDataUrl);
                              } else {
                                props.onToast?.('画像を読み込めませんでした。別の写真を選んでください');
                              }
                            },
                            {
                              title: 'プロフィール写真の調整',
                              defaultAspect: '1:1',
                              allowAspectPresets: ['1:1', 'original'],
                              defaultMaxSide: 800,
                              maxSideCap: 800,
                              circleMask: true,
                            }
                          );
                        }}
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          doodleIdx={props.doodleIdx}
                          customPhotoUrl={null}
                          sizeClass="w-14 h-14"
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                            基本アイコン（全35種）
                          </div>
                          <div className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                            No.{(DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0]).no} {(DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0]).name}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                              onClick={() => {
                                setHasChosenBasicIcon(true);
                                props.onRollRandomDoodle();
                              }}
                        className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] kn-press shrink-0"
                      >
                        ランダム
                      </button>
                    </div>

                    <div className="max-h-[195px] overflow-y-auto no-scrollbar pr-0.5">
                      <div className="grid grid-cols-5 gap-1.5">
                        {DOODLE_LIST.map((d, idx) => {
                          const isSel = !props.customPhotoUrl && props.doodleIdx === idx;
                          return (
                            <button
                              key={d.no}
                              type="button"
                              onClick={() => {
                                setHasChosenBasicIcon(true);
                                props.onSelectDoodle(idx);
                              }}
                              className={`p-1 rounded-xl border flex flex-col items-center transition-colors kn-press ${
                                isSel
                                ? 'border-[var(--kn-brand)] border-[1.5px] bg-[var(--kn-surface)]'
                                  : 'border-transparent bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)]'
                              }`}
                            >
                              <UserAvatar doodleIdx={idx} sizeClass="w-9 h-9" />
                              <span
                                className={`font-num text-[11px] mt-0.5 ${
                                  isSel ? 'font-bold text-[var(--kn-brand)]' : 'text-[var(--kn-text-secondary)]'
                                }`}
                              >
                                No.{d.no}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {profileStepError && (
                <p role="alert" className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)]">
                  {profileStepError}
                </p>
              )}
            </div>
          )}

          {/* STEP 3 / 3: 大学メール認証 & パスワード設定 & 18歳以上同意 */}
          {signupStep === 3 && (
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-2 space-y-3.5 anim-fade">
              <div className="px-0.5 space-y-1">
                <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--kn-text-primary)] leading-tight">
                  {isFreshmanTrack ? '2027年度 新入生仮登録' : '大学メール認証'}
                </h1>
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--kn-text-secondary)]">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: getUniversitySchoolColor(props.uni) }}
                  />
                  <span className="font-num truncate">
                    {props.uni} ・ {isFreshmanTrack ? '2027年度入学（仮登録）' : `${admissionYear}年度入学`}
                  </span>
                </div>
              </div>

              {/* Apple Grouped Auth Form */}
              <div className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                {/* Row 1: Academic Email (or Personal Email for 2027 Freshman) + Send OTP */}
                <div className="px-4 py-3 space-y-1">
                  <label
                    htmlFor="signup-email-input"
                    className="block text-[11px] font-semibold text-[var(--kn-text-muted)]"
                  >
                    {isFreshmanTrack
                      ? 'メールアドレス（Gmail・iCloud等の個人メール可）'
                      : `大学メールアドレス（${universityDomain}）`}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="signup-email-input"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={props.email}
                      onBlur={() => {
                        const norm = props.email.trim().toLowerCase();
                        if (norm !== props.email) props.onChangeEmail(norm);
                      }}
                      onChange={(e) => {
                        props.onChangeEmail(e.target.value);
                        if (otpSent || otpVerified || otpError || otpDeliveryHint) {
                          setOtpSent(false);
                          setOtpVerified(false);
                          setOtp('');
                          setResendLeft(0);
                          setOtpDeliveryHint(null);
                          setOtpError(null);
                        }
                      }}
                      placeholder={isFreshmanTrack ? 'name@example.com' : `example${universityDomain}`}
                      className="min-w-0 flex-1 bg-transparent py-0.5 text-[14px] font-num text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={otpSending || resendLeft > 0}
                      onClick={() => void handleSendSignupOtp()}
                      className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] font-num text-[12px] font-bold shrink-0 disabled:opacity-45 kn-press"
                    >
                      {otpSending
                        ? '送信中...'
                        : resendLeft > 0
                          ? `再送(${resendLeft}s)`
                          : otpSent
                            ? '再送信'
                            : 'コード送信'}
                    </button>
                  </div>
                  {!isFreshmanTrack && !IS_DEMO_SEED_ENABLED && props.email.includes('@') && !isEmailExempt && !isValidAcademicEmail(props.email, props.uni) && (
                    <p className="pt-0.5 text-[11px] font-semibold text-[var(--kn-text-secondary)] break-words [word-break:normal]">
                      末尾 <span className="font-num font-bold">{universityDomain}</span> の学生メールを入力してください。
                    </p>
                  )}
                </div>

                {/* Row 2: OTP 6-digit + Paste + Verify */}
                <div className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="signup-otp-input"
                      className="text-[11px] font-semibold text-[var(--kn-text-muted)] inline-flex items-center gap-1.5"
                    >
                      <span>認証コード（{OTP_LENGTH}桁）</span>
                      {otpVerified && (
                        <span className="text-[var(--kn-status-success)] font-bold">✓ 認証済み</span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() => void tryClipboardAutoPaste()}
                      className="min-h-[36px] -my-2 px-1 text-[11px] font-semibold text-[var(--kn-link)] hover:underline inline-flex items-center gap-1 kn-press"
                    >
                      <AppIcon name="clipboard" className="w-3 h-3" />
                      <span>貼り付け</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="signup-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={OTP_LENGTH}
                      disabled={otpVerified}
                      value={otp}
                      onChange={(e) => {
                        const nextCode = e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
                        setOtp(nextCode);
                        setOtpVerified(false);
                        if (otpError) setOtpError(null);
                      }}
                      placeholder="000000"
                      className="min-w-0 flex-1 bg-transparent py-0.5 text-[16px] font-num tracking-[0.24em] font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="button"
                      disabled={otpVerifying || otpVerified || otp.length !== OTP_LENGTH}
                      onClick={() => void handleVerifySignupOtp()}
                      className={`min-h-[36px] px-3.5 py-1.5 kn-control text-[12px] font-bold shrink-0 disabled:opacity-45 kn-press ${
                        otpVerified
                          ? 'crayon-green-badge'
                          : otp.length === OTP_LENGTH
                            ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {otpVerified ? '完了' : otpVerifying ? '確認中...' : '確認'}
                    </button>
                  </div>
                </div>

                {/* Row 3: Password */}
                <div className="px-4 py-3 space-y-1">
                  <label
                    htmlFor="signup-password-input"
                    className="block text-[11px] font-semibold text-[var(--kn-text-muted)]"
                  >
                    パスワード設定（{MIN_PASSWORD_LENGTH}文字以上）
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="signup-password-input"
                      type={showSignupPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={signupPassword}
                      onChange={(e) => {
                        setSignupPassword(e.target.value);
                        if (signupError) setSignupError(null);
                      }}
                      placeholder="8文字以上のパスワードを設定"
                      className="min-w-0 flex-1 bg-transparent py-0.5 text-[15px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={showSignupPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                      onClick={() => setShowSignupPassword((v) => !v)}
                      className="w-9 h-9 -mr-1.5 flex items-center justify-center rounded-full text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] kn-press shrink-0"
                    >
                      <PasswordEyeIcon visible={showSignupPassword} />
                    </button>
                  </div>
                  {signupPassword.length > 0 && signupPassword.length < MIN_PASSWORD_LENGTH && (
                    <p className="pt-0.5 font-num text-[11px] font-medium text-[var(--kn-status-danger)]">
                      あと{MIN_PASSWORD_LENGTH - signupPassword.length}文字必要です
                    </p>
                  )}
                </div>
              </div>

              {otpDeliveryHint && (
                <p className="px-1 text-[12px] font-medium text-[var(--kn-status-success)]">
                  {otpDeliveryHint}
                </p>
              )}

              {otpError && (
                <div
                  role="alert"
                  className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)] space-y-1 break-words [word-break:normal] leading-relaxed"
                >
                  <div>{otpError}</div>
                  {cooldownDaysLeft !== null && (
                    <p className="text-[11px] font-normal text-[var(--kn-text-secondary)]">
                      退会後30日間は再登録できません
                    </p>
                  )}
                </div>
              )}

              <TurnstileWidget
                action="auth_otp"
                useLocalTestKey
                resetSignal={turnstileResetSignal}
                onToken={setTurnstileToken}
              />

              {isFreshmanTrack && (
                <div className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                      合格通知書・入学許可書（1枚）
                    </span>
                    {certImageDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setCertImageDataUrl(null);
                          setCertImageName(null);
                          setCertError(null);
                        }}
                        className="min-h-[36px] -my-2 px-1 text-[11px] font-semibold text-[var(--kn-status-danger)] hover:underline kn-press"
                      >
                        削除
                      </button>
                    )}
                  </div>
                  <p className="text-[12px] leading-relaxed text-[var(--kn-text-secondary)]">
                    {ADMISSION_CERT_UPLOAD_GUIDE_TEXT}
                  </p>
                  <label className="w-full rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-dashed border-[var(--kn-border-strong)] p-3.5 flex items-center gap-3 cursor-pointer transition-colors">
                    {certImageDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={certImageDataUrl}
                        alt="合格通知書プレビュー"
                        className="w-14 h-14 rounded-[10px] object-cover border border-[var(--kn-border-subtle)] shrink-0"
                      />
                    ) : (
                      <span className="w-12 h-12 rounded-[12px] bg-[var(--kn-surface)] flex items-center justify-center text-[var(--kn-brand)] shrink-0">
                        <AppIcon name="camera" className="w-5 h-5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                        {certImageDataUrl ? (certImageName || '画像を再選択する') : '合格通知書・入学許可書をアップロード'}
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-muted)]">
                        JPEG / PNG / WebP（非公開ストレージ・確認後即時削除）
                      </div>
                    </div>
                    <input
                      type="file"
                      accept={UNIVERSAL_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const pickedFile = e.target.files?.[0];
                        e.target.value = '';
                        if (!pickedFile) return;
                        setCertError(null);
                        void openImagePreview(
                          pickedFile,
                          async (edited) => {
                            const finalFile = edited[0] ?? pickedFile;
                            try {
                              const dataUrl = await compressImageFileToDataUrl(finalFile, 1920);
                              if (!dataUrl) throw new Error('EMPTY_CERT_DATA');
                              const mimeMatch = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
                              setCertImageDataUrl(dataUrl);
                              setCertImageMime(mimeMatch?.[1]?.toLowerCase() || 'image/jpeg');
                              setCertImageName(finalFile.name);
                            } catch {
                              setCertError('画像を読み込めませんでした。別の写真をお試しください。');
                            }
                          },
                          {
                            title: '画像の調整',
                            defaultAspect: 'original',
                            defaultMaxSide: 1920,
                          }
                        );
                      }}
                    />
                  </label>
                  {certError && (
                    <p role="alert" className="text-[12px] font-semibold text-[var(--kn-status-danger)]">
                      {certError}
                    </p>
                  )}
                </div>
              )}

              {/* Mandatory Unchecked 18+ & Legal Consent */}
              <div className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-card)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                <label className="px-4 py-3 flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[var(--kn-brand)] shrink-0 cursor-pointer"
                  />
                  <span className="text-[12px] font-semibold leading-snug text-[var(--kn-text-primary)]">
                    {isFreshmanTrack
                      ? '私は18歳以上であり、利用規約（2027年度新入生仮登録特則を含む）およびプライバシーポリシーに同意します'
                      : '私は18歳以上であり、利用規約およびプライバシーポリシーに同意します'}
                  </span>
                </label>
                <div className="px-4 py-1.5 flex items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-3 font-medium text-[var(--kn-text-secondary)]">
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('terms')}
                      className="min-h-[36px] inline-flex items-center hover:text-[var(--kn-text-primary)] kn-press"
                    >
                      利用規約
                    </button>
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('privacy')}
                      className="min-h-[36px] inline-flex items-center hover:text-[var(--kn-text-primary)] kn-press"
                    >
                      プライバシーポリシー
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPermModalOpen(true)}
                    className="min-h-[36px] inline-flex items-center font-semibold text-[var(--kn-link)] hover:underline kn-press"
                  >
                    端末権限設定 ›
                  </button>
                </div>
              </div>

              {signupError && (
                <p
                  role="alert"
                  className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)] break-words [word-break:normal] leading-relaxed"
                >
                  {signupError}
                </p>
              )}
            </div>
          )}
    </>
  );
}
