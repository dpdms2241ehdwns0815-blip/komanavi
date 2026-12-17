'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Capacitor } from '@capacitor/core';
import {
  ADMISSION_YEAR_OPTIONS,
  deriveGradeFromAdmissionYear,
  getOnboardingUniversities,
  getSupportedUniversity,
  getUniversitySchoolColor,
} from '@/data/universities';
import type { LegalDocTab } from '@/data/legalDocuments';
import {
  checkRealOsPermissions,
  openNativeAppSettings,
  readClipboardOtp,
  requestAllSignupPermissions,
  requestRealOsPermission,
  type OsPermissionKey,
  type OsPermissionState,
} from '@/lib/native';
import {
  checkAccountDeletionCooldown,
  confirmUniversityPasswordReset,
  isDeletionCooldownExemptEmail,
  isValidAcademicEmail,
  MIN_PASSWORD_LENGTH,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SEC,
  requestUniversityEmailOtp,
  requestUniversityPasswordReset,
  setUniversityAccountPassword,
  signInWithUniversityPassword,
  submitRemoteTakedownReport,
  verifyUniversityEmailOtp,
} from '@/lib/komanaviService';
import { LegalCenterModal } from '@/components/LegalCenterModal';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { TurnstileWidget, isTurnstileConfigured } from '@/components/TurnstileWidget';
import { DOODLE_LIST } from '@/data/constants';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { processImageForUpload } from '@/lib/media/imageProcessor';
import { blobToDataUrl } from '@/lib/media/mediaUploadClient';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import {
  ADMISSION_CERT_UPLOAD_GUIDE_TEXT,
  PROVISIONAL_INTAKE_YEAR,
  requestFreshmanPersonalOtp,
  submitFreshmanAdmissionSignup,
  verifyFreshmanPersonalOtp,
} from '@/lib/freshmanAdmission';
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
  onLoginSuccess?: () => void;
  onToast: (msg: string) => void;
  initialAuthMode?: 'login' | 'signup';
  initialSignupStep?: 1 | 2 | 3;
  initialUniPreselected?: boolean;
  initialAdmissionYear?: number;
  authPrefillSeq?: number;
  onRequestGuestMode?: () => void;
}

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

