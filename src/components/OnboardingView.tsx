'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { DOODLE_LIST, UNIS, getGradeLabelsForUni } from '@/data/constants';
import { TOP30_UNIVERSITIES, findWaitlistedMasterUniversity, getUniversityMeta, searchTop30Universities } from '@/data/universities';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import type { LegalDocTab } from '@/data/legalDocuments';
import {
  checkRealOsPermissions,
  readClipboardOtp,
  requestRealOsPermission,
  type OsPermissionKey,
  type OsPermissionState,
} from '@/lib/native';
import {
  checkAccountDeletionCooldown,
  isExperimentalTestEmail,
  isMasterUniversityEmail,
  MASTER_UNIVERSITY_EMAIL,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SEC,
  recoverDeletedAccount,
  requestUniversityEmailOtp,
  submitUniversityUpdateRequest,
  verifyUniversityEmailOtp,
} from '@/lib/komanaviService';
import { LegalCenterModal } from '@/components/LegalCenterModal';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { TurnstileWidget, isTurnstileConfigured } from '@/components/TurnstileWidget';
import { UniversityLogo } from '@/components/UniversityLogo';
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { AccountRoleMode, UniversityName } from '@/types/komanavi';

interface OnboardingViewProps {
  uni: UniversityName;
  email: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  nickname: string;
  faculty: string;
  year: string;
  accountRoleMode?: AccountRoleMode;
  onChangeAccountRoleMode?: (mode: AccountRoleMode) => void;
  permPush: boolean;
  permLocation: boolean;
  permClipboard: boolean;
  permCamera: boolean;
  permCalendar: boolean;
  onChangeUni: (u: UniversityName) => void;
  onChangeEmail: (e: string) => void;
  onSelectDoodle: (idx: number) => void;
  onRollRandomDoodle: () => void;
  onUploadPhoto: (dataUrl: string) => void;
  onChangeNickname: (v: string) => void;
  onChangeFaculty: (v: string) => void;
  onChangeYear: (v: string) => void;
  onTogglePush: () => void;
  onToggleLocation: () => void;
  onToggleClipboard: () => void;
  onToggleCamera: () => void;
  onToggleCalendar: () => void;
  onComplete: () => void;
  onDemoSkip: () => void;
  onToast: (msg: string) => void;
}

