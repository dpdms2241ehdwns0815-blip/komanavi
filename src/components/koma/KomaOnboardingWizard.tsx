'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { DOODLE_LIST, KOMA_PURPOSE_BADGES, KONOMI_CARD_CATALOG } from '@/data/constants';
import { isDuplicateKomaPhoto, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import type { KomaBioTone } from '@/lib/komaBioGenerator';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { ExpandableBioText } from '@/components/koma/ExpandableBioText';
import {
  KOMA_AGE_OPTIONS,
  KOMA_PURPOSE_DESCRIPTIONS,
  KOMA_QA_HINTS,
} from '@/components/koma/komaShared';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';

export type KomaWizardStepNum = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export type KomaOnboardingChapterId = 'chap_visual_base' | 'chap_spec_preference' | 'chap_story_verify';

export const KOMA_ONBOARDING_CHAPTER_MAP: Record<KomaWizardStepNum, KomaOnboardingChapterId> = {
  1: 'chap_visual_base',
  2: 'chap_visual_base',
  3: 'chap_visual_base',
  4: 'chap_spec_preference',
  5: 'chap_spec_preference',
  6: 'chap_spec_preference',
  7: 'chap_spec_preference',
  8: 'chap_story_verify',
  9: 'chap_story_verify',
  10: 'chap_story_verify',
};

const TOTAL_WIZARD_STEPS = 10;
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
  myPrivateCustomCards: string[];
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
  draftKonomi: string[];
  setDraftKonomi: React.Dispatch<React.SetStateAction<string[]>>;
  newPrivateCardDraft: string;
  setNewPrivateCardDraft: React.Dispatch<React.SetStateAction<string>>;
  draftQa: { q: string; a: string }[];
  setDraftQa: React.Dispatch<React.SetStateAction<{ q: string; a: string }[]>>;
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
  onCreatePrivateCard: () => void;
  onRunAiBio: (toneOverride?: KomaBioTone, forceRealAi?: boolean) => Promise<void>;
  onRunIdVerification: (dataUrl: string) => Promise<void>;
  onCompletePhotoGate: () => void;
}