export function OnboardingView(props: OnboardingViewProps) {
  const {
    initialAuthMode,
    initialSignupStep,
    initialUniPreselected,
    initialAdmissionYear,
    authPrefillSeq,
    onChangeNickname,
  } = props;
  const [authMode, setAuthMode] = useState<'login' | 'signup'>(initialAuthMode ?? 'login');
  useSystemBarOverride(
    authMode === 'login',
    { topColor: '#FFFFFF', bottomColor: '#FFFFFF' },
    { topColor: '#141720', bottomColor: '#141720' }
  );
  const [signupStep, setSignupStep] = useState<1 | 2 | 3>(initialSignupStep ?? 1);
  const [signupTrack, setSignupTrack] = useState<'current_student' | 'freshman_2027'>('current_student');
  const [certImageDataUrl, setCertImageDataUrl] = useState<string | null>(null);
  const [certImageMime, setCertImageMime] = useState<string>('image/jpeg');
  const [certImageName, setCertImageName] = useState<string | null>(null);
  const [certError, setCertError] = useState<string | null>(null);
  const isFreshmanTrack = signupTrack === 'freshman_2027';
  const [profileStepError, setProfileStepError] = useState<string | null>(null);
  const [profileImageMode, setProfileImageMode] = useState<'photo' | 'doodle'>('photo');
  const [hasChosenBasicIcon, setHasChosenBasicIcon] = useState(false);
  const [defaultIconNoticeIdx, setDefaultIconNoticeIdx] = useState<number | null>(null);
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => props.onToast?.(msg));

  // Login state
  const [loginEmail, setLoginEmail] = useState(props.email);
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Password reset modal state (in-app 6-digit OTP + new password)
  const [forgotPwOpen, setForgotPwOpen] = useState(false);
  const [forgotPwEmail, setForgotPwEmail] = useState('');
  const [forgotPwSending, setForgotPwSending] = useState(false);
  const [forgotPwError, setForgotPwError] = useState<string | null>(null);
  const [forgotPwSent, setForgotPwSent] = useState(false);
  const [forgotPwDeliveryMode, setForgotPwDeliveryMode] = useState<'edge-resend' | 'supabase-auth' | 'demo'>('edge-resend');
  const [forgotPwCode, setForgotPwCode] = useState('');
  const [forgotPwNewPassword, setForgotPwNewPassword] = useState('');
  const [forgotPwConfirmPassword, setForgotPwConfirmPassword] = useState('');
  const [showForgotPwNewPassword, setShowForgotPwNewPassword] = useState(false);
  const [forgotPwConfirming, setForgotPwConfirming] = useState(false);
  const [forgotPwResendLeft, setForgotPwResendLeft] = useState(0);
  const [forgotPwTurnstileToken, setForgotPwTurnstileToken] = useState<string | null>(null);

  // Signup Step 1 state (Admission Year & University)
  const [otpVerifiedPopupOpen, setOtpVerifiedPopupOpen] = useState(false);
  const [admissionYear, setAdmissionYear] = useState<string>(props.initialAdmissionYear ? String(props.initialAdmissionYear) : '');
  const [admissionYearError, setAdmissionYearError] = useState<string | null>(null);
  const [uniSelected, setUniSelected] = useState(Boolean(props.initialUniPreselected));
  const [uniQuery, setUniQuery] = useState('');

  useEffect(() => {
    if (!authPrefillSeq) return;
    if (initialAuthMode) setAuthMode(initialAuthMode);
    if (initialSignupStep) setSignupStep(initialSignupStep);
    if (initialAuthMode === 'signup' && initialSignupStep === 2) {
      onChangeNickname('');
      setHasChosenBasicIcon(false);
    }
    if (typeof initialUniPreselected === 'boolean') setUniSelected(initialUniPreselected);
    if (initialAdmissionYear) setAdmissionYear(String(initialAdmissionYear));
  }, [
    authPrefillSeq,
    initialAuthMode,
    initialSignupStep,
    initialUniPreselected,
    initialAdmissionYear,
    onChangeNickname,
  ]);

  // Signup Step 2 state (OTP Verification & Password & 18+ Consent)
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [completingSignup, setCompletingSignup] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);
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
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [forgotPwTurnstileResetSignal, setForgotPwTurnstileResetSignal] = useState(0);

  // Native OS Permissions helper state (available via optional drawer & auto-prompted on native completion)
  const [permModalOpen, setPermModalOpen] = useState(false);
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

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = setTimeout(() => setResendLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendLeft]);

  useEffect(() => {
    if (forgotPwResendLeft <= 0) return;
    const t = setTimeout(() => setForgotPwResendLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [forgotPwResendLeft]);

  const [isEmailExempt, setIsEmailExempt] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void isDeletionCooldownExemptEmail(props.email).then((exempt) => {
      if (!cancelled) setIsEmailExempt(exempt);
    });
    return () => {
      cancelled = true;
    };
  }, [props.email]);

  useOverlayLock(
    authMode === 'signup',
    () => {
      if (signupStep === 3) {
        setSignupStep(2);
      } else if (signupStep === 2) {
        setSignupStep(1);
      } else {
        setAuthMode('login');
      }
    },
    { blockSwipe: false }
  );
  useOverlayLock(forgotPwOpen, () => setForgotPwOpen(false));
  useOverlayLock(permModalOpen, () => setPermModalOpen(false));
  useOverlayLock(Boolean(legalModalTab), () => setLegalModalTab(null));
  useOverlayLock(otpVerifiedPopupOpen, () => setOtpVerifiedPopupOpen(false));
  useOverlayLock(defaultIconNoticeIdx !== null, () => setDefaultIconNoticeIdx(null));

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
    if (!permModalOpen) return;
    let cancelled = false;
    void checkRealOsPermissions().then((states) => {
      if (cancelled) return;
      setOsPermStates(states);
      syncOsStatesToApp(states);
    });
    return () => {
      cancelled = true;
    };
  }, [permModalOpen, syncOsStatesToApp]);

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
    if (osState === 'granted') {
      setAppPermValue(k, !appEnabled);
      return;
    }
    if (osState === 'denied') {
      const opened = await openNativeAppSettings();
      if (opened) {
        props.onToast('端末の設定から許可をオンにして戻ってください');
        return;
      }
    }

    setRequestingPerm(k);
    const res = await requestRealOsPermission(k).finally(() => setRequestingPerm(null));
    setOsPermStates((prev) => ({ ...prev, [k]: res.state }));
    setAppPermValue(k, res.granted);
    if (!res.granted && res.message) {
      props.onToast(res.message);
    }
  };

  const selectedUniversity = getSupportedUniversity(props.uni);
  const universityDomain = selectedUniversity?.domain ?? '';
  const visibleUnis = getOnboardingUniversities(uniQuery);
  const isSearchingUni = Boolean(uniQuery.trim());
  const parsedAdmissionYear = isFreshmanTrack ? PROVISIONAL_INTAKE_YEAR : Number(admissionYear);
  const hasValidAdmissionSelection =
    (isFreshmanTrack || ADMISSION_YEAR_OPTIONS.some((year) => year === parsedAdmissionYear)) &&
    uniSelected &&
    Boolean(selectedUniversity);

  // Login submit
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginLoading) return;
    if (isTurnstileConfigured() && !turnstileToken) {
      setLoginError('セキュリティ確認を完了してください');
      return;
    }
    setLoginError(null);
    setLoginLoading(true);
    const cleanEmail = loginEmail.trim().toLowerCase();
    const res = await signInWithUniversityPassword(cleanEmail, loginPassword, turnstileToken);
    setLoginLoading(false);
    if (!res.ok) {
      // Turnstile tokens are single-use; auto-reset immediately so retry has a fresh token
      if (isTurnstileConfigured()) {
        setTurnstileToken(null);
        setTurnstileResetSignal((n) => n + 1);
      }
      setLoginError(res.error ?? 'ログインできませんでした');
      return;
    }
    props.onChangeEmail(cleanEmail);
    if (props.onLoginSuccess) {
      props.onLoginSuccess();
    } else {
      props.onComplete();
    }
  };

  // Password reset submit (Step 1: Send 6-digit code, Step 2: Verify code & apply new password)
  const triggerSendPasswordResetCode = async () => {
    if (forgotPwSending || forgotPwResendLeft > 0) return;
    if (isTurnstileConfigured() && !forgotPwTurnstileToken) {
      setForgotPwError('セキュリティ確認を完了してください');
      return;
    }
    setForgotPwError(null);
    setForgotPwSending(true);
    const res = await requestUniversityPasswordReset(forgotPwEmail, forgotPwTurnstileToken);
    setForgotPwSending(false);
    if (!res.ok) {
      if (isTurnstileConfigured()) {
        setForgotPwTurnstileToken(null);
        setForgotPwTurnstileResetSignal((n) => n + 1);
      }
      setForgotPwError(res.error ?? '再設定メールを送れませんでした');
      return;
    }
    setForgotPwDeliveryMode(res.mode ?? 'edge-resend');
    setForgotPwSent(true);
    setForgotPwResendLeft(OTP_RESEND_COOLDOWN_SEC);
    if (isTurnstileConfigured()) {
      setForgotPwTurnstileToken(null);
      setForgotPwTurnstileResetSignal((n) => n + 1);
    }
    props.onToast('登録済みのメールアドレスに確認コードを送りました');
  };

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotPwSent) {
      await handleConfirmPasswordReset();
      return;
    }
    await triggerSendPasswordResetCode();
  };

  const handleConfirmPasswordReset = async () => {
    if (forgotPwConfirming) return;
    const cleanEmail = forgotPwEmail.trim().toLowerCase();
    const digits = forgotPwCode.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (digits.length !== OTP_LENGTH) {
      setForgotPwError(`${OTP_LENGTH}桁の確認コードを入力してください。`);
      return;
    }
    if (forgotPwNewPassword.length < MIN_PASSWORD_LENGTH) {
      setForgotPwError(`新しいパスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
      return;
    }
    if (forgotPwNewPassword !== forgotPwConfirmPassword) {
      setForgotPwError('確認用の新しいパスワードが一致しません。');
      return;
    }

    setForgotPwError(null);
    setForgotPwConfirming(true);
    const resetRes = await confirmUniversityPasswordReset({
      email: cleanEmail,
      code: digits,
      newPassword: forgotPwNewPassword,
      mode: forgotPwDeliveryMode,
    });
    if (!resetRes.ok) {
      setForgotPwConfirming(false);
      setForgotPwError(resetRes.error ?? 'パスワードを変更できませんでした');
      return;
    }

    const loginRes = await signInWithUniversityPassword(cleanEmail, forgotPwNewPassword);
    setForgotPwConfirming(false);
    setForgotPwOpen(false);
    setLoginEmail(cleanEmail);
    setLoginPassword('');
    props.onChangeEmail(cleanEmail);

    if (loginRes.ok) {
      if (props.onLoginSuccess) {
        props.onLoginSuccess();
      } else {
        props.onComplete();
      }
      return;
    }

    props.onToast('パスワードを変更しました。新しいパスワードでログインしてください');
  };

  // Signup Step 1 -> Step 2
  const handleProceedToStep2 = () => {
    if (!hasValidAdmissionSelection) {
      setAdmissionYearError('入学年度と大学を選択してください。');
      return;
    }
    setAdmissionYearError(null);
    if (!selectedUniversity) return;
    const derivedGrade = deriveGradeFromAdmissionYear(parsedAdmissionYear, selectedUniversity.name);
    props.onChangeNickname('');
    setHasChosenBasicIcon(false);
    props.onChangeYear(derivedGrade);
    setSignupStep(2);
  };

  const handleProceedFromProfile = () => {
    if (!hasValidAdmissionSelection) {
      setSignupStep(1);
      setAdmissionYearError('入学年度と大学を選択してください。');
      props.onToast('入学年度と大学を選択してください。');
      return;
    }
    if (!props.nickname.trim()) {
      setProfileStepError('ニックネームを入力してください');
      return;
    }
    if (!props.customPhotoUrl && !hasChosenBasicIcon) {
      const randomIconIdx = Math.floor(Math.random() * DOODLE_LIST.length);
      props.onSelectDoodle(randomIconIdx);
      setDefaultIconNoticeIdx(randomIconIdx);
      return;
    }
    setProfileStepError(null);
    setSignupStep(3);
  };

  // Signup Step 2 OTP send
  const sendingOtpRef = useRef(false);
  const handleSendSignupOtp = async () => {
    if (sendingOtpRef.current || otpSending || resendLeft > 0) return;
    sendingOtpRef.current = true;
    try {
      await sendSignupOtp();
    } catch {
      setOtpError('確認コードを送れませんでした');
      setTurnstileToken(null);
      setTurnstileResetSignal(n => n + 1);
    } finally {
      sendingOtpRef.current = false;
      setOtpSending(false);
    }
  };
  const sendSignupOtp = async () => {
    const cleanEmail = props.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setOtpError(
        isFreshmanTrack
          ? '確認コードを受け取るメールアドレス（Gmail・iCloud等）を入力してください。'
          : '大学メールアドレスを入力してください。'
      );
      return;
    }
    if (!isFreshmanTrack) {
      const isExempt = await isDeletionCooldownExemptEmail(cleanEmail);
      if (!IS_DEMO_SEED_ENABLED && !isExempt && !isValidAcademicEmail(cleanEmail, props.uni)) {
        setOtpError(`末尾 ${universityDomain} の学生メールを入力してください。`);
        return;
      }
    }
    if (otpSending || resendLeft > 0) return;
    if (isTurnstileConfigured() && !turnstileToken) {
      setOtpError('セキュリティ確認を完了してください');
      return;
    }
    setOtpSending(true);
    setOtpError(null);
    setCooldownDaysLeft(null);
    setOtpVerified(false);

    const cd = await checkAccountDeletionCooldown(cleanEmail);
    if (cd.blocked) {
      setOtpSending(false);
      setCooldownDaysLeft(cd.daysLeft ?? 30);
      setOtpError(
        `退会から30日間は同じメールで再登録できません（あと${cd.daysLeft ?? 30}日）`
      );
      return;
    }

    const res = isFreshmanTrack
      ? await requestFreshmanPersonalOtp({
          email: cleanEmail,
          university: props.uni,
          turnstileToken,
        })
      : await requestUniversityEmailOtp(cleanEmail, props.uni, turnstileToken);
    setOtpSending(false);
    // Turnstile tokens are single-use; immediately load a fresh token for resend or final signup
    if (isTurnstileConfigured()) {
      setTurnstileToken(null);
      setTurnstileResetSignal((n) => n + 1);
    }
    if (!res.ok) {
      setOtpError(res.error ?? '認証メールを送れませんでした');
      return;
    }
    setOtpSent(true);
    setResendLeft(OTP_RESEND_COOLDOWN_SEC);
    setOtp('');
    setOtpDeliveryHint(
      !isFreshmanTrack && 'mode' in res && res.mode === 'demo'
        ? '確認コードを送信しました'
        : `${cleanEmail} 宛に${OTP_LENGTH}桁コードを送信しました`
    );
  };

  // Signup Step 2 OTP verify
  const handleVerifySignupOtp = async () => {
    const digits = otp.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (digits.length !== OTP_LENGTH) {
      setOtpError(`${OTP_LENGTH}桁の認証コードを入力してください。`);
      return;
    }
    if (otpVerifying) return;
    setOtpVerifying(true);
    setOtpError(null);
    const verifyRes = isFreshmanTrack
      ? await verifyFreshmanPersonalOtp({
          email: props.email.trim(),
          code: digits,
          university: props.uni,
        })
      : await verifyUniversityEmailOtp(props.email.trim(), digits, props.uni);
    setOtpVerifying(false);
    if (!verifyRes.ok) {
      setOtpVerified(false);
      setOtpError(verifyRes.error ?? '認証コードが正しくありません');
      return;
    }
    setOtpVerified(true);
    setOtpVerifiedPopupOpen(true);
  };

  const tryClipboardAutoPaste = async (target: 'signup' | 'reset' = 'signup') => {
    const res = await readClipboardOtp();
    if (res.ok && res.code) {
      const digits = res.code.replace(/\D/g, '').slice(0, OTP_LENGTH);
      if (target === 'reset') {
        setForgotPwCode(digits);
        setForgotPwError(null);
      } else {
        setOtp(digits);
        setOtpVerified(false);
        setOtpError(null);
      }
    } else if (res.ok) {
      props.onToast(`${OTP_LENGTH}桁のコードをコピーしてから貼り付けてください`);
    } else if (res.error) {
      props.onToast(res.error);
    }
  };

  // Signup completion
  const canCompleteSignup =
    hasValidAdmissionSelection &&
    otpVerified &&
    signupPassword.length >= MIN_PASSWORD_LENGTH &&
    consentChecked &&
    (!isFreshmanTrack || Boolean(certImageDataUrl)) &&
    !completingSignup;

  const handleCompleteSignup = async () => {
    if (!hasValidAdmissionSelection) {
      setSignupStep(1);
      setAdmissionYearError('入学年度と大学を選択してください。');
      props.onToast('入学年度と大学を選択してください。');
      return;
    }
    if (isFreshmanTrack && !certImageDataUrl) {
      setCertError('合格通知書または入学許可書の画像を1枚アップロードしてください。');
      return;
    }
    if (!canCompleteSignup) return;
    setSignupError(null);
    setCertError(null);
    setCompletingSignup(true);

    if (isFreshmanTrack && certImageDataUrl) {
      const freshmanRes = await submitFreshmanAdmissionSignup({
        email: props.email.trim().toLowerCase(),
        password: signupPassword,
        university: props.uni,
        nickname: props.nickname.trim() || '2027新入生',
        faculty: props.faculty,
        doodleIdx: props.doodleIdx,
        consentAccepted: consentChecked,
        imageBase64: certImageDataUrl,
        mimeType: certImageMime,
      });
      setCompletingSignup(false);
      if (!freshmanRes.ok) {
        if (freshmanRes.accountAlreadyExists) {
          setLoginError(freshmanRes.error ?? '登録済みのメールアドレスです。ログインをお試しください。');
          setAuthMode('login');
          return;
        }
        setSignupError(freshmanRes.error ?? '合格通知書の確認に失敗しました。');
        return;
      }
      if (freshmanRes.detectedFaculty && !props.faculty.trim()) {
        props.onChangeFaculty(freshmanRes.detectedFaculty);
      }
      if (selectedUniversity) {
        props.onChangeYear(selectedUniversity.region === '関西' ? '1回生' : '1年生');
      }
      if (!props.nickname.trim()) {
        props.onChangeNickname('2027新入生');
      }
      if (Capacitor.isNativePlatform()) {
        void runBatchPermissionRequest().catch(() => {});
      }
      props.onComplete();
      return;
    }

    const pwRes = await setUniversityAccountPassword(signupPassword, props.email, turnstileToken, props.uni);
    setCompletingSignup(false);
    if (!pwRes.ok) {
      if (isTurnstileConfigured()) {
        setTurnstileToken(null);
        setTurnstileResetSignal((n) => n + 1);
      }
      if (pwRes.accountAlreadyExists) {
        setLoginError(pwRes.error ?? '登録済みのメールアドレスです。ログインまたはパスワード再設定をお試しください');
        setAuthMode('login');
        return;
      }
      setSignupError(pwRes.error ?? 'パスワードを設定できませんでした');
      if (pwRes.sessionRequired) {
        setLoginError(pwRes.error ?? 'ログイン画面から再度ログインしてください。');
        setAuthMode('login');
      }
      return;
    }
    if (!props.year && selectedUniversity) {
      props.onChangeYear(deriveGradeFromAdmissionYear(parsedAdmissionYear, selectedUniversity.name));
    }
    if (!props.nickname.trim()) {
      props.onChangeNickname('コマナビ生');
    }
    if (Capacitor.isNativePlatform()) {
      void runBatchPermissionRequest().catch(() => {
        // Non-blocking native permission prompt fallback
      });
    }
    props.onComplete();
  };

  return (
    <div className={authMode === 'login' ? 'kn-login no-scrollbar anim-fade' : 'h-full min-h-0 w-full max-w-xl mx-auto flex flex-col justify-between overflow-hidden px-4 pt-[clamp(0.75rem,2.2dvh,1.25rem)] pb-[max(clamp(0.85rem,2.4dvh,1.35rem),env(safe-area-inset-bottom,0px))] bg-[var(--kn-bg)] text-[var(--kn-text-primary)] anim-fade'}>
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
                    className="-mr-3 w-11 h-11 grid place-items-center text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] smooth-tap shrink-0"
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
                className="py-2 text-[12px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap"
              >
                パスワードをお忘れですか？
              </button>
            </div>

            {isTurnstileConfigured() && (
              <div className="flex justify-center">
                <TurnstileWidget
                  action="auth_login"
                  theme="light"
                  resetSignal={turnstileResetSignal}
                  onToken={setTurnstileToken}
                />
              </div>
            )}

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
                className="text-[13px] py-2 font-bold text-[var(--kn-link)] hover:underline smooth-tap"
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
              className="w-full px-3.5 py-2.5 rounded-[var(--kn-radius-md)] bg-[#EEF5FF] hover:bg-[#E0ECFF] text-left flex items-center justify-between gap-2.5 transition-colors kn-press"
            >
              <div className="min-w-0">
                <div className="text-[12px] font-bold text-[#1B64DA] flex items-center gap-1.5 min-w-0">
                  <span className="px-1.5 py-0.5 rounded-md bg-[#2563EB] text-[#FFFFFF] text-[10px] font-bold shrink-0">
                    2027新入生
                  </span>
                  <span className="truncate">今なら合格通知書で仮登録できます</span>
                </div>
                <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                  大学メール発行前でも、1枚撮るだけで先行スタート
                </p>
              </div>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[#1B64DA] shrink-0" />
            </button>
            <div className="flex items-center justify-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--kn-text-muted)] pt-3">
              <button
                type="button"
                onClick={() => setLegalModalTab('terms')}
                className="hover:text-[var(--kn-text-primary)]"
              >
                利用規約
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('privacy')}
                className="hover:text-[var(--kn-text-primary)]"
              >
                プライバシーポリシー
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalModalTab('safety')}
                className="hover:text-[var(--kn-text-primary)]"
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
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--kn-link)] hover:underline py-1 smooth-tap"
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
              className={`px-2 py-2 rounded-[10px] text-[11.5px] font-bold leading-tight transition-colors smooth-tap ${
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
              className={`px-2 py-2 rounded-[10px] text-[11.5px] font-bold leading-tight transition-colors smooth-tap ${
                isFreshmanTrack
                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              2027年度 新入生（合格通知書で仮登録）
            </button>
          </div>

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
                  <span className="text-[14px] font-bold text-[var(--kn-brand)]">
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
                    className="appearance-none bg-transparent pr-5 py-0.5 text-right text-[14px] font-semibold text-[var(--kn-brand)] focus:outline-none"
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
                      className="text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] shrink-0"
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
                  <p className="flex-1 px-4 py-8 text-center text-xs text-[var(--kn-text-secondary)]">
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
                          className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors smooth-tap ${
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
                  <span className="truncate">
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
                      className={`px-3 py-1 kn-control text-[11px] font-bold transition-colors smooth-tap ${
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
                      className={`px-3 py-1 kn-control text-[11px] font-bold transition-colors smooth-tap ${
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
                        <span className="w-16 h-16 rounded-full bg-[var(--kn-surface)] flex items-center justify-center text-[#029359] shrink-0 shadow-[var(--kn-shadow-xs)]">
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
                        className="px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] smooth-tap shrink-0"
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
                              className={`p-1 rounded-xl border flex flex-col items-center transition-colors ${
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
                  <span className="truncate">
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
                      className="px-3 py-1.5 kn-control bg-[#191F28] text-[#FFFFFF] text-[12px] font-bold shrink-0 disabled:opacity-45 kn-press"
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
                    <p className="pt-0.5 text-[11px] font-semibold text-ink-secondary break-words [word-break:normal]">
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
                        <span className="text-[#029359] font-bold">✓ 認証済み</span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() => void tryClipboardAutoPaste()}
                      className="text-[11px] font-semibold text-[var(--kn-link)] hover:underline inline-flex items-center gap-1 smooth-tap"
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
                      className={`px-3.5 py-1.5 kn-control text-[12px] font-bold shrink-0 disabled:opacity-45 kn-press ${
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
                      className="p-1 text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] smooth-tap shrink-0"
                    >
                      <PasswordEyeIcon visible={showSignupPassword} />
                    </button>
                  </div>
                  {signupPassword.length > 0 && signupPassword.length < MIN_PASSWORD_LENGTH && (
                    <p className="pt-0.5 text-[11px] font-medium text-[var(--kn-status-danger)]">
                      あと{MIN_PASSWORD_LENGTH - signupPassword.length}文字必要です
                    </p>
                  )}
                </div>
              </div>

              {otpDeliveryHint && (
                <p className="px-1 text-[12px] font-medium text-[#027648]">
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

              {isTurnstileConfigured() && (
                <div className="flex justify-center">
                  <TurnstileWidget
                    action="auth_otp"
                    theme="light"
                    resetSignal={turnstileResetSignal}
                    onToken={setTurnstileToken}
                  />
                </div>
              )}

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
                        className="text-[11px] font-semibold text-[var(--kn-status-danger)] hover:underline"
                      >
                        削除
                      </button>
                    )}
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-[var(--kn-text-secondary)]">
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
                            title: '証明書画像のサイズ・向き調整',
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
                <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-3 font-medium text-[var(--kn-text-secondary)]">
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('terms')}
                      className="hover:text-[var(--kn-text-primary)]"
                    >
                      利用規約
                    </button>
                    <button
                      type="button"
                      onClick={() => setLegalModalTab('privacy')}
                      className="hover:text-[var(--kn-text-primary)]"
                    >
                      プライバシーポリシー
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPermModalOpen(true)}
                    className="font-semibold text-[var(--kn-link)] hover:underline"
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
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-pw-title"
            className="absolute inset-0 z-40 flex flex-col items-center justify-end sm:justify-center p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
          >
            <div onClick={() => setForgotPwOpen(false)} className="absolute inset-0 bg-black/45 anim-fade" />
            <form
              onSubmit={(e) => void handleSendPasswordReset(e)}
              className="relative min-h-0 w-full max-w-[min(100%,352px)] max-h-[88dvh] overflow-y-auto no-scrollbar rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-pop-burst"
            >
              <div className="flex items-start justify-between gap-2.5 min-w-0">
                <div className="min-w-0 flex-1">
                  <h2 id="reset-pw-title" className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                    パスワード再設定
                  </h2>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1 leading-relaxed break-words [word-break:normal] whitespace-normal">
                    {forgotPwSent
                      ? '6桁のコードを送りました（有効期限10分）'
                      : '登録済みの大学メールに6桁のコードを送ります'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => setForgotPwOpen(false)}
                  className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[12px] flex items-center justify-center shrink-0"
                >
                  ✕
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
                      className="kn-input w-full px-3.5 py-2.5 text-[13px] font-num rounded-2xl"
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
                  <div className="px-0.5 text-[12px] font-semibold text-[#027648] space-y-1">
                    <div className="break-all">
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
                        className="text-[11px] font-bold underline underline-offset-2 text-[#027648]"
                      >
                        メールアドレスを変更
                      </button>
                      <button
                        type="button"
                        disabled={forgotPwSending || forgotPwResendLeft > 0 || (isTurnstileConfigured() && !forgotPwTurnstileToken)}
                        onClick={() => void triggerSendPasswordResetCode()}
                        className="text-[11px] font-bold underline underline-offset-2 text-[#027648] disabled:opacity-50"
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
                        className="text-[12px] font-semibold text-[var(--kn-text-secondary)]"
                      >
                        確認コード（{OTP_LENGTH}桁）
                      </label>
                      <button
                        type="button"
                        onClick={() => void tryClipboardAutoPaste('reset')}
                        className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 smooth-tap"
                      >
                        <AppIcon name="clipboard" className="w-3 h-3" />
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
                      className="kn-input w-full px-3.5 py-2.5 text-[15px] font-num tracking-[0.28em] text-center font-bold rounded-2xl"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="forgot-pw-new"
                      className="block text-[12px] font-semibold text-[var(--kn-text-secondary)]"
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
                        className="kn-input w-full pl-3.5 pr-11 py-2.5 text-[13px] rounded-2xl"
                      />
                      <button
                        type="button"
                        aria-label={showForgotPwNewPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                        onClick={() => setShowForgotPwNewPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap"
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
                      className="kn-input w-full px-3.5 py-2.5 text-[13px] rounded-2xl"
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
                  className="w-full py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-50 smooth-tap"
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
                  className="w-full py-2.5 rounded-xl bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[13px] font-semibold smooth-tap"
                >
                  閉じる
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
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
    </div>
  );
}
