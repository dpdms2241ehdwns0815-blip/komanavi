'use client';

import React, { useState } from 'react';
import { DOODLE_LIST, UNIS, getGradeLabelsForUni } from '@/data/constants';
import { TOP30_UNIVERSITIES, findWaitlistedMasterUniversity, getUniversityMeta, searchTop30Universities } from '@/data/universities';
import type { LegalDocTab } from '@/data/legalDocuments';
import { readClipboardOtp } from '@/lib/native';
import {
  checkAccountDeletionCooldown,
  recoverDeletedAccount,
  requestUniversityEmailOtp,
  submitUniversityUpdateRequest,
  verifyUniversityEmailOtp,
} from '@/lib/komanaviService';
import { LegalCenterModal } from '@/components/LegalCenterModal';
import { ModalPortal } from '@/components/ModalPortal';
import { UniversityLogo } from '@/components/UniversityLogo';
import { UserAvatar } from '@/components/UserAvatar';
import type { UniversityName } from '@/types/komanavi';

interface OnboardingViewProps {
  uni: UniversityName;
  email: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  nickname: string;
  faculty: string;
  year: string;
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

type PermissionPopupKey = 'location' | 'push' | 'calendar' | 'clipboard' | 'camera';

const PERM_POPUP_CONFIG: Record<
  PermissionPopupKey,
  {
    title: string;
    subtitle: string;
    detail: string;
    safeNote: string;
  }
> = {
  location: {
    title: '位置情報アクセスを許可しますか？',
    subtitle: 'キャンパス公開スペース · 入域〜退出まで自動公開',
    detail: 'アプリを閉じている間も、設定したキャンパス公開スペースへ入った瞬間から出るまで自動で位置を共有し、外へ出ると自動で非公開になります。',
    safeNote: '公開スペース外では位置情報を一切表示・追跡しません。APPI準拠。',
  },
  push: {
    title: '通知の送信を許可しますか？',
    subtitle: '1限15分前アラーム & DM・休講通知',
    detail: '1限開始15分前の通知、新着DM、大学公式の休講・履修連絡をお知らせします。',
    safeNote: '通知種別ごとにいつでもマイページから変更できます。',
  },
  calendar: {
    title: 'OSカレンダー連携を許可しますか？',
    subtitle: '時間割・試験日を端末カレンダーと同期',
    detail: '登録した時間割や期末試験日程をiOS/Android標準カレンダーへ書き出し連携できます。',
    safeNote: '他のプライベート予定の読み取りは行いません。',
  },
  clipboard: {
    title: 'クリップボード読取を許可しますか？',
    subtitle: '大学メール認証コード自動貼付',
    detail: 'メールアプリでコピーした6桁の確認コードをStep 2で自動入力するために使用します。',
    safeNote: '認証操作時以外にクリップボード履歴を保存しません。',
  },
  camera: {
    title: 'カメラ・写真ライブラリを許可しますか？',
    subtitle: '時間割AI取込・プロフィール画像',
    detail: '大学ポータルの時間割画像・PDF解析、および任意アイコン設定に使用します。',
    safeNote: '解析・アイコン設定のみに利用し第三者へ共有しません。',
  },
};

const POPUP_ORDER: PermissionPopupKey[] = ['location', 'push', 'calendar', 'clipboard', 'camera'];

export function OnboardingView(props: OnboardingViewProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [uniQuery, setUniQuery] = useState('');
  const [requestedWaitlist, setRequestedWaitlist] = useState<string | null>(null);
  const [legalAgreed, setLegalAgreed] = useState(true);
  const [legalModalTab, setLegalModalTab] = useState<LegalDocTab | null>(null);

  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [cooldownDaysLeft, setCooldownDaysLeft] = useState<number | null>(null);
  const [otpDeliveryHint, setOtpDeliveryHint] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [showClipboardPrompt, setShowClipboardPrompt] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [activePermPopup, setActivePermPopup] = useState<PermissionPopupKey | null>(null);
  const [popupQueueIdx, setPopupQueueIdx] = useState<number | null>(null);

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
    const digits = codeToVerify.replace(/\D/g, '').slice(0, 6);
    if (digits.length !== 6) {
      setOtpError('6桁の認証コードを入力してください。');
      return;
    }
    if (otpVerifying) return;
    setOtpVerifying(true);
    setOtpError(null);
    const verifyRes = await verifyUniversityEmailOtp(props.email.trim(), digits);
    setOtpVerifying(false);
    if (!verifyRes.ok) {
      setOtpError(verifyRes.error ?? '認証コードが違います。もう一度ご確認ください。');
      return;
    }
    props.onToast('大学メール認証が完了しました');
    setStep(3);
  };

