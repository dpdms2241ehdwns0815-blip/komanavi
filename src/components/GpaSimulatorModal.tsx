'use client';

import React from 'react';
import { COURSE_CATEGORIES, GPA_SCALES, getEffectiveCourseGrade, getGradePoints } from '@/data/constants';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { CourseCategory, GpaScaleId, GraduationSettings, PlanCode, TimetableCourse } from '@/types/komanavi';

interface GpaSimulatorModalProps {
  activePlan: PlanCode;
  courses: TimetableCourse[];
  settings: GraduationSettings;
  capBasisLabel?: string;
  capBasisNote?: string;
  recommendedCap?: number;
  onUpdateSettings: (patch: Partial<GraduationSettings>) => void;
  onClose: () => void;
}

export function GpaSimulatorModal({
  activePlan,
  courses,
  settings,
  capBasisLabel,
  capBasisNote,
  recommendedCap,
  onUpdateSettings,
  onClose,
}: GpaSimulatorModalProps) {
  const swipe = useExpandableSheet({ onClose });
  const scaleSpec = GPA_SCALES[settings.gpaScale];

  let gpaCredits = 0;
  let gpaWeighted = 0;
  let registeredCredits = 0;

  const currentByCat: Record<CourseCategory, number> = {
    '教養': 0,
    '外国語': 0,
    '専門必修': 0,
    '専門選択': 0,
    '自由': 0,
  };

  for (const c of courses) {
    const cr = Number(c.credits) || 2;
    registeredCredits += cr;
    const cat = c.category ?? '専門選択';
    currentByCat[cat] += cr;

    const pts = getGradePoints(getEffectiveCourseGrade(c), settings.gpaScale, c.passFail);
    if (pts !== null) {
      gpaCredits += cr;
      gpaWeighted += cr * pts;
    }
  }
  const confirmedCount = courses.filter((c) => Boolean(c.actualGrade)).length;

  const termGpa = gpaCredits > 0 ? gpaWeighted / gpaCredits : 0;
  const earnedTotal = Object.values(settings.earnedByCategory).reduce((a, b) => a + b, 0);
  const projectedTotal = earnedTotal + registeredCredits;
  const remainingAfterTerm = Math.max(0, settings.requiredTotalCredits - projectedTotal);
  const progressPct = Math.min(100, Math.round((projectedTotal / Math.max(1, settings.requiredTotalCredits)) * 100));

  const cumulativeGpa =
    earnedTotal + gpaCredits > 0
      ? (settings.priorGpa * earnedTotal + gpaWeighted) / (earnedTotal + gpaCredits)
      : 0;

  // Target GPA needed across remaining credits after earned + current term? Or required this term to hit target
  const neededTermGpa =
    gpaCredits > 0
      ? (settings.targetGpa * (earnedTotal + gpaCredits) - settings.priorGpa * earnedTotal) / gpaCredits
      : settings.targetGpa;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-40')}>
        <div onClick={onClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[88dvh] h-[88dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-3 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)] truncate">単位・GPA詳細シミュレーター</h3>
                <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">大学別GPA尺度・卒業要件・CAP・目標逆算</p>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[12px] flex items-center justify-center shrink-0 transition-colors smooth-tap"
              >
                ✕
              </button>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3 bg-[var(--kn-bg)]">
            {/* Scale Selector */}
            <div className="kn-section-card p-3.5 space-y-2">
              <div className="text-[11.5px] font-bold text-[var(--kn-text-secondary)]">GPA計算方式</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['5.0', '4.3', '4.0'] as GpaScaleId[]).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => onUpdateSettings({ gpaScale: sc })}
                    className={`py-2 px-2 rounded-xl text-[11.5px] font-bold transition-colors smooth-tap ${
                      settings.gpaScale === sc
                        ? 'bg-[#191F28] text-[#FFFFFF]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {GPA_SCALES[sc].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Summary KPI Cards */}
            <div className="grid grid-cols-3 gap-2">
              <div className="kn-section-card p-3 text-center">
                <div className="text-[11px] text-[var(--kn-text-muted)]">
                  {confirmedCount > 0 ? `今期実績(${confirmedCount}確定)` : `今期予想 · Plan ${activePlan}`}
                </div>
                <div className="font-num text-[17px] font-bold text-[var(--kn-text-primary)] mt-0.5">
                  {termGpa.toFixed(2)}
                </div>
                <div className="font-num text-[11px] text-[var(--kn-text-muted)]">/ {scaleSpec.max.toFixed(1)}</div>
              </div>
              <div className="kn-section-card p-3 text-center">
                <div className="text-[11px] text-[var(--kn-text-muted)]">通算予想GPA</div>
                <div className="font-num text-[17px] font-bold text-[var(--kn-text-primary)] mt-0.5">
                  {cumulativeGpa.toFixed(2)}
                </div>
                <div className="font-num text-[11px] text-[var(--kn-text-muted)]">既修得 {earnedTotal}単位含</div>
              </div>
              <div className="kn-section-card p-3 text-center">
                <div className="text-[11px] text-[var(--kn-text-muted)]">今期登録 CAP</div>
                <div
                  className={`font-num text-[17px] font-bold mt-0.5 ${
                    registeredCredits > settings.capLimit ? 'text-[#F04452]' : 'text-[var(--kn-text-primary)]'
                  }`}
                >
                  {registeredCredits}
                  <span className="text-[11px] font-normal text-[var(--kn-text-muted)]">/{settings.capLimit}</span>
                </div>
                <div className="font-num text-[11px] text-[var(--kn-text-muted)]">
                  {registeredCredits > settings.capLimit ? 'CAP超過警告' : '上限内'}
                </div>
              </div>
            </div>

            {/* Editable Semi-Annual CAP Setting (University × Faculty × Grade Auto-Applied) */}
            <div className="kn-section-card p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                    半期CAP上限{capBasisLabel ? ` · ${capBasisLabel}` : ''}
                  </div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)] leading-relaxed mt-0.5">
                    {capBasisNote || '大学・学部系統・学年ごとの履修規定をもとに自動算出。GPA特例等は手動変更できます。'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    type="number"
                    min={10}
                    max={48}
                    value={settings.capLimit}
                    onChange={(e) =>
                      onUpdateSettings({
                        capLimit: Math.max(10, Math.min(48, Number(e.target.value) || 24)),
                      })
                    }
                    className="kn-input w-16 px-2 py-1.5 text-right font-num text-[12px] font-bold"
                  />
                  <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">単位</span>
                </div>
              </div>
              {typeof recommendedCap === 'number' && settings.capLimit !== recommendedCap && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ capLimit: recommendedCap })}
                  className="text-[11px] font-semibold text-[var(--kn-brand)] underline underline-offset-2"
                >
                  標準上限（{recommendedCap}単位）に戻す
                </button>
              )}
            </div>

            {/* Graduation Requirement Progress with Category Donut & Micro Bars */}
            <div className="kn-section-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <svg className="w-12 h-12 -rotate-90 shrink-0" viewBox="0 0 44 44" aria-label={`卒業要件進捗 ${progressPct}%`}>
                    <circle cx="22" cy="22" r="18" fill="none" stroke="#E5E8EB" strokeWidth="4.5" />
                    <circle
                      cx="22"
                      cy="22"
                      r="18"
                      fill="none"
                      stroke="#191F28"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 18}
                      strokeDashoffset={2 * Math.PI * 18 * (1 - progressPct / 100)}
                    />
                  </svg>
                  <div>
                    <span className="text-[12px] font-bold text-ink-primary block">卒業要件進捗</span>
                    <span className="font-num text-[11px] font-bold text-ink-primary">
                      {projectedTotal} / {settings.requiredTotalCredits}単位 · {progressPct}%
                    </span>
                    <div className="text-[11px] text-[var(--kn-text-muted)] mt-0.5">
                      修得 {earnedTotal} + 今期 {registeredCredits} · 残{' '}
                      <span className="font-num font-bold text-ink-primary">{remainingAfterTerm}単位</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-line-subtle space-y-2">
                {COURSE_CATEGORIES.map((cat) => {
                  const catTotal = settings.earnedByCategory[cat] + currentByCat[cat];
                  const catTarget = cat === '専門必修' ? 40 : cat === '専門選択' ? 36 : cat === '教養' ? 24 : cat === '外国語' ? 12 : 12;
                  const catPct = Math.min(100, Math.round((catTotal / catTarget) * 100));
                  return (
                    <div key={cat} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-ink-primary w-20">{cat}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-[var(--kn-text-muted)]">既修得</span>
                          <input
                            type="number"
                            min={0}
                            max={124}
                            value={settings.earnedByCategory[cat]}
                            onChange={(e) =>
                              onUpdateSettings({
                                earnedByCategory: {
                                  ...settings.earnedByCategory,
                                  [cat]: Math.max(0, Number(e.target.value) || 0),
                                },
                              })
                            }
                            className="kn-input w-14 px-2 py-0.5 text-right font-num text-[11px] font-bold"
                          />
                          <span className="font-num text-[11px] text-[var(--kn-text-muted)] w-16 text-right">
                            +今期 {currentByCat[cat]}
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-[#E5E8EB] rounded-full overflow-hidden">
                        <div
                          className="h-full w-full origin-left bg-[#191F28] rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                          style={{ transform: `scaleX(${Math.max(0, Math.min(1, catPct / 100))})` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Target GPA Back-Calculator */}
            <div className="kn-section-card p-4 space-y-2.5">
              <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">目標GPA 逆算シミュレーター</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--kn-text-muted)] mb-1">前期までの通算GPA</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max={scaleSpec.max}
                    value={settings.priorGpa}
                    onChange={(e) =>
                      onUpdateSettings({
                        priorGpa: Math.max(0, Math.min(scaleSpec.max, Number(e.target.value) || 0)),
                      })
                    }
                    className="kn-input w-full px-3 py-1.5 font-num text-[12px] font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--kn-text-muted)] mb-1">目標通算GPA</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max={scaleSpec.max}
                    value={settings.targetGpa}
                    onChange={(e) =>
                      onUpdateSettings({
                        targetGpa: Math.max(0, Math.min(scaleSpec.max, Number(e.target.value) || 0)),
                      })
                    }
                    className="kn-input w-full px-3 py-1.5 font-num text-[12px] font-bold"
                  />
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--kn-surface-subtle)] flex items-center justify-between text-[12px]">
                <span className="text-[var(--kn-text-muted)]">目標達成に必要な今期GPA:</span>
                <span
                  className={`font-num font-bold ${
                    neededTermGpa > scaleSpec.max ? 'text-[#F04452]' : 'text-[#03B26C]'
                  }`}
                >
                  {neededTermGpa > scaleSpec.max
                    ? `${neededTermGpa.toFixed(2)} · 今期のみでは上限超`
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
