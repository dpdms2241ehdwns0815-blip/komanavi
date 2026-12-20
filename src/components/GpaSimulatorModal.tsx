'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { getCurrentSemester } from '@/config/appMode';
import { GPA_SCALES } from '@/data/constants';
import {
  computeCumulativeAcademicSummary,
  formatSemesterCodeLabel,
} from '@/lib/academicCredits';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type {
  GpaScaleId,
  GraduationSettings,
  PlanCode,
  SemesterArchiveRecord,
  TimetableCourse,
} from '@/types/komanavi';

interface GpaSimulatorModalProps {
  activePlan: PlanCode;
  courses: TimetableCourse[];
  settings: GraduationSettings;
  semesterArchives?: SemesterArchiveRecord[];
  currentSemesterCode?: string;
  capBasisLabel?: string;
  capBasisNote?: string;
  recommendedCap?: number;
  onSaveSemesterArchive?: (semesterLabel?: string) => void;
  onDeleteSemesterArchive?: (archiveId: string) => void;
  onUpdateSettings: (patch: Partial<GraduationSettings>) => void;
  onClose: () => void;
}

export function GpaSimulatorModal({
  activePlan,
  courses,
  settings,
  semesterArchives = [],
  currentSemesterCode,
  capBasisLabel,
  recommendedCap,
  onSaveSemesterArchive,
  onDeleteSemesterArchive,
  onUpdateSettings,
  onClose,
}: GpaSimulatorModalProps) {
  const swipe = useExpandableSheet({ onClose });
  const scaleSpec = GPA_SCALES[settings.gpaScale];
  const activeSemesterCode = currentSemesterCode || getCurrentSemester();
  const activeSemesterLabel = formatSemesterCodeLabel(activeSemesterCode);

  const clampGpa = (v: number, maxVal = scaleSpec.max): number => {
    const safe = Number.isFinite(v) ? v : 0;
    return Math.round(Math.max(0, Math.min(maxVal, safe)) * 100) / 100;
  };
  const safePriorGpa = clampGpa(settings.priorGpa);
  const safeTargetGpa = clampGpa(settings.targetGpa);

  const summary = useMemo(
    () =>
      computeCumulativeAcademicSummary({
        courses,
        settings,
        semesterArchives,
        currentSemesterCode: activeSemesterCode,
      }),
    [courses, settings, semesterArchives, activeSemesterCode]
  );

  const {
    term,
    baseEarnedCredits,
    archivedEarnedCredits,
    earnedTotal,
    currentSemesterArchived,
    projectedTotal,
    requiredCredits: safeRequiredCredits,
    remainingAfterTerm,
    progressPct,
    effectivePriorGpa,
    effectivePriorGpaCredits,
    cumulativeGpa,
    neededTermGpa,
  } = summary;

  const [capDraft, setCapDraft] = useState(String(settings.capLimit));
  const [earnedDraft, setEarnedDraft] = useState(String(baseEarnedCredits));
  const [requiredDraft, setRequiredDraft] = useState(String(safeRequiredCredits));

  useEffect(() => setCapDraft(String(settings.capLimit)), [settings.capLimit]);
  useEffect(() => setEarnedDraft(String(baseEarnedCredits)), [baseEarnedCredits]);
  useEffect(() => setRequiredDraft(String(safeRequiredCredits)), [safeRequiredCredits]);

  const handleGpaFieldChange = (
    field: 'priorGpa' | 'targetGpa',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const raw = e.currentTarget.value;
    if (raw === '') {
      onUpdateSettings({ [field]: 0 });
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      e.currentTarget.value = String(field === 'priorGpa' ? safePriorGpa : safeTargetGpa);
      return;
    }
    const clamped = clampGpa(parsed);
    if (parsed > scaleSpec.max || parsed < 0) {
      e.currentTarget.value = String(clamped);
    }
    onUpdateSettings({ [field]: clamped });
  };

  const handleGpaKeyDown = (currentVal: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'e' || e.key === 'E' || e.key === '+' || e.key === '-') {
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowUp' && currentVal >= scaleSpec.max) {
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown' && currentVal <= 0) {
      e.preventDefault();
    }
  };

  const handleIntKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'e' || e.key === 'E' || e.key === '+' || e.key === '-' || e.key === '.') {
      e.preventDefault();
    }
  };

  const { registeredCredits, passedCredits, failedCredits, gpaCredits, termGpa, confirmedCount } = term;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-40')}>
        <div onClick={swipe.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[80dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-3 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">単位・GPAシミュレーター</h3>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={swipe.animateClose}
                className="w-10 h-10 -mr-1 flex items-center justify-center shrink-0 kn-press group"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--kn-surface)] group-hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center transition-colors">
                  <AppIcon name="close" className="w-4 h-4" />
                </span>
              </button>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-1 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3 bg-[var(--kn-bg)]">
            {/* Toss-style Fluid Aurora Hero Card */}
            <div className={`kn-toss-credit-card ${registeredCredits > settings.capLimit ? 'kn-toss-credit-card-warn' : ''} rounded-[24px] p-4 space-y-4`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/20 text-[11px] font-bold text-white whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />
                  <span>{confirmedCount > 0 ? `今期実績(${confirmedCount}確定) · Plan ${activePlan}` : `Plan ${activePlan} 履修中`}</span>
                </span>
                <span className="font-num tabular-nums text-[11px] font-semibold text-white/85 whitespace-nowrap">
                  {scaleSpec.max.toFixed(1)}満点スケール
                </span>
              </div>

              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className="text-[12px] font-semibold text-white/85">
                    {earnedTotal > 0 ? '通算予想 GPA' : '今期予想 GPA'}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 font-num tabular-nums">
                    <span className="text-[36px] leading-none font-extrabold tracking-[-0.03em] tabular-nums text-white">
                      {cumulativeGpa.toFixed(2)}
                    </span>
                    <span className="text-[13px] font-semibold text-white/75">
                      / {scaleSpec.max.toFixed(1)}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[12px] font-semibold text-white/80">卒業見込単位</div>
                  <div className="font-num text-[18px] font-extrabold tabular-nums text-white mt-0.5">
                    {projectedTotal}
                    <span className="text-[12px] font-semibold text-white/80 ml-0.5">
                      /{safeRequiredCredits}単位
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="w-full h-2 rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full w-full origin-left rounded-full bg-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, progressPct / 100))})` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-num tabular-nums font-semibold text-white/90">
                  <span>卒業要件達成率 {progressPct}%</span>
                  <span>残り {remainingAfterTerm}単位</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-0.5">
                <div className="kn-toss-credit-subtile rounded-2xl px-2.5 py-2.5 text-center">
                  <div className="text-[11px] text-white/85">
                    {confirmedCount > 0 ? '今期実績' : '今期予想'}
                  </div>
                  <div className="font-num text-[16px] font-bold text-white mt-0.5 tabular-nums">
                    {termGpa.toFixed(2)}
                  </div>
                </div>
                <div className="kn-toss-credit-subtile rounded-2xl px-2.5 py-2.5 text-center">
                  <div className="text-[11px] text-white/85">今期 CAP</div>
                  <div className="font-num text-[16px] font-bold text-white mt-0.5 tabular-nums">
                    {registeredCredits}
                    <span className="text-[11px] font-medium text-white/80">/{settings.capLimit}</span>
                  </div>
                </div>
                <div className="kn-toss-credit-subtile rounded-2xl px-2.5 py-2.5 text-center">
                  <div className="text-[11px] text-white/85">既修得</div>
                  <div className="font-num text-[16px] font-bold text-white mt-0.5 tabular-nums">
                    {earnedTotal}
                    <span className="text-[11px] font-medium text-white/80 ml-0.5">単位</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Scale Selector */}
            <div className="kn-toss-soft-card p-4 space-y-2">
              <div className="text-[12px] font-bold text-[var(--kn-text-secondary)]">GPA計算方式</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['5.0', '4.3', '4.0'] as GpaScaleId[]).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => {
                      const nextMax = GPA_SCALES[sc].max;
                      onUpdateSettings({
                        gpaScale: sc,
                        priorGpa: clampGpa(safePriorGpa, nextMax),
                        targetGpa: clampGpa(safeTargetGpa, nextMax),
                      });
                    }}
                    className={`min-h-[44px] min-w-[44px] py-2 px-2 rounded-xl text-[12px] font-bold transition-colors kn-press ${
                      settings.gpaScale === sc
                        ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {GPA_SCALES[sc].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Editable Semi-Annual CAP Setting */}
            <div className="kn-toss-soft-card p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                    半期CAP上限{capBasisLabel ? ` · ${capBasisLabel}` : ''}
                  </div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                    大学・学部基準を自動適用（手動変更可）
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={10}
                    max={48}
                    value={capDraft}
                    onKeyDown={handleIntKeyDown}
                    onChange={(e) => {
                      const raw = e.currentTarget.value;
                      if (raw === '') {
                        setCapDraft('');
                        return;
                      }
                      const parsed = Math.floor(Number(raw));
                      if (!Number.isFinite(parsed)) return;
                      if (parsed > 48) {
                        setCapDraft('48');
                        onUpdateSettings({ capLimit: 48 });
                        return;
                      }
                      setCapDraft(String(Math.max(0, parsed)));
                      if (parsed >= 10) {
                        onUpdateSettings({ capLimit: parsed });
                      }
                    }}
                    onBlur={() => {
                      const parsed = Math.floor(Number(capDraft));
                      const clamped = Number.isFinite(parsed)
                        ? Math.max(10, Math.min(48, parsed))
                        : settings.capLimit;
                      setCapDraft(String(clamped));
                      if (clamped !== settings.capLimit) {
                        onUpdateSettings({ capLimit: clamped });
                      }
                    }}
                    className="min-h-[44px] kn-input w-16 px-2 py-1.5 text-right font-num tabular-nums text-[14px] font-bold"
                  />
                  <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">単位</span>
                </div>
              </div>
              {typeof recommendedCap === 'number' && settings.capLimit !== recommendedCap && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ capLimit: recommendedCap })}
                  className="min-h-[36px] inline-flex items-center text-[12px] font-semibold text-[var(--kn-brand)] underline underline-offset-2 kn-press"
                >
                  標準上限（{recommendedCap}単位）に戻す
                </button>
              )}
            </div>

            {/* Automatic Cumulative Credits & Semester History Card */}
            <div className="kn-toss-soft-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">累計単位・自動記録</div>
                <span className="font-num tabular-nums text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                  {currentSemesterArchived
                    ? `累計 ${earnedTotal}単位（今期反映済）`
                    : `累計 ${earnedTotal} + 今期 ${passedCredits} = ${projectedTotal}単位`}
                </span>
              </div>

              {onSaveSemesterArchive && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={courses.length === 0}
                    onClick={() => onSaveSemesterArchive(activeSemesterLabel)}
                    className="min-h-[44px] w-full py-2.5 px-3 kn-btn-primary kn-press disabled:opacity-40"
                  >
                    {currentSemesterArchived
                      ? `${activeSemesterLabel}の累計を更新（${passedCredits}単位）`
                      : `${activeSemesterLabel}を累計に反映（+${passedCredits}単位）`}
                  </button>
                  <p className="text-[11px] text-[var(--kn-text-muted)] leading-snug">
                    学期切替時に自動で累計へ記録されます（時間割は消えません）{failedCredits > 0 ? ` · F評価 ${failedCredits}単位は取得除外` : ''}
                  </p>
                </div>
              )}

              {semesterArchives.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[var(--kn-border-subtle)]">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                    <span>確定済み学期履歴</span>
                    <span className="font-num tabular-nums">計 {archivedEarnedCredits}単位</span>
                  </div>
                  <div className="space-y-1.5">
                    {semesterArchives.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--kn-surface-subtle)]"
                      >
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                            {rec.semesterLabel}
                          </div>
                          <div className="font-num tabular-nums text-[11px] text-[var(--kn-text-secondary)]">
                            取得 {rec.earnedCredits}単位 · GPA {rec.termGpa.toFixed(2)}
                          </div>
                        </div>
                        {onDeleteSemesterArchive && (
                          <button
                            type="button"
                            aria-label={`${rec.semesterLabel}の履歴を削除`}
                            onClick={() => onDeleteSemesterArchive(rec.id)}
                            className="w-9 h-9 flex items-center justify-center shrink-0 kn-press group"
                          >
                            <span className="w-8 h-8 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-muted)] group-hover:text-[var(--kn-status-danger)] flex items-center justify-center transition-colors">
                              <AppIcon name="close" className="w-3.5 h-3.5" />
                            </span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--kn-border-subtle)]">
                <div>
                  <label className="block text-[11px] text-[var(--kn-text-muted)] mb-1">アプリ利用前の既修得</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={300}
                      value={earnedDraft}
                      onKeyDown={handleIntKeyDown}
                      onChange={(e) => {
                        const raw = e.currentTarget.value;
                        if (raw === '') {
                          setEarnedDraft('');
                          return;
                        }
                        const parsed = Math.floor(Number(raw));
                        if (!Number.isFinite(parsed)) return;
                        const clamped = Math.max(0, Math.min(300, parsed));
                        setEarnedDraft(String(clamped));
                        onUpdateSettings({
                          earnedByCategory: {
                            教養: clamped,
                            外国語: 0,
                            専門必修: 0,
                            専門選択: 0,
                            自由: 0,
                          },
                        });
                      }}
                      onBlur={() => {
                        const parsed = Math.floor(Number(earnedDraft));
                        const clamped = Number.isFinite(parsed) ? Math.max(0, Math.min(300, parsed)) : 0;
                        setEarnedDraft(String(clamped));
                        if (clamped !== baseEarnedCredits) {
                          onUpdateSettings({
                            earnedByCategory: {
                              教養: clamped,
                              外国語: 0,
                              専門必修: 0,
                              専門選択: 0,
                              自由: 0,
                            },
                          });
                        }
                      }}
                      className="min-h-[44px] kn-input w-full px-3 py-1.5 font-num tabular-nums text-[14px] font-bold"
                    />
                    <span className="text-[12px] font-semibold text-[var(--kn-text-muted)] shrink-0">単位</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--kn-text-muted)] mb-1">卒業必要単位</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={60}
                      max={300}
                      value={requiredDraft}
                      onKeyDown={handleIntKeyDown}
                      onChange={(e) => {
                        const raw = e.currentTarget.value;
                        if (raw === '') {
                          setRequiredDraft('');
                          return;
                        }
                        const parsed = Math.floor(Number(raw));
                        if (!Number.isFinite(parsed)) return;
                        if (parsed > 300) {
                          setRequiredDraft('300');
                          onUpdateSettings({ requiredTotalCredits: 300 });
                          return;
                        }
                        setRequiredDraft(String(Math.max(0, parsed)));
                        if (parsed >= 60) {
                          onUpdateSettings({ requiredTotalCredits: parsed });
                        }
                      }}
                      onBlur={() => {
                        const parsed = Math.floor(Number(requiredDraft));
                        const clamped = Number.isFinite(parsed)
                          ? Math.max(60, Math.min(300, parsed))
                          : safeRequiredCredits;
                        setRequiredDraft(String(clamped));
                        if (clamped !== settings.requiredTotalCredits) {
                          onUpdateSettings({ requiredTotalCredits: clamped });
                        }
                      }}
                      className="min-h-[44px] kn-input w-full px-3 py-1.5 font-num tabular-nums text-[14px] font-bold"
                    />
                    <span className="text-[12px] font-semibold text-[var(--kn-text-muted)] shrink-0">単位</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Target GPA Back-Calculator */}
            <div className="kn-toss-soft-card p-4 space-y-2.5">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">目標GPA 逆算シミュレーター</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--kn-text-muted)] mb-1">利用前の通算GPA</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.05"
                    min={0}
                    max={scaleSpec.max}
                    disabled={baseEarnedCredits === 0}
                    value={baseEarnedCredits === 0 ? 0 : safePriorGpa}
                    onKeyDown={(e) => handleGpaKeyDown(safePriorGpa, e)}
                    onChange={(e) => handleGpaFieldChange('priorGpa', e)}
                    onBlur={(e) => {
                      e.currentTarget.value = String(baseEarnedCredits === 0 ? 0 : safePriorGpa);
                    }}
                    className="min-h-[44px] kn-input w-full px-3 py-1.5 font-num tabular-nums text-[14px] font-bold disabled:opacity-45"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--kn-text-muted)] mb-1">目標通算GPA</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.05"
                    min={0}
                    max={scaleSpec.max}
                    value={safeTargetGpa}
                    onKeyDown={(e) => handleGpaKeyDown(safeTargetGpa, e)}
                    onChange={(e) => handleGpaFieldChange('targetGpa', e)}
                    onBlur={(e) => {
                      e.currentTarget.value = String(safeTargetGpa);
                    }}
                    className="min-h-[44px] kn-input w-full px-3 py-1.5 font-num tabular-nums text-[14px] font-bold"
                  />
                </div>
              </div>
              {effectivePriorGpaCredits === 0 ? (
                <p className="text-[11px] text-[var(--kn-text-muted)]">
                  既修得単位が0のため、目標通算GPA＝今期必要GPAで計算します
                </p>
              ) : (
                archivedEarnedCredits > 0 && (
                  <p className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                    前期までの反映GPA: {effectivePriorGpa.toFixed(2)}（{effectivePriorGpaCredits}単位分）
                  </p>
                )
              )}
              <div
                className={`p-3 rounded-xl flex items-center justify-between gap-2 text-[12px] ${
                  neededTermGpa !== null && neededTermGpa > scaleSpec.max
                    ? 'bg-[var(--kn-badge-pink-bg)]'
                    : 'bg-[var(--kn-badge-blue-bg)]'
                }`}
              >
                <span className="text-[var(--kn-text-secondary)] font-medium">目標達成に必要な今期GPA:</span>
                <span
                  className={`font-num tabular-nums font-bold text-right ${
                    neededTermGpa !== null && neededTermGpa > scaleSpec.max
                      ? 'text-[var(--kn-status-danger)]'
                      : 'text-[var(--kn-badge-blue-ink)]'
                  }`}
                >
                  {gpaCredits === 0 || neededTermGpa === null
                    ? '今期科目を登録してください'
                    : neededTermGpa > scaleSpec.max
                      ? `${neededTermGpa.toFixed(2)}（今期だけでは達成不可）`
                      : `${Math.max(0, neededTermGpa).toFixed(2)} / ${scaleSpec.max.toFixed(1)}`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
