'use client';

import React, { useState } from 'react';
import { isDuplicateKomaPhoto } from '@/lib/komaPhotoDedup';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { AppIcon } from '@/components/AppIcon';
import { KomaOnboardingStepRenderer } from './KomaOnboardingStepRenderer';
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

export const JAPAN_ARCHIPELAGO_AREAS = [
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

export type KomaArchipelagoArea = (typeof JAPAN_ARCHIPELAGO_AREAS)[number];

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

export const CAMPUS_THEME_AREAS = new Set<string>([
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
  '空きコマ勉強・作業',
]);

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

export function splitFocusAreasToInterestsAndThemes(raw: string | undefined): {
  interests: string[];
  themes: string[];
} {
  const items = parseFocusAreaList(raw);
  const interests: string[] = [];
  const themes: string[] = [];
  for (const item of items) {
    if (CAMPUS_THEME_AREAS.has(item)) {
      themes.push(item);
    } else {
      interests.push(item);
    }
  }
  return { interests, themes };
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
  draftShowFaculty: boolean;
  setDraftShowFaculty: React.Dispatch<React.SetStateAction<boolean>>;
  draftShowGrade: boolean;
  setDraftShowGrade: React.Dispatch<React.SetStateAction<boolean>>;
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
  onGatePhotoUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onCreatePrivateCard?: () => void;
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
  draftShowFaculty,
  setDraftShowFaculty,
  draftShowGrade,
  setDraftShowGrade,
  draftSpecs,
  setDraftSpecs,
  prefRegion,
  setPrefRegion,
  onBirthplaceManualSelect,
  onGatePhotoUpload,
  onCompletePhotoGate,
}: KomaOnboardingWizardProps) {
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
      setWizardError('タグは2文字以上で入力してください');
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

  const realPhotos = gatePhotos.filter(
    (p) => Boolean(p.customUrl) && !p.customUrl?.startsWith('/assets/doodles/doodle_')
  );

  const [manualArchipelagoId, setManualArchipelagoId] = useState<string | null>(null);
  const stepValidationError = (step: KomaWizardStepNum): string | null => {
    if (step === 1) {
      if (realPhotos.length < 1) return `写真を1枚以上登録してください（現在 ${realPhotos.length}枚）`;
      for (let i = 0; i < realPhotos.length; i++) {
        if (!realPhotos[i].caption.trim()) continue;
        const capCheck = detectCommunitySafetyViolation(realPhotos[i].caption);
        if (!capCheck.ok && capCheck.severity === 'block') {
          return capCheck.message || `写真${i + 1}枚目の一言に利用規約違反の表現が含まれています`;
        }
      }
    } else if (step === 2) {
      if (!draftPurpose) return '主な利用目的を1つ選択してください';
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
        return `興味のあるテーマを2つ以上選んでください（現在 ${selectedFocusList.length}件）`;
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
    if (wizardStep === 1) {
      const seen: string[] = [];
      for (let i = 0; i < realPhotos.length; i++) {
        const u = realPhotos[i]?.customUrl;
        if (!u) continue;
        if (await isDuplicateKomaPhoto(u, seen)) {
          setWizardError(`${i + 1}枚目が他の写真と同じです。別の写真を選んでください`);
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
      <header className="shrink-0 glass-bar min-h-[52px] px-4 md:px-6 pt-3 pb-2 flex items-center justify-between gap-2 bg-[#FFFFFF]">
        <div className="mx-auto w-full max-w-[680px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {wizardStep > 1 && (
              <button
                type="button"
                onClick={() => {
                  setWizardError(null);
                  setWizardStep((s) => (s > 1 ? ((s - 1) as KomaWizardStepNum) : 1));
                }}
                aria-label="戻る"
                className="w-9 h-9 -ml-2 rounded-full flex items-center justify-center text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors kn-press smooth-tap shrink-0"
              >
                <AppIcon name="chevronLeft" className="w-5 h-5" />
              </button>
            )}
            <h1 className="kn-h2 whitespace-nowrap">
              コマ友 初期登録
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-num px-2.5 py-1 rounded-full bg-[#EBF4FF] text-[var(--kn-brand)] text-[11.5px] font-bold tracking-wide">
              {wizardStep} / {TOTAL_WIZARD_STEPS}
            </span>
          </div>
        </div>
      </header>

      <div className="shrink-0 px-4 md:px-6 pt-1 pb-2.5 bg-[#FFFFFF]">
        <div className="mx-auto w-full max-w-[680px] space-y-2">
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: TOTAL_WIZARD_STEPS }, (_, idx) => {
              const stepNum = idx + 1;
              const active = stepNum <= wizardStep;
              const current = stepNum === wizardStep;
              return (
                <div
                  key={stepNum}
                  className={`h-[4px] rounded-full transition-[background-color,transform] duration-300 ${
                    active ? 'bg-[var(--kn-brand)]' : 'bg-[#EEF1F5]'
                  } ${current ? 'scale-y-110' : ''}`}
                />
              );
            })}
          </div>
          <div className="hidden md:grid grid-cols-5 gap-1.5 text-center">
            {(['画像', '基本情報', 'スタイル', '出身地', '興味'] as const).map((label, idx) => {
              const stepNum = idx + 1;
              const current = stepNum === wizardStep;
              const done = stepNum < wizardStep;
              return (
                <span
                  key={label}
                  className={`text-[11px] font-semibold transition-colors ${
                    current
                      ? 'text-[var(--kn-brand)] font-bold'
                      : done
                        ? 'text-[var(--kn-text-primary)]'
                        : 'text-[var(--kn-text-muted)]'
                  }`}
                >
                  {done ? '✓ ' : ''}{label}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <KomaOnboardingStepRenderer
        wizardStep={wizardStep}
        setWizardError={setWizardError}
        setGatePhotos={setGatePhotos}
        onGatePhotoUpload={onGatePhotoUpload}
        myFaculty={myFaculty}
        myYear={myYear}
        draftPurpose={draftPurpose}
        setDraftPurpose={setDraftPurpose}
        draftShowFaculty={draftShowFaculty}
        setDraftShowFaculty={setDraftShowFaculty}
        draftShowGrade={draftShowGrade}
        setDraftShowGrade={setDraftShowGrade}
        draftSpecs={draftSpecs}
        setDraftSpecs={setDraftSpecs}
        setPrefRegion={setPrefRegion}
        onBirthplaceManualSelect={onBirthplaceManualSelect}
        realPhotos={realPhotos}
        universityLifeStyles={UNIVERSITY_LIFE_STYLES}
        archipelagoAreas={JAPAN_ARCHIPELAGO_AREAS}
        manualArchipelagoId={manualArchipelagoId}
        setManualArchipelagoId={setManualArchipelagoId}
        selectedFocusList={selectedFocusList}
        allFocusCatalog={allFocusCatalog}
        toggleFocusArea={toggleFocusArea}
        customFocusDraft={customFocusDraft}
        setCustomFocusDraft={setCustomFocusDraft}
        handleAddCustomFocus={handleAddCustomFocus}
      />

      <div className="shrink-0 px-4 md:px-6 pt-2.5 pb-4 bg-[#FFFFFF] border-t border-[#F2F4F6]">
        <div className="mx-auto w-full max-w-[680px] space-y-2">
          {wizardError && (
            <p role="alert" className="px-3 py-2 rounded-[12px] bg-[#FFF1F2] text-[#D22030] text-[12px] font-semibold anim-fade">
              {wizardError}
            </p>
          )}
          {wizardStep < TOTAL_WIZARD_STEPS ? (
            <button
              type="button"
              onClick={() => void handleNextWizardStep()}
              className={`w-full h-12 rounded-[16px] text-[14.5px] font-bold transition-[transform,background-color,color,box-shadow] duration-200 kn-press smooth-tap ${
                currentStepCanAdvance
                  ? 'kn-tablet-aurora-sheen bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] shadow-[0_6px_18px_rgba(49,130,246,0.28)]'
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
              className={`w-full h-12 rounded-[16px] text-[14.5px] font-bold transition-[transform,background-color,color,box-shadow] duration-200 kn-press smooth-tap ${
                currentStepCanAdvance
                  ? 'kn-tablet-aurora-sheen bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] shadow-[0_6px_18px_rgba(49,130,246,0.32)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
              }`}
            >
              コマ友をはじめる
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