export function OnboardingView(props: OnboardingViewProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [uniQuery, setUniQuery] = useState('');
  const [requestedWaitlist, setRequestedWaitlist] = useState<string | null>(null);
  const [legalAgreed, setLegalAgreed] = useState(true);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);

  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [cooldownDaysLeft, setCooldownDaysLeft] = useState<number | null>(null);
  const [otpDeliveryHint, setOtpDeliveryHint] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [resendLeft, setResendLeft] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = setTimeout(() => setResendLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendLeft]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [osPermStates, setOsPermStates] = useState<Record<OsPermissionKey, OsPermissionState>>({
    location: 'prompt',
    push: 'prompt',
    camera: 'prompt',
    clipboard: 'prompt',
    calendar: 'granted',
  });
  const [requestingPerm, setRequestingPerm] = useState<OsPermissionKey | null>(null);

  useOverlayLock(step > 1, () => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1)), { blockSwipe: false });
  useOverlayLock(pickerOpen, () => setPickerOpen(false));
  useOverlayLock(Boolean(legalModalTab), () => setLegalModalTab(null));

  const setAppPermValue = useCallback(
    (k: OsPermissionKey, allow: boolean) => {
      const current =
        k === 'location'
          ? props.permLocation
          : k === 'push'
            ? props.permPush
            : k === 'calendar'
              ? props.permCalendar
              : k === 'clipboard'
                ? props.permClipboard
                : props.permCamera;
      if (current === allow) return;
      if (k === 'location') props.onToggleLocation();
      else if (k === 'push') props.onTogglePush();
      else if (k === 'calendar') props.onToggleCalendar();
      else if (k === 'clipboard') props.onToggleClipboard();
      else props.onToggleCamera();
    },
    [props]
  );

  useEffect(() => {
    if (step !== 4) return;
    let cancelled = false;
    void checkRealOsPermissions().then((states) => {
      if (cancelled) return;
      setOsPermStates(states);
      if (states.location === 'denied' && props.permLocation) props.onToggleLocation();
      if (states.push === 'denied' && props.permPush) props.onTogglePush();
      if (states.location === 'granted' && !props.permLocation) props.onToggleLocation();
      if (states.push === 'granted' && !props.permPush) props.onTogglePush();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const uniMeta = getUniversityMeta(props.uni);
  const uniInfo = UNIS[props.uni] ?? {
    id: uniMeta.id,
    domain: uniMeta.domain,
    mono: uniMeta.mono,
    logoPath: uniMeta.logoPath ?? '',
  };
  const searching = uniQuery.trim().length > 0;
  const visibleUnis = searching ? searchTop30Universities(uniQuery) : TOP30_UNIVERSITIES;
  const curDoodle = DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0];
  const gradeOptions = getGradeLabelsForUni(props.uni);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') props.onUploadPhoto(ev.target.result);
    };
    reader.readAsDataURL(file);
  };

  const handleNextFromStep1 = () => {
    if (!legalAgreed) {
      props.onToast('利用規約・プライバシー・著作権ポリシーに同意してください');
      return;
    }
    setStep(2);
  };

  const verifyCodeFast = async (codeToVerify: string) => {
    const digits = codeToVerify.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (digits.length !== OTP_LENGTH) {
      setOtpError(`${OTP_LENGTH}桁の認証コードを入力してください。`);
      return;
    }
    if (otpVerifying) return;
    setOtpVerifying(true);
    setOtpError(null);
    const verifyRes = await verifyUniversityEmailOtp(props.email.trim(), digits);
    setOtpVerifying(false);
    if (!verifyRes.ok) {
      setOtpVerified(false);
      setOtpError(verifyRes.error ?? '認証コードが違います。もう一度ご確認ください。');
      return;
    }
    setOtpVerified(true);
    props.onToast('認証コードが確認されました。「次へ」を押して進んでください');
  };

  const tryClipboardAutoPaste = async () => {
    const res = await readClipboardOtp();
    if (res.ok && res.code) {
      const digits = res.code.replace(/\D/g, '').slice(0, OTP_LENGTH);
      setOtp(digits);
      setOtpVerified(false);
      setOtpError(null);
      props.onToast(`認証コード「${digits}」を貼り付けました`);
    } else if (res.ok) {
      props.onToast(`${OTP_LENGTH}桁コードをコピーしてから貼り付けてください`);
    } else if (res.error) {
      props.onToast(res.error);
    }
  };

  const handleResendOtp = async () => {
    if (!props.email.includes('@') || otpSending || resendLeft > 0) return;
    setOtpSending(true);
    setOtpVerified(false);
    setOtpError(null);
    const res = await requestUniversityEmailOtp(props.email.trim(), props.uni, turnstileToken);
    setOtpSending(false);
    if (!res.ok) {
      setOtpError(res.error ?? '認証メールの送信に失敗しました。');
      return;
    }
    setOtpSent(true);
    setResendLeft(OTP_RESEND_COOLDOWN_SEC);
    setOtp('');
    setOtpDeliveryHint(
      res.mode === 'master'
        ? `マスターメール (${MASTER_UNIVERSITY_EMAIL}) 全大学対応モード · ${OTP_LENGTH}桁コードで認証できます`
        : res.mode === 'demo'
          ? '確認コードを送信しました'
          : `${props.email.trim()} 宛に${OTP_LENGTH}桁コードを送信しました`
    );
    props.onToast('認証コードを再送信しました');
  };

  const handleVerifyStep2 = async () => {
    if (!props.email.includes('@')) {
      setOtpError('大学メールアドレスを入力してください。');
      return;
    }
    if (otpVerified) {
      setStep(3);
      return;
    }
    if (!otpSent) {
      if (otpSending) return;
      // Optimistic UI: immediately reveal the 6-digit code entry view without waiting for network
      setOtpSent(true);
      setOtpVerified(false);
      setResendLeft(OTP_RESEND_COOLDOWN_SEC);
      setOtpError(null);
      setCooldownDaysLeft(null);
      setOtpSending(true);
      setOtpDeliveryHint(`${props.email.trim()} 宛に${OTP_LENGTH}桁コードを送信しました`);

      const cd = await checkAccountDeletionCooldown(props.email.trim());
      if (cd.blocked) {
        setOtpSending(false);
        setCooldownDaysLeft(cd.daysLeft ?? 30);
        setOtpError(`退会後30日間は新規再登録できません（残り${cd.daysLeft ?? 30}日）。既存アカウントを復旧する場合は下のボタンを押してください。`);
        return;
      }
      const res = await requestUniversityEmailOtp(props.email.trim(), props.uni, turnstileToken);
      setOtpSending(false);
      if (!res.ok) {
        setOtpError(res.error ?? '認証メールの送信に失敗しました。');
        return;
      }
      setOtpDeliveryHint(
        res.mode === 'master'
          ? `マスターメール (${MASTER_UNIVERSITY_EMAIL}) 全大学対応モード · ${OTP_LENGTH}桁コードで認証できます`
          : res.mode === 'demo'
            ? '確認コードを送信しました'
            : `${props.email.trim()} 宛に${OTP_LENGTH}桁コードを送信しました`
      );
      return;
    }
    await verifyCodeFast(otp);
  };

  const handleAutofillDemo = () => {
    props.onChangeEmail(`student${uniInfo.domain}`);
    setOtpSent(true);
    setOtp('202704');
    setOtpDeliveryHint('');
  };

  const getPermGranted = (k: OsPermissionKey): boolean => {
    if (k === 'location') return props.permLocation;
    if (k === 'push') return props.permPush;
    if (k === 'calendar') return props.permCalendar;
    if (k === 'clipboard') return props.permClipboard;
    return props.permCamera;
  };

  const handleDirectPermissionToggle = async (k: OsPermissionKey) => {
    const appEnabled = getPermGranted(k);
    const osState = osPermStates[k];

    if (k === 'calendar') {
      setAppPermValue('calendar', !appEnabled);
      return;
    }

    // If OS already granted permission, toggling simply switches app preference cleanly without re-prompting OS
    if (osState === 'granted') {
      setAppPermValue(k, !appEnabled);
      return;
    }

    // Otherwise invoke the real OS/browser dialog directly in 1 tap (no double popup!)
    setRequestingPerm(k);
    const res = await requestRealOsPermission(k);
    setRequestingPerm(null);
    setOsPermStates((prev) => ({ ...prev, [k]: res.state }));
    setAppPermValue(k, res.granted);
    if (!res.granted && res.message) {
      props.onToast(res.message);
    } else if (res.granted) {
      props.onToast('端末権限を許可しました');
    }
  };

  return (
    <div className="h-full flex flex-col justify-between px-4 py-3 bg-[#FFFFFF] anim-fade">
      {/* Top Bar & Progress */}
      <div className="shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-baseline gap-2">
            <span className="text-[18.5px] font-bold tracking-tight text-[#111111]">コマナビ</span>
            <span className="font-num text-[10px] font-bold text-[#71717A] komanavi-step-label">STEP {step} / 4</span>
          </div>
          <div className="flex items-center gap-1.5">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1))}
                className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111] smooth-tap"
              >
                ‹ 戻る
              </button>
            )}
            
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5">
          {[1, 2, 3, 4].map((s) => (
            <div
              key={s}
              className={`h-1 flex-1 rounded-full transition-[transform,background-color] duration-300 ${
                s <= step ? 'bg-[#111111] komanavi-step-active' : 'bg-[#E4E4E7] komanavi-step-idle'
              }`}
            />
          ))}
        </div>
      </div>

      {/* STEP 1: Full-Height 30 Featured Universities (Zero Scroll, Larger Design-First Cards + Real Logos) */}
      {step === 1 && (
        <div className="flex-1 min-h-0 flex flex-col justify-between py-2.5 anim-fade">
          <div className="shrink-0 space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="text-[17.5px] font-bold tracking-tight text-[#111111]">大学を選択</h1>
              <span className="font-num text-[10.5px] font-semibold text-[#71717A]">人気・主要30校</span>
            </div>
            <div className="relative">
              <input
                type="text"
                value={uniQuery}
                onChange={(e) => {
                  setUniQuery(e.target.value);
                  setRequestedWaitlist(null);
                }}
                placeholder="大学名・エリアで絞り込み 例: 東京 / 早稲田 / 関西"
                className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12px] text-[#111111] placeholder:text-[#71717A]/70 focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] transition"
              />
              {uniQuery && (
                <button
                  type="button"
                  onClick={() => setUniQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#71717A]"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {visibleUnis.length === 0 ? (
            (() => {
              const waitlisted = findWaitlistedMasterUniversity(uniQuery);
              const targetLabel = waitlisted ? waitlisted.name : uniQuery.trim();
              return (
                <div className="flex-1 flex flex-col items-center justify-center p-5 my-2 rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] text-center space-y-3 anim-pop">
                  <div className="w-11 h-11 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center text-[#111111]">
                    <AppIcon name="school" className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[14px] font-bold text-[#111111]">
                      「{targetLabel}」はアップデート予定です
                    </div>
                    {waitlisted ? (
                      <div className="mt-1.5 space-y-1.5">
                        <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] font-num text-[9.5px] font-bold text-[#111111]">
                          事前登録済 · {waitlisted.domain} · GPA {waitlisted.gpaScale}制
                        </span>
                        <p className="text-[11px] text-[#71717A] leading-relaxed">
                          先行30校の安定運用後、リクエストが一定数に達した事前登録大学から順次開放します · 現在 38/50票。
                        </p>
                      </div>
                    ) : (
                      <p className="text-[11.5px] text-[#71717A] mt-1 leading-relaxed">
                        現在は人気・主要30校から順次対応しています。ご希望の大学をリクエストいただくと次回拡大の優先候補に追加されます。
                      </p>
                    )}
                  </div>
                  {requestedWaitlist === targetLabel ? (
                    <span className="text-[11.5px] font-semibold text-[#111111]">
                      ✓ アップデート要望を受け付けました
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setRequestedWaitlist(targetLabel);
                        void submitUniversityUpdateRequest(targetLabel);
                        props.onToast(`「${targetLabel}」の対応リクエストを送信しました`);
                      }}
                      className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                    >
                      対応リクエストを送る
                    </button>
                  )}
                </div>
              );
            })()
          ) : (
            <div
              className={`my-2 grid grid-cols-3 gap-1.5 ${
                searching ? 'content-start flex-1' : 'flex-1 auto-rows-fr'
              }`}
            >
              {visibleUnis.map((uMeta) => {
                const u = uMeta.name;
                const isSel = props.uni === u;
                return (
                  <button
                    key={uMeta.id}
                    type="button"
                    onClick={() => {
                      props.onChangeUni(u);
                      if (!isMasterUniversityEmail(props.email)) {
                        props.onChangeEmail('');
                      }
                      setOtpSent(false);
                      setOtpDeliveryHint(null);
                      setOtpError(null);
                    }}
                    title={u}
                    className={`px-2 py-1.5 rounded-2xl text-left flex items-center gap-2 min-h-[42px] smooth-tap ${
                      isSel
                        ? 'border-[1.5px] border-[#111111] bg-[#FFFFFF] font-bold text-[#111111] shadow-[0_3px_10px_-3px_rgba(17,17,17,0.16)] komanavi-uni-selected'
                        : 'border border-[#E4E4E7] bg-[#F4F4F5]/75 font-semibold text-[#111111]/90 hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <UniversityLogo uni={u} sizeClass="w-6 h-6 sm:w-7 sm:h-7 rounded-lg" />
                    <span className="text-[11px] sm:text-[11.5px] leading-tight truncate">{uMeta.shortName}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="shrink-0 px-3 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
              <input
                type="checkbox"
                checked={legalAgreed}
                onChange={(e) => setLegalAgreed(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#111111] shrink-0 rounded"
              />
              <span className="text-[10px] text-[#111111] truncate">利用規約・プライバシー・著作権に同意</span>
            </label>
            <button
              type="button"
              onClick={() => setLegalModalTab('terms')}
              className="text-[10px] font-bold text-[#111111] underline underline-offset-2 shrink-0"
            >
              規約確認 ›
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: University Email Verification (Real OTP Dispatch + autoComplete one-time-code + Clipboard Auto-Paste) */}
      {step === 2 && (
        <div className="flex-1 pt-5 anim-fade space-y-4 overflow-y-auto no-scrollbar">
          <div>
            <h1 className="text-[19px] font-bold tracking-tight text-[#111111]">大学メール認証</h1>
          </div>

          <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <UniversityLogo uni={props.uni} sizeClass="w-9 h-9" />
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-[#111111] truncate">{props.uni}</div>
                <div className="font-num text-[10.5px] text-[#71717A] truncate">{uniInfo.domain}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111] shrink-0"
            >
              変更
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#71717A] mb-1.5">
              大学メールアドレス · {uniInfo.domain}
            </label>
            <input
              type="email"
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
              placeholder={`example${uniInfo.domain}`}
              className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-num text-[#111111] placeholder:text-[#71717A]/60 focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] transition"
            />
            {props.email.includes('@') &&
              !isMasterUniversityEmail(props.email) &&
              !isExperimentalTestEmail(props.email) &&
              !props.email.toLowerCase().includes('.ac.jp') &&
              !props.email.toLowerCase().includes('.edu') && (
                <div className="mt-1.5 text-[10.5px] text-[#92400E] bg-[#FEF9C3]/70 border border-[#FDE047] rounded-xl px-2.5 py-1.5">
                  大学の学生メールアドレス（末尾 <span className="font-num font-bold">{uniInfo.domain}</span> や <span className="font-num">.ac.jp</span>）をご入力ください。
                </div>
              )}
            {isMasterUniversityEmail(props.email) && (
              <div className="mt-2 p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 anim-fade">
                <span className="text-[10.5px] font-bold text-[#111111]">
                  マスターメール認識（全大学対応）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOtpError(null);
                    setOtpSent(true);
                    setOtp('202704');
                    setOtpVerified(true);
                    props.onToast('マスターメール認証が完了しました。「次へ」で進めます');
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold shrink-0 smooth-tap"
                >
                  マスターキーで認証 ›
                </button>
              </div>
            )}
          </div>

          {isTurnstileConfigured() && !otpSent && (
            <TurnstileWidget
              action="auth_otp"
              theme="light"
              onToken={setTurnstileToken}
            />
          )}

          {otpDeliveryHint && (
            <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#111111]">
              {otpDeliveryHint}
            </div>
          )}

          {otpSent && (
            <div className="space-y-2 anim-pop">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-semibold text-[#111111]">認証コード · {OTP_LENGTH}桁</label>
                <button
                  type="button"
                  onClick={() => void tryClipboardAutoPaste()}
                  className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] inline-flex items-center gap-1 smooth-tap"
                >
                  <AppIcon name="clipboard" className="w-3 h-3" />
                  <span>貼り付け</span>
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={OTP_LENGTH}
                value={otp}
                disabled={otpVerifying || otpVerified}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
                  setOtp(digits);
                  setOtpVerified(false);
                  if (otpError) setOtpError(null);
                }}
                placeholder={`${OTP_LENGTH}桁コードを入力`}
                className={`w-full bg-[#F4F4F5] border rounded-2xl px-3.5 py-2.5 text-[15px] font-num font-bold tracking-widest focus:outline-none focus:bg-[#FFFFFF] transition ${
                  otpError ? 'border-[#EF4444]' : otpVerified ? 'border-[#10B981]' : 'border-[#111111]'
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                {otpVerifying ? (
                  <span className="text-[11px] font-semibold text-[#10B981]">認証コードを確認中...</span>
                ) : otpVerified ? (
                  <span className="text-[11px] font-bold text-[#10B981]">✓ 認証完了（「次へ」を押してください）</span>
                ) : (
                  <span className="text-[10.5px] text-[#71717A]">コード入力後に下の「認証」を押してください</span>
                )}
                {!otpVerified && (
                  <button
                    type="button"
                    disabled={otpSending || resendLeft > 0}
                    onClick={() => void handleResendOtp()}
                    className="text-[11px] font-semibold text-[#71717A] hover:text-[#111111] underline underline-offset-2 disabled:opacity-40 disabled:no-underline font-num"
                  >
                    {otpSending ? '送信中...' : resendLeft > 0 ? `再送信まで ${resendLeft}秒` : '再送信'}
                  </button>
                )}
              </div>
            </div>
          )}

          {otpError && (
            <div
              role="alert"
              className="px-3 py-2.5 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-[11.5px] font-bold text-[#EF4444] space-y-2 anim-pop"
            >
              <div>{otpError}</div>
              {cooldownDaysLeft !== null && (
                <button
                  type="button"
                  onClick={async () => {
                    await recoverDeletedAccount(props.email.trim());
                    setCooldownDaysLeft(null);
                    setOtpError(null);
                    props.onToast('アカウントを復旧しました。認証コードを送信してください');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                >
                  アカウントを復旧して続ける
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 3: Profile Setup (No Placeholder Sample Nickname + Region-Aware 年生/回生) */}
      {step === 3 && (
        <div className="flex-1 pt-4 anim-fade overflow-y-auto no-scrollbar">
          <h1 className="text-[19px] font-bold tracking-tight text-[#111111]">プロフィール設定</h1>
          <p className="text-[12px] text-[#71717A] mt-1">
            お名前や普段お使いのニックネームを設定してください。
          </p>

          <div className="mt-3.5 p-4 rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] flex flex-col items-center">
            <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-20 h-20" />
            <div className="mt-2 font-num text-[11px] font-medium text-[#71717A]">
              {props.customPhotoUrl ? 'アップロード写真 · 案内はNo.01雲が担当' : `No.${curDoodle.no} ${curDoodle.name}`}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={props.onRollRandomDoodle}
                className="px-3 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[11px] font-semibold smooth-tap"
              >
                ランダム
              </button>
              <button
                type="button"
                onClick={() => setPickerOpen(!pickerOpen)}
                className={`px-3 py-1.5 rounded-full border text-[11px] font-semibold smooth-tap ${
                  pickerOpen ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                }`}
              >
                アバター一覧 {pickerOpen ? '∧' : '∨'}
              </button>
              <label className="px-3 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[11px] font-semibold cursor-pointer smooth-tap">
                写真アップロード
                <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
              </label>
            </div>

            {pickerOpen && (
              <div className="mt-3 pt-3 border-t border-[#E4E4E7] w-full max-h-[180px] overflow-y-auto no-scrollbar pr-0.5 anim-pop">
                <div className="grid grid-cols-5 gap-1.5">
                  {DOODLE_LIST.map((d, idx) => {
                    const isSel = !props.customPhotoUrl && props.doodleIdx === idx;
                    return (
                      <button
                        key={d.no}
                        type="button"
                        onClick={() => props.onSelectDoodle(idx)}
                        className={`p-1 rounded-xl border flex flex-col items-center smooth-tap ${
                          isSel ? 'border-[#111111] border-[1.5px] bg-[#FFFFFF]' : 'border-[#E4E4E7] bg-[#FAFAFA] hover:bg-[#FFFFFF]'
                        }`}
                      >
                        <UserAvatar doodleIdx={idx} sizeClass="w-9 h-9" />
                        <span className={`font-num text-[8px] mt-0.5 ${isSel ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                          No.{d.no}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="mt-3.5 space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#71717A] mb-1">ニックネーム</label>
              <input
                type="text"
                maxLength={12}
                value={props.nickname}
                onChange={(e) => {
                  props.onChangeNickname(e.target.value);
                  if (nicknameError) setNicknameError(null);
                }}
                placeholder="お名前または普段のニックネームを入力"
                className={`w-full bg-[#F4F4F5] border rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold placeholder:text-[#71717A]/70 focus:outline-none focus:bg-[#FFFFFF] ${
                  nicknameError ? 'border-[#EF4444]' : 'border-[#E4E4E7] focus:border-[#111111]'
                }`}
              />
              {nicknameError && (
                <p role="alert" className="text-[11px] font-bold text-[#EF4444] mt-1">
                  {nicknameError}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#71717A] mb-1">学部</label>
                <select
                  value={props.faculty}
                  onChange={(e) => {
                    props.onChangeFaculty(e.target.value);
                    if (nicknameError) setNicknameError(null);
                  }}
                  className={`w-full bg-[#F4F4F5] border rounded-2xl px-3 py-2.5 text-[12.5px] font-semibold focus:outline-none focus:bg-[#FFFFFF] ${
                    !props.faculty && nicknameError ? 'border-[#EF4444]' : 'border-[#E4E4E7]'
                  } ${!props.faculty ? 'text-[#71717A]' : 'text-[#111111]'}`}
                >
                  <option value="" disabled hidden>
                    選択してください
                  </option>
                  {getFacultiesForUniversity(props.uni).map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#71717A] mb-1">
                  {uniMeta.region === '関西' ? '回生' : '学年'}
                </label>
                <select
                  value={props.year}
                  onChange={(e) => {
                    props.onChangeYear(e.target.value);
                    if (nicknameError) setNicknameError(null);
                  }}
                  className={`w-full bg-[#F4F4F5] border rounded-2xl px-3 py-2.5 text-[12.5px] font-semibold focus:outline-none focus:bg-[#FFFFFF] ${
                    !props.year && nicknameError ? 'border-[#EF4444]' : 'border-[#E4E4E7]'
                  } ${!props.year ? 'text-[#71717A]' : 'text-[#111111]'}`}
                >
                  <option value="" disabled hidden>
                    選択してください
                  </option>
                  {gradeOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {props.onChangeAccountRoleMode && (
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#111111]">利用区分（登録後の変更は再認証が必要です）</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'student' as const, label: '在学生（キャンパス・コマ友）' },
                    { id: 'obog' as const, label: 'OB・OG（卒業生キャリア）' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => props.onChangeAccountRoleMode?.(r.id)}
                      className={`py-2 px-2.5 rounded-xl border text-[10.5px] font-bold transition ${
                        (props.accountRoleMode ?? 'student') === r.id
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-[#71717A] leading-snug">
                  安全保護のため、在学生とOB・OGの学内コミュニティ・募集区分は完全に分離されます。
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 4: Direct 1-Tap Native/OS Permission Setup (No redundant app pre-popup) */}
      {step === 4 && (
        <div className="flex-1 pt-5 anim-fade overflow-y-auto no-scrollbar">
          <div>
            <h1 className="text-[19px] font-bold tracking-tight text-[#111111]">アプリ権限設定</h1>
            <p className="text-[11.5px] text-[#71717A] mt-0.5 leading-snug">
              タップすると端末・ブラウザの許可画面が直接開きます（OS権限が不要な項目は1タップで有効化）
            </p>
          </div>

          <div className="mt-4 space-y-2">
            {[
              {
                key: 'location' as const,
                title: '位置情報 · キャンパス公開スペース',
                desc: '利用中のみ学内エリア・現在地を判定',
                granted: props.permLocation && osPermStates.location === 'granted',
                osState: osPermStates.location,
              },
              {
                key: 'push' as const,
                title: 'プッシュ & 1限15分前アラーム',
                desc: '休講・DM・1限開始前通知',
                granted: props.permPush && osPermStates.push === 'granted',
                osState: osPermStates.push,
              },
              {
                key: 'calendar' as const,
                title: 'OSカレンダー連携 (.ics)',
                desc: '時間割・試験日程を端末カレンダーへ出力（追加権限不要）',
                granted: props.permCalendar,
                osState: 'granted' as OsPermissionState,
              },
              {
                key: 'clipboard' as const,
                title: 'クリップボード読取',
                desc: '認証コード自動貼付時にのみ利用',
                granted: props.permClipboard && osPermStates.clipboard === 'granted',
                osState: osPermStates.clipboard,
              },
              {
                key: 'camera' as const,
                title: 'カメラ・写真選択',
                desc: '時間割読取・アイコン画像（ファイル選択時は権限ポップアップ不要）',
                granted: props.permCamera || osPermStates.camera === 'granted',
                osState: osPermStates.camera,
              },
            ].map((item) => {
              const isBusy = requestingPerm === item.key;
              const isDenied = item.osState === 'denied';
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDirectPermissionToggle(item.key)}
                  className="w-full text-left p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-3 hover:border-[#111111] disabled:opacity-60 smooth-tap"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-bold text-[#111111] truncate">{item.title}</span>
                      {item.granted && <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />}
                    </div>
                    <div className="text-[10.5px] text-[#71717A] mt-0.5">{item.desc}</div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 transition ${
                      isDenied
                        ? 'bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#EF4444]'
                        : item.granted
                          ? 'bg-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    {isBusy
                      ? '確認中...'
                      : isDenied
                        ? '端末設定で拒否'
                        : item.granted
                          ? '許可済'
                          : '許可する'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => setLegalModalTab('privacy')}
              className="text-[11px] font-semibold text-[#71717A] hover:text-[#111111] underline underline-offset-4"
            >
              個人情報保護方針・詳細 ›
            </button>
          </div>
        </div>
      )}

      {/* Bottom Primary CTA */}
      <div className="pt-2 shrink-0">
        {step === 1 && (
          <button
            type="button"
            onClick={handleNextFromStep1}
            className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold smooth-tap"
          >
            {props.uni} で次へ進む ›
          </button>
        )}
        {step === 2 && (
          <button
            type="button"
            disabled={otpVerifying}
            onClick={handleVerifyStep2}
            className="w-full py-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold disabled:opacity-50 smooth-tap"
          >
            {!otpSent ? '認証コードを送信' : otpVerified ? '次へ ›' : otpVerifying ? '認証中...' : '認証'}
          </button>
        )}
        {step === 3 && (
          <button
            type="button"
            onClick={() => {
              if (!props.nickname.trim()) {
                setNicknameError('お名前またはニックネームを入力してください');
                return;
              }
              if (!props.faculty) {
                setNicknameError('学部を選択してください');
                return;
              }
              if (!props.year) {
                setNicknameError(uniMeta.region === '関西' ? '回生を選択してください' : '学年を選択してください');
                return;
              }
              setNicknameError(null);
              setStep(4);
            }}
            className="w-full py-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold smooth-tap"
          >
            次へ · 権限設定 ›
          </button>
        )}
        {step === 4 && (
          <button
            type="button"
            onClick={props.onComplete}
            className="w-full py-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold smooth-tap"
          >
            コマナビをはじめる
          </button>
        )}
      </div>

      {legalModalTab && (
        <LegalCenterModal
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
          onSubmitTakedown={() => props.onToast('法務窓口へ受付しました')}
        />
      )}
    </div>
  );
}
