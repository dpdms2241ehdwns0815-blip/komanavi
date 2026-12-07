'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DOODLE_LIST, getGradeLabelsForUni } from '@/data/constants';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { ONBOARDING_FEATURED_UNIVERSITIES, getOnboardingUniversities, getSupportedUniversity } from '@/data/universities';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import type { LegalDocTab } from '@/data/legalDocuments';
import {
  checkRealOsPermissions,
  openNativeAppSettings,
  readClipboardOtp,
  requestAllSignupPermissions,
  requestRealOsPermission,
  subscribeForegroundResume,
  type OsPermissionKey,
  type OsPermissionState,
} from '@/lib/native';
import {
  checkAccountDeletionCooldown,
  isValidAcademicEmail,
  isMasterUniversityEmail,
  MASTER_UNIVERSITY_EMAIL,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SEC,
  recoverDeletedAccount,
  requestUniversityEmailOtp,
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
  permStorage?: boolean;
  permClipboard: boolean;
  permCamera: boolean;
  permMicrophone?: boolean;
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
  onToggleStorage?: () => void;
  onToggleClipboard: () => void;
  onToggleCamera: () => void;
  onToggleMicrophone?: () => void;
  onToggleCalendar: () => void;
  onSetPermission?: (key: OsPermissionKey, allow: boolean) => void;
  onComplete: () => void;
  onToast: (msg: string) => void;
}

