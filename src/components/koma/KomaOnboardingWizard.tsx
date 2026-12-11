'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { DOODLE_LIST, KOMA_PURPOSE_BADGES } from '@/data/constants';
import { isDuplicateKomaPhoto, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { KomaAgeWheelPicker } from '@/components/koma/KomaAgeWheelPicker';
import {
  KOMA_PURPOSE_DESCRIPTIONS,
} from '@/components/koma/komaShared';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';

export type KomaWizardStepNum = 1 | 2 | 3 | 4 | 5;

export type KomaOnboardingChapterId = 'chap_visual_base' | 'chap_spec_preference';

export const KOMA_ONBOARDING_CHAPTER_MAP: Record<KomaWizardStepNum, KomaOnboardingChapterId> = {
  1: 'chap_visual_base',
  2: 'chap_visual_base',
  3: 'chap_spec_preference',
  4: 'chap_spec_preference',
  5: 'chap_spec_preference',
};

const TOTAL_WIZARD_STEPS = 5;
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
  idBirthDate: string;
  setIdBirthDate: React.Dispatch<React.SetStateAction<string>>;
  idDocPreview: string | null;
  aiVerifyStatus: KomaAiVerifyStatus;
  aiVerifyReason: string | null;
  aiVerifyDocType: string | null;
  sufficiencyNote?: string | null;
  onGatePhotoUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onCreatePrivateCard?: () => void;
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
  onGatePhotoUpload,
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
      ? Boolean(selectedDoodleNo)
      : realPhotos.length >= 2;
  void step1Ready;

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
    null;

  const stepValidationError = (step: KomaWizardStepNum): string | null => {
    if (step === 1) {
      if (visualMode === 'avatar') {
        if (!selectedDoodleNo) return 'キャンパスアバターから1つ選択してください';
        if (avatarCaption.trim()) {
          const capCheck = detectCommunitySafetyViolation(avatarCaption);
          if (!capCheck.ok && capCheck.severity === 'block') {
            return capCheck.message || '一言ステータスに利用規約違反の表現が含まれています';
          }
        }
      } else {
        if (realPhotos.length < 2) return `異なる写真を2枚以上登録してください（現在 ${realPhotos.length}枚）`;
        for (let i = 0; i < realPhotos.length; i++) {
          if (!realPhotos[i].caption.trim()) continue;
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
      className="koma-wizard flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)] text-[var(--kn-text-primary)]"
    >
      <header className="shrink-0 glass-bar min-h-[48px] px-4 pt-2.5 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {wizardStep > 1 && (
            <button
              type="button"
              onClick={() => {
                setWizardError(null);
                setWizardStep((s) => (s > 1 ? ((s - 1) as KomaWizardStepNum) : 1));
              }}
              aria-label="戻る"
              className="w-8 h-8 -ml-1.5 rounded-full flex items-center justify-center text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap shrink-0"
            >
              <AppIcon name="chevronLeft" className="w-5 h-5" />
            </button>
          )}
          <h1 className="kn-h2 whitespace-nowrap">
            コマ友 初期登録
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)] tracking-wide">
            {wizardStep} / {TOTAL_WIZARD_STEPS}
          </span>
        </div>
      </header>

      <div className="shrink-0 px-4 pt-0.5 pb-2 bg-[var(--kn-surface)]">
        <div className="grid grid-cols-5 gap-1.5">
          {Array.from({ length: TOTAL_WIZARD_STEPS }, (_, idx) => {
            const stepNum = idx + 1;
            const active = stepNum <= wizardStep;
            return (
              <div
                key={stepNum}
                className={`h-[3px] rounded-full transition-colors duration-300 ${
                  active ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-surface-subtle)]'
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="koma-wizard-body flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-1 pb-3 flex flex-col">
        {/* STEP 1: Photos (2+) OR 35 Campus Characters */}
        {wizardStep === 1 && (
          <div className="flex-1 min-h-0 flex flex-col gap-3 anim-fade">
            <div className="space-y-2.5 shrink-0">
              <div>
                <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
                  STEP 01 · VISUAL
                </div>
                <h2 className="kn-h1 mt-0.5">
                  プロフィール画像を設定
                </h2>
                <p className="kn-meta mt-0.5">
                  写真または公式アバターから選択できます
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)]">
                <button
                  type="button"
                  onClick={() => {
                    setWizardError(null);
                    setVisualMode('photos');
                    if (existingAvatarMatch) setGatePhotos([]);
                  }}
                  className={`py-2 px-2 rounded-[var(--kn-radius-sm)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    visualMode === 'photos'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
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
                  className={`py-2 px-2 rounded-[var(--kn-radius-sm)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    visualMode === 'avatar'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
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
                  {realPhotos.slice(0, 4).map((ph, idx) => (
                    <div
                      key={`${ph.scene}-${idx}`}
                      className="p-2 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] gap-2 flex flex-col min-h-0 h-full overflow-hidden"
                    >
                      <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                        <div className="h-full max-w-full aspect-[3/4] rounded-[var(--kn-radius-md)] overflow-hidden relative bg-[var(--kn-surface)]">
                          <EditorialPhoto scene={ph.scene} caption="" customUrl={ph.customUrl} />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#111111]/75 text-[#FFFFFF] text-[11px] font-semibold leading-none">
                            {idx === 0 ? '代表' : `${idx + 1}枚目`}
                          </span>
                          <button
                            type="button"
                            aria-label="削除"
                            onClick={() => setGatePhotos(realPhotos.filter((_, i) => i !== idx))}
                            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#111111]/75 text-[#FFFFFF] flex items-center justify-center"
                          >
                            <AppIcon name="close" className="w-3 h-3" />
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
                        aria-label={`写真${idx + 1}枚目の一言メモ`}
                        placeholder="一言メモ"
                        className="shrink-0 w-full rounded-[var(--kn-radius-sm)] px-2.5 py-1.5 text-[12px] font-medium bg-[var(--kn-surface)] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] transition"
                      />
                    </div>
                  ))}
                  {realPhotos.length < 4 && (
                    <label className="p-3 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-dashed border-[var(--kn-border-strong)] flex flex-col min-h-0 h-full justify-center items-center gap-2 cursor-pointer transition-colors overflow-hidden">
                      <span className="w-10 h-10 rounded-full bg-[var(--kn-surface)] flex items-center justify-center text-[19px] text-[var(--kn-text-primary)] font-semibold">
                        +
                      </span>
                      <div className="text-center">
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                          {realPhotos.length + 1}枚目を追加
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">2枚以上必須</div>
                      </div>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onGatePhotoUpload(e)} />
                    </label>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                {/* Live Selected Avatar Showcase */}
                <div className="p-3 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] flex items-center gap-3 shrink-0">
                  <div className="w-14 h-14 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] flex items-center justify-center overflow-hidden shrink-0">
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
                      <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                        {selectedDoodleNo
                          ? `No.${selectedDoodleNo} ${DOODLE_LIST.find((d) => d.no === selectedDoodleNo)?.name ?? ''}`
                          : '好きなキャラクターを選択'}
                      </span>
                      <span
                        className={`font-num text-[11px] font-semibold shrink-0 ${
                          avatarCaption.trim().length >= 2
                            ? 'text-[var(--kn-status-success)]'
                            : 'text-[var(--kn-text-muted)]'
                        }`}
                      >
                        {avatarCaption.trim().length}/20
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={20}
                      value={avatarCaption}
                      onChange={(e) => updateAvatarCaption(e.target.value)}
                      aria-label="アバターの一言"
                      placeholder="一言ステータス（20字まで）"
                      className="w-full bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-3 py-1.5 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] outline-none transition"
                    />
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-2.5 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] grid grid-cols-5 gap-2 content-start">
                  {DOODLE_LIST.map((d) => {
                    const active = selectedDoodleNo === d.no;
                    return (
                      <button
                        key={d.no}
                        type="button"
                        onClick={() => selectCampusAvatar(d.no)}
                        className={`p-1.5 rounded-[var(--kn-radius-sm)] flex flex-col items-center gap-1 transition-colors smooth-tap ${
                          active
                            ? 'bg-[var(--kn-surface)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-[var(--kn-bg)] flex items-center justify-center overflow-hidden">
                          <Image
                            src={`/assets/doodles/doodle_${d.no}.png`}
                            alt={d.name}
                            width={35}
                            height={35}
                            className="w-[86%] h-[86%] object-contain"
                          />
                        </div>
                        <span className="text-[11px] font-semibold truncate max-w-full leading-tight">{d.name}</span>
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
          <div className="flex-1 min-h-0 flex flex-col gap-2 anim-fade">
            <div className="shrink-0">
              <div className="font-num text-[10px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
                STEP 02 · BASICS
              </div>
              <h2 className="kn-h2 mt-0.5">
                利用目的と基本情報
              </h2>
            </div>

            <div className="my-auto space-y-2.5">
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">主な利用目的</span>
                  <span className="text-[11.5px] font-semibold text-[var(--kn-text-secondary)]">
                    {draftPurpose || '1つ選択'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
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
                        className={`relative px-2.5 py-2 rounded-[var(--kn-radius-md)] text-[12.5px] font-semibold text-left flex items-center justify-between gap-1.5 transition-colors smooth-tap ${
                          active
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                        }`}
                      >
                        <span className="truncate">{p}</span>
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors ${
                            active
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-border-subtle)] text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10.5px] text-[var(--kn-text-secondary)] leading-tight">
                  {draftPurpose ? KOMA_PURPOSE_DESCRIPTIONS[draftPurpose] : '目的に合わせておすすめが表示されます'}
                </p>
              </section>

              <section className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">性別 · 年齢</span>
                  <span className="text-[11.5px] font-semibold text-[var(--kn-text-secondary)]">
                    {draftGender && draftSpecs.age ? `${draftGender} · ${draftSpecs.age}` : '未選択'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)]">
                  {(['男性', '女性'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setDraftGender(g);
                      }}
                      className={`py-1.5 rounded-[var(--kn-radius-sm)] text-[12.5px] font-bold transition-colors smooth-tap ${
                        draftGender === g
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                    <span>年齢（スワイプで選択 · 18〜29歳）</span>
                    <span className="font-num font-bold text-[var(--kn-text-primary)]">{draftSpecs.age || '未選択'}</span>
                  </div>
                  <KomaAgeWheelPicker
                    value={draftSpecs.age ?? ''}
                    placeholderLabel="選択"
                    onChange={(ageLabel) => {
                      setWizardError(null);
                      setDraftSpecs((p) => ({ ...p, age: ageLabel }));
                    }}
                  />
                </div>
                <div className="rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  <div className="px-3 py-1.5 flex items-center justify-between text-[10.5px] font-semibold text-[var(--kn-text-secondary)]">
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
                      className="w-full px-3 py-2 flex items-center justify-between text-[12.5px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] transition-colors"
                    >
                      <span>{row.label}</span>
                      <span
                        className={`w-[38px] h-[22px] rounded-full p-[2px] flex items-center transition-colors ${
                          row.checked ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`w-[18px] h-[18px] rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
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
              <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
                STEP 03 · LIFESTYLE
              </div>
              <h2 className="kn-h1 mt-0.5">
                普段の大学生活スタイルは？
              </h2>
              <p className="kn-meta mt-0.5">
                空きコマや放課後の過ごし方に近いものを選択
              </p>
            </div>

            <div className="my-auto space-y-3.5">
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
                      className={`px-3 py-3 rounded-[var(--kn-radius-md)] text-[13px] font-semibold text-left flex items-center justify-between gap-2 transition-colors smooth-tap ${
                        active
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                      }`}
                    >
                      <span className="truncate">{styleOpt}</span>
                      <span
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors ${
                          active
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-border-subtle)] text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="p-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] space-y-1.5">
                <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">自由入力で調整</span>
                <input
                  type="text"
                  maxLength={32}
                  value={draftSpecs.meetPref}
                  onChange={(e) => {
                    setWizardError(null);
                    setDraftSpecs((p) => ({ ...p, meetPref: e.target.value }));
                  }}
                  placeholder="例：図書館で静かに課題・昼休みカフェ"
                  className="w-full bg-[var(--kn-surface)] focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] rounded-[var(--kn-radius-sm)] px-3.5 py-2.5 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none transition"
                />
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Japan Archipelago Spatial Map + Bottom Prefecture Drawer */}
        {wizardStep === 4 && (
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-2.5 anim-fade">
            <div className="shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
                    STEP 04 · HOMETOWN
                  </div>
                  <h2 className="kn-h1 mt-0.5">
                    出身地を選択
                  </h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[12px] font-bold text-[var(--kn-text-primary)]">
                  {draftSpecs.birthplace || activeArchipelagoArea?.label || '未選択'}
                </span>
              </div>
              <p className="kn-meta mt-0.5">
                地域をタップして都道府県を選択
              </p>
            </div>

            {/* Japan Archipelago Schematic Layout (NE Top-Right -> SW Bottom-Left) */}
            <div className="flex-1 min-h-[min(200px,30dvh)] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] p-3 flex flex-col justify-between relative overflow-hidden">
              <div className="flex items-center justify-between text-[11px] font-num font-bold tracking-[0.06em] text-[var(--kn-text-muted)] shrink-0">
                <span>JAPAN ATLAS</span>
                <span>北東 ↑ · 南西 ↙</span>
              </div>

              <div className="my-auto grid grid-cols-6 grid-rows-4 gap-1.5 w-full py-1">
                {JAPAN_ARCHIPELAGO_AREAS.map((area) => {
                  const active = activeArchipelagoArea?.id === area.id;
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
                      className={`${area.gridCls} py-2 px-1 rounded-[var(--kn-radius-sm)] flex flex-col items-center justify-center transition-colors smooth-tap ${
                        active
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : hasSelectedPref
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)]'
                            : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-bg)]'
                      }`}
                    >
                      <span className="text-[12px] font-bold leading-none whitespace-nowrap">{area.label}</span>
                      <span
                        className={`text-[10px] mt-0.5 leading-none whitespace-nowrap ${
                          active ? 'opacity-75' : 'text-[var(--kn-text-secondary)]'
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
            <div className="shrink-0 p-3.5 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                  {!activeArchipelagoArea
                    ? '出身エリアを選択'
                    : activeArchipelagoArea.id === 'overseas'
                      ? '海外の国・地域'
                      : `${activeArchipelagoArea.label}の都道府県`}
                </span>
                <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                  {draftSpecs.birthplace || '未選択'}
                </span>
              </div>
              {!activeArchipelagoArea ? (
                <p className="text-[12px] text-[var(--kn-text-secondary)] py-1.5">
                  上の地図からエリアをタップしてください
                </p>
              ) : (
                <>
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
                          className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors smooth-tap ${
                            active
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {pref}
                        </button>
                      );
                    })}
                  </div>
                  {activeArchipelagoArea.id === 'overseas' && (
                    <label className="block space-y-1 text-[12px] font-semibold text-[var(--kn-text-secondary)]">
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
                        className="block w-full rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] px-3.5 py-2 text-[14px] text-[var(--kn-text-primary)] focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] focus:outline-none"
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* STEP 5: Dedicated Campus Focus Areas Page (Final Step) */}
        {wizardStep === 5 && (
          <div className="flex-1 flex flex-col anim-fade">
            <div className="shrink-0">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
                    STEP 05 · INTERESTS
                  </div>
                  <h2 className="kn-h1 mt-0.5">
                    興味・関心のある分野
                  </h2>
                </div>
                <span
                  className={`font-num text-[12px] font-bold ${
                    selectedFocusList.length >= 2
                      ? 'text-[var(--kn-status-success)]'
                      : 'text-[var(--kn-text-secondary)]'
                  }`}
                >
                  {selectedFocusList.length >= 2 ? `${selectedFocusList.length}個選択中` : `あと${2 - selectedFocusList.length}個`}
                </span>
              </div>
              <p className="kn-meta mt-0.5">
                力を入れているテーマを2つ以上選択
              </p>
            </div>

            <div className="my-auto space-y-3.5">
              <div className="flex flex-wrap gap-2">
                {allFocusCatalog.map((area) => {
                  const active = selectedFocusList.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleFocusArea(area)}
                      className={`px-3.5 py-2 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors smooth-tap ${
                        active
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {active && <span className="text-[11px] font-bold">✓</span>}
                      <span>{area}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-2 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex gap-2">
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
                  className="flex-1 min-w-0 bg-[var(--kn-surface)] focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] rounded-[var(--kn-radius-sm)] px-3.5 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none transition"
                />
                <button
                  type="button"
                  onClick={handleAddCustomFocus}
                  className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 smooth-tap"
                >
                  追加
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pt-2 pb-4 bg-[var(--kn-surface)] space-y-2">
        {wizardError && (
          <p role="alert" className="px-1 text-[#DC2626] text-[12px] font-semibold anim-fade">
            {wizardError}
          </p>
        )}
        {wizardStep < TOTAL_WIZARD_STEPS ? (
          <button
            type="button"
            onClick={() => void handleNextWizardStep()}
            className={`w-full h-12 rounded-[var(--kn-radius-md)] text-[14px] font-bold transition-colors smooth-tap ${
              currentStepCanAdvance
                ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
            }`}
          >
            次へ
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              const err = stepValidationError(5);
              if (err) {
                setWizardError(err);
                return;
              }
              onCompletePhotoGate();
            }}
            className={`w-full h-12 rounded-[var(--kn-radius-md)] text-[14px] font-bold transition-colors smooth-tap ${
              currentStepCanAdvance
                ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
            }`}
          >
            コマ友をはじめる
          </button>
        )}
      </div>
    </div>
  );
}
