'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ADMISSION_YEAR_OPTIONS,
  deriveGradeFromAdmissionYear,
  getOnboardingUniversities,
  getSupportedUniversity,
} from '@/data/universities';
import type { LegalDocTab } from '@/data/legalDocuments';
import type { OnboardingViewProps } from '@/components/OnboardingView.types';
export type { OnboardingViewProps } from '@/components/OnboardingView.types';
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
  verifyUniversityEmailOtp,
} from '@/lib/komanaviService';
import { OnboardingAuthPanel } from '@/components/OnboardingAuthPanel';
import { OnboardingOverlayModals } from '@/components/OnboardingOverlayModals';
import { isTurnstileConfigured } from '@/components/TurnstileWidget';
import { DOODLE_LIST } from '@/data/constants';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import {
  PROVISIONAL_INTAKE_YEAR,
  requestFreshmanPersonalOtp,
  submitFreshmanAdmissionSignup,
  verifyFreshmanPersonalOtp,
} from '@/lib/freshmanAdmission';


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
  const parsedAdmissionYear = isFreshmanTrack ? PROVISIONAL_INTAKE_YEAR : Number(admissionYear);
  const hasValidAdmissionSelection =
    (isFreshmanTrack || ADMISSION_YEAR_OPTIONS.some((year) => year === parsedAdmissionYear)) &&
    uniSelected &&
    Boolean(selectedUniversity);

  // Login submit
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginLoading) return;
    if (isTurnstileConfigured(true) && !turnstileToken) {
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
      if (isTurnstileConfigured(true)) {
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
    if (isTurnstileConfigured(true) && !turnstileToken) {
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
    if (isTurnstileConfigured(true)) {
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
      if (isTurnstileConfigured(true)) {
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

  const rendererProps = {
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
  };

  return (
    <div className={authMode === 'login' ? 'kn-login no-scrollbar anim-fade' : 'h-full min-h-0 w-full max-w-xl mx-auto flex flex-col justify-between px-4 pt-[clamp(0.75rem,2.2dvh,1.25rem)] pb-[max(clamp(0.85rem,2.4dvh,1.35rem),env(safe-area-inset-bottom,0px))] bg-[var(--kn-bg)] text-[var(--kn-text-primary)] anim-fade'}>
      <OnboardingAuthPanel
        {...{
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
        }}
      />

      <OnboardingOverlayModals
        {...{
          props,
          defaultIconNoticeIdx,
          setDefaultIconNoticeIdx,
          profilePhotoInputRef,
          setProfileImageMode,
          setHasChosenBasicIcon,
          setProfileStepError,
          forgotPwOpen,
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
        }}
        passwordResetModalProps={{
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
        }}
      />
    </div>
  );
}
