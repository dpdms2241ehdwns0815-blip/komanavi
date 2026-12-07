'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { DOODLE_LIST, KOMA_PURPOSE_BADGES } from '@/data/constants';
import { isDuplicateKomaPhoto, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import type { KomaBioTone } from '@/lib/komaBioGenerator';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { ExpandableBioText } from '@/components/koma/ExpandableBioText';
import {
  KOMA_AGE_OPTIONS,
  KOMA_PURPOSE_DESCRIPTIONS,
} from '@/components/koma/komaShared';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';

export type KomaWizardStepNum = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type KomaOnboardingChapterId = 'chap_visual_base' | 'chap_spec_preference' | 'chap_story_verify';

export const KOMA_ONBOARDING_CHAPTER_MAP: Record<KomaWizardStepNum, KomaOnboardingChapterId> = {
  1: 'chap_visual_base',
  2: 'chap_visual_base',
  3: 'chap_spec_preference',
  4: 'chap_spec_preference',
  5: 'chap_spec_preference',
  6: 'chap_story_verify',
  7: 'chap_story_verify',
};

const TOTAL_WIZARD_STEPS = 7;
export const FOCUS_AREA_DELIMITER = ' || ';

// 12 crisp single-line University Life Style tags (strictly single line, zero wrapping)
export const UNIVERSITY_LIFE_STYLES = [
  '朝型・1限派',
  '午後ゆったり派',
  '図書館で集中派',
  '学食・カフェ派',
  'バイト中心派',
  'サークル中心派',
  'ひとり時間重視',
  'みんなで交流派',
  '週1〜2回交流',
  '当日合流OK派',
  '通話・作業歓迎',
  '対面トーク好き',
] as const;

const JAPAN_ARCHIPELAGO_AREAS = [
  {
    id: 'hokkaido',
    label: '北海道',
    sub: 'Hokkaido',
    regionGroup: '北海道・東北',
    gridCls: 'col-start-5 col-span-2 row-start-1',
    prefs: ['北海道'],
  },
  {
    id: 'tohoku',
    label: '東北',
    sub: 'Tohoku',
    regionGroup: '北海道・東北',
    gridCls: 'col-start-5 col-span-2 row-start-2',
    prefs: ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県'],
  },
  {
    id: 'chugoku',
    label: '中国',
    sub: 'Chugoku',
    regionGroup: '中国・四国',
    gridCls: 'col-start-2 col-span-1 row-start-3',
    prefs: ['広島県', '岡山県', '山口県', '鳥取県', '島根県'],
  },
  {
    id: 'kansai',
    label: '関西',
    sub: 'Kansai',
    regionGroup: '関西',
    gridCls: 'col-start-3 col-span-1 row-start-3',
    prefs: ['大阪府', '京都府', '兵庫県', '滋賀県', '奈良県', '和歌山県'],
  },
  {
    id: 'chubu',
    label: '中部',
    sub: 'Chubu',
    regionGroup: '中部',
    gridCls: 'col-start-4 col-span-1 row-start-3',
    prefs: ['愛知県', '静岡県', '岐阜県', '三重県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県'],
  },
  {
    id: 'kanto',
    label: '関東',
    sub: 'Kanto',
    regionGroup: '関東',
    gridCls: 'col-start-5 col-span-2 row-start-3',
    prefs: ['東京都', '神奈川県', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県'],
  },
  {
    id: 'kyushu',
    label: '九州・沖縄',
    sub: 'Kyushu',
    regionGroup: '九州・沖縄',
    gridCls: 'col-start-1 col-span-2 row-start-4',
    prefs: ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'],
  },
  {
    id: 'shikoku',
    label: '四国',
    sub: 'Shikoku',
    regionGroup: '中国・四国',
    gridCls: 'col-start-3 col-span-1 row-start-4',
    prefs: ['香川県', '愛媛県', '徳島県', '高知県'],
  },
  {
    id: 'overseas',
    label: '海外',
    sub: 'Overseas',
    regionGroup: '海外',
    gridCls: 'col-start-5 col-span-2 row-start-4',
    prefs: ['中国', '韓国', 'アメリカ', 'ベトナム', '台湾', 'タイ', 'インドネシア', 'マレーシア', 'イギリス', 'オーストラリア'],
  },
] as const;

export const DEFAULT_CAMPUS_FOCUS_AREAS = [
  '期末試験・過去問対策',
  'レポート・論文執筆',
  'ゼミ・研究室選考',
  'TOEIC・英語資格',
  'ITパスポート・基本情報',
  '簿記・会計・FP',
  '公務員・教員採用試験',
  '院試・大学院進学',
  '27卒・28卒インターン',
  'ES添削・面接練習',
  '留学・国際交流',
  'プログラミング・開発',
  'デザイン・映像制作',
  '起業・ビジネスコンペ',
  'ボランティア・地域活動',
  '学内サークル・インカレ',
  '空きコマ勉強・作業',
  '学食・周辺カフェ開拓',
] as const;

export function parseFocusAreaList(raw: string | undefined): string[] {
  if (!raw) return [];
  if (raw.includes(FOCUS_AREA_DELIMITER)) {
    return raw
      .split(FOCUS_AREA_DELIMITER)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
  }
  if ((DEFAULT_CAMPUS_FOCUS_AREAS as readonly string[]).includes(raw.trim())) {
    return [raw.trim()];
  }
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s !== '土日休み' && s !== '非公開');
}

export interface KomaOnboardingWizardProps {
  uniName?: string;
  myName?: string;
  myFaculty: string;
  myYear: string;
  myPrivateCustomCards?: string[];
  wizardStep: KomaWizardStepNum;
  setWizardStep: React.Dispatch<React.SetStateAction<KomaWizardStepNum>>;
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
  onBirthplaceManualSelect?: () => void;
  draftKonomi?: string[];
  setDraftKonomi?: React.Dispatch<React.SetStateAction<string[]>>;
  newPrivateCardDraft?: string;
  setNewPrivateCardDraft?: React.Dispatch<React.SetStateAction<string>>;
  draftQa?: { q: string; a: string }[];
  setDraftQa?: React.Dispatch<React.SetStateAction<{ q: string; a: string }[]>>;
  bioTone: KomaBioTone;
  bioGenerating: boolean;
  idBirthDate: string;
  setIdBirthDate: React.Dispatch<React.SetStateAction<string>>;
  idDocPreview: string | null;
  aiVerifyStatus: KomaAiVerifyStatus;
  aiVerifyReason: string | null;
  aiVerifyDocType: string | null;
  sufficiencyNote?: string | null;
  onGatePhotoUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onCreatePrivateCard?: () => void;
  onRunAiBio: (toneOverride?: KomaBioTone, forceRealAi?: boolean) => Promise<void>;
  onRunIdVerification: (dataUrl: string) => Promise<void>;
  onCompletePhotoGate: () => void;
}

export function KomaOnboardingWizard({
  uniName,
  myName,
  myFaculty,
  myYear,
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
  onBirthplaceManualSelect,
  bioTone,
  bioGenerating,
  onGatePhotoUpload,
  onRunAiBio,
  onCompletePhotoGate,
}: KomaOnboardingWizardProps) {
  const existingAvatarMatch =
    gatePhotos.length === 1 && gatePhotos[0]?.customUrl?.startsWith('/assets/doodles/doodle_')
      ? gatePhotos[0].customUrl
      : null;
  const [visualMode, setVisualMode] = useState<'photos' | 'avatar'>(() =>
    existingAvatarMatch ? 'avatar' : 'photos'
  );
  const [selectedDoodleNo, setSelectedDoodleNo] = useState<string>(() => {
    const m = existingAvatarMatch?.match(/doodle_(\d+)\.png/);
    return m ? m[1] : '';
  });
  const [avatarCaption, setAvatarCaption] = useState<string>(() =>
    existingAvatarMatch ? gatePhotos[0]?.caption ?? '' : ''
  );

  const [customFocusOptions, setCustomFocusOptions] = useState<string[]>([]);
  const [customFocusDraft, setCustomFocusDraft] = useState('');
  const [pledgeAgreed, setPledgeAgreed] = useState(false);

  const selectedFocusList = parseFocusAreaList(draftSpecs.holiday);
  const allFocusCatalog = [
    ...DEFAULT_CAMPUS_FOCUS_AREAS,
    ...customFocusOptions.filter((c) => !(DEFAULT_CAMPUS_FOCUS_AREAS as readonly string[]).includes(c)),
    ...selectedFocusList.filter(
      (s) => !(DEFAULT_CAMPUS_FOCUS_AREAS as readonly string[]).includes(s) && !customFocusOptions.includes(s)
    ),
  ];

  const toggleFocusArea = (area: string) => {
    setWizardError(null);
    const exists = selectedFocusList.includes(area);
    const next = exists ? selectedFocusList.filter((a) => a !== area) : [...selectedFocusList, area];
    setDraftSpecs((p) => ({ ...p, holiday: next.join(FOCUS_AREA_DELIMITER) }));
  };

  const handleAddCustomFocus = () => {
    const clean = customFocusDraft.trim().replace(/^#/, '').replace(/\|\|/g, '');
    if (clean.length < 2) {
      setWizardError('関心領域は2文字以上で入力してください');
      return;
    }
    const safety = detectCommunitySafetyViolation(clean);
    if (!safety.ok && safety.severity === 'block') {
      setWizardError(safety.message || '利用規約違反の表現は追加できません');
      return;
    }
    setWizardError(null);
    if (!customFocusOptions.includes(clean)) {
      setCustomFocusOptions((prev) => [...prev, clean]);
    }
    if (!selectedFocusList.includes(clean)) {
      const next = [...selectedFocusList, clean];
      setDraftSpecs((p) => ({ ...p, holiday: next.join(FOCUS_AREA_DELIMITER) }));
    }
    setCustomFocusDraft('');
  };

  const selectCampusAvatar = (no: string, defaultCaption?: string) => {
    setWizardError(null);
    setSelectedDoodleNo(no);
    const nextCap = (defaultCaption ?? avatarCaption).trim() || avatarCaption;
    const url = `/assets/doodles/doodle_${no}.png`;
    setGatePhotos([{ scene: 'campus_coffee', caption: nextCap, customUrl: url }]);
  };

  const updateAvatarCaption = (text: string) => {
    setWizardError(null);
    const trimmed = text.slice(0, 20);
    setAvatarCaption(trimmed);
    if (selectedDoodleNo) {
      setGatePhotos([
        {
          scene: 'campus_coffee',
          caption: trimmed,
          customUrl: `/assets/doodles/doodle_${selectedDoodleNo}.png`,
        },
      ]);
    }
  };

  const realPhotos = gatePhotos.filter(
    (p) => Boolean(p.customUrl) && !p.customUrl?.startsWith('/assets/doodles/doodle_')
  );

  const step1Ready =
    visualMode === 'avatar'
      ? Boolean(selectedDoodleNo) && avatarCaption.trim().length >= 2
      : realPhotos.length >= 2 && realPhotos.every((p) => p.caption.trim().length >= 2);

  const bioClean = draftSpecs.bio.trim();
  const bioReady =
    bioClean.length >= 30 &&
    !/(.)\1{4,}/.test(bioClean) &&
    new Set(bioClean.replace(/\s+/g, '').split('')).size >= 8;

  const completionPct = Math.min(
    100,
    Math.round(
      (step1Ready ? 18 : 6) +
        (draftPurpose && draftGender ? 14 : 0) +
        (draftSpecs.age ? 10 : 0) +
        (draftSpecs.meetPref.trim().length >= 2 ? 12 : 0) +
        (draftSpecs.birthplace ? 12 : 0) +
        (selectedFocusList.length >= 2 ? 14 : selectedFocusList.length * 6) +
        (bioReady ? 14 : 0) +
        (pledgeAgreed ? 6 : 0)
    )
  );

  const [manualArchipelagoId, setManualArchipelagoId] = useState<string | null>(null);
  const savedBirthplaceArea = JAPAN_ARCHIPELAGO_AREAS.find(
    (area) => (area.prefs as readonly string[]).includes(draftSpecs.birthplace)
  );
  const overseasArea = JAPAN_ARCHIPELAGO_AREAS.find((area) => area.id === 'overseas');
  const customBirthplace = draftSpecs.birthplace && !savedBirthplaceArea ? draftSpecs.birthplace : '';
  const activeArchipelagoArea =
    JAPAN_ARCHIPELAGO_AREAS.find((area) => area.id === manualArchipelagoId) ??
    savedBirthplaceArea ??
    (customBirthplace ? overseasArea : undefined) ??
    JAPAN_ARCHIPELAGO_AREAS.find((area) => area.regionGroup === prefRegion) ??
    JAPAN_ARCHIPELAGO_AREAS[5];

  const stepValidationError = (step: KomaWizardStepNum): string | null => {
    if (step === 1) {
      if (visualMode === 'avatar') {
        if (!selectedDoodleNo) return 'キャンパスアバターから1つ選択してください';
        if (avatarCaption.trim().length < 2) return '一言ステータス（2〜20文字）を入力してください';
        const capCheck = detectCommunitySafetyViolation(avatarCaption);
        if (!capCheck.ok && capCheck.severity === 'block') {
          return capCheck.message || '一言ステータスに利用規約違反の表現が含まれています';
        }
      } else {
        if (realPhotos.length < 2) return `異なる写真を2枚以上登録してください（現在 ${realPhotos.length}枚）`;
        const emptyIdx = realPhotos.findIndex((p) => p.caption.trim().length < 2);
        if (emptyIdx !== -1) return `写真${emptyIdx + 1}枚目の「一言（2〜20文字）」を入力してください`;
        for (let i = 0; i < realPhotos.length; i++) {
          const capCheck = detectCommunitySafetyViolation(realPhotos[i].caption);
          if (!capCheck.ok && capCheck.severity === 'block') {
            return capCheck.message || `写真${i + 1}枚目の一言に利用規約違反の表現が含まれています`;
          }
        }
      }
    } else if (step === 2) {
      if (!draftPurpose) return '主な利用目的を1つ選択してください';
      if (!draftGender) return '性別（男性・女性）を選択してください';
      if (!draftSpecs.age) return '年齢（18〜29歳）を選択してください';
    } else if (step === 3) {
      if (draftSpecs.meetPref.trim().length < 2) {
        return '「大学生活スタイル」を選択または2文字以上で入力してください';
      }
    } else if (step === 4) {
      if (!draftSpecs.birthplace.trim()) return '出身地を選択または入力してください';
      const check = detectCommunitySafetyViolation(draftSpecs.birthplace.trim());
      if (!check.ok && check.severity === 'block') return check.message || '出身地を確認してください';
    } else if (step === 5) {
      if (selectedFocusList.length < 2) {
        return `キャンパス関心領域を2個以上選択してください（現在 ${selectedFocusList.length}個）`;
      }
    } else if (step === 6) {
      if (bioClean.length < 30) {
        return `自己紹介文は30文字以上入力してください（現在 ${bioClean.length}文字）`;
      }
      if (/(.)\1{4,}/.test(bioClean) || new Set(bioClean.replace(/\s+/g, '').split('')).size < 8) {
        return '同じ文字の連続は無効です。自然な自己紹介文を入力してください';
      }
      const bioCheck = detectCommunitySafetyViolation(bioClean);
      if (!bioCheck.ok && bioCheck.severity === 'block') {
        return bioCheck.message || '自己紹介文に利用規約違反の表現が含まれています';
      }
    } else if (step === 7) {
      if (!pledgeAgreed) return '学内コミュニティ安全規約への同意チェック（必須）を行ってください';
    }
    return null;
  };

  const currentStepCanAdvance = stepValidationError(wizardStep) === null;

  const handleNextWizardStep = async () => {
    const err = stepValidationError(wizardStep);
    if (err) {
      setWizardError(err);
      return;
    }
    if (wizardStep === 1 && visualMode === 'photos') {
      const seen: string[] = [];
      for (let i = 0; i < realPhotos.length; i++) {
        const u = realPhotos[i]?.customUrl;
        if (!u) continue;
        if (await isDuplicateKomaPhoto(u, seen)) {
          setWizardError(`${i + 1}枚目が他の写真と重複しています。別の写真に変更してください。`);
          return;
        }
        seen.push(u);
      }
      setGatePhotos(realPhotos);
    }
    setWizardError(null);
    setWizardStep((s) => (s < TOTAL_WIZARD_STEPS ? ((s + 1) as KomaWizardStepNum) : TOTAL_WIZARD_STEPS));
  };

  return (
    <div
      data-koma-chapter={KOMA_ONBOARDING_CHAPTER_MAP[wizardStep]}
      className="koma-wizard flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[#FFFFFF]"
    >
      <header className="shrink-0 glass-bar px-4 pt-3 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {wizardStep > 1 && (
            <button
              type="button"
              onClick={() => {
                setWizardError(null);
                setWizardStep((s) => (s > 1 ? ((s - 1) as KomaWizardStepNum) : 1));
              }}
              aria-label="戻る"
              className="w-8 h-8 -ml-1.5 rounded-full flex items-center justify-center text-[#111111] hover:bg-[#F4F4F5] transition smooth-tap shrink-0"
            >
              <AppIcon name="chevronLeft" className="w-5 h-5" />
            </button>
          )}
          <h1 className="text-[16px] font-bold tracking-[-0.015em] text-[#111111] whitespace-nowrap">
            コマ友 初期登録
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-num text-[11.5px] font-semibold text-[#71717A] tracking-wide">
            {wizardStep} / {TOTAL_WIZARD_STEPS}
          </span>
          <span className="sr-only">{completionPct}%</span>
        </div>
      </header>

      <div className="shrink-0 px-5 pt-0.5 pb-2.5 bg-[#FFFFFF]">
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: TOTAL_WIZARD_STEPS }, (_, idx) => {
            const stepNum = idx + 1;
            const active = stepNum <= wizardStep;
            return (
              <div
                key={stepNum}
                className={`h-[3px] rounded-full transition-colors duration-300 ${
                  active ? 'bg-[#111111]' : 'bg-[#EFEFF2]'
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="koma-wizard-body flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-1 pb-4 flex flex-col">
        {/* STEP 1: Photos (2+) OR 35 Campus Characters */}
        {wizardStep === 1 && (
          <div className="flex-1 min-h-0 flex flex-col gap-3.5 anim-fade">
            <div className="space-y-3 shrink-0">
              <div>
                <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                  STEP 01 · VISUAL
                </div>
                <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                  プロフィール画像を設定
                </h2>
                <p className="text-[12.5px] text-[#71717A] mt-1">
                  写真または公式アバターからあなたの雰囲気を表現できます
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[15px] bg-[#F4F4F5]">
                <button
                  type="button"
                  onClick={() => {
                    setWizardError(null);
                    setVisualMode('photos');
                    if (existingAvatarMatch) setGatePhotos([]);
                  }}
                  className={`py-2 px-2 rounded-[11px] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition ${
                    visualMode === 'photos'
                      ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  <AppIcon name="camera" className="w-3.5 h-3.5" />
                  <span>写真（2枚以上）</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWizardError(null);
                    setVisualMode('avatar');
                  }}
                  className={`py-2 px-2 rounded-[11px] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition ${
                    visualMode === 'avatar'
                      ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  <AppIcon name="palette" className="w-3.5 h-3.5" />
                  <span>アバター</span>
                </button>
              </div>
            </div>

            {visualMode === 'photos' ? (
              <>
                <div className="grid grid-cols-2 grid-rows-2 gap-2.5 flex-1 min-h-0">
                  {realPhotos.slice(0, 4).map((ph, idx) => {
                    const captionBlank = ph.caption.trim().length < 2;
                    return (
                      <div
                        key={`${ph.scene}-${idx}`}
                        className="p-2 rounded-[22px] bg-[#FAF9F6] shadow-[0_2px_10px_rgba(17,17,17,0.04)] gap-2 flex flex-col min-h-0 h-full overflow-hidden"
                      >
                        <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                          <div className="h-full max-w-full aspect-[3/4] rounded-[16px] overflow-hidden relative bg-[#FFFFFF]">
                            <EditorialPhoto scene={ph.scene} caption="" customUrl={ph.customUrl} />
                            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#111111]/75 text-[#FFFFFF] text-[9.5px] font-semibold">
                              {idx === 0 ? '代表' : `${idx + 1}枚目`}
                            </span>
                            <button
                              type="button"
                              aria-label="削除"
                              onClick={() => setGatePhotos(realPhotos.filter((_, i) => i !== idx))}
                              className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#111111]/70 text-[#FFFFFF] text-[10px] flex items-center justify-center"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          maxLength={20}
                          value={ph.caption}
                          onChange={(e) => {
                            setWizardError(null);
                            setGatePhotos(
                              realPhotos.map((row, i) =>
                                i === idx ? { ...row, caption: e.target.value.slice(0, 20) } : row
                              )
                            );
                          }}
                          aria-label={`写真${idx + 1}枚目の一言`}
                          placeholder="一言を添える（2〜20字）"
                          className={`shrink-0 w-full rounded-[11px] px-2.5 py-1.5 text-[11px] font-medium focus:outline-none transition ${
                            wizardError && captionBlank
                              ? 'bg-[#FEF2F2] ring-[1.5px] ring-[#EF4444]'
                              : 'bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111]'
                          }`}
                        />
                      </div>
                    );
                  })}
                  {realPhotos.length < 4 && (
                    <label className="p-3 rounded-[22px] bg-[#FAF9F6] hover:bg-[#F4F4F5] ring-1 ring-black/[0.06] flex flex-col min-h-0 h-full justify-center items-center gap-2 cursor-pointer transition overflow-hidden">
                      <span className="w-10 h-10 rounded-full bg-[#FFFFFF] shadow-xs flex items-center justify-center text-[19px] text-[#111111] font-semibold">
                        +
                      </span>
                      <div className="text-center">
                        <div className="text-[12.5px] font-bold text-[#111111]">
                          {realPhotos.length + 1}枚目を追加
                        </div>
                        <div className="text-[10.5px] text-[#71717A] mt-0.5">2枚以上必須</div>
                      </div>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onGatePhotoUpload(e)} />
                    </label>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col gap-3">
                {/* Live Selected Avatar Showcase */}
                <div className="p-3.5 rounded-[20px] bg-[#FAF9F6] flex items-center gap-3 shrink-0">
                  <div className="w-14 h-14 rounded-[18px] bg-[#FFFFFF] shadow-xs flex items-center justify-center overflow-hidden shrink-0">
                    <Image
                      src={`/assets/doodles/doodle_${selectedDoodleNo || '01'}.png`}
                      alt="選択中のアバター"
                      width={48}
                      height={48}
                      className="w-[82%] h-[82%] object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-bold text-[#111111]">
                        {selectedDoodleNo
                          ? `No.${selectedDoodleNo} ${DOODLE_LIST.find((d) => d.no === selectedDoodleNo)?.name ?? ''}`
                          : '好きなキャラクターを1つ選択'}
                      </span>
                      <span className={`font-num text-[10.5px] font-semibold ${avatarCaption.trim().length >= 2 ? 'text-[#059669]' : 'text-[#A1A1AA]'}`}>
                        {avatarCaption.trim().length}/20
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={20}
                      value={avatarCaption}
                      onChange={(e) => updateAvatarCaption(e.target.value)}
                      aria-label="アバターの一言"
                      placeholder="一言ステータスを入力（2〜20字）"
                      className="w-full bg-[#FFFFFF] rounded-[11px] px-3 py-1.5 text-[12px] text-[#111111] placeholder:text-[#A1A1AA] focus:ring-[1.5px] focus:ring-[#111111] outline-none transition"
                    />
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2.5 rounded-[22px] bg-[#FAF9F6] grid grid-cols-5 gap-2 content-start">
                  {DOODLE_LIST.map((d) => {
                    const active = selectedDoodleNo === d.no;
                    return (
                      <button
                        key={d.no}
                        type="button"
                        onClick={() => selectCampusAvatar(d.no)}
                        className={`p-1.5 rounded-[15px] flex flex-col items-center gap-1 transition smooth-tap ${
                          active
                            ? 'bg-[#FFFFFF] ring-[1.5px] ring-[#111111] text-[#111111] shadow-[0_3px_10px_rgba(17,17,17,0.08)]'
                            : 'bg-[#FFFFFF]/80 text-[#71717A] hover:bg-[#FFFFFF]'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-[#FAF9F6] flex items-center justify-center overflow-hidden">
                          <Image
                            src={`/assets/doodles/doodle_${d.no}.png`}
                            alt={d.name}
                            width={35}
                            height={35}
                            className="w-[86%] h-[86%] object-contain"
                          />
                        </div>
                        <span className="text-[9px] font-semibold truncate max-w-full">{d.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: Purpose + Gender & Age + Campus Visibility */}
        {wizardStep === 2 && (
          <div className="flex-1 flex flex-col gap-4 anim-fade">
            <div className="shrink-0">
              <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                STEP 02 · BASICS
              </div>
              <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                利用目的と基本情報
              </h2>
              <p className="text-[12.5px] text-[#71717A] mt-1">
                同じ目的の仲間と自然な距離感でつながれます
              </p>
            </div>

            <div className="my-auto space-y-5">
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-bold text-[#111111]">主な利用目的</span>
                  <span className="text-[11.5px] font-semibold text-[#71717A]">
                    {draftPurpose || '1つ選択'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {KOMA_PURPOSE_BADGES.map((p) => {
                    const active = draftPurpose === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setWizardError(null);
                          setDraftPurpose(p);
                        }}
                        className={`relative px-3.5 py-3 rounded-[16px] text-[12.5px] font-semibold text-left flex items-center justify-between gap-2 transition smooth-tap ${
                          active
                            ? 'bg-[#FFFFFF] text-[#111111] ring-[1.5px] ring-[#111111] shadow-[0_6px_18px_-6px_rgba(17,17,17,0.12)]'
                            : 'bg-[#FAF9F6] text-[#52525B] hover:bg-[#F4F4F5]'
                        }`}
                      >
                        <span className="truncate">{p}</span>
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold shrink-0 transition ${
                            active ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-black/[0.06] text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11.5px] text-[#71717A] min-h-[18px]">
                  {draftPurpose ? KOMA_PURPOSE_DESCRIPTIONS[draftPurpose] : '目的に合わせておすすめのグループが表示されます'}
                </p>
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[#111111]">性別 · 年齢</span>
                  <span className="text-[11.5px] font-semibold text-[#71717A]">
                    {draftGender && draftSpecs.age ? `${draftGender} · ${draftSpecs.age}` : '未選択'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-[15px] bg-[#F4F4F5]">
                  {(['男性', '女性'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setDraftGender(g);
                      }}
                      className={`py-2.5 rounded-[11px] text-[13px] font-bold transition smooth-tap ${
                        draftGender === g
                          ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                          : 'text-[#71717A] hover:text-[#111111]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {KOMA_AGE_OPTIONS.map((a) => {
                    const active = draftSpecs.age === a;
                    return (
                      <button
                        key={a}
                        type="button"
                        data-age-opt={a}
                        onClick={() => {
                          setWizardError(null);
                          setDraftSpecs((p) => ({ ...p, age: a }));
                        }}
                        className={`font-num py-2 rounded-[12px] text-[12.5px] font-bold transition smooth-tap ${
                          active
                            ? 'bg-[#111111] text-[#FFFFFF] shadow-xs'
                            : 'bg-[#FAF9F6] text-[#52525B] hover:bg-[#F4F4F5]'
                        }`}
                      >
                        {a.replace('歳', '')}
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-[18px] bg-[#FAF9F6] divide-y divide-black/[0.05] overflow-hidden">
                  <div className="px-3.5 py-2 flex items-center justify-between text-[11px] font-semibold text-[#71717A]">
                    <span>公開範囲設定</span>
                    <span>{myFaculty || '学部'} {myYear || '学年'}</span>
                  </div>
                  {[
                    { label: '学部を表示', checked: draftShowFaculty, toggle: () => setDraftShowFaculty(!draftShowFaculty) },
                    { label: '学年を表示', checked: draftShowGrade, toggle: () => setDraftShowGrade(!draftShowGrade) },
                    { label: '同じ専攻・学年を除外', checked: excludeSameDeptAndYear, toggle: () => setExcludeSameDeptAndYear(!excludeSameDeptAndYear) },
                  ].map((row) => (
                    <button
                      key={row.label}
                      type="button"
                      role="switch"
                      aria-checked={row.checked}
                      onClick={row.toggle}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-[12.5px] font-semibold text-[#111111] hover:bg-[#F4F4F5]/60 transition"
                    >
                      <span>{row.label}</span>
                      <span
                        className={`w-[38px] h-[22px] rounded-full p-[2px] flex items-center transition-colors ${
                          row.checked ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
                        }`}
                      >
                        <span
                          className={`w-[18px] h-[18px] rounded-full bg-[#FFFFFF] shadow-xs transition-transform ${
                            row.checked ? 'translate-x-[16px]' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* STEP 3: Dedicated University Life Style Page */}
        {wizardStep === 3 && (
          <div className="flex-1 flex flex-col anim-fade">
            <div className="shrink-0">
              <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                STEP 03 · LIFESTYLE
              </div>
              <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                普段の大学生活スタイルは？
              </h2>
              <p className="text-[12.5px] text-[#71717A] mt-1">
                空きコマや放課後の過ごし方に近いものを選択してください
              </p>
            </div>

            <div className="my-auto space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {UNIVERSITY_LIFE_STYLES.map((styleOpt) => {
                  const active = draftSpecs.meetPref === styleOpt;
                  return (
                    <button
                      key={styleOpt}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setDraftSpecs((p) => ({ ...p, meetPref: styleOpt }));
                      }}
                      className={`px-3.5 py-3.5 rounded-[18px] text-[12.5px] font-semibold text-left flex items-center justify-between gap-2 transition smooth-tap ${
                        active
                          ? 'bg-[#FFFFFF] text-[#111111] ring-[1.5px] ring-[#111111] shadow-[0_6px_18px_-6px_rgba(17,17,17,0.12)]'
                          : 'bg-[#FAF9F6] text-[#52525B] hover:bg-[#F4F4F5]'
                      }`}
                    >
                      <span className="truncate">{styleOpt}</span>
                      <span
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold shrink-0 transition ${
                          active ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-black/[0.06] text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-[18px] bg-[#FAF9F6] space-y-1.5">
                <span className="text-[11.5px] font-semibold text-[#71717A]">自由入力で調整</span>
                <input
                  type="text"
                  maxLength={32}
                  value={draftSpecs.meetPref}
                  onChange={(e) => {
                    setWizardError(null);
                    setDraftSpecs((p) => ({ ...p, meetPref: e.target.value }));
                  }}
                  placeholder="例：図書館で静かに課題・昼休みカフェ"
                  className="w-full bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] rounded-[13px] px-3.5 py-2.5 text-[13.5px] text-[#111111] outline-none transition"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Japan Archipelago Spatial Map + Bottom Prefecture Drawer */}
        {wizardStep === 4 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-3 anim-fade">
            <div className="shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                    STEP 04 · HOMETOWN
                  </div>
                  <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                    出身地を選択
                  </h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#FAF9F6] text-[12px] font-bold text-[#111111]">
                  {draftSpecs.birthplace || activeArchipelagoArea.label}
                </span>
              </div>
              <p className="text-[12.5px] text-[#71717A] mt-1">
                {uniName ? `${uniName}エリアを初期設定しています` : '地域をタップして都道府県を選択してください'}
              </p>
            </div>

            {/* Japan Archipelago Schematic Layout (NE Top-Right -> SW Bottom-Left) */}
            <div className="flex-1 min-h-[min(210px,32dvh)] rounded-[24px] bg-[#FAF9F6] p-3.5 flex flex-col justify-between relative overflow-hidden">
              <div className="flex items-center justify-between text-[10px] font-num font-bold tracking-[0.08em] text-[#A1A1AA] shrink-0">
                <span>JAPAN ATLAS</span>
                <span>北東 ↑ · 南西 ↙</span>
              </div>

              <div className="my-auto grid grid-cols-6 grid-rows-4 gap-1.5 w-full py-1">
                {JAPAN_ARCHIPELAGO_AREAS.map((area) => {
                  const active = activeArchipelagoArea.id === area.id;
                  const hasSelectedPref = (area.prefs as readonly string[]).includes(draftSpecs.birthplace);
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        onBirthplaceManualSelect?.();
                        setManualArchipelagoId(area.id);
                        setPrefRegion(area.regionGroup);
                        if (area.id !== (savedBirthplaceArea?.id ?? (customBirthplace ? 'overseas' : undefined))) {
                          setDraftSpecs((p) => ({ ...p, birthplace: '' }));
                        }
                      }}
                      className={`${area.gridCls} py-2.5 px-1.5 rounded-[15px] flex flex-col items-center justify-center transition smooth-tap ${
                        active
                          ? 'bg-[#111111] text-[#FFFFFF] shadow-[0_6px_14px_rgba(17,17,17,0.18)] scale-[1.02]'
                          : hasSelectedPref
                            ? 'bg-[#FFFFFF] text-[#111111] ring-[1.5px] ring-[#111111]'
                            : 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:bg-[#F4F4F5]'
                      }`}
                    >
                      <span className="text-[12px] font-bold leading-none whitespace-nowrap">{area.label}</span>
                      <span
                        className={`text-[8.5px] mt-0.5 leading-none whitespace-nowrap ${
                          active ? 'text-[#FFFFFF]/75' : 'text-[#71717A]'
                        }`}
                      >
                        {area.sub}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="h-0.5 shrink-0" />
            </div>

            {/* Bottom Prefecture Drawer for Active Area */}
            <div className="shrink-0 p-3.5 rounded-[22px] bg-[#FAF9F6] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-[#111111]">
                  {activeArchipelagoArea.id === 'overseas' ? '海外の国・地域' : `${activeArchipelagoArea.label}の都道府県`}
                </span>
                <span className="text-[11.5px] font-semibold text-[#71717A]">
                  {draftSpecs.birthplace || '未選択'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeArchipelagoArea.prefs.map((pref) => {
                  const active = draftSpecs.birthplace === pref;
                  return (
                    <button
                      key={pref}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        onBirthplaceManualSelect?.();
                        setDraftSpecs((p) => ({ ...p, birthplace: pref }));
                      }}
                      className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition smooth-tap ${
                        active
                          ? 'bg-[#111111] text-[#FFFFFF] shadow-xs'
                          : 'bg-[#FFFFFF] text-[#52525B] hover:text-[#111111]'
                      }`}
                    >
                      {pref}
                    </button>
                  );
                })}
              </div>
              {activeArchipelagoArea.id === 'overseas' && (
                <label className="block space-y-1 text-[12px] font-semibold text-[#52525B]">
                  国・地域を直接入力
                  <input
                    type="text"
                    maxLength={40}
                    value={draftSpecs.birthplace}
                    onChange={(event) => {
                      const birthplace = event.target.value;
                      setWizardError(null);
                      onBirthplaceManualSelect?.();
                      setDraftSpecs((previous) => ({ ...previous, birthplace }));
                    }}
                    onBlur={() => setDraftSpecs((previous) => ({ ...previous, birthplace: previous.birthplace.trim() }))}
                    className="block w-full rounded-[13px] bg-[#FFFFFF] px-3.5 py-2.5 text-[15px] text-[#111111] focus:ring-[1.5px] focus:ring-[#111111] focus:outline-none"
                  />
                </label>
              )}
            </div>
          </div>
        )}

        {/* STEP 5: Dedicated Campus Focus Areas Page */}
        {wizardStep === 5 && (
          <div className="flex-1 flex flex-col anim-fade">
            <div className="shrink-0">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                    STEP 05 · INTERESTS
                  </div>
                  <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                    興味・関心のある分野
                  </h2>
                </div>
                <span className={`font-num text-[12px] font-bold ${selectedFocusList.length >= 2 ? 'text-[#059669]' : 'text-[#71717A]'}`}>
                  {selectedFocusList.length >= 2 ? `${selectedFocusList.length}個選択中` : `あと${2 - selectedFocusList.length}個`}
                </span>
              </div>
              <p className="text-[12.5px] text-[#71717A] mt-1">
                今力を入れているテーマを2つ以上選んでください
              </p>
            </div>

            <div className="my-auto space-y-4">
              <div className="flex flex-wrap gap-2">
                {allFocusCatalog.map((area) => {
                  const active = selectedFocusList.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleFocusArea(area)}
                      className={`px-3.5 py-2 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition smooth-tap ${
                        active
                          ? 'bg-[#111111] text-[#FFFFFF] shadow-[0_4px_12px_rgba(17,17,17,0.14)]'
                          : 'bg-[#FAF9F6] text-[#52525B] hover:bg-[#F4F4F5]'
                      }`}
                    >
                      {active && <span className="text-[10px] font-bold">✓</span>}
                      <span>{area}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-2 rounded-[18px] bg-[#FAF9F6] flex gap-2">
                <input
                  type="text"
                  maxLength={24}
                  value={customFocusDraft}
                  onChange={(e) => setCustomFocusDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomFocus();
                    }
                  }}
                  placeholder="自由に追加（例：公認会計士・建築）"
                  className="flex-1 bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] rounded-[13px] px-3.5 py-2.5 text-[13px] text-[#111111] outline-none transition"
                />
                <button
                  type="button"
                  onClick={handleAddCustomFocus}
                  className="px-4 py-2.5 rounded-[13px] bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold shrink-0 smooth-tap"
                >
                  追加
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: Self-Introduction */}
        {wizardStep === 6 && (
          <div className="flex-1 min-h-0 flex flex-col gap-3.5 anim-fade">
            <div className="shrink-0">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                    STEP 06 · BIOGRAPHY
                  </div>
                  <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                    自己紹介をまとめましょう
                  </h2>
                </div>
                <span className={`font-num text-[12px] font-bold ${bioReady ? 'text-[#059669]' : 'text-[#71717A]'}`}>
                  {bioClean.length}字
                </span>
              </div>
              <p className="text-[12.5px] text-[#71717A] mt-1">
                トーンを選ぶか自由に編集して完成させます（30字以上）
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {(
                [
                  { id: 'friendly', label: 'フレンドリー', realAi: false },
                  { id: 'polite', label: '真面目・研究系', realAi: false },
                  { id: 'simple', label: 'さっぱり系', realAi: false },
                  { id: bioTone, label: 'AIで整える', realAi: true },
                ] as const
              ).map((preset, idx) => {
                const selectedTone = !preset.realAi && bioTone === preset.id;
                return (
                  <button
                    key={`${preset.id}-${idx}`}
                    type="button"
                    disabled={bioGenerating}
                    onClick={() => void onRunAiBio(preset.id, preset.realAi)}
                    className={`px-3.5 py-2 rounded-full text-[12px] font-semibold transition inline-flex items-center gap-1.5 smooth-tap ${
                      preset.realAi
                        ? 'bg-[#FAF9F6] ring-1 ring-black/[0.12] text-[#111111] hover:bg-[#F4F4F5]'
                        : selectedTone
                          ? 'bg-[#111111] text-[#FFFFFF]'
                          : 'bg-[#F4F4F5] text-[#52525B] hover:bg-[#EAEAEF]'
                    }`}
                  >
                    {preset.realAi && <AppIcon name="sparkles" className="w-3.5 h-3.5 text-[#111111]" />}
                    <span>{bioGenerating && preset.realAi ? 'AI作成中...' : preset.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setDraftSpecs((p) => ({ ...p, bio: '' }))}
                className="px-2 py-1 text-[11.5px] font-medium text-[#71717A] hover:text-[#111111] ml-auto"
              >
                クリア
              </button>
            </div>

            <div className="flex-1 min-h-0 flex flex-col rounded-[22px] bg-[#FAF9F6] p-4 gap-2 focus-within:ring-[1.5px] focus-within:ring-[#111111] transition">
              <textarea
                value={draftSpecs.bio}
                onChange={(e) => {
                  if (wizardError) setWizardError(null);
                  setDraftSpecs((p) => ({ ...p, bio: e.target.value }));
                }}
                placeholder="上のトーンを選ぶか、直接自己紹介を入力してください（30字以上）"
                className="flex-1 min-h-0 w-full bg-transparent text-[13.5px] text-[#111111] leading-[1.75] resize-none outline-none placeholder:text-[#A1A1AA]"
              />
              <div className="shrink-0 flex items-center justify-between gap-3 pt-2 border-t border-black/[0.05]">
                <div className="flex-1 h-[3px] rounded-full bg-black/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#111111] transition-[width] duration-200"
                    style={{ width: `${Math.min(100, Math.round((bioClean.length / 30) * 100))}%` }}
                  />
                </div>
                <span className={`font-num text-[11px] font-semibold ${bioReady ? 'text-[#059669]' : 'text-[#71717A]'}`}>
                  {bioReady ? '✓ OK' : `あと${Math.max(0, 30 - bioClean.length)}字`}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* STEP 7: Instagram x Setlog Editorial Campus Pass & Safety Pledge */}
        {wizardStep === 7 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-3 anim-fade">
            <div className="shrink-0">
              <div className="font-num text-[10px] font-bold tracking-[0.12em] uppercase text-[#A1A1AA]">
                STEP 07 · CAMPUS PASS
              </div>
              <h2 className="text-[23px] font-bold tracking-[-0.025em] leading-[1.2] text-[#111111] mt-0.5">
                この内容で登録します
              </h2>
              <p className="text-[12.5px] text-[#71717A] mt-1">
                あなたのキャンパスカードと利用ルールを確認してください
              </p>
            </div>

            {/* Setlog Editorial Campus ID Pass Card */}
            <div className="rounded-[26px] bg-[#FAF9F6] p-4 shadow-[0_14px_34px_-14px_rgba(17,17,17,0.14)] ring-1 ring-black/[0.04] space-y-3.5 shrink-0">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-black/[0.06]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-num text-[10px] font-bold tracking-[0.14em] uppercase text-[#71717A]">
                    KOMANAVI PASS
                  </span>
                  <span className="text-[10.5px] font-semibold text-[#111111] bg-[#111111]/[0.06] px-2 py-0.5 rounded-full shrink-0">
                    ✓ .ac.jp 認証
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-[#71717A] shrink-0">
                  {uniName || '在学生'}
                </span>
              </div>

              <div className="flex items-center gap-3.5">
                <div className="relative shrink-0">
                  {gatePhotos[0]?.customUrl && (
                    <Image
                      src={gatePhotos[0].customUrl}
                      alt="代表画像"
                      width={68}
                      height={68}
                      className="w-[68px] h-[68px] rounded-[20px] object-cover bg-[#FFFFFF] shadow-xs"
                    />
                  )}
                  {gatePhotos[1]?.customUrl && (
                    <Image
                      src={gatePhotos[1].customUrl}
                      alt="サブ画像"
                      width={28}
                      height={28}
                      className="w-7 h-7 rounded-[9px] object-cover ring-2 ring-[#FAF9F6] shadow-xs absolute -bottom-1.5 -right-1.5 bg-[#FFFFFF]"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-[18px] font-bold text-[#111111] tracking-tight">
                      {myName || 'キャンパスメンバー'}
                    </span>
                    <span className="font-num text-[13px] font-semibold text-[#71717A]">{draftSpecs.age}</span>
                  </div>
                  <div className="text-[12px] font-medium text-[#52525B] truncate">
                    {myFaculty || '在学生'} {myYear || ''} · {draftPurpose}
                  </div>
                  {gatePhotos[0]?.caption && (
                    <div className="text-[11px] font-medium text-[#71717A] italic truncate">
                      “{gatePhotos[0].caption}”
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-black/[0.06] rounded-[16px] bg-[#FFFFFF] py-2.5 text-center">
                <div className="px-2">
                  <div className="text-[10px] font-medium text-[#A1A1AA]">スタイル</div>
                  <div className="text-[11.5px] font-bold text-[#111111] truncate mt-0.5">{draftSpecs.meetPref}</div>
                </div>
                <div className="px-2">
                  <div className="text-[10px] font-medium text-[#A1A1AA]">出身地</div>
                  <div className="text-[11.5px] font-bold text-[#111111] truncate mt-0.5">{draftSpecs.birthplace}</div>
                </div>
                <div className="px-2">
                  <div className="text-[10px] font-medium text-[#A1A1AA]">関心領域</div>
                  <div className="text-[11.5px] font-bold text-[#111111] truncate mt-0.5">{selectedFocusList[0] || '学内交流'}</div>
                </div>
              </div>

              {selectedFocusList.length > 0 && (
                <div className="flex flex-wrap gap-x-2.5 gap-y-1 px-0.5">
                  {selectedFocusList.slice(0, 4).map((f) => (
                    <span key={f} className="text-[11.5px] font-semibold text-[#2563EB]">
                      #{f}
                    </span>
                  ))}
                </div>
              )}

              <div className="p-3.5 rounded-[16px] bg-[#FFFFFF]">
                <ExpandableBioText
                  text={draftSpecs.bio}
                  maxChars={150}
                  className="text-[12px] text-[#3F3F46] leading-[1.68] whitespace-pre-wrap"
                />
              </div>
            </div>

            <label
              className={`p-3.5 rounded-[18px] flex items-center gap-3 cursor-pointer shrink-0 transition ${
                pledgeAgreed ? 'bg-[#FAF9F6] ring-[1.5px] ring-[#111111]' : 'bg-[#FAF9F6]'
              }`}
            >
              <input
                type="checkbox"
                checked={pledgeAgreed}
                onChange={(e) => {
                  setWizardError(null);
                  setPledgeAgreed(e.target.checked);
                }}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition ${
                  pledgeAgreed
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] ring-1 ring-black/20 text-transparent'
                }`}
              >
                ✓
              </span>
              <span className="text-[12px] font-semibold text-[#111111] leading-snug">
                恋愛・外部勧誘目的ではなく、3名以上の安全グループや学内健全交流ルールに同意します
              </span>
            </label>
          </div>
        )}
      </div>

      <div className="shrink-0 px-5 pt-2 pb-4 bg-[#FFFFFF] space-y-2">
        {wizardError && (
          <div role="alert" className="px-3.5 py-2 rounded-[12px] bg-[#FEF2F2] text-[#B91C1C] text-[12px] font-semibold anim-fade">
            {wizardError}
          </div>
        )}
        {wizardStep < TOTAL_WIZARD_STEPS ? (
          <button
            type="button"
            onClick={() => void handleNextWizardStep()}
            className={`w-full h-[50px] rounded-[16px] text-[14.5px] font-bold transition smooth-tap ${
              currentStepCanAdvance
                ? 'bg-[#111111] text-[#FFFFFF] shadow-[0_4px_12px_rgba(17,17,17,0.14)]'
                : 'bg-[#F4F4F5] text-[#A1A1AA]'
            }`}
          >
            次へ
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              const err = stepValidationError(7);
              if (err) {
                setWizardError(err);
                return;
              }
              onCompletePhotoGate();
            }}
            className={`w-full h-[50px] rounded-[16px] text-[14.5px] font-bold transition smooth-tap ${
              pledgeAgreed
                ? 'bg-[#111111] text-[#FFFFFF] shadow-[0_4px_12px_rgba(17,17,17,0.14)]'
                : 'bg-[#F4F4F5] text-[#A1A1AA]'
            }`}
          >
            同意してはじめる
          </button>
        )}
      </div>
    </div>
  );
}