export function OnboardingView(props: OnboardingViewProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [uniQuery, setUniQuery] = useState('');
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
    storage: 'prompt',
    camera: 'prompt',
    microphone: 'prompt',
    clipboard: 'prompt',
    calendar: 'granted',
  });
  const [requestingPerm, setRequestingPerm] = useState<OsPermissionKey | 'all' | null>(null);
  const autoRequestedStep4Ref = useRef(false);

  useOverlayLock(step > 1, () => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1)), { blockSwipe: false });
  useOverlayLock(pickerOpen, () => setPickerOpen(false));
  useOverlayLock(Boolean(legalModalTab), () => setLegalModalTab(null));

  const setAppPermValue = useCallback(
    (k: OsPermissionKey, allow: boolean) => {
      if (props.onSetPermission) {
        props.onSetPermission(k, allow);
        return;
      }
      const current =
        k === 'location'
          ? props.permLocation
          : k === 'push'
            ? props.permPush
            : k === 'storage'
              ? Boolean(props.permStorage)
              : k === 'microphone'
                ? Boolean(props.permMicrophone)
                : k === 'calendar'
                  ? props.permCalendar
                  : k === 'clipboard'
                    ? props.permClipboard
                    : props.permCamera;
      if (current === allow) return;
      if (k === 'location') props.onToggleLocation();
      else if (k === 'push') props.onTogglePush();
      else if (k === 'storage') props.onToggleStorage?.();
      else if (k === 'microphone') props.onToggleMicrophone?.();
      else if (k === 'calendar') props.onToggleCalendar();
      else if (k === 'clipboard') props.onToggleClipboard();
      else props.onToggleCamera();
    },
    [props]
  );

  const syncOsStatesToApp = useCallback(
    (states: Record<OsPermissionKey, OsPermissionState>) => {
      for (const key of ['push', 'storage', 'location', 'camera', 'microphone'] as const) {
        if (states[key] === 'granted') {
          setAppPermValue(key, true);
        } else if (states[key] === 'denied') {
          setAppPermValue(key, false);
        }
      }
    },
    [setAppPermValue]
  );

  const runBatchPermissionRequest = useCallback(async () => {
    setRequestingPerm('all');
    try {
      const states = await requestAllSignupPermissions();
      setOsPermStates(states);
      syncOsStatesToApp(states);
    } finally {
      setRequestingPerm(null);
    }
  }, [syncOsStatesToApp]);

  useEffect(() => {
    if (step !== 4) {
      autoRequestedStep4Ref.current = false;
      return;
    }
    let cancelled = false;
    if (!autoRequestedStep4Ref.current) {
      autoRequestedStep4Ref.current = true;
      setRequestingPerm('all');
      void requestAllSignupPermissions()
        .then((states) => {
          if (cancelled) return;
          setOsPermStates(states);
          syncOsStatesToApp(states);
        })
        .finally(() => {
          if (!cancelled) setRequestingPerm(null);
        });
    } else {
      void checkRealOsPermissions().then((states) => {
        if (cancelled) return;
        setOsPermStates(states);
        syncOsStatesToApp(states);
      });
    }

    const unsubResume = subscribeForegroundResume(() => {
      void checkRealOsPermissions().then((states) => {
        if (cancelled) return;
        setOsPermStates(states);
        syncOsStatesToApp(states);
      });
    });

    return () => {
      cancelled = true;
      unsubResume();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const selectedUniversity = getSupportedUniversity(props.uni);
  const universityDomain = selectedUniversity?.domain ?? '';
  const visibleUnis = getOnboardingUniversities(uniQuery);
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
    if (!selectedUniversity) {
      props.onToast('対応大学を選択してください');
      return;
    }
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
    props.onChangeEmail(`qa.student${universityDomain}`);
    setOtpSent(true);
    setOtp('202704');
    setOtpVerified(true);
    setOtpError(null);
    setOtpDeliveryHint('QAモック検証モードで認証をスキップしました。「次へ」で進めます');
    props.onToast('QA検証モード: メール認証をスキップしました');
  };

  const getPermGranted = (k: OsPermissionKey): boolean => {
    if (k === 'location') return props.permLocation;
    if (k === 'push') return props.permPush;
    if (k === 'storage') return Boolean(props.permStorage);
    if (k === 'microphone') return Boolean(props.permMicrophone);
    if (k === 'calendar') return props.permCalendar;
    if (k === 'clipboard') return props.permClipboard;
    return props.permCamera;
  };

  const handleDirectPermissionToggle = async (k: OsPermissionKey) => {
    if (requestingPerm) return;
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

    if (osState === 'denied') {
      const opened = await openNativeAppSettings();
      if (opened) {
        props.onToast('端末の設定画面から権限をオンにしてお戻りください');
        return;
      }
    }

    // Otherwise invoke the real OS/browser dialog directly in 1 tap (no double popup!)
    setRequestingPerm(k);
    const res = await requestRealOsPermission(k).finally(() => setRequestingPerm(null));
    setOsPermStates((prev) => ({ ...prev, [k]: res.state }));
    setAppPermValue(k, res.granted);
    if (!res.granted && res.message) {
      props.onToast(res.message);
    } else if (res.granted) {
      props.onToast('端末権限を許可しました');
    }
  };

  return (
    <div className="h-full flex flex-col justify-between px-4 py-3.5 bg-surface-card anim-fade">
      {/* Top Bar & Progress */}
      <div className="shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-brand-serif text-lg font-bold tracking-tight text-ink-primary">コマナビ</span>
            <span className="font-num text-[11px] font-semibold px-2 py-0.5 rounded-full bg-brand-soft text-brand-ink komanavi-step-label">
              {step} / 4
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1))}
                className="px-2.5 py-1 rounded-full bg-surface-subtle border border-line-subtle text-xs font-semibold text-ink-primary inline-flex items-center gap-0.5 smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-3.5 h-3.5" />
                <span>戻る</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          {[1, 2, 3, 4].map((s) => (
            <div
              key={s}
              className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                s <= step ? 'bg-brand komanavi-step-active' : 'bg-line-subtle komanavi-step-idle'
              }`}
            />
          ))}
        </div>
      </div>

      {/* STEP 1: University selection */}
      {step === 1 && (
        <div className="flex-1 min-h-0 flex flex-col justify-between py-3 anim-fade">
          <div className="shrink-0 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="text-lg font-bold tracking-tight text-ink-primary">大学を選択</h1>
              <span className="font-num text-xs font-medium text-ink-secondary">主要 {ONBOARDING_FEATURED_UNIVERSITIES.length}校</span>
            </div>
            <div className="relative">
              <AppIcon name="search" className="w-4 h-4 text-ink-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={uniQuery}
                onChange={(e) => setUniQuery(e.target.value)}
                placeholder="大学名・エリアで絞り込み（例: 早稲田 / 関西）"
                className="w-full bg-surface-subtle border border-line-subtle rounded-2xl pl-9 pr-9 py-2.5 text-sm text-ink-primary placeholder:text-ink-secondary/75 focus:outline-none focus:bg-surface-card focus:border-brand transition-colors"
              />
              {uniQuery && (
                <button
                  type="button"
                  aria-label="検索をクリア"
                  onClick={() => setUniQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-secondary hover:text-ink-primary"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {visibleUnis.length === 0 ? (
            <p className="my-2 flex-1 px-4 py-6 text-center text-xs text-ink-secondary">
              該当する大学が見つかりませんでした
            </p>
          ) : (
            <div className="my-2.5 grid min-h-0 flex-1 grid-cols-3 content-start gap-2 overflow-y-auto no-scrollbar">
              {visibleUnis.map((uMeta) => {
                const u = uMeta.name;
                const isSel = selectedUniversity?.id === uMeta.id;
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
                    className={`px-2 py-2 rounded-2xl text-left flex items-center gap-2 min-h-[44px] transition-colors smooth-tap ${
                      isSel
                        ? 'border-[1.5px] border-brand bg-brand-soft font-bold text-ink-primary shadow-sm komanavi-uni-selected'
                        : 'border border-line-subtle bg-surface-subtle/60 font-semibold text-ink-primary hover:bg-surface-card'
                    }`}
                  >
                    <UniversityLogo uni={u} sizeClass="w-6 h-6 sm:w-7 sm:h-7 rounded-lg" />
                    <span className="text-[11px] sm:text-xs leading-tight truncate">{uMeta.shortName}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="shrink-0 px-3 py-2.5 rounded-2xl bg-surface-subtle border border-line-subtle flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
              <input
                type="checkbox"
                checked={legalAgreed}
                onChange={(e) => setLegalAgreed(e.target.checked)}
                className="w-4 h-4 accent-[#111111] shrink-0 rounded"
              />
              <span className="text-xs text-ink-primary truncate">利用規約・プライバシーに同意</span>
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
        <div className="flex-1 pt-5 anim-fade space-y-5 overflow-y-auto no-scrollbar">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111111]">大学メール認証</h1>
            <p className="text-[12.5px] text-[#71717A] mt-0.5">
              在籍大学を確認し、学生メールで本人認証します
            </p>
          </div>

          <div className="p-3.5 rounded-[20px] bg-[#FAF9F6] flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <UniversityLogo uni={props.uni} sizeClass="w-10 h-10" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-bold text-[#111111] truncate">{props.uni}</div>
                <div className="font-num text-[11px] text-[#71717A] truncate">{universityDomain}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-3 py-1.5 rounded-full bg-[#FFFFFF] shadow-xs text-[11px] font-semibold text-[#111111] shrink-0 smooth-tap"
            >
              変更
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11.5px] font-semibold text-[#71717A]">
              大学メールアドレス · {universityDomain}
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
              placeholder={`example${universityDomain}`}
              className="w-full bg-[#F4F4F5] rounded-[16px] px-4 py-3 text-[13.5px] font-num text-[#111111] placeholder:text-[#71717A]/60 focus:outline-none focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] transition"
            />
            {props.email.includes('@') &&
              !isValidAcademicEmail(props.email, props.uni) && (
                <div className="mt-1.5 text-[11px] font-medium text-[#92400E] bg-[#FEF9C3]/75 rounded-[12px] px-3 py-2">
                  大学の学生メールアドレス（末尾 <span className="font-num font-bold">{universityDomain}</span>）をご入力ください。
                </div>
              )}
            {isMasterUniversityEmail(props.email) && (
              <div className="mt-2 p-3 rounded-[16px] bg-[#FAF9F6] flex items-center justify-between gap-2 anim-fade">
                <span className="text-[11px] font-bold text-[#111111]">
                  マスターメール認識（対応大学共通）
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
                  className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
                >
                  マスターキーで認証 ›
                </button>
              </div>
            )}
            {IS_DEMO_SEED_ENABLED && !otpVerified && (
              <div className="mt-2 p-3 rounded-[16px] bg-[#ECFDF5] flex items-center justify-between gap-2 anim-fade">
                <span className="text-[11px] font-bold text-[#065F46]">
                  QA検証ビルド · メール認証をスキップ可
                </span>
                <button
                  type="button"
                  onClick={handleAutofillDemo}
                  className="px-3 py-1.5 rounded-full bg-[#059669] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
                >
                  QA即認証 ›
                </button>
              </div>
            )}
          </div>

          {isTurnstileConfigured() && !otpSent && !isMasterUniversityEmail(props.email) && (
            <TurnstileWidget
              action="auth_otp"
              theme="light"
              onToken={setTurnstileToken}
            />
          )}

          {otpDeliveryHint && (
            <div className="px-3.5 py-2.5 rounded-[14px] bg-[#FAF9F6] text-[11px] text-[#3F3F46]">
              {otpDeliveryHint}
            </div>
          )}

          {otpSent && (
            <div className="space-y-2 anim-pop">
              <div className="flex items-center justify-between">
                <label className="block text-[11.5px] font-semibold text-[#111111]">認証コード · {OTP_LENGTH}桁</label>
                <button
                  type="button"
                  onClick={() => void tryClipboardAutoPaste()}
                  className="px-3 py-1 rounded-full bg-[#F4F4F5] hover:bg-[#EAEAEF] text-[10.5px] font-semibold text-[#111111] inline-flex items-center gap-1 smooth-tap"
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
                className={`w-full bg-[#F4F4F5] rounded-[16px] px-4 py-3 text-[16px] font-num font-bold tracking-[0.2em] focus:outline-none focus:bg-[#FFFFFF] transition ${
                  otpError
                    ? 'ring-[1.5px] ring-[#EF4444]'
                    : otpVerified
                      ? 'ring-[1.5px] ring-[#10B981] bg-[#ECFDF5]/40'
                      : 'focus:ring-[1.5px] focus:ring-[#111111]'
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                {otpVerifying ? (
                  <span className="text-[11px] font-semibold text-[#10B981]">認証コードを確認中...</span>
                ) : otpVerified ? (
                  <span className="text-[11px] font-bold text-[#059669]">✓ 認証完了（「次へ」を押してください）</span>
                ) : (
                  <span className="text-[11px] text-[#71717A]">コード入力後に下の「認証」を押してください</span>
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
              className="px-3.5 py-2.5 rounded-[14px] bg-[#FEF2F2] text-[11.5px] font-bold text-[#DC2626] space-y-2 anim-pop"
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
                  className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                >
                  アカウントを復旧して続ける
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 3: Profile Setup (Apple Profile Setup Style) */}
      {step === 3 && (
        <div className="flex-1 pt-4 anim-fade overflow-y-auto no-scrollbar">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111111]">プロフィール設定</h1>
          <p className="text-[12.5px] text-[#71717A] mt-0.5">
            お名前や普段お使いのニックネームを設定してください
          </p>

          <div className="mt-4 p-5 rounded-[24px] bg-[#FAF9F6] flex flex-col items-center">
            <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-[84px] h-[84px]" />
            <div className="mt-2.5 font-num text-[11.5px] font-semibold text-[#71717A]">
              {props.customPhotoUrl ? 'アップロード写真 · 案内はNo.01雲が担当' : `No.${curDoodle.no} ${curDoodle.name}`}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={props.onRollRandomDoodle}
                className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] shadow-xs text-[#111111] text-[11.5px] font-semibold smooth-tap"
              >
                ランダム
              </button>
              <button
                type="button"
                onClick={() => setPickerOpen(!pickerOpen)}
                className={`px-3.5 py-1.5 rounded-full text-[11.5px] font-semibold smooth-tap transition ${
                  pickerOpen ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] shadow-xs text-[#111111]'
                }`}
              >
                アバター一覧 {pickerOpen ? '∧' : '∨'}
              </button>
              <label className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] shadow-xs text-[#111111] text-[11.5px] font-semibold cursor-pointer smooth-tap">
                写真を選択
                <input type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
              </label>
            </div>

            {pickerOpen && (
              <div className="mt-3.5 pt-3.5 border-t border-black/[0.06] w-full max-h-[180px] overflow-y-auto no-scrollbar pr-0.5 anim-pop">
                <div className="grid grid-cols-5 gap-1.5">
                  {DOODLE_LIST.map((d, idx) => {
                    const isSel = !props.customPhotoUrl && props.doodleIdx === idx;
                    return (
                      <button
                        key={d.no}
                        type="button"
                        onClick={() => props.onSelectDoodle(idx)}
                        className={`p-1.5 rounded-[14px] flex flex-col items-center smooth-tap transition ${
                          isSel ? 'bg-[#FFFFFF] ring-[1.5px] ring-[#111111] shadow-xs' : 'bg-[#FFFFFF]/70 hover:bg-[#FFFFFF]'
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

          <div className="mt-4 space-y-3.5">
            <div>
              <label className="block text-[11.5px] font-semibold text-[#71717A] mb-1">ニックネーム</label>
              <input
                type="text"
                maxLength={12}
                value={props.nickname}
                onChange={(e) => {
                  props.onChangeNickname(e.target.value);
                  if (nicknameError) setNicknameError(null);
                }}
                placeholder="お名前または普段のニックネームを入力"
                className={`w-full bg-[#F4F4F5] rounded-[16px] px-4 py-3 text-[13.5px] font-semibold text-[#111111] placeholder:text-[#71717A]/70 focus:outline-none focus:bg-[#FFFFFF] transition ${
                  nicknameError ? 'ring-[1.5px] ring-[#EF4444]' : 'focus:ring-[1.5px] focus:ring-[#111111]'
                }`}
              />
              {nicknameError && (
                <p role="alert" className="text-[11px] font-bold text-[#EF4444] mt-1">
                  {nicknameError}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11.5px] font-semibold text-[#71717A] mb-1">学部</label>
                <select
                  value={props.faculty}
                  onChange={(e) => {
                    props.onChangeFaculty(e.target.value);
                    if (nicknameError) setNicknameError(null);
                  }}
                  className={`w-full bg-[#F4F4F5] rounded-[16px] px-3.5 py-3 text-[13px] font-semibold focus:outline-none focus:bg-[#FFFFFF] transition ${
                    !props.faculty && nicknameError ? 'ring-[1.5px] ring-[#EF4444]' : 'focus:ring-[1.5px] focus:ring-[#111111]'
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
                <label className="block text-[11.5px] font-semibold text-[#71717A] mb-1">
                  {selectedUniversity?.region === '関西' ? '回生' : '学年'}
                </label>
                <select
                  value={props.year}
                  onChange={(e) => {
                    props.onChangeYear(e.target.value);
                    if (nicknameError) setNicknameError(null);
                  }}
                  className={`w-full bg-[#F4F4F5] rounded-[16px] px-3.5 py-3 text-[13px] font-semibold focus:outline-none focus:bg-[#FFFFFF] transition ${
                    !props.year && nicknameError ? 'ring-[1.5px] ring-[#EF4444]' : 'focus:ring-[1.5px] focus:ring-[#111111]'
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
              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[#71717A]">利用区分</span>
                  <span className="text-[10.5px] text-[#A1A1AA]">後から変更するには再認証が必要です</span>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-[16px] bg-[#F4F4F5]">
                  {[
                    { id: 'student' as const, label: '在学生' },
                    { id: 'obog' as const, label: 'OB・OG（卒業生）' },
                  ].map((r) => {
                    const active = (props.accountRoleMode ?? 'student') === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => props.onChangeAccountRoleMode?.(r.id)}
                        className={`py-2.5 px-3 rounded-[12px] text-[12px] font-bold transition ${
                          active
                            ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                            : 'text-[#71717A] hover:text-[#111111]'
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 4: Direct Native/OS Permission Setup (Apple Settings Grouped Inset List) */}
      {step === 4 && (
        <div className="flex-1 pt-4 anim-fade overflow-y-auto no-scrollbar">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111111]">アプリ権限設定</h1>
              <p className="text-[12.5px] text-[#71717A] mt-0.5 leading-snug">
                {requestingPerm === 'all'
                  ? '端末権限を確認しています...'
                  : '休講通知や写真保存に使う権限を許可してください'}
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(requestingPerm)}
              onClick={() => void runBatchPermissionRequest()}
              className="px-3.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
            >
              {requestingPerm === 'all' ? '確認中...' : 'まとめて許可'}
            </button>
          </div>

          <div className="mt-4 rounded-[22px] bg-[#FAF9F6] divide-y divide-black/[0.06] overflow-hidden">
            {[
              {
                key: 'push' as const,
                icon: 'bell' as const,
                title: '通知',
                desc: '休講・DM・1限開始前通知',
                granted: props.permPush && osPermStates.push === 'granted',
                osState: osPermStates.push,
              },
              {
                key: 'storage' as const,
                icon: 'image' as const,
                title: 'ストレージ・写真',
                desc: '時間割画像・ノート・プロフィール写真の読込と保存',
                granted: Boolean(props.permStorage ?? osPermStates.storage === 'granted') && osPermStates.storage === 'granted',
                osState: osPermStates.storage,
              },
              {
                key: 'location' as const,
                icon: 'pin' as const,
                title: '位置情報',
                desc: '利用中のみ学内エリア・現在地を判定',
                granted: props.permLocation && osPermStates.location === 'granted',
                osState: osPermStates.location,
              },
              {
                key: 'camera' as const,
                icon: 'camera' as const,
                title: 'カメラ',
                desc: 'QR友だち読取・時間割の撮影',
                granted: props.permCamera && osPermStates.camera === 'granted',
                osState: osPermStates.camera,
              },
              {
                key: 'microphone' as const,
                icon: 'mic' as const,
                title: 'マイク',
                desc: 'コマ友のボイス自己紹介録音',
                granted: Boolean(props.permMicrophone ?? osPermStates.microphone === 'granted') && osPermStates.microphone === 'granted',
                osState: osPermStates.microphone,
              },
              {
                key: 'calendar' as const,
                icon: 'calendar' as const,
                title: 'カレンダー連携',
                desc: '時間割をカレンダーに出力',
                granted: props.permCalendar,
                osState: 'granted' as OsPermissionState,
              },
            ].map((item) => {
              const isBusy = requestingPerm === item.key || requestingPerm === 'all';
              const isDenied = item.osState === 'denied';
              return (
                <button
                  key={item.key}
                  type="button"
                  role="switch"
                  aria-checked={item.granted}
                  disabled={isBusy}
                  onClick={() => void handleDirectPermissionToggle(item.key)}
                  className="w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F4F4F5]/70 disabled:opacity-60 transition smooth-tap"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-[10px] bg-[#FFFFFF] shadow-xs flex items-center justify-center shrink-0 text-[#111111]">
                      <AppIcon name={item.icon} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-bold text-[#111111] truncate">{item.title}</div>
                      <div className="text-[11px] text-[#71717A] mt-0.5 truncate">{item.desc}</div>
                    </div>
                  </div>
                  {isDenied ? (
                    <span className="px-2.5 py-1 rounded-full bg-[#FEF2F2] text-[#DC2626] text-[10.5px] font-bold shrink-0">
                      設定で許可
                    </span>
                  ) : (
                    <span
                      className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${
                        item.granted ? 'bg-[#10B981]' : 'bg-[#E4E4E7]'
                      }`}
                    >
                      <span
                        className={`w-[22px] h-[22px] rounded-full bg-[#FFFFFF] shadow-[0_1px_3px_rgba(0,0,0,0.18)] transition-transform ${
                          item.granted ? 'translate-x-[18px]' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            {(['push', 'storage', 'location', 'camera', 'microphone'] as const).some((k) => osPermStates[k] === 'denied') ? (
              <button
                type="button"
                onClick={() => {
                  void openNativeAppSettings().then((opened) => {
                    if (!opened) props.onToast('端末またはブラウザの設定から権限を許可してください');
                  });
                }}
                className="text-xs font-bold text-ink-primary underline underline-offset-4 inline-flex items-center gap-0.5"
              >
                <span>端末の設定を開く</span>
                <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setLegalModalTab('privacy')}
              className="text-xs font-semibold text-ink-secondary hover:text-ink-primary underline underline-offset-4 inline-flex items-center gap-0.5"
            >
              <span>プライバシー方針</span>
              <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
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
            className="w-full py-3.5 rounded-2xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1 smooth-tap"
          >
            <span>{props.uni} で次へ</span>
            <AppIcon name="chevronRight" className="w-4 h-4" />
          </button>
        )}
        {step === 2 && (
          <button
            type="button"
            disabled={otpVerifying}
            onClick={handleVerifyStep2}
            className="w-full py-3.5 rounded-2xl bg-brand hover:bg-brand-hover text-white text-sm font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1 smooth-tap"
          >
            <span>{!otpSent ? '認証コードを送信' : otpVerified ? '次へ' : otpVerifying ? '認証中...' : '認証する'}</span>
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
                setNicknameError(selectedUniversity?.region === '関西' ? '回生を選択してください' : '学年を選択してください');
                return;
              }
              setNicknameError(null);
              setStep(4);
            }}
            className="w-full py-3.5 rounded-2xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1 smooth-tap"
          >
            <span>次へ（権限設定）</span>
            <AppIcon name="chevronRight" className="w-4 h-4" />
          </button>
        )}
        {step === 4 && (
          <button
            type="button"
            onClick={props.onComplete}
            className="w-full py-3.5 rounded-2xl bg-brand hover:bg-brand-hover text-white text-sm font-bold smooth-tap"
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
