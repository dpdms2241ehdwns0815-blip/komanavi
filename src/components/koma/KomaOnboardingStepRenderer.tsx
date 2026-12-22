'use client';

import React from 'react';
import { KOMA_PURPOSE_BADGES } from '@/data/constants';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { KomaAgeWheelPicker } from '@/components/koma/KomaAgeWheelPicker';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { KOMA_PURPOSE_DESCRIPTIONS } from '@/components/koma/komaShared';
import type { KomaOnboardingWizardProps, KomaArchipelagoArea } from './KomaOnboardingWizard';

type WizardFields = Pick<KomaOnboardingWizardProps,
  | 'wizardStep'
  | 'setWizardError'
  | 'setGatePhotos'
  | 'onGatePhotoUpload'
  | 'myFaculty'
  | 'myYear'
  | 'draftPurpose'
  | 'setDraftPurpose'
  | 'draftShowFaculty'
  | 'setDraftShowFaculty'
  | 'draftShowGrade'
  | 'setDraftShowGrade'
  | 'draftSpecs'
  | 'setDraftSpecs'
  | 'setPrefRegion'
  | 'onBirthplaceManualSelect'
>;

export interface KomaOnboardingStepRendererProps extends WizardFields {
  realPhotos: KomaOnboardingWizardProps['gatePhotos'];
  universityLifeStyles: readonly string[];
  archipelagoAreas: readonly KomaArchipelagoArea[];
  manualArchipelagoId: string | null;
  setManualArchipelagoId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedFocusList: string[];
  allFocusCatalog: string[];
  toggleFocusArea: (area: string) => void;
  customFocusDraft: string;
  setCustomFocusDraft: React.Dispatch<React.SetStateAction<string>>;
  handleAddCustomFocus: () => void;
}

