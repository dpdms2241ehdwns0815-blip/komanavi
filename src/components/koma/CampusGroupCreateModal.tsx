'use client';

import type { ChangeEvent, Dispatch, MutableRefObject, SetStateAction } from 'react';
import { GroupScheduleField } from './GroupScheduleField';
import { GroupAvatarTile } from './GroupAvatarTile';
import { GROUP_DEFAULT_COVER } from './campusGroupCreationHandlers';
import { GROUP_TOPICS, MIN_MIXED_GENDER_GROUP_MEMBERS, type CampusGroupCategory, type CircleBadgeTone } from '@/lib/campusGroups';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { useExpandableSheet } from '@/lib/useSwipeToClose';

interface CampusGroupCreateModalProps {
  values: {
    coverUploading: boolean;
    createOpen: boolean;
    createScrollElRef: MutableRefObject<HTMLDivElement | null>;
    createSheet: ReturnType<typeof useExpandableSheet>;
    createStep: 1 | 2;
    formError: string | null;
    handleCreateGroup: () => void;
    handleNextCreateStep: () => void;
    handleSelectCreateCover: (event: ChangeEvent<HTMLInputElement>) => void;
    myAvatarUrl: string | null;
    myDisplayTag: string;
    myDoodleIdx: number;
    myName: string;
    newApprovalRequired: boolean;
    newCat: CampusGroupCategory;
    newCircleBadgeEnabled: boolean;
    newCircleBadgeLabel: string;
    newCircleBadgeTone: CircleBadgeTone;
    newCoverImageUrl: string | null;
    newDesc: string;
    newMaxMembers: number;
    newMaxMembersInput: string;
    newSchedule: string;
    newSpot: string;
    newTargetCondition: string;
    newTitle: string;
    newUnlimited: boolean;
    saving: boolean;
    setCreateOpen: Dispatch<SetStateAction<boolean>>;
    setCreateStep: Dispatch<SetStateAction<1 | 2>>;
    setFormError: Dispatch<SetStateAction<string | null>>;
    setNewApprovalRequired: Dispatch<SetStateAction<boolean>>;
    setNewCat: Dispatch<SetStateAction<CampusGroupCategory>>;
    setNewCircleBadgeEnabled: Dispatch<SetStateAction<boolean>>;
    setNewCircleBadgeLabel: Dispatch<SetStateAction<string>>;
    setNewCircleBadgeTone: Dispatch<SetStateAction<CircleBadgeTone>>;
    setNewDesc: Dispatch<SetStateAction<string>>;
    setNewMaxMembers: Dispatch<SetStateAction<number>>;
    setNewMaxMembersInput: Dispatch<SetStateAction<string>>;
    setNewSchedule: Dispatch<SetStateAction<string>>;
    setNewSpot: Dispatch<SetStateAction<string>>;
    setNewTargetCondition: Dispatch<SetStateAction<string>>;
    setNewTitle: Dispatch<SetStateAction<string>>;
    setNewUnlimited: Dispatch<SetStateAction<boolean>>;
  };
}

const SPOT_QUICK_PRESETS = ['キャンパス内', '図書館', '学食・カフェ', 'オンライン可'] as const;
const TARGET_QUICK_PRESETS = ['全学部歓迎', '1・2年生中心', '初心者OK', '同じ講義の人'] as const;