export function KomaOnboardingWizard({
  uniName,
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
  onBirthplaceManualSelect,
  draftKonomi,
  setDraftKonomi,
  newPrivateCardDraft,
  setNewPrivateCardDraft,
  draftQa,
  setDraftQa,
  bioTone,
  bioGenerating,
  onGatePhotoUpload,
  onCreatePrivateCard,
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

  const requiredQaSlice = draftQa.slice(0, 3);
  const allQaFilled = requiredQaSlice.every((q) => q.a.trim().length >= 10);

  const bioClean = draftSpecs.bio.trim();
  const bioReady =
    bioClean.length >= 30 &&
    !/(.)\1{4,}/.test(bioClean) &&
    new Set(bioClean.replace(/\s+/g, '').split('')).size >= 8;

  const totalTagsCount = draftKonomi.length + myPrivateCustomCards.length;

  const completionPct = Math.min(
    100,
    Math.round(
      (step1Ready ? 14 : 4) +
        (draftPurpose && draftGender ? 10 : 0) +
        (draftSpecs.age ? 8 : 0) +
        (draftSpecs.meetPref.trim().length >= 2 ? 10 : 0) +
        (draftSpecs.birthplace ? 8 : 0) +
        (selectedFocusList.length >= 2 ? 12 : selectedFocusList.length * 5) +
        (totalTagsCount >= 3 ? 12 : totalTagsCount * 3) +
        (allQaFilled ? 10 : 0) +
        (bioReady ? 10 : 0) +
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
    } else if (step === 3) {
      if (!draftSpecs.age) return '年齢（18〜29歳）を選択してください';
    } else if (step === 4) {
      if (draftSpecs.meetPref.trim().length < 2) {
        return '「大学生活スタイル」を選択または2文字以上で入力してください';
      }
    } else if (step === 5) {
      if (!draftSpecs.birthplace.trim()) return '出身地を選択または入力してください';
      const check = detectCommunitySafetyViolation(draftSpecs.birthplace.trim());
      if (!check.ok && check.severity === 'block') return check.message || '出身地を確認してください';
    } else if (step === 6) {
      if (selectedFocusList.length < 2) {
        return `キャンパス関心領域を2個以上選択してください（現在 ${selectedFocusList.length}個）`;
      }
    } else if (step === 7) {
      if (totalTagsCount < 3) {
        return `興味・部活タグを3個以上選択してください（現在 ${totalTagsCount}個）`;
      }
    } else if (step === 8) {
      const shortIdx = requiredQaSlice.findIndex((q) => q.a.trim().length < 10);
      if (shortIdx !== -1) {
        return `Q${shortIdx + 1} の回答を10文字以上で入力してください（現在 ${requiredQaSlice[shortIdx].a.trim().length}文字）`;
      }
    } else if (step === 9) {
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
    } else if (step === 10) {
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

  const stepAgeBy = (delta: number) => {
    setWizardError(null);
    const curIdx = draftSpecs.age
      ? KOMA_AGE_OPTIONS.indexOf(draftSpecs.age as (typeof KOMA_AGE_OPTIONS)[number])
      : -1;
    const nextIdx =
      curIdx === -1 ? (delta > 0 ? 2 : 0) : Math.max(0, Math.min(KOMA_AGE_OPTIONS.length - 1, curIdx + delta));
    setDraftSpecs((p) => ({ ...p, age: KOMA_AGE_OPTIONS[nextIdx] }));
  };

  return (
    <div
      data-koma-chapter={KOMA_ONBOARDING_CHAPTER_MAP[wizardStep]}
      className="koma-wizard flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[#FFFFFF]"
    >
      <header className="shrink-0 glass-bar px-4 pt-2.5 pb-2 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[15.5px] font-bold tracking-tight text-[#111111] whitespace-nowrap">コマ友 初期登録</h1>
          <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] shrink-0">
            STEP {wizardStep} / {TOTAL_WIZARD_STEPS}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-num text-[11px] font-medium text-[#111111]">
            完成度 {completionPct}%
          </span>
          {wizardStep > 1 && (
            <button
              type="button"
              onClick={() => {
                setWizardError(null);
                setWizardStep((s) => (s > 1 ? ((s - 1) as KomaWizardStepNum) : 1));
              }}
              className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]"
            >
              ‹ 戻る
            </button>
          )}
        </div>
      </header>

      <div className="shrink-0 px-4 pt-2 pb-1 bg-[#FFFFFF]">
        <div className="grid grid-cols-10 gap-1">
          {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const).map((s) => (
            <span
              key={s}
              className={`h-1 rounded-full transition-[width,background-color] duration-300 ${
                s < wizardStep ? 'bg-[#10B981]' : s === wizardStep ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
              }`}
            />
          ))}
        </div>
      </div>

      <div className="koma-wizard-body flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-2.5 pb-3 flex flex-col">
        {/* STEP 1: Photos (2+) OR 35 Campus Characters */}
        {wizardStep === 1 && (
          <div className="flex-1 min-h-0 flex flex-col gap-2 anim-fade">
            <div className="space-y-1.5 shrink-0">
              <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">① プロフィール設定（必須）</h2>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7]">
                <button
                  type="button"
                  onClick={() => {
                    setWizardError(null);
                    setVisualMode('photos');
                    if (existingAvatarMatch) setGatePhotos([]);
                  }}
                  className={`py-1.5 px-2 rounded-xl text-[10.5px] font-bold inline-flex items-center justify-center gap-1 transition ${
                    visualMode === 'photos'
                      ? 'bg-[#111111] text-[#FFFFFF] shadow-xs'
                      : 'text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  <AppIcon name="camera" className="w-3.5 h-3.5" />
                  <span>写真で登録（2枚以上必須）</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWizardError(null);
                    setVisualMode('avatar');
                  }}
                  className={`py-1.5 px-2 rounded-xl text-[10.5px] font-bold inline-flex items-center justify-center gap-1 transition ${
                    visualMode === 'avatar'
                      ? 'bg-[#111111] text-[#FFFFFF] shadow-xs'
                      : 'text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  <AppIcon name="palette" className="w-3.5 h-3.5" />
                  <span>アバターから選択</span>
                </button>
              </div>
            </div>

            {visualMode === 'photos' ? (
              <>
                <p className="text-[10px] text-[#71717A] shrink-0">
                  異なる写真を2枚以上登録してください（各写真に一言を入力（2〜20字））。
                </p>
                <div className="grid grid-cols-2 grid-rows-2 gap-2 flex-1 min-h-0">
                  {realPhotos.slice(0, 4).map((ph, idx) => {
                    const captionBlank = ph.caption.trim().length < 2;
                    return (
                      <div
                        key={`${ph.scene}-${idx}`}
                        className="p-1.5 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] gap-1 flex flex-col min-h-0 h-full overflow-hidden"
                      >
                        <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                          <div className="h-full max-w-full aspect-[3/4] rounded-xl overflow-hidden relative border border-[#E4E4E7] bg-[#FFFFFF]">
                            <EditorialPhoto scene={ph.scene} caption="" customUrl={ph.customUrl} />
                            <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-full bg-[#111111]/85 text-[#FFFFFF] text-[9px] font-bold">
                              {idx === 0 ? '代表' : `${idx + 1}枚目`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setGatePhotos(realPhotos.filter((_, i) => i !== idx))}
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#111111]/80 text-[#FFFFFF] text-[10px] flex items-center justify-center"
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
                          placeholder="一言を入力（2〜20字）"
                          className={`shrink-0 w-full rounded-lg px-2 py-1 text-[10px] font-semibold focus:outline-none border ${
                            wizardError && captionBlank
                              ? 'bg-[#FEF2F2] border-[#EF4444]'
                              : 'bg-[#FFFFFF] border-[#E4E4E7] focus:border-[#111111]'
                          }`}
                        />
                      </div>
                    );
                  })}
                  {realPhotos.length < 4 && (
                    <label className="p-1.5 rounded-2xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#111111] flex flex-col min-h-0 h-full justify-between gap-1 cursor-pointer transition overflow-hidden">
                      <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                        <div className="h-full max-w-full aspect-[3/4] rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex flex-col items-center justify-center gap-1 px-2 text-center">
                          <span className="w-8 h-8 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-center text-[16px]">
                            +
                          </span>
                          <span className="text-[10.5px] font-bold text-[#111111]">
                            {realPhotos.length + 1}枚目を追加
                          </span>
                          <span className="text-[8.5px] text-[#71717A]">2枚以上必須</span>
                        </div>
                      </div>
                      <div className="shrink-0 py-1 text-center text-[9px] text-[#71717A]">タップして選択</div>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onGatePhotoUpload(e)} />
                    </label>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[10.5px] shrink-0">
                  <span className="text-[#71717A]">写真を使わず公式イラストアバターから選べます</span>
                  <span className={`font-bold ${selectedDoodleNo ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                    {selectedDoodleNo ? `No.${selectedDoodleNo} 選択中` : '未選択'}
                  </span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] grid grid-cols-5 gap-2 content-start">
                  {DOODLE_LIST.map((d) => {
                    const active = selectedDoodleNo === d.no;
                    return (
                      <button
                        key={d.no}
                        type="button"
                        onClick={() => selectCampusAvatar(d.no)}
                        className={`p-1.5 rounded-2xl border flex flex-col items-center gap-1 transition smooth-tap ${
                          active
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-sm'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center overflow-hidden">
                          <Image
                            src={`/assets/doodles/doodle_${d.no}.png`}
                            alt={d.name}
                            width={35}
                            height={35}
                            className="w-[86%] h-[86%] object-contain"
                          />
                        </div>
                        <span className="text-[8.5px] font-bold truncate max-w-full">{d.name}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="font-bold text-[#111111]">一言ステータス（2〜20文字必須）</span>
                    <span className={`font-num font-bold ${avatarCaption.trim().length >= 2 ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                      {avatarCaption.trim().length}/20字
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={20}
                    value={avatarCaption}
                    onChange={(e) => updateAvatarCaption(e.target.value)}
                    aria-label="アバターの一言"
                    placeholder="一言を入力"
                    className="w-full bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-xl px-3 py-1.5 text-[11.5px] outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: Purpose + Gender & Campus Visibility (Compact, Zero Stretching) */}
        {wizardStep === 2 && (
          <div className="flex-1 flex flex-col gap-3.5 anim-fade">
            <div className="space-y-1 shrink-0">
              <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">② 利用目的＆基本設定（必須）</h2>
              <p className="text-[11px] text-[#71717A] leading-relaxed">
                主な目的とプロフィール公開範囲を設定します。
              </p>
            </div>

            <div className="my-auto space-y-3.5">
              <section className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-[#111111]">主な利用目的（1つ選択 · 必須）</span>
                  <span className={`text-[10.5px] font-bold ${draftPurpose ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                    {draftPurpose ? '選択済' : '未選択'}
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
                        className={`px-3 py-2.5 rounded-xl text-[11px] font-bold border text-center transition smooth-tap ${
                          active
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-xs'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>
                <div className="pt-1 border-t border-[#E4E4E7]/80 text-[10.5px] text-[#52525B] min-h-[18px]">
                  {draftPurpose ? KOMA_PURPOSE_DESCRIPTIONS[draftPurpose] : '目的を1つ選ぶと、同じ目的の学生に出会いやすくなります'}
                </div>
              </section>

              <section className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[#111111]">性別（必須）</span>
                  <span className={`text-[10.5px] font-bold ${draftGender ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                    {draftGender ? `${draftGender}を選択中` : '未選択'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['男性', '女性'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setDraftGender(g);
                      }}
                      className={`py-2.5 rounded-xl text-[12px] font-bold border transition smooth-tap ${
                        draftGender === g
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-xs'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <div className="pt-2.5 border-t border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10.5px] font-semibold text-[#71717A]">
                    公開：{myFaculty || '学部'} / {myYear || '学年'}
                  </span>
                  <div className="flex flex-wrap gap-3 text-[11px] text-[#52525B]">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftShowFaculty}
                        onChange={(e) => setDraftShowFaculty(e.target.checked)}
                        className="accent-[#111111]"
                      />
                      <span>学部</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftShowGrade}
                        onChange={(e) => setDraftShowGrade(e.target.checked)}
                        className="accent-[#111111]"
                      />
                      <span>学年</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excludeSameDeptAndYear}
                        onChange={(e) => setExcludeSameDeptAndYear(e.target.checked)}
                        className="accent-[#111111]"
                      />
                      <span>同専攻除外</span>
                    </label>
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* STEP 3: Dedicated Clean Age Grid (Zero Horizontal Swipe!) */}
        {wizardStep === 3 && (
          <div className="flex-1 flex flex-col anim-fade">
            <div className="space-y-1 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">③ 年齢を選択（必須）</h2>
                <span className={`font-num text-[11px] font-bold ${draftSpecs.age ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {draftSpecs.age ? `${draftSpecs.age}` : '未選択'}
                </span>
              </div>
              <p className="text-[11px] text-[#71717A]">
                18〜29歳からご自身の年齢をタップしてください。
              </p>
            </div>

            <div className="my-auto space-y-5">
              <div className="flex items-center justify-center gap-5 py-2">
                <button
                  type="button"
                  aria-label="年齢を1つ下げる"
                  onClick={() => stepAgeBy(-1)}
                  className="w-10 h-10 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[18px] font-bold text-[#111111] flex items-center justify-center smooth-tap"
                >
                  ‹
                </button>
                <div className="min-w-[120px] py-2.5 px-5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-center">
                  <div className="text-[10px] font-semibold text-[#71717A]">現在の選択</div>
                  <div className="font-num text-[24px] font-extrabold text-[#111111] tracking-tight leading-tight mt-0.5">
                    {draftSpecs.age || '未選択'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="年齢を1つ上げる"
                  onClick={() => stepAgeBy(1)}
                  className="w-10 h-10 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[18px] font-bold text-[#111111] flex items-center justify-center smooth-tap"
                >
                  ›
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2.5 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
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
                      className={`font-num py-3.5 rounded-xl text-[13px] font-bold border transition smooth-tap ${
                        active
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-sm scale-[1.02]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                      }`}
                    >
                      {a}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Dedicated University Life Style Page (Zero Nested Scroll!) */}
        {wizardStep === 4 && (
          <div className="flex-1 flex flex-col anim-fade">
            <div className="space-y-1 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">④ 大学生活スタイル（必須）</h2>
                <span className={`text-[11px] font-bold ${draftSpecs.meetPref.trim().length >= 2 ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {draftSpecs.meetPref.trim().length >= 2 ? '入力済' : '1つ選択'}
                </span>
              </div>
              <p className="text-[11px] text-[#71717A]">
                授業の合間や放課後の過ごし方に一番近いスタイルを1つ選んでください。
              </p>
            </div>

            <div className="my-auto space-y-3">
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
                      className={`px-2.5 py-2.5 rounded-2xl text-[11px] font-bold border text-center whitespace-nowrap overflow-hidden text-ellipsis transition smooth-tap ${
                        active
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-xs'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#3F3F46] hover:border-[#111111] hover:bg-[#FFFFFF]'
                      }`}
                    >
                      {styleOpt}
                    </button>
                  );
                })}
              </div>

              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                <span className="text-[10.5px] font-bold text-[#71717A]">自由入力で調整することもできます</span>
                <input
                  type="text"
                  maxLength={32}
                  value={draftSpecs.meetPref}
                  onChange={(e) => {
                    setWizardError(null);
                    setDraftSpecs((p) => ({ ...p, meetPref: e.target.value }));
                  }}
                  placeholder="例：図書館で静かに課題・昼休みカフェ"
                  className="w-full bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-xl px-3 py-2 text-[11.5px] outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: Japan Archipelago Spatial Map + Bottom Prefecture Drawer */}
        {wizardStep === 5 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 anim-fade">
            <div className="space-y-0.5 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">⑤ 出身地を選択（必須）</h2>
                <span className={`text-[11px] font-bold ${draftSpecs.birthplace ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {activeArchipelagoArea.label} · {draftSpecs.birthplace || '未選択'}
                </span>
              </div>
              <p className="text-[10.5px] text-[#71717A]">
                {uniName
                  ? `${uniName}の所在地域を初期設定済みです。日本列島エリアをタップして変更できます。`
                  : '日本列島エリアをタップすると下部に都道府県が表示されます。'}
              </p>
            </div>

            {/* Japan Archipelago Schematic Layout (NE Top-Right -> SW Bottom-Left) */}
            <div className="flex-1 min-h-[min(210px,32dvh)] rounded-2xl bg-[#F4F7FA] border border-[#E4E4E7] p-3 flex flex-col justify-between relative overflow-hidden">
              <div className="flex items-center justify-between text-[9.5px] font-bold tracking-wider text-[#64748B] shrink-0">
                <span>JAPAN ARCHIPELAGO · エリア選択</span>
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
                      className={`${area.gridCls} py-2.5 px-1.5 rounded-xl border flex flex-col items-center justify-center transition smooth-tap ${
                        active
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-sm scale-[1.02]'
                          : hasSelectedPref
                            ? 'bg-[#F4F4F5] border-[#111111] text-[#111111]'
                            : 'bg-[#FFFFFF] border-[#D4D4D8] text-[#111111] hover:border-[#111111]'
                      }`}
                    >
                      <span className="text-[11px] font-bold leading-none whitespace-nowrap">{area.label}</span>
                      <span
                        className={`text-[8px] mt-0.5 leading-none whitespace-nowrap ${
                          active ? 'text-[#D4D4D8]' : 'text-[#71717A]'
                        }`}
                      >
                        {area.sub}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="text-[9.5px] text-[#64748B] text-center shrink-0">
                タップした地方の都道府県・海外エリアが下に一覧表示されます
              </div>
            </div>

            {/* Bottom Prefecture Drawer for Active Area */}
            <div className="shrink-0 p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-bold text-[#111111]">
                  {activeArchipelagoArea.id === 'overseas' ? '海外の国・地域' : `${activeArchipelagoArea.label} の都道府県`}
                </span>
                <span className="text-[10.5px] font-semibold text-[#52525B]">
                  選択中：{draftSpecs.birthplace || '未選択'}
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
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition smooth-tap ${
                        active
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-xs'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                      }`}
                    >
                      {pref}
                    </button>
                  );
                })}
              </div>
              {activeArchipelagoArea.id === 'overseas' && (
                <label className="block space-y-1 text-[11px] font-semibold text-[#52525B]">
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
                    className="block w-full rounded-xl border border-[#D4D4D8] bg-white px-3 py-2.5 text-[16px] text-[#111111] focus:border-[#111111] focus:outline-none"
                  />
                </label>
              )}
            </div>
          </div>
        )}

        {/* STEP 6: Dedicated Campus Focus Areas Page (2+ Required, Zero Nested Scroll!) */}
        {wizardStep === 6 && (
          <div className="flex-1 flex flex-col anim-fade">
            <div className="space-y-1 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">⑥ キャンパス関心領域（必須）</h2>
                <span className={`font-num text-[11px] font-bold ${selectedFocusList.length >= 2 ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {selectedFocusList.length >= 2 ? `${selectedFocusList.length}個選択済` : `あと${2 - selectedFocusList.length}個必須`}
                </span>
              </div>
              <p className="text-[11px] text-[#71717A]">
                学業・資格・就活など、今力を入れているテーマを2個以上選択または追加してください。
              </p>
            </div>

            <div className="my-auto space-y-3">
              <div className="flex flex-wrap gap-2">
                {allFocusCatalog.map((area) => {
                  const active = selectedFocusList.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleFocusArea(area)}
                      className={`px-3 py-2 rounded-full text-[11px] font-bold border transition smooth-tap ${
                        active
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-xs'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B] hover:border-[#111111] hover:bg-[#FFFFFF]'
                      }`}
                    >
                      {active ? `✓ ${area}` : `+ ${area}`}
                    </button>
                  );
                })}
              </div>

              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex gap-2">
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
                  className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-xl px-3 py-2 text-[11.5px] outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomFocus}
                  className="px-4 py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shrink-0"
                >
                  追加
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 7: Compact Single-Screen Interest & Club Tags (Zero Clip / Zero Scroll) */}
        {wizardStep === 7 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 anim-fade">
            <div className="space-y-0.5 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[15.5px] font-bold tracking-tight text-[#111111]">⑦ 興味・部活タグ（必須）</h2>
                <span className={`font-num text-[10.5px] font-bold ${totalTagsCount >= 3 ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {totalTagsCount >= 3 ? `${totalTagsCount}個選択済` : `あと${3 - totalTagsCount}個必須`}
                </span>
              </div>
              <p className="text-[10.5px] text-[#71717A]">
                話題が合う友達を見つけやすくするため、3個以上選択または追加してください。
              </p>
            </div>

            <div className="my-auto flex flex-wrap gap-1.5 content-center">
              {KONOMI_CARD_CATALOG.map((card) => {
                const active = draftKonomi.includes(card);
                return (
                  <button
                    key={card}
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftKonomi((prev) =>
                        prev.includes(card) ? prev.filter((c) => c !== card) : [...prev, card]
                      );
                    }}
                    className={`px-2.5 py-1.5 rounded-full text-[10px] font-bold border leading-tight transition smooth-tap ${
                      active
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF] shadow-xs'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B] hover:border-[#111111] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    #{card}
                  </button>
                );
              })}
              {myPrivateCustomCards.map((c) => (
                <span
                  key={c}
                  className="px-2.5 py-1.5 rounded-full text-[10px] font-bold bg-[#111111] text-[#FFFFFF]"
                >
                  #{c}
                </span>
              ))}
            </div>

            <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex gap-2 shrink-0">
              <input
                type="text"
                value={newPrivateCardDraft}
                onChange={(e) => setNewPrivateCardDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onCreatePrivateCard();
                  }
                }}
                placeholder="サークル名・趣味タグを追加"
                className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-xl px-3 py-1.5 text-[11px] outline-none"
              />
              <button
                type="button"
                onClick={onCreatePrivateCard}
                className="px-3.5 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0"
              >
                追加
              </button>
            </div>
          </div>
        )}

        {/* STEP 8: Dedicated Airy Q&A Page (3 Required Campus Questions, >=10 chars each) */}
        {wizardStep === 8 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-3 anim-fade">
            <div className="space-y-0.5 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">⑧ キャンパス Q&amp;A 3問（必須）</h2>
                <span className={`font-num text-[10.5px] font-bold ${allQaFilled ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {requiredQaSlice.filter((q) => q.a.trim().length >= 10).length} / 3問完了
                </span>
              </div>
              <p className="text-[10.5px] text-[#71717A]">
                次のページで、この回答をもとに自己紹介文を自動生成します。
              </p>
            </div>

            <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5">
              {requiredQaSlice.map((item, idx) => {
                const len = item.a.trim().length;
                const isShort = len < 10;
                return (
                  <div
                    key={item.q}
                    className="flex-1 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-bold text-[#111111] leading-snug">
                        Q{idx + 1}. {item.q}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`font-num text-[10px] font-bold ${isShort ? 'text-[#EF4444]' : 'text-[#059669]'}`}>
                          {len}/10字〜
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setWizardError(null);
                            setDraftQa((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, a: KOMA_QA_HINTS[idx] ?? '' } : row))
                            );
                          }}
                          className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111]"
                        >
                          例を入れる
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={80}
                      value={item.a}
                      onChange={(e) => {
                        setWizardError(null);
                        setDraftQa((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, a: e.target.value } : row))
                        );
                      }}
                      placeholder="10文字以上で入力してください（80文字以内）"
                      className="flex-1 w-full bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-xl px-3 py-2 text-[11.5px] outline-none resize-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 9: Self-Introduction (120 Prebuilt Templates Instant Rotate + Explicit AI Regenerate) */}
        {wizardStep === 9 && (
          <div className="flex-1 min-h-0 flex flex-col gap-2.5 anim-fade">
            <div className="space-y-0.5 shrink-0">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">⑨ 自己紹介文（必須）</h2>
                <span className={`font-num text-[11px] font-bold ${bioReady ? 'text-[#059669]' : 'text-[#EF4444]'}`}>
                  {bioClean.length}字（30字以上必須）
                </span>
              </div>
              <p className="text-[10.5px] text-[#71717A]">
                トーンを選ぶだけで自己紹介文を作成できます。「AIで再生成」でAIが新しく作成します。
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 shrink-0">
              {(
                [
                  { id: 'friendly', label: 'フレンドリー', realAi: false },
                  { id: 'polite', label: '真面目・研究系', realAi: false },
                  { id: 'simple', label: 'さっぱり系', realAi: false },
                  { id: bioTone, label: 'AIで再生成', realAi: true },
                ] as const
              ).map((preset, idx) => (
                <button
                  key={`${preset.id}-${idx}`}
                  type="button"
                  disabled={bioGenerating}
                  onClick={() => void onRunAiBio(preset.id, preset.realAi)}
                  className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold border transition inline-flex items-center gap-1.5 ${
                    preset.realAi
                      ? 'bg-[#FFFFFF] border-[#111111] text-[#111111] hover:bg-[#FAFAFA]'
                      : 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                  }`}
                >
                  {preset.realAi && <AppIcon name="sparkles" className="w-3 h-3" />}
                  <span>{bioGenerating && preset.realAi ? 'AI作成中...' : preset.label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDraftSpecs((p) => ({ ...p, bio: '' }))}
                className="px-2 py-1 text-[10px] font-semibold text-[#71717A] hover:text-[#111111] underline ml-auto"
              >
                白紙にする
              </button>
            </div>

            <textarea
              value={draftSpecs.bio}
              onChange={(e) => {
                if (wizardError) setWizardError(null);
                setDraftSpecs((p) => ({ ...p, bio: e.target.value }));
              }}
              placeholder="上のトーンボタンまたは「AIで再生成」で文章を作成できます（手入力も可・30字以上必須）"
              className="flex-1 min-h-0 w-full bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] rounded-2xl px-4 py-3.5 text-[12.5px] leading-[1.75] resize-none outline-none"
            />
          </div>
        )}

        {/* STEP 10: Instagram + BeReal + Setlog Editorial Confirmation Card & Safety Pledge */}
        {wizardStep === 10 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 anim-fade">
            <div className="space-y-0.5 shrink-0">
              <h2 className="text-[16px] font-bold tracking-tight text-[#111111]">⑩ プロフィール確認＆規約同意（必須）</h2>
              <p className="text-[10.5px] text-[#71717A]">
                あなたのキャンパスカードと学内安全ルールを確認して開始します。
              </p>
            </div>

            {/* Instagram x BeReal x Setlog Hybrid Editorial Profile Card */}
            <div className="rounded-3xl bg-[#FAF9F6] border border-[#E4E4E7] shadow-[0_6px_22px_rgba(17,17,17,0.05)] overflow-hidden shrink-0">
              {/* IG + Verified Header Strip */}
              <div className="px-4 py-2.5 bg-[#FFFFFF] border-b border-[#E4E4E7] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[12px] font-bold text-[#111111] truncate">
                    {myName || 'キャンパスメンバー'}
                  </span>
                  <span className="text-[10px] font-semibold text-[#111111] shrink-0">
                    .ac.jp 認証
                  </span>
                </div>
                <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] shrink-0">
                  在学生
                </span>
              </div>

              <div className="p-3.5 space-y-3">
                {/* BeReal Dual Visual + IG Avatar Framing */}
                <div className="flex items-start gap-3">
                  <div className="relative shrink-0">
                    {gatePhotos[0]?.customUrl && (
                      <Image
                        src={gatePhotos[0].customUrl}
                        alt="代表画像"
                        width={64}
                        height={64}
                        className="w-16 h-16 rounded-2xl object-cover border-2 border-[#111111] bg-[#FFFFFF]"
                      />
                    )}
                    {gatePhotos[1]?.customUrl && (
                      <Image
                        src={gatePhotos[1].customUrl}
                        alt="サブ画像"
                        width={28}
                        height={28}
                        className="w-7 h-7 rounded-lg object-cover border-2 border-[#FFFFFF] shadow-sm absolute -bottom-1.5 -right-1.5 bg-[#FFFFFF]"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[14.5px] font-extrabold text-[#111111] tracking-tight">
                        {myName || 'キャンパスメンバー'}
                      </span>
                      <span className="font-num text-[11px] font-bold text-[#71717A]">{draftSpecs.age}</span>
                    </div>
                    <div className="text-[11px] font-semibold text-[#52525B] truncate">
                      {myFaculty || '在学生'} {myYear || ''} · {draftPurpose}
                    </div>
                    {gatePhotos[0]?.caption && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                        <span>{gatePhotos[0].caption}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Setlog Archival Bento Strip */}
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="p-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]">
                    <div className="text-[8.5px] font-bold text-[#71717A]">スタイル</div>
                    <div className="text-[10px] font-bold text-[#111111] truncate mt-0.5">{draftSpecs.meetPref}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]">
                    <div className="text-[8.5px] font-bold text-[#71717A]">出身地</div>
                    <div className="text-[10px] font-bold text-[#111111] truncate mt-0.5">{draftSpecs.birthplace}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]">
                    <div className="text-[8.5px] font-bold text-[#71717A]">関心領域</div>
                    <div className="text-[10px] font-bold text-[#111111] truncate mt-0.5">{selectedFocusList[0] || '学内交流'}</div>
                  </div>
                </div>

                {/* Tags */}
                <div className="flex flex-wrap gap-1">
                  {selectedFocusList.slice(0, 3).map((f) => (
                    <span key={f} className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                      {f}
                    </span>
                  ))}
                  {draftKonomi.slice(0, 3).map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9px] text-[#52525B]">
                      #{t}
                    </span>
                  ))}
                </div>

                {/* 150-char Truncated Bio + Expand Toggle */}
                <div className="p-2.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                  <ExpandableBioText
                    text={draftSpecs.bio}
                    maxChars={150}
                    className="text-[11px] text-[#3F3F46] leading-[1.65] whitespace-pre-wrap"
                  />
                </div>
              </div>
            </div>

            <label className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-start gap-2.5 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={pledgeAgreed}
                onChange={(e) => {
                  setWizardError(null);
                  setPledgeAgreed(e.target.checked);
                }}
                className="mt-0.5 w-4 h-4 accent-[#111111] shrink-0"
              />
              <span className="text-[10.5px] font-bold text-[#111111] leading-relaxed">
                恋愛・外部勧誘目的ではなく、3名以上の安全グループや学内健全交流ルールに同意します（必須）
              </span>
            </label>
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pt-2 pb-3 border-t border-[#E4E4E7] bg-[#FFFFFF] space-y-2">
        {wizardError && (
          <div role="alert" className="px-3 py-1.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[11px] font-bold anim-fade">
            {wizardError}
          </div>
        )}
        {wizardStep < TOTAL_WIZARD_STEPS ? (
          <button
            type="button"
            onClick={() => void handleNextWizardStep()}
            className={`w-full py-3 rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
              currentStepCanAdvance ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            次へ ›
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              const err = stepValidationError(10);
              if (err) {
                setWizardError(err);
                return;
              }
              onCompletePhotoGate();
            }}
            className={`w-full py-3 rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
              pledgeAgreed ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            登録を完了してコマ友をはじめる ›
          </button>
        )}
      </div>
    </div>
  );
}
