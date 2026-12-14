'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  ADMISSION_YEAR_OPTIONS,
  deriveGradeFromAdmissionYear,
  getOnboardingUniversities,
  getSupportedUniversity,
  getUniversitySchoolColor,
} from '@/data/universities';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { UniversityName } from '@/types/komanavi';

export type GuestEntryPopupVariant = 'entry' | 'post_tutorial';

export const GUEST_POST_TUTORIAL_BENEFITS = [
  '時間割・出欠・課題のクラウド保存',
  '掲示板・コマ友の利用',
  'AI時間割読取・講義分析（1日10回）',
] as const;

const GUEST_ENTRY_HIGHLIGHTS = [
  {
    icon: 'calendar' as const,
    title: '時間割・講義検索',
    sub: '出欠管理・GPA計算に対応',
  },
  {
    icon: 'message' as const,
    title: '学内コミュニティ',
    sub: '.ac.jp認証すると掲示板・コマ友が使えます',
  },
] as const;

interface GuestEntryPopupProps {
  open: boolean;
  variant: GuestEntryPopupVariant;
  initialSubStep?: 'prompt' | 'uni_picker';
  initialUni?: UniversityName;
  initialAdmissionYear?: number;
  onChooseAuth: (prefill?: { uni: UniversityName; admissionYear?: number; year: string }) => void;
  onEnterGuest: (selected: { uni: UniversityName; admissionYear: number; grade: string }) => void;
  onContinueGuest: () => void;
  onClose?: () => void;
}