export function KomaOnboardingStepRenderer({
  wizardStep,
  setWizardError,
  setGatePhotos,
  onGatePhotoUpload,
  myFaculty,
  myYear,
  draftPurpose,
  setDraftPurpose,
  draftShowFaculty,
  setDraftShowFaculty,
  draftShowGrade,
  setDraftShowGrade,
  draftSpecs,
  setDraftSpecs,
  setPrefRegion,
  onBirthplaceManualSelect,
  realPhotos,
  universityLifeStyles,
  archipelagoAreas,
  manualArchipelagoId,
  setManualArchipelagoId,
  selectedFocusList,
  allFocusCatalog,
  toggleFocusArea,
  customFocusDraft,
  setCustomFocusDraft,
  handleAddCustomFocus,
}: KomaOnboardingStepRendererProps) {
  const savedBirthplaceArea = archipelagoAreas.find(
    (area) => (area.prefs as readonly string[]).includes(draftSpecs.birthplace)
  );
  const overseasArea = archipelagoAreas.find((area) => area.id === 'overseas');
  const customBirthplace = draftSpecs.birthplace && !savedBirthplaceArea ? draftSpecs.birthplace : '';
  const activeArchipelagoArea =
    archipelagoAreas.find((area) => area.id === manualArchipelagoId) ??
    savedBirthplaceArea ??
    (customBirthplace ? overseasArea : undefined) ??
    null;

  return (
    <div className="koma-wizard-body flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 md:px-6 pt-2 pb-4 flex flex-col bg-[#FFFFFF]">
      <div key={wizardStep} className="mx-auto w-full max-w-[680px] flex-1 min-h-0 flex flex-col kn-tablet-fade-up">
      {/* STEP 1: Cute Balanced 1-3 Photo Bento Layout */}
      {wizardStep === 1 && (() => {
        const photos = realPhotos.slice(0, 3);
        const canAddMore = photos.length < 3;
        const totalSlots = Math.min(3, photos.length + (canAddMore ? 1 : 0));

        const gridLayoutClass =
          totalSlots === 1
            ? 'grid grid-cols-1'
            : totalSlots === 2
              ? 'grid grid-cols-2 gap-3'
              : 'grid grid-cols-[1.28fr_1fr] grid-rows-2 gap-3 md:grid-cols-3 md:grid-rows-1';

        const renderPhotoCard = (ph: (typeof photos)[number], idx: number) => {
          const isHero = idx === 0 && totalSlots === 3;
          return (
            <div
              key={`${ph.scene}-${idx}`}
              style={{ animationDelay: `${idx * 65}ms` }}
              className={`kn-tablet-kpi-pop kn-tablet-card-hover flex flex-col gap-2 min-h-0 h-full overflow-hidden rounded-[22px] bg-[#F7FAFF] border border-[#E5EEFF] p-2 ${
                isHero ? 'row-span-2 md:row-span-1' : ''
              }`}
            >
              <div className="relative flex-1 min-h-[140px] md:min-h-[250px] w-full rounded-[16px] overflow-hidden bg-[#FFFFFF] shadow-[0_2px_10px_rgba(17,24,39,0.05)]">
                <EditorialPhoto scene={ph.scene} caption="" customUrl={ph.customUrl} />
                <span
                  className={`absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 min-h-[25px] px-2.5 py-0.5 rounded-full text-[11px] font-bold leading-none ${
                    idx === 0
                      ? 'bg-[var(--kn-brand)] text-[#FFFFFF] shadow-[0_3px_10px_rgba(49,130,246,0.34)]'
                      : 'bg-[#191F28]/70 text-[#FFFFFF]'
                  }`}
                >
                  {idx === 0 ? '★ 代表' : `${idx + 1}枚目`}
                </span>
                <button
                  type="button"
                  aria-label="削除"
                  onClick={() => setGatePhotos(realPhotos.filter((_, i) => i !== idx))}
                  className="absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-full bg-[#191F28]/65 hover:bg-[#191F28] text-[#FFFFFF] flex items-center justify-center transition-[transform,background-color] hover:scale-105 kn-press"
                >
                  <AppIcon name="close" className="w-3.5 h-3.5" />
                </button>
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
                className="shrink-0 w-full rounded-[12px] px-3 py-2 text-[12px] font-medium bg-[#FFFFFF] border border-[#E8ECF2] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:border-[var(--kn-brand)] transition-colors"
              />
            </div>
          );
        };

        return (
          <div className="flex-1 min-h-0 flex flex-col gap-4 anim-fade">
            <div className="flex items-start justify-between gap-3 shrink-0">
              <div>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EBF4FF] text-[var(--kn-brand)] font-num text-[11px] font-bold tracking-[0.06em]">
                  STEP 01 · PHOTOS
                </span>
                <h2 className="kn-h1 mt-1.5 tracking-[-0.025em]">
                  プロフィール写真を追加
                </h2>
                <p className="text-[12.5px] text-[var(--kn-text-secondary)] mt-1">
                  1枚目がアイコンに表示されます（1〜3枚）
                </p>
              </div>
              <span
                className={`font-num mt-1 px-3 py-1 rounded-full text-[12px] font-bold shrink-0 transition-colors ${
                  photos.length >= 1
                    ? 'bg-[#EBF4FF] text-[var(--kn-brand)]'
                    : 'bg-[#F2F4F6] text-[var(--kn-text-secondary)]'
                }`}
              >
                {photos.length} / 3
              </span>
            </div>

            <div className={`${gridLayoutClass} flex-1 min-h-0 overflow-y-auto no-scrollbar pb-1`}>
              {photos.map((ph, idx) => renderPhotoCard(ph, idx))}
              {canAddMore && (
                <label
                  className={`kn-tablet-card-hover p-5 rounded-[22px] bg-[#F7FAFF] hover:bg-[#EBF4FF] border-2 border-dashed border-[#C7DCFF] hover:border-[var(--kn-brand)] flex flex-col justify-center items-center gap-3 cursor-pointer transition-colors overflow-hidden ${
                    photos.length === 0 ? 'min-h-[280px]' : 'min-h-[168px] md:min-h-[290px]'
                  }`}
                >
                  <span className="w-12 h-12 rounded-full bg-[#FFFFFF] text-[var(--kn-brand)] shadow-[0_6px_16px_rgba(49,130,246,0.18)] flex items-center justify-center">
                    <AppIcon name="camera" className="w-5 h-5" />
                  </span>
                  <div className="text-center space-y-0.5">
                    <div className="text-[13.5px] font-bold text-[var(--kn-text-primary)]">
                      {photos.length === 0 ? '写真を選ぶ' : `${photos.length + 1}枚目を追加`}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--kn-text-secondary)]">
                      最大3枚・1枚以上必須
                    </div>
                  </div>
                  <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} multiple className="hidden" onChange={(e) => void onGatePhotoUpload(e)} />
                </label>
              )}
            </div>
          </div>
        );
      })()}

      {/* STEP 2: Purpose + Gender & Age + Campus Visibility */}
      {wizardStep === 2 && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 anim-fade">
          <div className="shrink-0">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EBF4FF] text-[var(--kn-brand)] font-num text-[11px] font-bold tracking-[0.06em]">
              STEP 02 · BASICS
            </span>
            <h2 className="kn-h2 mt-0.5">
              利用目的と基本情報
            </h2>
          </div>

          <div className="my-auto space-y-2.5">
            <section className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">主な利用目的</span>
                <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">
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
                      className={`kn-tablet-card-hover relative px-3.5 py-2.5 rounded-[16px] text-[13px] font-semibold text-left flex items-center justify-between gap-2 transition-[background-color,color,box-shadow,transform] kn-press smooth-tap ${
                        active
                          ? 'bg-[#EBF4FF] text-[var(--kn-brand)] ring-inset ring-[1.5px] ring-[var(--kn-brand)] font-bold'
                          : 'bg-[#F7F9FC] text-[var(--kn-text-secondary)] hover:bg-[#EEF2F7]'
                      }`}
                    >
                      <span className="truncate">{p}</span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
                          active
                            ? 'bg-[var(--kn-brand)] text-[#FFFFFF] kn-tablet-icon-pop'
                            : 'bg-[#E2E8F0] text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                    </button>
                  );
                })}
              </div>
              {draftPurpose && (
                <p className="text-[11px] text-[var(--kn-text-secondary)] leading-tight">
                  {KOMA_PURPOSE_DESCRIPTIONS[draftPurpose]}
                </p>
              )}
            </section>

            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">年齢</span>
                <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                  {draftSpecs.age || '未選択'}
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                  <span>年齢（18〜29歳）</span>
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
                <div className="px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                  <span>公開範囲設定</span>
                  <span>{myFaculty || '学部'} {myYear || '学年'}</span>
                </div>
                {[
                  { label: '学部を表示', checked: draftShowFaculty, toggle: () => setDraftShowFaculty(!draftShowFaculty) },
                  { label: '学年を表示', checked: draftShowGrade, toggle: () => setDraftShowGrade(!draftShowGrade) },
                ].map((row) => (
                  <button
                    key={row.label}
                    type="button"
                    role="switch"
                    aria-checked={row.checked}
                    onClick={row.toggle}
                    className="w-full px-3 py-2 flex items-center justify-between text-[13px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] transition-colors"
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
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EBF4FF] text-[var(--kn-brand)] font-num text-[11px] font-bold tracking-[0.06em]">
              STEP 03 · LIFESTYLE
            </span>
            <h2 className="kn-h1 mt-0.5">
              普段の大学生活スタイルは？
            </h2>
          </div>

          <div className="my-auto space-y-3.5">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
              {universityLifeStyles.map((styleOpt) => {
                const active = draftSpecs.meetPref === styleOpt;
                return (
                  <button
                    key={styleOpt}
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      setDraftSpecs((p) => ({ ...p, meetPref: styleOpt }));
                    }}
                    className={`kn-tablet-card-hover px-3.5 py-3 rounded-[16px] text-[13px] font-semibold text-left flex items-center justify-between gap-2 transition-[background-color,color,box-shadow,transform] kn-press smooth-tap ${
                      active
                        ? 'bg-[#EBF4FF] text-[var(--kn-brand)] ring-inset ring-[1.5px] ring-[var(--kn-brand)] font-bold'
                        : 'bg-[#F7F9FC] text-[var(--kn-text-secondary)] hover:bg-[#EEF2F7]'
                    }`}
                  >
                    <span className="truncate">{styleOpt}</span>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
                        active
                          ? 'bg-[var(--kn-brand)] text-[#FFFFFF] kn-tablet-icon-pop'
                          : 'bg-[#E2E8F0] text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] space-y-1.5">
              <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">自由に入力</span>
              <input
                type="text"
                maxLength={32}
                value={draftSpecs.meetPref}
                onChange={(e) => {
                  setWizardError(null);
                  setDraftSpecs((p) => ({ ...p, meetPref: e.target.value }));
                }}
                placeholder="希望のスタイルを入力"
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
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EBF4FF] text-[var(--kn-brand)] font-num text-[11px] font-bold tracking-[0.06em]">
                  STEP 04 · HOMETOWN
                </span>
                <h2 className="kn-h1 mt-0.5">
                  出身地を選択
                </h2>
              </div>
              <span className="px-3 py-1 kn-tag bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-primary)]">
                {draftSpecs.birthplace || activeArchipelagoArea?.label || '未選択'}
              </span>
            </div>
          </div>

          {/* Japan Archipelago Schematic Layout (NE Top-Right -> SW Bottom-Left) */}
          <div className="flex-1 min-h-[min(200px,30dvh)] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] p-3 flex flex-col justify-between relative overflow-hidden">
            <div className="flex items-center justify-between text-[11px] font-num font-bold tracking-[0.06em] text-[var(--kn-text-muted)] shrink-0">
              <span>JAPAN ATLAS</span>
              <span>北東 ↑ · 南西 ↙</span>
            </div>

            <div className="my-auto grid grid-cols-6 grid-rows-4 gap-1.5 w-full py-1">
              {archipelagoAreas.map((area) => {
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
                    className={`${area.gridCls} ${area.id === 'overseas' ? 'mt-3' : ''} kn-tablet-card-hover py-2.5 px-1 rounded-[14px] flex flex-col items-center justify-center transition-[background-color,color,box-shadow,transform] kn-press smooth-tap ${
                      active
                        ? 'bg-[var(--kn-brand)] text-[#FFFFFF] shadow-[0_6px_16px_rgba(49,130,246,0.28)]'
                        : hasSelectedPref
                          ? 'bg-[#EBF4FF] text-[var(--kn-brand)] ring-inset ring-[1.5px] ring-[var(--kn-brand)]'
                          : 'bg-[#FFFFFF] text-[var(--kn-text-primary)] hover:bg-[#F7FAFF]'
                    }`}
                  >
                    <span className="text-[12px] font-bold leading-none whitespace-nowrap">{area.label}</span>
                    <span
                      className={`text-[11px] mt-0.5 leading-none whitespace-nowrap ${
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
                エリアを選択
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
                        className={`px-3.5 py-1.5 kn-control text-[12px] font-semibold transition-[background-color,color,box-shadow,transform] kn-press smooth-tap ${
                          active
                            ? 'bg-[var(--kn-brand)] text-[#FFFFFF] shadow-[0_4px_12px_rgba(49,130,246,0.24)]'
                            : 'bg-[#FFFFFF] text-[var(--kn-text-secondary)] hover:bg-[#EBF4FF] hover:text-[var(--kn-brand)]'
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
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EBF4FF] text-[var(--kn-brand)] font-num text-[11px] font-bold tracking-[0.06em]">
                  STEP 05 · INTERESTS
                </span>
                <h2 className="kn-h1 mt-0.5">
                  興味・関心のある分野
                </h2>
              </div>
              <span
                className={`font-num px-2.5 py-1 rounded-full text-[11.5px] font-bold ${
                  selectedFocusList.length >= 2
                    ? 'bg-[#EBF4FF] text-[var(--kn-brand)]'
                    : 'bg-[#F2F4F6] text-[var(--kn-text-secondary)]'
                }`}
              >
                {selectedFocusList.length >= 2 ? `${selectedFocusList.length}件選択中` : `あと${2 - selectedFocusList.length}つ`}
              </span>
            </div>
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
                    className={`px-3.5 py-2 kn-control text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-[background-color,color,box-shadow,transform] kn-press smooth-tap ${
                      active
                        ? 'bg-[var(--kn-brand)] text-[#FFFFFF] shadow-[0_4px_12px_rgba(49,130,246,0.24)]'
                        : 'bg-[#F7F9FC] text-[var(--kn-text-secondary)] hover:bg-[#EBF4FF] hover:text-[var(--kn-brand)]'
                    }`}
                  >
                    {active && <span className="kn-tablet-icon-pop text-[11px] font-bold">✓</span>}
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
                placeholder="タグを追加"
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
    </div>
  );
}