export function CampusGroupCreateModal({ values }: CampusGroupCreateModalProps) {
  const { coverUploading, createOpen, createScrollElRef, createSheet, createStep, formError, handleCreateGroup, handleNextCreateStep, handleSelectCreateCover, myAvatarUrl, myDisplayTag, myDoodleIdx, myName, newApprovalRequired, newCat, newCircleBadgeEnabled, newCircleBadgeLabel, newCircleBadgeTone, newCoverImageUrl, newDesc, newMaxMembers, newMaxMembersInput, newSchedule, newSpot, newTargetCondition, newTitle, newUnlimited, saving, setCreateOpen, setCreateStep, setFormError, setNewApprovalRequired, setNewCat, setNewCircleBadgeEnabled, setNewCircleBadgeLabel, setNewCircleBadgeTone, setNewDesc, setNewMaxMembers, setNewMaxMembersInput, setNewSchedule, setNewSpot, setNewTargetCondition, setNewTitle, setNewUnlimited } = values;
  return (
    <>
      {/* Create Group Modal (Strict 3+ rule for mixed-gender) */}
      {createOpen && (
        <ModalPortal>
          <div ref={createSheet.overlayRef} className="fixed inset-0 lg:left-[82px] xl:left-[238px] z-[100] bg-[var(--kn-surface)] lg:bg-[#FFFFFF] md:flex md:items-center md:justify-center md:p-5 lg:pt-[calc(var(--sat)+20px)]">
            <div
              ref={createSheet.sheetRef}
              data-editor="group"
              {...createSheet.bodyHandlers}
              className="absolute inset-0 md:relative md:inset-auto flex h-[100dvh] md:h-[min(88dvh,860px)] lg:h-[min(90dvh,880px)] max-h-[100dvh] w-full md:max-w-[720px] lg:max-w-[920px] flex-col overflow-hidden rounded-none md:rounded-[26px] md:border md:border-[#E8ECF2] md:shadow-[0_20px_56px_rgba(25,31,40,0.14)] bg-[#FFFFFF] pb-[var(--sab)] md:pb-0"
            >
              <div
                ref={createSheet.headerDragZoneRef}
                {...createSheet.headerHandlers}
                className="px-4 pt-[calc(var(--sat)+8px)] pb-3 bg-[var(--kn-surface)] shrink-0 select-none"
              >
                <div className="kn-compose-head">
                  <button
                    type="button"
                    aria-label={createStep === 2 ? '基本情報に戻る' : 'グループ作成を閉じる'}
                    onClick={() => {
                      setFormError(null);
                      if (createStep === 2) {
                        setCreateStep(1);
                        createScrollElRef.current?.scrollTo({ top: 0 });
                      } else {
                        setCreateOpen(false);
                      }
                    }}
                  >
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                  <h3 className="text-[16px] font-bold tracking-[-0.015em]">グループ募集</h3>
                  <span className="justify-self-end font-num tabular-nums text-[13px] font-medium text-[var(--kn-text-muted)] pr-1">
                    {createStep}/2
                  </span>
                </div>
              </div>
              <div className="h-[2px] w-full bg-[var(--kn-border-subtle)] shrink-0 overflow-hidden" aria-hidden="true">
                <div
                  className="h-full w-full origin-left bg-[var(--kn-brand)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{ transform: `scaleX(${createStep === 1 ? 0.5 : 1})` }}
                />
              </div>
              <div
                ref={(node) => {
                  createScrollElRef.current = node;
                  createSheet.scrollRef(node);
                }}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar bg-[var(--kn-surface)]"
              >
                {createStep === 1 ? (
                  <div className="px-4 pt-5 pb-8 space-y-6">
                    {(() => {
                      const hasCoverImage = Boolean(newCoverImageUrl && newCoverImageUrl !== GROUP_DEFAULT_COVER);
                      const isCoverError = Boolean(formError && formError.includes('代表画像'));
                      return (
                        <div className="flex items-center gap-4">
                          <label className="relative shrink-0 cursor-pointer">
                            {hasCoverImage ? (
                              <GroupAvatarTile
                                memberNames={[myDisplayTag]} category={newCat} coverImageUrl={newCoverImageUrl}
                                myName={myName} myDoodleIdx={myDoodleIdx} myAvatarUrl={myAvatarUrl}
                                sizeClass="w-16 h-16 rounded-[16px] bg-[var(--kn-surface-subtle)]"
                              />
                            ) : (
                              <div
                                className={`w-16 h-16 rounded-[16px] bg-[var(--kn-surface-subtle)] border border-dashed flex flex-col items-center justify-center gap-0.5 transition-colors ${
                                  isCoverError
                                    ? 'border-[var(--kn-status-danger)] text-[var(--kn-status-danger)]'
                                    : 'border-[var(--kn-border-strong)] text-[var(--kn-text-muted)]'
                                }`}
                              >
                                <AppIcon name="camera" className="w-5 h-5" />
                                <span className="text-[11px] font-semibold leading-none">必須</span>
                              </div>
                            )}
                            {hasCoverImage && (
                              <span className="kn-cover-camera"><AppIcon name="camera" className="w-4 h-4" /></span>
                            )}
                            <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} aria-label="グループの写真を選ぶ（必須）" disabled={coverUploading}
                              onChange={(e) => handleSelectCreateCover(e)} className="sr-only" />
                          </label>
                          <div className="min-w-0 flex-1 space-y-1">
                            <input type="text" maxLength={48} value={newTitle} aria-label="グループ名" placeholder="グループ名"
                              onChange={e => { setNewTitle(e.target.value); setFormError(null); }}
                              className="w-full text-[18px] font-bold bg-transparent outline-none" />
                            <div className={`text-[12px] font-medium ${hasCoverImage ? 'text-[var(--kn-text-muted)]' : isCoverError ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-brand)]'}`}>
                              {hasCoverImage ? '代表画像を設定済み' : '代表画像（必須）'}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                    <div className="pt-1 border-t border-[var(--kn-border-subtle)] space-y-2.5">
                      <div className="pt-4 text-[13px] font-semibold text-[var(--kn-text-secondary)]">
                        カテゴリー <span className="text-[var(--kn-brand)]">必須</span>
                      </div>
                      <div role="radiogroup" aria-label="グループカテゴリー" className="flex flex-wrap gap-2">
                        {GROUP_TOPICS.map((category) => {
                          const active = newCat === category;
                          return (
                            <button
                              key={category}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setNewCat(category as CampusGroupCategory)}
                              className={`px-3.5 py-2 rounded-full text-[13px] transition-colors smooth-tap ${
                                active
                                  ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-semibold'
                                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] font-medium hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              {category}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="rounded-[12px] bg-[var(--kn-surface-subtle)] px-3.5 py-3 space-y-1.5">
                      <textarea
                        rows={4}
                        maxLength={500}
                        value={newDesc}
                        aria-label="グループの紹介"
                        placeholder="活動内容や募集したいメンバーについて"
                        onChange={(e) => {
                          setNewDesc(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full resize-none bg-transparent text-[14px] leading-relaxed text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                      />
                      <div className="text-right font-num tabular-nums text-[11px] font-medium text-[var(--kn-text-muted)]">
                        {newDesc.length}/500
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="pb-6">
                    {/* Section 1: Activity Schedule & Location */}
                    <section className="px-4 pt-5 pb-5">
                      <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] mb-1">活動</h4>
                      <GroupScheduleField
                        value={newSchedule}
                        onChange={(value) => {
                          setNewSchedule(value);
                          setFormError(null);
                        }}
                      />

                      <div className="pt-4 space-y-2.5">
                        <label
                          htmlFor="group-create-spot"
                          className="block text-[14px] font-medium text-[var(--kn-text-primary)]"
                        >
                          場所
                        </label>
                        <input
                          id="group-create-spot"
                          type="text"
                          maxLength={40}
                          placeholder="キャンパス内"
                          value={newSpot}
                          onChange={(e) => setNewSpot(e.target.value)}
                          className="w-full h-[42px] px-3.5 rounded-[10px] bg-[var(--kn-surface-subtle)] border border-transparent text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {SPOT_QUICK_PRESETS.map((preset) => {
                            const selected = newSpot.trim() === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setNewSpot(selected ? '' : preset)}
                                className={`px-3 py-1.5 rounded-full text-[12.5px] transition-colors kn-press smooth-tap ${
                                  selected
                                    ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] font-semibold'
                                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] font-medium hover:bg-[var(--kn-surface-hover)]'
                                }`}
                              >
                                {preset}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>

                    <div className="h-2 bg-[var(--kn-bg)]" aria-hidden="true" />

                    {/* Section 2: Join Conditions */}
                    <section className="px-4 pt-5">
                      <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] mb-1">参加条件</h4>
                      <div className="divide-y divide-[var(--kn-border-subtle)]">
                        <div className="py-4 space-y-2.5">
                          <label
                            htmlFor="group-create-target"
                            className="block text-[14px] font-medium text-[var(--kn-text-primary)]"
                          >
                            参加対象
                          </label>
                          <input
                            id="group-create-target"
                            type="text"
                            aria-label="参加対象"
                            maxLength={40}
                            value={newTargetCondition}
                            onChange={(e) => setNewTargetCondition(e.target.value)}
                            placeholder="全学部・全学年"
                            className="w-full h-[42px] px-3.5 rounded-[10px] bg-[var(--kn-surface-subtle)] border border-transparent text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {TARGET_QUICK_PRESETS.map((preset) => {
                              const selected = newTargetCondition.trim() === preset;
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => setNewTargetCondition(selected ? '' : preset)}
                                  className={`px-3 py-1.5 rounded-full text-[12.5px] transition-colors kn-press smooth-tap ${
                                    selected
                                      ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] font-semibold'
                                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] font-medium hover:bg-[var(--kn-surface-hover)]'
                                  }`}
                                >
                                  {preset}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="py-4 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">定員なし</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={newUnlimited}
                              aria-label="定員を無制限にする"
                              onClick={() => setNewUnlimited((v: any) => !v)}
                              className="min-w-[46px] min-h-[36px] shrink-0 inline-flex items-center justify-end rounded-full kn-press smooth-tap"
                            >
                              <span
                                aria-hidden="true"
                                className={`relative inline-flex h-[26px] w-[46px] items-center rounded-full p-[2px] transition-colors ${
                                  newUnlimited ? 'bg-[var(--kn-switch-on)]' : 'bg-[var(--kn-border-strong)]'
                                }`}
                              >
                                <span
                                  className={`inline-block h-[22px] w-[22px] rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform duration-200 ${
                                    newUnlimited ? 'translate-x-[20px]' : 'translate-x-0'
                                  }`}
                                />
                              </span>
                            </button>
                          </div>
                          {!newUnlimited && (
                            <div className="flex items-center gap-2">
                              <div className="flex items-center gap-1.5 flex-1 flex-wrap">
                                {[3, 5, 10, 20].map((cap) => {
                                  const active = newMaxMembers === cap && newMaxMembersInput === String(cap);
                                  return (
                                    <button
                                      key={cap}
                                      type="button"
                                      onClick={() => {
                                        setNewMaxMembers(cap);
                                        setNewMaxMembersInput(String(cap));
                                      }}
                                      className={`min-h-[36px] px-3 rounded-full font-num tabular-nums text-[12.5px] transition-colors kn-press smooth-tap ${
                                        active
                                          ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] font-semibold'
                                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] font-medium hover:bg-[var(--kn-surface-hover)]'
                                      }`}
                                    >
                                      {cap}名
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex items-center gap-1 shrink-0 h-[36px] rounded-[10px] bg-[var(--kn-surface-subtle)] px-2.5 border border-transparent focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)]">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  maxLength={4}
                                  value={newMaxMembersInput}
                                  onChange={(e) => {
                                    const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                                    setNewMaxMembersInput(digits);
                                    if (digits) {
                                      setNewMaxMembers(Number.parseInt(digits, 10));
                                    }
                                  }}
                                  onBlur={() => {
                                    const parsed = Number.parseInt(newMaxMembersInput, 10);
                                    const clamped = Math.min(
                                      999,
                                      Math.max(
                                        MIN_MIXED_GENDER_GROUP_MEMBERS,
                                        Number.isFinite(parsed) ? parsed : MIN_MIXED_GENDER_GROUP_MEMBERS
                                      )
                                    );
                                    setNewMaxMembers(clamped);
                                    setNewMaxMembersInput(String(clamped));
                                  }}
                                  aria-label="募集人数を直接入力"
                                  className="w-9 bg-transparent font-num tabular-nums text-[13.5px] font-semibold text-[var(--kn-text-primary)] text-center outline-none"
                                />
                                <span className="text-[12px] font-medium text-[var(--kn-text-secondary)]">名</span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="py-3.5 flex items-center justify-between gap-3">
                          <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">参加承認制</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={newApprovalRequired}
                            aria-label="参加承認制を切り替え"
                            onClick={() => setNewApprovalRequired((v: any) => !v)}
                            className="min-w-[46px] min-h-[36px] shrink-0 inline-flex items-center justify-end rounded-full kn-press smooth-tap"
                          >
                            <span
                              aria-hidden="true"
                              className={`relative inline-flex h-[26px] w-[46px] items-center rounded-full p-[2px] transition-colors ${
                                newApprovalRequired ? 'bg-[var(--kn-switch-on)]' : 'bg-[var(--kn-border-strong)]'
                              }`}
                            >
                              <span
                                className={`inline-block h-[22px] w-[22px] rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform duration-200 ${
                                  newApprovalRequired ? 'translate-x-[20px]' : 'translate-x-0'
                                }`}
                              />
                            </span>
                          </button>
                        </div>

                        <div className="py-3.5">
                          <CircleBadgePicker
                            enabled={newCircleBadgeEnabled}
                            onToggleEnabled={setNewCircleBadgeEnabled}
                            label={newCircleBadgeLabel}
                            onChangeLabel={setNewCircleBadgeLabel}
                            tone={newCircleBadgeTone}
                            onChangeTone={setNewCircleBadgeTone}
                          />
                        </div>
                      </div>
                    </section>
                  </div>
                )}
              </div>
              <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] px-4 pt-3 pb-[max(14px,var(--sab))] space-y-2">
                {formError && <p role="alert" className="text-[12.5px] font-medium text-[var(--kn-status-danger)]">{formError}</p>}
                {createStep === 1 ? (
                  <button
                    type="button"
                    disabled={coverUploading}
                    onClick={handleNextCreateStep}
                    className="w-full h-[50px] rounded-[14px] bg-[var(--kn-brand)] text-white text-[15px] font-bold active:opacity-90 disabled:opacity-45 transition-opacity smooth-tap"
                  >
                    {coverUploading ? '準備中…' : '次へ'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving || coverUploading}
                    onClick={handleCreateGroup}
                    className="w-full h-[50px] rounded-[14px] bg-[var(--kn-brand)] text-white text-[15px] font-bold active:opacity-90 disabled:opacity-45 transition-opacity smooth-tap"
                  >
                    {saving ? '作成中…' : coverUploading ? '準備中…' : '作成する'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