  const tryClipboardAutoPaste = async () => {
    const res = await readClipboardOtp();
    if (res.ok && res.code) {
      const digits = res.code.replace(/\D/g, '').slice(0, 6);
      setOtp(digits);
      setOtpError(null);
      props.onToast(`認証コード「${digits}」を入力しました`);
      if (digits.length === 6) {
        void verifyCodeFast(digits);
      }
    } else if (res.ok) {
      props.onToast('6桁コードをコピーすると自動入力されます');
    }
  };

  const handleResendOtp = async () => {
    if (!props.email.includes('@') || otpSending) return;
    setOtpSending(true);
    setOtpError(null);
    const res = await requestUniversityEmailOtp(props.email.trim(), props.uni);
    setOtpSending(false);
    if (!res.ok) {
      setOtpError(res.error ?? '認証メールの送信に失敗しました。');
      return;
    }
    setOtpSent(true);
    setOtp('');
    setOtpDeliveryHint(
      res.mode === 'demo'
        ? '確認コード送信完了（テスト用: 202704）'
        : `${props.email.trim()} 宛に6桁コードを送信しました`
    );
    props.onToast('認証コードを再送信しました');
  };

  const handleVerifyStep2 = async () => {
    if (!props.email.includes('@')) {
      setOtpError('大学メールアドレスを入力してください。');
      return;
    }
    if (!otpSent) {
      if (otpSending) return;
      const cd = await checkAccountDeletionCooldown(props.email.trim());
      if (cd.blocked) {
        setCooldownDaysLeft(cd.daysLeft ?? 30);
        setOtpError(`退会後30日間は新規再登録できません（残り${cd.daysLeft ?? 30}日）。既存アカウントを復旧する場合は下のボタンを押してください。`);
        return;
      }
      setCooldownDaysLeft(null);
      setOtpSending(true);
      setOtpError(null);
      const res = await requestUniversityEmailOtp(props.email.trim(), props.uni);
      setOtpSending(false);
      if (!res.ok) {
        setOtpError(res.error ?? '認証メールの送信に失敗しました。');
        return;
      }
      setOtpSent(true);
      setOtpDeliveryHint(
        res.mode === 'demo'
          ? '確認コード送信完了（テスト用: 202704）'
          : `${props.email.trim()} 宛に6桁コードを送信しました`
      );
      props.onToast('認証コードを送信しました');
      if (!props.permClipboard) {
        setShowClipboardPrompt(true);
      } else {
        void tryClipboardAutoPaste();
      }
      return;
    }
    await verifyCodeFast(otp);
  };

  const handleAutofillDemo = () => {
    props.onChangeEmail(`student${uniInfo.domain}`);
    setOtpSent(true);
    setOtp('202704');
    setOtpDeliveryHint('確認用テストコード 202704 を入力しました');
  };

  const getPermGranted = (k: PermissionPopupKey): boolean => {
    if (k === 'location') return props.permLocation;
    if (k === 'push') return props.permPush;
    if (k === 'calendar') return props.permCalendar;
    if (k === 'clipboard') return props.permClipboard;
    return props.permCamera;
  };

