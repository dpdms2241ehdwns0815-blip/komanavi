'use client';

import React from 'react';
import Image from 'next/image';
import { DOODLE_LIST, KOMA_PURPOSE_BADGES } from '@/data/constants';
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
  existingAvatarMatch: string | null;
  visualMode: 'photos' | 'avatar';
  setVisualMode: React.Dispatch<React.SetStateAction<'photos' | 'avatar'>>;
  realPhotos: KomaOnboardingWizardProps['gatePhotos'];
  selectedDoodleNo: string;
  avatarCaption: string;
  updateAvatarCaption: (text: string) => void;
  selectCampusAvatar: (no: string, defaultCaption?: string) => void;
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
  existingAvatarMatch,
  visualMode,
  setVisualMode,
  realPhotos,
  selectedDoodleNo,
  avatarCaption,
  updateAvatarCaption,
  selectCampusAvatar,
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
                <span>写真（1枚以上）</span>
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
                        <span className="absolute top-2 left-2 px-2 py-0.5 kn-tag bg-[#191F28]/75 text-[#FFFFFF] leading-none">
                          {idx === 0 ? '代表' : `${idx + 1}枚目`}
                        </span>
                        <button
                          type="button"
                          aria-label="削除"
                          onClick={() => setGatePhotos(realPhotos.filter((_, i) => i !== idx))}
                          className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#191F28]/75 text-[#FFFFFF] flex items-center justify-center"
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
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">1枚以上必須</div>
                    </div>
                    <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} multiple className="hidden" onChange={(e) => void onGatePhotoUpload(e)} />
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
                    aria-label="アバターのひとこと"
                    placeholder="ひとこと（20字まで）"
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
                      <div className="w-10 h-10 rounded-full bg-[var(--kn-surface)] flex items-center justify-center overflow-hidden">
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
            <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
              STEP 02 · BASICS
            </div>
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
                      className={`relative px-2.5 py-2 rounded-[var(--kn-radius-md)] text-[13px] font-semibold text-left flex items-center justify-between gap-1.5 transition-colors smooth-tap ${
                        active
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                      }`}
                    >
                      <span className="truncate">{p}</span>
                      <span
                        className={`w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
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
            <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
              STEP 03 · LIFESTYLE
            </div>
            <h2 className="kn-h1 mt-0.5">
              普段の大学生活スタイルは？
            </h2>
          </div>

          <div className="my-auto space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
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
                    className={`px-3 py-3 rounded-[var(--kn-radius-md)] text-[13px] font-semibold text-left flex items-center justify-between gap-2 transition-colors smooth-tap ${
                      active
                        ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                    }`}
                  >
                    <span className="truncate">{styleOpt}</span>
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 transition-colors ${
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
                <div className="font-num text-[11px] font-bold tracking-[0.1em] uppercase text-[var(--kn-text-muted)]">
                  STEP 04 · HOMETOWN
                </div>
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
                    className={`${area.gridCls} ${area.id === 'overseas' ? 'mt-3' : ''} py-2 px-1 rounded-[var(--kn-radius-sm)] flex flex-col items-center justify-center transition-colors smooth-tap ${
                      active
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : hasSelectedPref
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] ring-inset ring-[1.5px] ring-[var(--kn-border-focus)]'
                          : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]'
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
                        className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors smooth-tap ${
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
                    className={`px-3.5 py-2 kn-control text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors smooth-tap ${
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
  );
}
