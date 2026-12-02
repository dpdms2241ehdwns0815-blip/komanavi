'use client';

import React from 'react';
import {
  ALCOHOL_OPTIONS,
  BLOOD_TYPE_OPTIONS,
  HOLIDAY_OPTIONS,
  KOMA_PURPOSE_BADGES,
  KONOMI_CARD_CATALOG,
  REPLY_PACE_OPTIONS,
  SMOKING_OPTIONS,
} from '@/data/constants';
import { calcAgeFromIsoDate, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import type { KomaBioTone } from '@/lib/komaBioGenerator';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import {
  KOMA_AGE_OPTIONS,
  KOMA_CAPTION_SUGGESTIONS,
  KOMA_PURPOSE_DESCRIPTIONS,
  KOMA_QA_HINTS,
  PREFECTURE_REGION_GROUPS,
  parseHeightCm,
} from '@/components/koma/komaShared';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';

export interface KomaOnboardingWizardProps {
  myName?: string;
  myFaculty: string;
  myYear: string;
  myPrivateCustomCards: string[];
  wizardStep: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  setWizardStep: React.Dispatch<React.SetStateAction<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10>>;
  wizardError: string | null;
  setWizardError: React.Dispatch<React.SetStateAction<string | null>>;
  gatePhotos: KomaPhotoItem[];
  setGatePhotos: React.Dispatch<React.SetStateAction<KomaPhotoItem[]>>;
  draftPurpose: KomaPurposeBadge | '';
  setDraftPurpose: React.Dispatch<React.SetStateAction<KomaPurposeBadge | ''>>;
  draftGender: '男性' | '女性' | '';
  setDraftGender: React.Dispatch<React.SetStateAction<'男性' | '女性' | ''>>;
  draftShowFaculty: boolean;
  setDraftShowFaculty: React.Dispatch<React.SetStateAction<boolean>>;
  draftShowGrade: boolean;
  setDraftShowGrade: React.Dispatch<React.SetStateAction<boolean>>;
  excludeSameDeptAndYear: boolean;
  setExcludeSameDeptAndYear: React.Dispatch<React.SetStateAction<boolean>>;
  draftSpecs: KomaSpecs;
  setDraftSpecs: React.Dispatch<React.SetStateAction<KomaSpecs>>;
  prefRegion: string;
  setPrefRegion: React.Dispatch<React.SetStateAction<string>>;
  draftKonomi: string[];
  setDraftKonomi: React.Dispatch<React.SetStateAction<string[]>>;
  newPrivateCardDraft: string;
  setNewPrivateCardDraft: React.Dispatch<React.SetStateAction<string>>;
  draftQa: { q: string; a: string }[];
  setDraftQa: React.Dispatch<React.SetStateAction<{ q: string; a: string }[]>>;
  myVoiceIntroUrl: string | null;
  myVoiceDurationSec: number;
  voiceRecording: boolean;
  voiceRecordSec: number;
  playingVoiceProfId: string | null;
  bioTone: KomaBioTone;
  bioGenerating: boolean;
  idBirthDate: string;
  setIdBirthDate: React.Dispatch<React.SetStateAction<string>>;
  idDocPreview: string | null;
  aiVerifyStatus: KomaAiVerifyStatus;
  aiVerifyReason: string | null;
  aiVerifyDocType: string | null;
  onGatePhotoUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onCreatePrivateCard: () => void;
  onToggleVoiceRecord: () => Promise<void>;
  onToggleVoicePlay: (profId: string, url?: string) => void;
  onDeleteVoiceIntro: () => void;
  onRunAiBio: (toneOverride?: KomaBioTone) => Promise<void>;
  onRunIdVerification: (dataUrl: string) => Promise<void>;
  onCompletePhotoGate: () => void;
}

export function KomaOnboardingWizard({
  myName,
  myFaculty,
  myYear,
  myPrivateCustomCards,
  wizardStep,
  setWizardStep,
  wizardError,
  setWizardError,
  gatePhotos,
  setGatePhotos,
  draftPurpose,
  setDraftPurpose,
  draftGender,
  setDraftGender,
  draftShowFaculty,
  setDraftShowFaculty,
  draftShowGrade,
  setDraftShowGrade,
  excludeSameDeptAndYear,
  setExcludeSameDeptAndYear,
  draftSpecs,
  setDraftSpecs,
  prefRegion,
  setPrefRegion,
  draftKonomi,
  setDraftKonomi,
  newPrivateCardDraft,
  setNewPrivateCardDraft,
  draftQa,
  setDraftQa,
  myVoiceIntroUrl,
  myVoiceDurationSec,
  voiceRecording,
  voiceRecordSec,
  playingVoiceProfId,
  bioTone,
  bioGenerating,
  idBirthDate,
  setIdBirthDate,
  idDocPreview,
  aiVerifyStatus,
  aiVerifyReason,
  aiVerifyDocType,
  onGatePhotoUpload,
  onCreatePrivateCard,
  onToggleVoiceRecord,
  onToggleVoicePlay,
  onDeleteVoiceIntro,
  onRunAiBio,
  onRunIdVerification,
  onCompletePhotoGate,
}: KomaOnboardingWizardProps) {
  const ageScrollRef = React.useRef<HTMLDivElement | null>(null);
  const ageDragRef = React.useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const ageDidDragRef = React.useRef(false);
  const [confirmVoiceDelete, setConfirmVoiceDelete] = React.useState(false);

  const photosReady = gatePhotos.length >= 2;
  const allCaptionsFilled = photosReady && gatePhotos.every((p) => p.caption.trim().length >= 2);
  const bioClean = draftSpecs.bio.trim();
  const bioReady =
    bioClean.length >= 30 &&
    !/(.)\1{4,}/.test(bioClean) &&
    new Set(bioClean.replace(/\s+/g, '').split('')).size >= 8;
  const birthAge = calcAgeFromIsoDate(idBirthDate);
  const idReady =
    Boolean(idDocPreview) &&
    birthAge !== null &&
    birthAge >= 18 &&
    aiVerifyStatus !== 'unsubmitted' &&
    aiVerifyStatus !== 'rejected' &&
    aiVerifyStatus !== 'ai_reviewing';

  const filledQaCount = draftQa.filter((q) => q.a.trim().length >= 2).length;
  const completionPct = Math.min(
    100,
    Math.round(
      Math.min(gatePhotos.length, 2) * 10 +
        (allCaptionsFilled ? 8 : 0) +
        (draftPurpose ? 8 : 0) +
        (draftSpecs.age ? 6 : 0) +
        (draftGender ? 6 : 0) +
        (draftSpecs.height ? 5 : 0) +
        (draftSpecs.bloodType ? 5 : 0) +
        (draftSpecs.mbti ? 6 : 0) +
        (draftSpecs.birthplace ? 6 : 0) +
        (draftSpecs.alcohol &&
        draftSpecs.smoking &&
        draftSpecs.holiday &&
        draftSpecs.replyPace &&
        draftSpecs.meetPref.trim().length >= 2
          ? 10
          : 0) +
        (draftKonomi.length >= 3 ? 10 : draftKonomi.length * 3) +
        filledQaCount * 2 +
        (bioReady ? 5 : 0) +
        (idReady ? 5 : 0)
    )
  );

  const parsedHeightCm = parseHeightCm(draftSpecs.height) ?? 170;
  const currentMbti = /^[EI][NS][FT][JP]$/.test(draftSpecs.mbti) ? draftSpecs.mbti : '';
  const currentRegionGroup = prefRegion
    ? PREFECTURE_REGION_GROUPS.find((g) => g.label === prefRegion) ?? null
    : null;

  const stepValidationError = (step: number): string | null => {
    if (step === 1) {
      if (gatePhotos.length < 2) {
        return `コマ友を始めるには異なる写真を2枚以上登録してください（現在 ${gatePhotos.length}枚）`;
      }
      const emptyIdx = gatePhotos.findIndex((p) => p.caption.trim().length < 2);
      if (emptyIdx !== -1) {
        return `写真${emptyIdx + 1}枚目の「一言（2〜20文字）」を入力してください`;
      }
    } else if (step === 2) {
      if (!draftPurpose) return '目的バッジを1つ選択してください';
    } else if (step === 3) {
      if (!draftSpecs.age) return '年齢（18〜29歳）を選択してください';
      if (!draftGender) return '性別（男性・女性）を選択してください';
    } else if (step === 4) {
      if (!draftSpecs.height) return '身長（スライダーで設定、または「非公開」）を選択してください';
      if (!draftSpecs.bloodType) return '血液型を選択してください';
      if (!draftSpecs.mbti) return 'MBTI（4軸すべて選択、または「未設定」）を設定してください';
    } else if (step === 5) {
      if (!draftSpecs.birthplace) return '出身地（都道府県）を選択してください';
    } else if (step === 6) {
      if (!draftSpecs.alcohol) return '「お酒」の項目を選択してください';
      if (!draftSpecs.smoking) return '「タバコ」の項目を選択してください';
      if (!draftSpecs.holiday) return '「休日」の項目を選択してください';
      if (!draftSpecs.replyPace) return '「連絡頻度」の項目を選択してください';
      if (draftSpecs.meetPref.trim().length < 2) {
        return '「関係・会うまでの希望」を選択または2文字以上で入力してください';
      }
    } else if (step === 7) {
      if (draftKonomi.length < 3) {
        return `公式好みカードを3枚以上選択してください（現在 ${draftKonomi.length}枚）`;
      }
    } else if (step === 8) {
      const missingIdx = draftQa.findIndex((q) => q.a.trim().length < 2);
      if (missingIdx !== -1) {
        return `Q${missingIdx + 1} の回答を2文字以上で入力してください（全5問必須）`;
      }
    } else if (step === 9) {
      if (bioClean.length < 30) {
        return `自己紹介文は最低30文字以上入力してください（現在 ${bioClean.length}文字）`;
      }
      if (/(.)\1{4,}/.test(bioClean) || new Set(bioClean.replace(/\s+/g, '').split('')).size < 8) {
        return '同じ文字の連続や意味のない文章は登録できません。自然な自己紹介をご記入ください';
      }
    } else if (step === 10) {
      if (birthAge === null || birthAge < 18) return '満18歳以上の正しい生年月日を入力してください';
      if (!idDocPreview || aiVerifyStatus === 'unsubmitted') {
        return '本人確認書類（学生証または公的証明書）をアップロードしてください';
      }
      if (aiVerifyStatus === 'ai_reviewing') return 'AI一次審査を実行中です。完了までお待ちください';
      if (aiVerifyStatus === 'rejected') {
        return aiVerifyReason || '証明書の確認に失敗しました。有効な証明書を再提出してください';
      }
    }
    return null;
  };

  const currentStepCanAdvance = stepValidationError(wizardStep) === null;

  const handleNextWizardStep = () => {
    const err = stepValidationError(wizardStep);
    if (err) {
      setWizardError(err);
      return;
    }
    setWizardError(null);
    setWizardStep((s) => (s < 10 ? ((s + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10) : 10));
  };

  const selectAgeOption = (ageOpt: string) => {
    setWizardError(null);
    setDraftSpecs((p) => ({ ...p, age: ageOpt }));
    const container = ageScrollRef.current;
    if (!container) return;
    const btn = container.querySelector<HTMLElement>(`[data-age-opt="${ageOpt}"]`);
    btn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  const stepAgeBy = (delta: number) => {
    const curIdx = draftSpecs.age
      ? KOMA_AGE_OPTIONS.indexOf(draftSpecs.age as (typeof KOMA_AGE_OPTIONS)[number])
      : -1;
    const nextIdx =
      curIdx === -1 ? (delta > 0 ? 2 : 0) : Math.max(0, Math.min(KOMA_AGE_OPTIONS.length - 1, curIdx + delta));
    selectAgeOption(KOMA_AGE_OPTIONS[nextIdx]);
  };

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[#FFFFFF]">
      <header className="shrink-0 glass-bar px-4 pt-2.5 pb-2 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[15.5px] font-bold tracking-tight text-[#111111] whitespace-nowrap">コマ友 初期登録</h1>
          <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] shrink-0">
            STEP {wizardStep} / 10
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857]">
            完成度 {completionPct}%
          </span>
          {wizardStep > 1 && (
            <button
              type="button"
              onClick={() => {
                setWizardError(null);
                setWizardStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10) : 1));
              }}
              className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]"
            >
              ‹ 戻る
            </button>
          )}
        </div>
      </header>

      <div className="shrink-0 px-4 pt-2 pb-1">
        <div className="grid grid-cols-10 gap-1">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <div
              key={n}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                n < wizardStep ? 'bg-[#10B981]' : n === wizardStep ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
              }`}
            />
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-2.5">
        {wizardStep === 1 && (
          <div className="space-y-2.5 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">① 写真と一言（異なる2枚以上・必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">
                1枚目がカードに表示されます。同じ写真の重複登録はできません。すべての写真に一言（2〜20文字）が必須です。
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[0, 1, 2, 3, 4].map((slotIdx) => {
                const photo = gatePhotos[slotIdx];
                if (photo) {
                  const isCaptionEmpty = photo.caption.trim().length < 2;
                  const showCaptionErr = Boolean(wizardError && isCaptionEmpty);
                  return (
                    <div key={slotIdx} className="space-y-1">
                      <div
                        className={`relative aspect-square rounded-2xl overflow-hidden border ${
                          slotIdx === 0 ? 'border-[#111111] border-[1.5px]' : 'border-[#E4E4E7]'
                        }`}
                      >
                        <EditorialPhoto scene={photo.scene} customUrl={photo.customUrl} />
                        {slotIdx === 0 ? (
                          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                            ★ 代表画像
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setGatePhotos((prev) => {
                                const picked = prev[slotIdx];
                                if (!picked) return prev;
                                return [picked, ...prev.filter((_, idx) => idx !== slotIdx)];
                              })
                            }
                            className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] text-[9px] font-bold shadow-sm"
                          >
                            代表にする
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setWizardError(null);
                            setGatePhotos((prev) => prev.filter((_, idx) => idx !== slotIdx));
                          }}
                          className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#111111]/80 text-[#FFFFFF] text-[10px] font-bold"
                          aria-label="写真を削除"
                        >
                          ✕
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={20}
                        value={photo.caption}
                        onChange={(e) => {
                          if (wizardError) setWizardError(null);
                          const val = e.target.value.slice(0, 20);
                          setGatePhotos((prev) =>
                            prev.map((p, idx) => (idx === slotIdx ? { ...p, caption: val } : p))
                          );
                        }}
                        placeholder={`一言必須 (${photo.caption.length}/20)`}
                        className={`w-full rounded-xl px-2 py-1 text-[10.5px] text-center border focus:outline-none transition ${
                          showCaptionErr
                            ? 'bg-[#FEF2F2] border-[#EF4444] ring-1 ring-[#EF4444]/30 text-[#991B1B] placeholder:text-[#EF4444]'
                            : isCaptionEmpty
                              ? 'bg-[#F4F4F5] border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111]'
                              : 'bg-[#FFFFFF] border-[#111111]/40 font-semibold text-[#111111]'
                        }`}
                      />
                    </div>
                  );
                }
                if (slotIdx > Math.max(1, gatePhotos.length) || slotIdx >= 5) return null;
                return (
                  <label
                    key={slotIdx}
                    className="aspect-square rounded-2xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#111111] flex flex-col items-center justify-center gap-1 cursor-pointer transition smooth-tap"
                  >
                    <div className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center text-[16px] font-light text-[#111111]">
                      +
                    </div>
                    <div className="text-center text-[10.5px] font-bold text-[#111111]">
                      {slotIdx === 0 ? '1枚目 · 代表' : slotIdx === 1 ? '2枚目 · 必須' : `${slotIdx + 1}枚目`}
                    </div>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onGatePhotoUpload(e)} />
                  </label>
                );
              })}
            </div>
            {gatePhotos.length > 0 && gatePhotos.some((p) => p.caption.trim().length < 2) && (
              <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                <div className="text-[10px] font-bold text-[#71717A]">ワンタップで一言を入れる</div>
                <div className="flex flex-wrap gap-1">
                  {KOMA_CAPTION_SUGGESTIONS.map((hint) => (
                    <button
                      key={hint}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setGatePhotos((prev) => {
                          const emptyIdx = prev.findIndex((p) => p.caption.trim().length < 2);
                          const targetIdx = emptyIdx !== -1 ? emptyIdx : 0;
                          return prev.map((p, i) => (i === targetIdx ? { ...p, caption: hint.slice(0, 20) } : p));
                        });
                      }}
                      className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[10px] font-semibold text-[#111111] smooth-tap"
                    >
                      + {hint}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {wizardStep === 2 && (
          <div className="space-y-3 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">② 目的バッジを選択（必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">ミスマッチ防止のため、コマ友で探したい相手・目的を1つ選んでください。</p>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {KOMA_PURPOSE_BADGES.map((badge) => {
                const active = draftPurpose === badge;
                return (
                  <button
                    key={badge}
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftPurpose(badge);
                    }}
                    className={`p-3 rounded-2xl border text-left transition smooth-tap flex items-center justify-between gap-2 ${
                      active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111] hover:border-[#111111]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold">{badge}</div>
                      <div className={`text-[10px] mt-0.5 leading-snug ${active ? 'text-[#D4D4D8]' : 'text-[#71717A]'}`}>
                        {KOMA_PURPOSE_DESCRIPTIONS[badge]}
                      </div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-bold shrink-0 ${
                        active ? 'bg-[#FFFFFF] border-[#FFFFFF] text-[#111111]' : 'border-[#D4D4D8] text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {wizardStep === 3 && (
          <div className="space-y-3 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">③ 年齢・性別・公開範囲（必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">年齢は18〜29歳まで左右スワイプ／ドラッグ／矢印で選択できます。</p>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#111111]">年齢（必須 · 18〜29歳）</span>
                <span className={`font-num text-[12px] font-bold ${draftSpecs.age ? 'text-[#111111]' : 'text-[#EF4444]'}`}>
                  {draftSpecs.age || '未選択'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="前の年齢"
                  onClick={() => stepAgeBy(-1)}
                  className="w-7 h-8 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] shrink-0 smooth-tap"
                >
                  ‹
                </button>
                <div
                  ref={ageScrollRef}
                  data-no-chapter-swipe="strict"
                  onPointerDown={(e) => {
                    if (e.pointerType === 'touch' || e.button !== 0) return;
                    ageDragRef.current = {
                      active: true,
                      startX: e.clientX,
                      scrollLeft: e.currentTarget.scrollLeft,
                      moved: false,
                    };
                    ageDidDragRef.current = false;
                  }}
                  onPointerMove={(e) => {
                    const st = ageDragRef.current;
                    if (!st.active) return;
                    const dx = e.clientX - st.startX;
                    if (Math.abs(dx) > 5) {
                      st.moved = true;
                      ageDidDragRef.current = true;
                    }
                    e.currentTarget.scrollLeft = st.scrollLeft - dx;
                  }}
                  onPointerUp={() => {
                    ageDragRef.current.active = false;
                    setTimeout(() => {
                      ageDidDragRef.current = false;
                    }, 40);
                  }}
                  onPointerCancel={() => {
                    ageDragRef.current.active = false;
                    ageDidDragRef.current = false;
                  }}
                  onWheel={(e) => {
                    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
                  }}
                  className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar snap-x touch-pan-x cursor-grab active:cursor-grabbing py-0.5 select-none"
                >
                  {KOMA_AGE_OPTIONS.map((ageOpt) => {
                    const active = draftSpecs.age === ageOpt;
                    return (
                      <button
                        key={ageOpt}
                        type="button"
                        data-age-opt={ageOpt}
                        onClick={() => {
                          if (ageDidDragRef.current) return;
                          selectAgeOption(ageOpt);
                        }}
                        className={`snap-center px-3 py-1.5 rounded-full font-num text-[11px] font-bold border shrink-0 smooth-tap ${
                          active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {ageOpt}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  aria-label="次の年齢"
                  onClick={() => stepAgeBy(1)}
                  className="w-7 h-8 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] shrink-0 smooth-tap"
                >
                  ›
                </button>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#111111]">性別（必須 · カード左上にカラー表示）</span>
                  {!draftGender && <span className="text-[10px] font-bold text-[#EF4444]">未選択</span>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: '男性' as const, color: '#93C5FD' },
                    { id: '女性' as const, color: '#F9A8D4' },
                  ]).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setDraftGender(g.id);
                      }}
                      className={`py-2.5 rounded-xl text-[12px] font-bold border flex items-center justify-center gap-2 smooth-tap ${
                        draftGender === g.id ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      <span className="w-3 h-3 rounded-full border border-white/80 shrink-0" style={{ backgroundColor: g.color }} />
                      <span>{g.id}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer">
                  <input type="checkbox" checked={draftShowFaculty} onChange={(e) => setDraftShowFaculty(e.target.checked)} className="accent-[#111111]" />
                  <span>学部を表示</span>
                </label>
                <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer">
                  <input type="checkbox" checked={draftShowGrade} onChange={(e) => setDraftShowGrade(e.target.checked)} className="accent-[#111111]" />
                  <span>学年を表示</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => setExcludeSameDeptAndYear((v) => !v)}
                className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left smooth-tap ${
                  excludeSameDeptAndYear ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                }`}
              >
                <div>
                  <div className="text-[11px] font-bold">同学部・同学年を除外（知人バレ防止）</div>
                  <div className={`text-[9.5px] ${excludeSameDeptAndYear ? 'text-[#D4D4D8]' : 'text-[#71717A]'}`}>
                    {myFaculty || '自学部'}・{myYear || '同学年'}を非表示にする
                  </div>
                </div>
                <span className="font-num text-[10px] font-bold shrink-0">{excludeSameDeptAndYear ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>
        )}

        {wizardStep === 4 && (
          <div className="space-y-3 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">④ 身長・血液型・MBTI（必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">3項目すべて選択してください（身長「非公開」・MBTI「未設定」も可）。</p>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#111111]">身長</span>
                <div className="flex items-center gap-2">
                  <span className={`font-num text-[13px] font-black ${draftSpecs.height ? 'text-[#111111]' : 'text-[#EF4444]'}`}>
                    {!draftSpecs.height
                      ? '未設定（スライダーを動かす）'
                      : draftSpecs.height === '非公開'
                        ? '非公開'
                        : `${parsedHeightCm}cm${parsedHeightCm >= 190 ? '以上' : ''}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftSpecs((p) => ({ ...p, height: p.height === '非公開' ? '170cm' : '非公開' }));
                    }}
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${
                      draftSpecs.height === '非公開'
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    非公開
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={145}
                max={190}
                value={parsedHeightCm}
                disabled={draftSpecs.height === '非公開'}
                onChange={(e) => {
                  setWizardError(null);
                  const cm = Number(e.target.value);
                  setDraftSpecs((p) => ({ ...p, height: cm >= 190 ? '190cm以上' : `${cm}cm` }));
                }}
                className="w-full accent-[#111111] cursor-pointer"
              />
            </div>

            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#111111]">血液型</span>
                {!draftSpecs.bloodType && <span className="text-[10px] font-bold text-[#EF4444]">未選択</span>}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {BLOOD_TYPE_OPTIONS.map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftSpecs((p) => ({ ...p, bloodType: bt }));
                    }}
                    className={`py-2 rounded-xl font-num text-[10.5px] font-bold border smooth-tap ${
                      draftSpecs.bloodType === bt
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {bt}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#111111]">MBTI（4軸スイッチ）</span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-num px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      draftSpecs.mbti ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#FEF2F2] text-[#EF4444] border border-[#FECACA]'
                    }`}
                  >
                    {draftSpecs.mbti || '未選択'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftSpecs((p) => ({ ...p, mbti: p.mbti === '未設定' ? 'ENFJ' : '未設定' }));
                    }}
                    className="text-[10px] font-semibold text-[#71717A] underline"
                  >
                    {draftSpecs.mbti === '未設定' ? '選ぶ' : '未設定'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  { idx: 0, pair: ['E', 'I'], labels: ['外向 E', '内向 I'] },
                  { idx: 1, pair: ['N', 'S'], labels: ['直観 N', '現実 S'] },
                  { idx: 2, pair: ['F', 'T'], labels: ['共感 F', '論理 T'] },
                  { idx: 3, pair: ['J', 'P'], labels: ['計画 J', '柔軟 P'] },
                ] as const).map((axis) => {
                  const activeChar = currentMbti ? currentMbti[axis.idx] : '';
                  return (
                    <div key={axis.idx} className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl p-1 flex flex-col gap-1">
                      {axis.pair.map((ch, pIdx) => {
                        const isOn = Boolean(currentMbti) && activeChar === ch;
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => {
                              setWizardError(null);
                              const base = currentMbti || 'ENFJ';
                              const chars = base.split('');
                              chars[axis.idx] = ch;
                              setDraftSpecs((p) => ({ ...p, mbti: chars.join('') }));
                            }}
                            className={`py-1.5 rounded-lg font-num text-[10px] font-bold transition smooth-tap ${
                              isOn ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:bg-[#F4F4F5]'
                            }`}
                          >
                            {axis.labels[pIdx]}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {wizardStep === 5 && (
          <div className="space-y-3 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">⑤ 出身地を選択（必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">地元トークで距離が縮まりやすくなります。エリアを選んで都道府県を選択してください。</p>
            </div>
            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#111111]">エリア</span>
                <span className={`text-[11px] font-bold ${draftSpecs.birthplace ? 'text-[#111111]' : 'text-[#EF4444]'}`}>
                  {draftSpecs.birthplace || '都道府県未選択'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PREFECTURE_REGION_GROUPS.map((g) => (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() => setPrefRegion(g.label)}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border ${
                      prefRegion === g.label ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
              {currentRegionGroup ? (
                <div className="pt-2 border-t border-[#E4E4E7] flex flex-wrap gap-1.5">
                  {currentRegionGroup.prefs.map((pref) => (
                    <button
                      key={pref}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setDraftSpecs((p) => ({ ...p, birthplace: pref }));
                      }}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold border smooth-tap ${
                        draftSpecs.birthplace === pref
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {pref}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="pt-2 border-t border-[#E4E4E7] text-[10.5px] text-[#71717A]">
                  上のエリアをタップして都道府県を表示してください
                </div>
              )}
            </div>
          </div>
        )}

        {wizardStep === 6 && (
          <div className="space-y-2.5 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">⑥ ライフスタイル・会う希望（全項目必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">会話のテンポや希望が合う相手とマッチしやすくなります。</p>
            </div>
            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              {(
                [
                  { key: 'alcohol' as const, label: 'お酒', opts: ALCOHOL_OPTIONS },
                  { key: 'smoking' as const, label: 'タバコ', opts: SMOKING_OPTIONS },
                  { key: 'holiday' as const, label: '休日', opts: HOLIDAY_OPTIONS },
                  { key: 'replyPace' as const, label: '連絡頻度', opts: REPLY_PACE_OPTIONS },
                ] as const
              ).map((row) => (
                <div key={row.key}>
                  <div className="flex items-center justify-between text-[10px] font-bold mb-1">
                    <span className="text-[#111111]">{row.label}</span>
                    {!draftSpecs[row.key] && <span className="text-[#EF4444]">未選択</span>}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {row.opts.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setWizardError(null);
                          setDraftSpecs((p) => ({ ...p, [row.key]: opt }));
                        }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border smooth-tap ${
                          draftSpecs[row.key] === opt
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] font-bold">
                <span className="text-[#111111]">関係・会うまでの希望（2文字以上必須）</span>
                {draftSpecs.meetPref.trim().length < 2 && <span className="text-[#EF4444] text-[10px]">未入力</span>}
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  'まず電話したい',
                  'すぐ会いたい',
                  '趣味を共有したい',
                  'ご飯・カフェに行きたい',
                  '勉強・就活を一緒にしたい',
                ].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftSpecs((p) => ({ ...p, meetPref: opt }));
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border smooth-tap ${
                      draftSpecs.meetPref === opt
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={24}
                value={draftSpecs.meetPref}
                onChange={(e) => {
                  if (wizardError) setWizardError(null);
                  setDraftSpecs((p) => ({ ...p, meetPref: e.target.value }));
                }}
                placeholder="選択または自由記入（24文字以内）"
                className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11px] font-semibold focus:outline-none focus:border-[#111111]"
              />
            </div>
          </div>
        )}

        {wizardStep === 7 && (
          <div className="space-y-3 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">⑦ 好みカード（3枚以上必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">基本カードではあなたと一致した好みカードのみ優先表示されます。</p>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#111111]">公式好みカード · {draftKonomi.length}枚選択</span>
              <span className={`text-[10px] font-bold ${draftKonomi.length >= 3 ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                {draftKonomi.length >= 3 ? '✓ 条件クリア' : `あと${3 - draftKonomi.length}枚選択`}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {KONOMI_CARD_CATALOG.map((card) => {
                const active = draftKonomi.includes(card);
                return (
                  <button
                    key={card}
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftKonomi((prev) => (prev.includes(card) ? prev.filter((x) => x !== card) : [...prev, card]));
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border smooth-tap ${
                      active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {active ? `✓ ${card}` : `+ ${card}`}
                  </button>
                );
              })}
            </div>
            <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="text-[10.5px] font-bold text-[#111111]">オリジナル好みカード（任意）</div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={24}
                  value={newPrivateCardDraft}
                  onChange={(e) => setNewPrivateCardDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onCreatePrivateCard();
                    }
                  }}
                  placeholder="例: 深夜ドライブ"
                  className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11px]"
                />
                <button
                  type="button"
                  onClick={onCreatePrivateCard}
                  className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
                >
                  追加
                </button>
              </div>
              {myPrivateCustomCards.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {myPrivateCustomCards.map((pc) => (
                    <span key={pc} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] text-[#71717A]">
                      🔒 {pc}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {wizardStep === 8 && (
          <div className="space-y-2.5 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">⑧ プロフィール Q&A（全5問必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">すべての質問に2文字以上で回答してください。AI自己紹介文にも自動反映されます。</p>
            </div>
            <div className="space-y-1.5">
              {draftQa.map((item, idx) => {
                const isMissing = item.a.trim().length < 2;
                const showErr = Boolean(wizardError && isMissing);
                return (
                  <div key={item.q} className="p-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-[#111111]">Q{idx + 1}. {item.q}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setWizardError(null);
                          setDraftQa((prev) => prev.map((row, i) => (i === idx ? { ...row, a: KOMA_QA_HINTS[idx] ?? '' } : row)));
                        }}
                        className="text-[9.5px] font-bold text-[#111111] underline shrink-0"
                      >
                        例を入れる
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={80}
                      value={item.a}
                      onChange={(e) => {
                        if (wizardError) setWizardError(null);
                        setDraftQa((prev) => prev.map((row, i) => (i === idx ? { ...row, a: e.target.value } : row)));
                      }}
                      placeholder="回答を入力（必須 · 80文字以内）..."
                      className={`w-full rounded-xl px-2.5 py-1 text-[11px] border focus:outline-none ${
                        showErr ? 'bg-[#FEF2F2] border-[#EF4444] text-[#991B1B]' : 'bg-[#FFFFFF] border-[#E4E4E7] focus:border-[#111111]'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {wizardStep === 9 && (
          <div className="space-y-2.5 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">⑨ ボイス & AI自己紹介文（30字以上必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">入力内容をもとにAIが作成しました。内容を確認・編集してください。</p>
            </div>
            <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-[#111111]">ボイス自己紹介（最大15秒 · 任意）</div>
                  <div className="text-[9px] text-[#71717A]">声の雰囲気で安心感アップ</div>
                </div>
                <button
                  type="button"
                  onClick={() => void onToggleVoiceRecord()}
                  className={`px-3 py-1 rounded-full text-[10px] font-bold shrink-0 smooth-tap ${
                    voiceRecording ? 'bg-[#EF4444] text-[#FFFFFF] animate-pulse' : 'bg-[#111111] text-[#FFFFFF]'
                  }`}
                >
                  {voiceRecording ? `停止 (${voiceRecordSec}s/15s)` : myVoiceIntroUrl ? '録り直す' : '録音する'}
                </button>
              </div>
              {myVoiceIntroUrl && !voiceRecording && (
                <div className="px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleVoicePlay('self', myVoiceIntroUrl)}
                    className="px-2.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold"
                  >
                    {playingVoiceProfId === 'self' ? '❚❚ 停止' : `▶ 再生 (${myVoiceDurationSec}s)`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmVoiceDelete(true)}
                    className="text-[10px] font-semibold text-[#71717A] hover:text-[#EF4444]"
                  >
                    削除
                  </button>
                </div>
              )}
            </div>
            <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#111111]">✨ AI自己紹介文メーカー（必須）</span>
                <span className={`font-num text-[10px] font-bold ${bioReady ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                  {bioClean.length}文字 · 最低30字
                </span>
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {([
                  { id: 'friendly' as const, label: '✨ フレンドリー' },
                  { id: 'polite' as const, label: '✨ 丁寧め' },
                  { id: 'simple' as const, label: '✨ シンプル' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={bioGenerating}
                    onClick={() => void onRunAiBio(t.id)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border smooth-tap ${
                      bioTone === t.id ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    {bioGenerating && bioTone === t.id ? '生成中...' : t.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDraftSpecs((p) => ({ ...p, bio: '' }))}
                  className="px-2 py-0.5 rounded-full text-[9.5px] font-semibold text-[#71717A] hover:text-[#111111] underline ml-auto"
                >
                  白紙にする
                </button>
              </div>
              <textarea
                rows={4}
                value={draftSpecs.bio}
                onChange={(e) => {
                  if (wizardError) setWizardError(null);
                  setDraftSpecs((p) => ({ ...p, bio: e.target.value }));
                }}
                placeholder="学部・趣味・空きコマの過ごし方など30文字以上でご記入ください"
                className="w-full bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-2xl px-3 py-2 text-[11.5px] leading-[1.5] resize-none outline-none"
              />
            </div>
            {gatePhotos[0] && (
              <div className="p-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center gap-2.5">
                <KomaPhotoAvatar photo={gatePhotos[0]} sizeClass="w-11 h-11 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: draftGender === '女性' ? '#F9A8D4' : '#93C5FD' }}
                    />
                    <span className="text-[11.5px] font-bold text-[#111111] truncate">
                      {myName?.trim() || 'あなた'} · {draftSpecs.age || '年齢'}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#71717A] truncate">
                    {draftShowFaculty ? myFaculty : '学部非表示'} · {draftPurpose || '目的'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {wizardStep === 10 && (
          <div className="space-y-3 anim-fade">
            <div className="space-y-0.5">
              <h2 className="text-[16.5px] font-bold tracking-tight text-[#111111]">⑩ 本人確認（AI一次審査＋事務局承認）</h2>
              <p className="text-[10.5px] text-[#71717A]">
                学生証・公的証明書で年齢と在籍を確認します。提出画像は30日間暗号化保管のうえ自動完全削除されます。
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-[#FEF9C3]/70 border border-[#FDE047] text-[10.5px] text-[#854D0E] leading-relaxed">
              <strong>重要：</strong>AI一次審査の通過後、<strong>事務局による最終承認</strong>が完了するまでメッセージおよびメッセージ付きいいねの送信は制限されます。
            </div>
            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-[#111111]">生年月日（必須 · 証明書の記載と一致）</label>
                {birthAge !== null && (
                  <span className={`font-num text-[10px] font-bold ${birthAge >= 18 ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                    {birthAge}歳
                  </span>
                )}
              </div>
              <input
                type="date"
                value={idBirthDate}
                onChange={(e) => {
                  setWizardError(null);
                  setIdBirthDate(e.target.value);
                }}
                className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-2 text-[12px] text-[#111111]"
              />
            </div>
            <label className="block p-4 rounded-3xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#111111] text-center cursor-pointer space-y-2">
              {idDocPreview ? (
                <img src={idDocPreview} alt="提出証明書" className="h-28 mx-auto rounded-2xl object-cover border border-[#E4E4E7]" />
              ) : (
                <div className="text-[12px] font-bold text-[#111111]">学生証または公的身分証を選択（必須）</div>
              )}
              <div
                className={`text-[10.5px] leading-snug ${
                  aiVerifyStatus === 'rejected'
                    ? 'text-[#E11D48] font-bold'
                    : aiVerifyStatus === 'ai_passed'
                      ? 'text-[#059669] font-bold'
                      : 'text-[#71717A]'
                }`}
              >
                {aiVerifyStatus === 'ai_passed'
                  ? `✓ AI一次審査 通過（${aiVerifyDocType || '本人確認書類'}確認済 · 事務局承認待ち）`
                  : aiVerifyStatus === 'manual_review'
                    ? aiVerifyReason || '事務局の目視確認キューに登録しました'
                    : aiVerifyStatus === 'rejected'
                      ? aiVerifyReason || '画像が不鮮明または一致しません。再撮影してください'
                      : aiVerifyStatus === 'ai_reviewing'
                        ? 'AI一次審査を実行中（生年月日・大学名・鮮明度を検証しています）...'
                        : 'タップしてアップロード（生年月日入力後に選択）'}
              </div>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setWizardError(null);
                  const ageCheck = calcAgeFromIsoDate(idBirthDate);
                  if (ageCheck === null || ageCheck < 18) {
                    setWizardError(
                      ageCheck !== null && ageCheck < 18
                        ? '18歳未満の方はコマ友をご利用いただけません'
                        : '先に上の「生年月日」を正しく入力してから証明書を選択してください'
                    );
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = (ev) => {
                    const dataUrl = ev.target?.result;
                    if (typeof dataUrl === 'string') void onRunIdVerification(dataUrl);
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pt-2 pb-3 border-t border-[#E4E4E7] bg-[#FFFFFF] space-y-2">
        {wizardError && (
          <div role="alert" className="px-3 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[11px] font-bold anim-fade">
            {wizardError}
          </div>
        )}
        {wizardStep < 10 ? (
          <button
            type="button"
            onClick={handleNextWizardStep}
            className={`w-full py-3 rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
              currentStepCanAdvance ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            次へ ›
          </button>
        ) : (
          <button
            type="button"
            disabled={aiVerifyStatus === 'ai_reviewing'}
            onClick={onCompletePhotoGate}
            className={`w-full py-3 rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
              photosReady && allCaptionsFilled && bioReady && idReady
                ? 'bg-[#111111] text-[#FFFFFF]'
                : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            {aiVerifyStatus === 'ai_reviewing'
              ? 'AI審査中...'
              : aiVerifyStatus === 'ai_passed'
                ? 'AI確認完了 · コマ友をはじめる ›'
                : '事務局審査受付でコマ友をはじめる ›'}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmVoiceDelete}
        title="ボイス自己紹介を削除しますか？"
        message="録音したボイス自己紹介を削除します。"
        confirmLabel="削除する"
        danger
        onCancel={() => setConfirmVoiceDelete(false)}
        onConfirm={() => {
          onDeleteVoiceIntro();
          setConfirmVoiceDelete(false);
        }}
      />
    </div>
  );
}