export function GuestEntryPopup({
  open,
  variant,
  initialSubStep = 'prompt',
  initialUni = '立命館大学',
  initialAdmissionYear,
  onChooseAuth,
  onEnterGuest,
  onContinueGuest,
  onClose,
}: GuestEntryPopupProps) {
  const [subStep, setSubStep] = useState<'prompt' | 'uni_picker'>(initialSubStep);
  const [admissionYear, setAdmissionYear] = useState<string>(initialAdmissionYear ? String(initialAdmissionYear) : '');
  const [uniQuery, setUniQuery] = useState('');
  const [pickedUni, setPickedUni] = useState<UniversityName | null>(
    initialSubStep === 'uni_picker' ? null : initialUni
  );

  useEffect(() => {
    if (!open) return;
    setSubStep(initialSubStep);
    setAdmissionYear(initialAdmissionYear ? String(initialAdmissionYear) : '');
    setUniQuery('');
    setPickedUni(initialSubStep === 'uni_picker' ? null : initialUni);
  }, [open, initialSubStep, initialAdmissionYear, initialUni]);

  useOverlayLock(open, () => {
    if (variant === 'entry' && subStep === 'uni_picker') {
      if (initialSubStep === 'uni_picker') {
        onClose?.();
      } else {
        setSubStep('prompt');
      }
      return;
    }
    if (variant === 'post_tutorial') {
      onContinueGuest();
      return;
    }
    onClose?.();
  });

  const isSearchingUni = uniQuery.trim().length > 0;
  const visibleUnis = useMemo(() => getOnboardingUniversities(uniQuery), [uniQuery]);
  const selectedMeta = pickedUni ? getSupportedUniversity(pickedUni) : null;

  if (!open) return null;

  const isEntry = variant === 'entry';

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-entry-popup-title"
        className="fixed inset-0 z-[85] flex items-center justify-center p-4 overflow-hidden"
      >
        <div
          onClick={() => {
            if (isEntry) onClose?.();
            else onContinueGuest();
          }}
          className="absolute inset-0 bg-[#191F28]/45 anim-fade cursor-pointer"
        />

        {isEntry && subStep === 'uni_picker' ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[min(100%,352px)] max-h-[86dvh] flex flex-col overflow-hidden rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)] anim-pop-burst"
          >
            <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (initialSubStep === 'uni_picker') {
                    onClose?.();
                  } else {
                    setSubStep('prompt');
                  }
                }}
                className="text-[12.5px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap"
              >
                ← 戻る
              </button>
              <span className="text-[12px] font-medium text-[var(--kn-text-secondary)]">
                ゲスト · 登録不要
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pb-3 space-y-3.5">
              <div>
                <h2
                  id="guest-entry-popup-title"
                  className="text-[18px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)]"
                >
                  大学・入学年度を選択
                </h2>
                <p className="text-[11.5px] text-[var(--kn-text-secondary)] mt-1 leading-relaxed">
                  大学のシラバスと時間割を確認できます。大学はマイページで変更できます。
                </p>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="guest-admission-year"
                  className="block text-[11px] font-semibold text-[var(--kn-text-secondary)]"
                >
                  入学年度
                </label>
                <select
                  id="guest-admission-year"
                  value={admissionYear}
                  onChange={(e) => setAdmissionYear(e.target.value)}
                  className="kn-input w-full px-3.5 py-2.5 text-[13px] font-semibold rounded-2xl"
                >
                  <option value="">選択</option>
                  {ADMISSION_YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={String(yr)}>
                      {yr}年度入学
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2 shrink-0">
                  <label
                    htmlFor="guest-uni-search"
                    className="text-[11px] font-semibold text-[var(--kn-text-secondary)]"
                  >
                    大学
                  </label>
                  <span className="font-num text-[11px] text-[var(--kn-text-muted)]">
                    {isSearchingUni ? `検索結果 ${visibleUnis.length}校` : '全55校検索可'}
                  </span>
                </div>

                <div className="relative shrink-0">
                  <AppIcon
                    name="search"
                    className="w-3.5 h-3.5 text-[var(--kn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    id="guest-uni-search"
                    type="text"
                    value={uniQuery}
                    onChange={(e) => setUniQuery(e.target.value)}
                    onFocus={(e) => {
                      const el = e.currentTarget;
                      window.setTimeout(() => {
                        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
                      }, 180);
                    }}
                    placeholder="大学名・エリアで検索"
                    className="kn-input w-full pl-9 pr-8 py-2 text-[12.5px] rounded-2xl"
                  />
                  {uniQuery && (
                    <button
                      type="button"
                      aria-label="検索をクリア"
                      onClick={() => setUniQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--kn-text-muted)]"
                    >
                      <AppIcon name="close" className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-[220px] overflow-y-auto no-scrollbar divide-y divide-[var(--kn-border-subtle)] rounded-xl">
                  {visibleUnis.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[var(--kn-text-secondary)]">
                      一致する大学がありません
                    </p>
                  ) : (
                    visibleUnis.map((uMeta) => {
                      const isSel = selectedMeta?.id === uMeta.id;
                      const dotColor = getUniversitySchoolColor(uMeta.id);
                      const campusSummary = `${uMeta.region} · ${uMeta.campusNames.slice(0, 2).join('・')}`;
                      return (
                        <button
                          key={uMeta.id}
                          type="button"
                          aria-pressed={isSel}
                          onClick={() => setPickedUni(uMeta.name)}
                          className={`w-full px-2 py-3 text-left flex items-center justify-between gap-2.5 transition-colors smooth-tap ${
                            isSel
                              ? 'crayon-blue-badge'
                              : 'bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)]'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                            />
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                                {uMeta.name}
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                                {campusSummary}
                              </div>
                            </div>
                          </div>
                          {isSel && (
                            <span className="text-[11px] font-bold text-[var(--kn-link)] shrink-0">選択中</span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="shrink-0 px-5 pt-2.5 pb-5 bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)]">
              <button
                type="button"
                disabled={!selectedMeta || !ADMISSION_YEAR_OPTIONS.some((year) => year === Number(admissionYear))}
                onClick={() => {
                  const isValidAdmissionYear = ADMISSION_YEAR_OPTIONS.some((year) => year === Number(admissionYear));
                  if (!selectedMeta || !isValidAdmissionYear) return;
                  const yrNum = Number(admissionYear);
                  const grade = deriveGradeFromAdmissionYear(yrNum, selectedMeta.name);
                  onEnterGuest({
                    uni: selectedMeta.name,
                    admissionYear: yrNum,
                    grade,
                  });
                }}
                className="w-full py-3.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-40 disabled:cursor-not-allowed smooth-tap"
              >
                この大学で始める
              </button>
            </div>
          </div>
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[min(100%,352px)] max-h-[86dvh] overflow-y-auto no-scrollbar rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-4 anim-pop-burst"
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <Image
                  src="/assets/brand/komanavi-logo.png"
                  alt="コマナビ"
                  width={34}
                  height={34}
                  unoptimized
                  className="w-[34px] h-[34px] rounded-[11px] object-cover border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)] shrink-0"
                />
                <span className="kn-logo-title text-[16px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)] truncate">
                  コマナビ
                </span>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => {
                  if (isEntry) onClose?.();
                  else onContinueGuest();
                }}
                className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <h2
                id="guest-entry-popup-title"
                className="text-[18.5px] font-bold tracking-[-0.025em] text-[var(--kn-text-primary)] leading-[1.32]"
              >
                {isEntry ? '大学を選んで利用' : '会員登録'}
              </h2>
              <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal] whitespace-normal">
                {isEntry ? (
                  <>
                    <span className="font-num font-semibold text-[var(--kn-text-primary)]">.ac.jp</span>
                    の大学メールで登録できます。登録せずにゲストとして利用することもできます。
                  </>
                ) : (
                  'いま作成した時間割・出席データは、登録後もそのまま引き継がれます。'
                )}
              </p>
            </div>

            {isEntry ? (
              <div className="rounded-2xl bg-[var(--kn-surface-subtle)] p-3.5 space-y-2.5">
                {GUEST_ENTRY_HIGHLIGHTS.map((item) => (
                  <div key={item.title} className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-xl bg-[var(--kn-surface)] text-[#029359] flex items-center justify-center shrink-0 shadow-[var(--kn-shadow-xs)]">
                      <AppIcon name={item.icon} className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold text-[var(--kn-text-primary)] leading-snug">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] leading-snug mt-0.5">
                        {item.sub}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--kn-surface-subtle)] p-3.5 space-y-2">
                {GUEST_POST_TUTORIAL_BENEFITS.map((item, idx) => (
                  <div key={item} className="flex items-start gap-2.5 text-[12px] text-[var(--kn-text-primary)] leading-snug">
                    <span className="w-4 h-4 rounded-full bg-[#029359] text-[#FFFFFF] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5 font-num">
                      {idx + 1}
                    </span>
                    <span className="font-medium">{item}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  const yrNum = Number(admissionYear);
                  const targetUni = pickedUni ?? initialUni;
                  onChooseAuth({
                    uni: targetUni,
                    admissionYear: yrNum || undefined,
                    year: yrNum ? deriveGradeFromAdmissionYear(yrNum, targetUni) : '',
                  });
                }}
                className="w-full py-3.5 px-4 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold smooth-tap"
              >
                {isEntry ? '会員登録・ログイン' : '会員登録する（.ac.jp認証）'}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isEntry) {
                    setPickedUni(null);
                    setSubStep('uni_picker');
                  } else {
                    onContinueGuest();
                  }
                }}
                className="w-full py-3 px-4 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold smooth-tap"
              >
                {isEntry ? 'ゲストとして続ける' : 'ゲストのまま続ける'}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalPortal>
  );
}