  const grantPermissionByKey = (k: PermissionPopupKey, allow: boolean) => {
    const current = getPermGranted(k);
    if (current !== allow) {
      if (k === 'location') props.onToggleLocation();
      else if (k === 'push') props.onTogglePush();
      else if (k === 'calendar') props.onToggleCalendar();
      else if (k === 'clipboard') props.onToggleClipboard();
      else props.onToggleCamera();
    }
    if (popupQueueIdx !== null) {
      const nextIdx = popupQueueIdx + 1;
      if (nextIdx < POPUP_ORDER.length) {
        setPopupQueueIdx(nextIdx);
        setActivePermPopup(POPUP_ORDER[nextIdx]);
        return;
      }
      setPopupQueueIdx(null);
    }
    setActivePermPopup(null);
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
            <button
              type="button"
              onClick={props.onDemoSkip}
              className="px-3 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#71717A] hover:text-[#111111] smooth-tap"
            >
              デモスキップ
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5">
          {[1, 2, 3, 4].map((s) => (
            <div
              key={s}
              className={`h-1 flex-1 rounded-full transition-all duration-300 ${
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
                  <div className="w-11 h-11 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center text-[20px]">
                    🏫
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
                    <span className="px-3.5 py-1.5 rounded-full bg-[#10B981]/12 border border-[#10B981]/35 text-[11px] font-bold text-[#065F46]">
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
                      props.onChangeEmail('');
                      setOtpSent(false);
                      setOtpDeliveryHint(null);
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
            <p className="text-[12px] text-[#71717A] mt-1 leading-relaxed">
              大学メール宛に6桁の確認コードを送信します。
            </p>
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
              onChange={(e) => props.onChangeEmail(e.target.value)}
              placeholder={`example${uniInfo.domain}`}
              className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-num text-[#111111] placeholder:text-[#71717A]/60 focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] transition"
            />
          </div>

          {otpDeliveryHint && (
            <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#111111]">
              {otpDeliveryHint}
            </div>
          )}

          {otpSent && (
            <div className="space-y-2 anim-pop">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-semibold text-[#111111]">認証コード · 6桁</label>
                <button
                  type="button"
                  onClick={() => {
                    if (!props.permClipboard) setShowClipboardPrompt(true);
                    else void tryClipboardAutoPaste();
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                >
                  {props.permClipboard ? '📋 クリップボード自動貼付' : '📋 権限許可して自動貼付'}
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                disabled={otpVerifying}
                onFocus={() => {
                  if (props.permClipboard && !otp) void tryClipboardAutoPaste();
                }}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setOtp(digits);
                  if (otpError) setOtpError(null);
                  if (digits.length === 6) {
                    void verifyCodeFast(digits);
                  }
                }}
                placeholder="6桁コードを入力"
                className={`w-full bg-[#F4F4F5] border rounded-2xl px-3.5 py-2.5 text-[15px] font-num font-bold tracking-widest focus:outline-none focus:bg-[#FFFFFF] transition ${
                  otpError ? 'border-[#EF4444]' : 'border-[#111111]'
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                {otpVerifying ? (
                  <span className="text-[11px] font-semibold text-[#10B981]">認証コードを確認中...</span>
                ) : (
                  <span className="text-[10.5px] text-[#71717A]">6桁入力で自動認証します</span>
                )}
                <button
                  type="button"
                  disabled={otpSending}
                  onClick={() => void handleResendOtp()}
                  className="text-[11px] font-semibold text-[#71717A] hover:text-[#111111] underline underline-offset-2 disabled:opacity-40"
                >
                  {otpSending ? '送信中...' : '再送信'}
                </button>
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

          <div className="flex items-center justify-between">
            <span className="text-[10.5px] text-[#71717A]">
              クリップボード権限: {props.permClipboard ? '許可済' : '未設定'}
            </span>
            <button
              type="button"
              onClick={handleAutofillDemo}
              className="text-[11.5px] font-medium text-[#71717A] hover:text-[#111111] underline underline-offset-4 transition"
            style={{ display: 'none' }}>
              テストコード自動入力
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Profile Setup (No Placeholder Sample Nickname + Region-Aware 年生/回生) */}
      {step === 3 && (
        <div className="flex-1 pt-4 anim-fade overflow-y-auto no-scrollbar">
          <h1 className="text-[19px] font-bold tracking-tight text-[#111111]">プロフィール設定</h1>
          <p className="text-[12px] text-[#71717A] mt-1">
            お名前や普段お使いのニックネームを設定してください。写真設定時は雲マスコットが案内します。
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
                35種から選ぶ {pickerOpen ? '∧' : '∨'}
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
                onChange={(e) => props.onChangeNickname(e.target.value)}
                placeholder="お名前または普段のニックネームを入力"
                className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold placeholder:text-[#71717A]/70 focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#71717A] mb-1">学部</label>
                <select
                  value={props.faculty}
                  onChange={(e) => props.onChangeFaculty(e.target.value)}
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2.5 text-[12.5px] font-semibold focus:outline-none focus:bg-[#FFFFFF]"
                >
                  {['法学部', '経済学部', '経営学部', '商学部', '文学部', '国際関係学部', '理工学部', '情報理工学部', '工学部', '映像学部', '総合政策学部', '薬・医学部'].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#71717A] mb-1">
                  学年 · {uniMeta.region === '関西' ? '関西基準 回生' : '標準 年生'}
                </label>
                <select
                  value={props.year}
                  onChange={(e) => props.onChangeYear(e.target.value)}
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2.5 text-[12.5px] font-semibold focus:outline-none focus:bg-[#FFFFFF]"
                >
                  {gradeOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: Sequential Native-style Popup Permission Setup (Location, Push/1st-period, OS Calendar, Clipboard, Camera) */}
      {step === 4 && (
        <div className="flex-1 pt-5 anim-fade overflow-y-auto no-scrollbar">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[19px] font-bold tracking-tight text-[#111111]">アプリ権限設定</h1>
              <p className="text-[11.5px] text-[#71717A] mt-0.5">
                必要な5つの権限をポップアップからまとめて設定できます。
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPopupQueueIdx(0);
                setActivePermPopup(POPUP_ORDER[0]);
              }}
              className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
            >
              ポップアップ確認
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {[
              {
                key: 'location' as const,
                title: '位置情報 · 入域〜退出 自動公開 最大1km',
                desc: 'アプリ閉鎖中もキャンパス空間内に入った時点から出るまで自動公開',
                granted: props.permLocation,
              },
              {
                key: 'push' as const,
                title: 'プッシュ & 1限15分前アラーム',
                desc: '休講案内・新着DM・1限開始15分前の通知',
                granted: props.permPush,
              },
              {
                key: 'calendar' as const,
                title: 'OSカレンダー連携',
                desc: '時間割・試験日程の端末カレンダー同期 .ics',
                granted: props.permCalendar,
              },
              {
                key: 'clipboard' as const,
                title: 'クリップボード読取',
                desc: '認証コード自動貼付のみに利用',
                granted: props.permClipboard,
              },
              {
                key: 'camera' as const,
                title: 'カメラ・写真ライブラリ',
                desc: 'PDF/写真からの時間割取込・アイコン写真設定用',
                granted: props.permCamera,
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setPopupQueueIdx(null);
                  setActivePermPopup(item.key);
                }}
                className="w-full text-left p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-3 hover:border-[#111111] smooth-tap"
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
                    item.granted ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A]'
                  }`}
                >
                  {item.granted ? '許可済' : '確認'}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-3 p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[10.5px] text-[#71717A]">
            <span>すべて個人情報保護法 APPI に準拠</span>
            <button
              type="button"
              onClick={() => setLegalModalTab('privacy')}
              className="font-bold text-[#111111] underline shrink-0"
            >
              詳細 ›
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
            onClick={handleVerifyStep2}
            className="w-full py-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold smooth-tap"
          >
            {otpSent ? '認証して次へ ›' : '認証コードを送信'}
          </button>
        )}
        {step === 3 && (
          <button
            type="button"
            onClick={() => {
              if (!props.nickname.trim()) {
                props.onToast('お名前またはニックネームを入力してください');
                return;
              }
              setStep(4);
              setPopupQueueIdx(0);
              setActivePermPopup(POPUP_ORDER[0]);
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

      {/* Step 2 Clipboard Permission Popup */}
      {showClipboardPrompt && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
            <div onClick={() => setShowClipboardPrompt(false)} className="absolute inset-0 bg-[#111111]/40 backdrop-blur-[2px] anim-fade" />
            <div className="relative w-full max-w-[340px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop text-center space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] mx-auto flex items-center justify-center text-[18px]">
                📋
              </div>
              <h3 className="text-[15px] font-bold text-[#111111]">クリップボード権限の許可</h3>
              <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                大学メールからコピーした6桁の認証コードを自動で読み取り入力するために、クリップボードへのアクセスを許可しますか？
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowClipboardPrompt(false)}
                  className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#71717A] smooth-tap"
                >
                  手入力する
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!props.permClipboard) props.onToggleClipboard();
                    setShowClipboardPrompt(false);
                    void tryClipboardAutoPaste();
                  }}
                  className="py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  許可して貼付
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Step 4 Interactive Sequential Permission Popup */}
      {activePermPopup && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
            <div onClick={() => { setPopupQueueIdx(null); setActivePermPopup(null); }} className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px] anim-fade" />
            <div className="relative w-full max-w-[350px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop space-y-3 text-center">
              <div className="flex items-center justify-between text-[10px] font-num text-[#71717A]">
                <span>PERMISSION REQUEST</span>
                {popupQueueIdx !== null && (
                  <span>
                    {popupQueueIdx + 1} / {POPUP_ORDER.length}
                  </span>
                )}
              </div>
              <h3 className="text-[15.5px] font-bold text-[#111111] leading-snug">
                {PERM_POPUP_CONFIG[activePermPopup].title}
              </h3>
              <div className="text-[11px] font-bold text-[#111111] bg-[#F4F4F5] border border-[#E4E4E7] rounded-full px-3 py-1 inline-block">
                {PERM_POPUP_CONFIG[activePermPopup].subtitle}
              </div>
              <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                {PERM_POPUP_CONFIG[activePermPopup].detail}
              </p>
              <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#111111] flex items-center gap-1.5 text-left">
                <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />
                <span>{PERM_POPUP_CONFIG[activePermPopup].safeNote}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => grantPermissionByKey(activePermPopup, false)}
                  className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#71717A] smooth-tap"
                >
                  今は許可しない
                </button>
                <button
                  type="button"
                  onClick={() => grantPermissionByKey(activePermPopup, true)}
                  className="py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  許可する
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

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
