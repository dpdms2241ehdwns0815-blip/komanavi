'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  deriveGradeFromAdmissionYear,
  getCurrentJapaneseAcademicYear,
  getUniversityMeta,
} from '@/data/universities';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
  TransitFavoriteConfirmModal,
  type PendingTransitFavoriteDraft,
} from '@/components/TransitFavoriteConfirmModal';
import { requestTransitNotificationPermission } from '@/lib/taskNotifications';
import type { CampusMapData, UniversityName } from '@/types/komanavi';

const INITIAL_SETUP_DONE_PREFIX = 'komanavi_initial_setup_done_v1_';

export function getInitialSetupDoneKey(scope: string): string {
  return `${INITIAL_SETUP_DONE_PREFIX}${scope || 'local'}`;
}

export function isInitialSetupDone(scope: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(getInitialSetupDoneKey(scope)) === 'true';
  } catch {
    return false;
  }
}

export function markInitialSetupDone(scope: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getInitialSetupDoneKey(scope), 'true');
  } catch {
    // Ignore storage failures
  }
}

export function clearInitialSetupDone(scope: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getInitialSetupDoneKey(scope));
  } catch {
    // Ignore storage failures
  }
}

interface InitialSetupModalProps {
  open: boolean;
  uni: UniversityName;
  faculty: string;
  year: string;
  assignedCampus: string;
  selectedCampus: string;
  campusData: Record<string, CampusMapData>;
  favoriteStations: string[];
  favoriteLines: string[];
  firstPeriodReminder: boolean;
  academicNoticePush: boolean;
  locationSharing: boolean;
  isGuest: boolean;
  onSelectCampus: (campus: string) => void;
  onChangeFaculty: (faculty: string) => void;
  onChangeYear: (year: string) => void;
  onToggleFavoriteStation: (station: string) => void;
  onToggleFavoriteLine: (line: string) => void;
  onAddCustomTransitFavorite: (kind: 'station' | 'line', value: string) => void;
  onSetFirstPeriodReminder: (enabled: boolean) => void;
  onSetAcademicNoticePush: (enabled: boolean) => void;
  onSetLocationSharing: (enabled: boolean) => void;
  onCompleteSetup: () => void;
  onToast?: (msg: string) => void;
}

/**
 * Mandatory post-tutorial setup sheet so users lock in their campus,
 * commute stations/lines for delay push alerts, faculty/grade, and notification preferences.
 */
export function InitialSetupModal({
  open,
  uni,
  faculty,
  year,
  assignedCampus,
  selectedCampus,
  campusData,
  favoriteStations,
  favoriteLines,
  firstPeriodReminder,
  academicNoticePush,
  locationSharing,
  isGuest,
  onSelectCampus,
  onChangeFaculty,
  onChangeYear,
  onToggleFavoriteStation,
  onToggleFavoriteLine,
  onAddCustomTransitFavorite,
  onSetFirstPeriodReminder,
  onSetAcademicNoticePush,
  onSetLocationSharing,
  onCompleteSetup,
  onToast,
}: InitialSetupModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [customInput, setCustomInput] = useState('');
  const [pendingTransitAdd, setPendingTransitAdd] = useState<PendingTransitFavoriteDraft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setCustomInput('');
    setPendingTransitAdd(null);
    setSaving(false);
  }, [open]);

  const uniMeta = useMemo(() => getUniversityMeta(uni), [uni]);
  const campusOptions = useMemo(() => {
    const names = uniMeta.campuses.map((c) => c.name);
    if (names.length > 0) return uniMeta.campuses;
    return Object.keys(campusData).map((name) => ({
      code: name,
      name,
      station: '',
      nearbyStations: [],
      railLines: [],
    }));
  }, [uniMeta.campuses, campusData]);

  const activeCampusName = useMemo(() => {
    if (selectedCampus && campusOptions.some((c) => c.name === selectedCampus)) {
      return selectedCampus;
    }
    if (assignedCampus && campusOptions.some((c) => c.name === assignedCampus)) {
      return assignedCampus;
    }
    return campusOptions[0]?.name ?? '';
  }, [selectedCampus, assignedCampus, campusOptions]);

  const activeCampusMeta = useMemo(
    () => uniMeta.campuses.find((c) => c.name === activeCampusName) ?? uniMeta.campuses[0],
    [uniMeta.campuses, activeCampusName]
  );

  const presetStations = useMemo(() => {
    if (!activeCampusMeta) return [];
    return Array.from(
      new Set([activeCampusMeta.station, ...(activeCampusMeta.nearbyStations ?? [])].filter(Boolean))
    );
  }, [activeCampusMeta]);

  const presetLines = useMemo(() => {
    if (!activeCampusMeta) return [];
    return Array.from(new Set((activeCampusMeta.railLines ?? []).filter(Boolean)));
  }, [activeCampusMeta]);

  const customAddedStations = useMemo(
    () => favoriteStations.filter((st) => !presetStations.includes(st)),
    [favoriteStations, presetStations]
  );
  const customAddedLines = useMemo(
    () => favoriteLines.filter((ln) => !presetLines.includes(ln)),
    [favoriteLines, presetLines]
  );

  const facultyOptions = useMemo(() => getFacultiesForUniversity(uni), [uni]);
  const gradeOptions = useMemo(() => {
    const currentAcadYear = getCurrentJapaneseAcademicYear();
    return [
      deriveGradeFromAdmissionYear(currentAcadYear, uni),
      deriveGradeFromAdmissionYear(currentAcadYear - 1, uni),
      deriveGradeFromAdmissionYear(currentAcadYear - 2, uni),
      deriveGradeFromAdmissionYear(currentAcadYear - 3, uni),
      '院生',
    ];
  }, [uni]);

  if (!open) return null;

  const totalFavs = favoriteStations.length + favoriteLines.length;

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (firstPeriodReminder || academicNoticePush || totalFavs > 0) {
        await requestTransitNotificationPermission();
      }
      onCompleteSetup();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="initial-setup-title"
        className="absolute inset-0 z-[65] flex items-center justify-center p-4 bg-black/45 anim-fade"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-[min(100%,352px)] max-h-[86dvh] rounded-[26px] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)] flex flex-col overflow-hidden anim-pop-burst"
        >
          {/* Header */}
          <div className="px-5 pt-5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="crayon-blue-badge px-2.5 py-0.5 rounded-full text-[11px] font-bold">
                初期設定 {step} / 2
              </span>
              <span className="text-[11px] font-semibold text-[var(--kn-text-muted)] truncate">
                {uni}
              </span>
            </div>
            <h2
              id="initial-setup-title"
              className="text-[18px] font-bold tracking-[-0.025em] text-[var(--kn-text-primary)] leading-snug"
            >
              {step === 1 ? '通学キャンパスと利用路線' : '学部・通知の初期設定'}
            </h2>
            <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1 leading-relaxed">
              {step === 1
                ? '登録した駅・路線で遅延が出ると自動で最上部にプッシュ通知します。'
                : '休講・1限リマインダーなど毎日の学習サポートをまとめて設定します。'}
            </p>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto no-scrollbar px-5 py-4 space-y-4">
            {step === 1 ? (
              <>
                {/* Campus Selector */}
                {campusOptions.length > 1 ? (
                  <div className="space-y-2">
                    <div className="text-[11.5px] font-bold text-[var(--kn-text-secondary)]">
                      メインキャンパス
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {campusOptions.map((camp) => {
                        const selected = camp.name === activeCampusName;
                        return (
                          <button
                            key={camp.name}
                            type="button"
                            onClick={() => onSelectCampus(camp.name)}
                            className={`px-3 py-1.5 rounded-full text-[12px] font-bold smooth-tap transition-colors ${
                              selected
                                ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {camp.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : activeCampusName ? (
                  <div className="rounded-[18px] bg-[var(--kn-surface-subtle)] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--kn-text-secondary)]">
                      キャンパス
                    </span>
                    <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                      {activeCampusName}キャンパス
                    </span>
                  </div>
                ) : null}

                {/* Stations */}
                <div className="rounded-[20px] bg-[var(--kn-surface-subtle)] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                      お気に入り駅・路線
                    </span>
                    <span className="font-num px-2 py-0.5 rounded-full bg-[var(--kn-surface)] text-[11px] font-bold text-[var(--kn-text-primary)]">
                      ★ {totalFavs}件選択
                    </span>
                  </div>

                  {presetStations.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                        <AppIcon name="pin" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                        <span>利用駅</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {presetStations.map((st) => {
                          const active = favoriteStations.includes(st);
                          return (
                            <button
                              key={`setup_st_${st}`}
                              type="button"
                              onClick={() => {
                                if (active) {
                                  onToggleFavoriteStation(st);
                                } else {
                                  setPendingTransitAdd({ kind: 'station', value: st });
                                }
                              }}
                              className={`px-3 py-1 rounded-full text-[11.5px] font-semibold smooth-tap inline-flex items-center gap-1 ${
                                active
                                  ? 'crayon-yellow-badge'
                                  : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              <AppIcon
                                name="star"
                                className={`w-3 h-3 ${active ? 'text-[#D97706]' : 'text-[var(--kn-text-muted)]'}`}
                              />
                              <span>{st}</span>
                            </button>
                          );
                        })}
                        {customAddedStations.map((st) => (
                          <button
                            key={`setup_cst_${st}`}
                            type="button"
                            onClick={() => onToggleFavoriteStation(st)}
                            className="crayon-yellow-badge px-3 py-1 rounded-full text-[11.5px] font-semibold smooth-tap inline-flex items-center gap-1"
                          >
                            <AppIcon name="star" className="w-3 h-3 text-[#D97706]" />
                            <span>{st}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {presetLines.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[var(--kn-border-subtle)]">
                      <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                        <AppIcon name="train" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                        <span>対象路線</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {presetLines.map((ln) => {
                          const active = favoriteLines.includes(ln);
                          return (
                            <button
                              key={`setup_ln_${ln}`}
                              type="button"
                              onClick={() => {
                                if (active) {
                                  onToggleFavoriteLine(ln);
                                } else {
                                  setPendingTransitAdd({ kind: 'line', value: ln });
                                }
                              }}
                              className={`px-3 py-1 rounded-full text-[11.5px] font-semibold smooth-tap inline-flex items-center gap-1 ${
                                active
                                  ? 'crayon-yellow-badge'
                                  : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              <AppIcon
                                name="star"
                                className={`w-3 h-3 ${active ? 'text-[#D97706]' : 'text-[var(--kn-text-muted)]'}`}
                              />
                              <span>{ln}</span>
                            </button>
                          );
                        })}
                        {customAddedLines.map((ln) => (
                          <button
                            key={`setup_cln_${ln}`}
                            type="button"
                            onClick={() => onToggleFavoriteLine(ln)}
                            className="crayon-yellow-badge px-3 py-1 rounded-full text-[11.5px] font-semibold smooth-tap inline-flex items-center gap-1"
                          >
                            <AppIcon name="star" className="w-3 h-3 text-[#D97706]" />
                            <span>{ln}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[var(--kn-border-subtle)] flex items-center gap-1.5">
                    <input
                      type="text"
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        const clean = customInput.trim();
                        if (!clean) return;
                        setPendingTransitAdd({
                          kind: clean.endsWith('駅') ? 'station' : 'line',
                          value: clean,
                        });
                      }}
                      placeholder="他の駅・路線を追加（例: 阪急京都線）"
                      className="flex-1 min-w-0 bg-[var(--kn-surface)] rounded-full px-3 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customInput.trim();
                        if (!clean) return;
                        setPendingTransitAdd({
                          kind: clean.endsWith('駅') ? 'station' : 'line',
                          value: clean,
                        });
                      }}
                      className="px-3.5 py-2 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold shrink-0 smooth-tap"
                    >
                      追加
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Faculty & Grade */}
                <div className="rounded-[20px] bg-[var(--kn-surface-subtle)] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="initial-setup-faculty"
                      className="block text-[11.5px] font-bold text-[var(--kn-text-secondary)]"
                    >
                      所属学部・学群
                    </label>
                    <select
                      id="initial-setup-faculty"
                      value={faculty}
                      onChange={(e) => onChangeFaculty(e.target.value)}
                      className="w-full h-10 px-3 rounded-[14px] bg-[var(--kn-surface)] text-[13px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                    >
                      {facultyOptions.map((fac) => (
                        <option key={fac} value={fac}>
                          {fac}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[var(--kn-border-subtle)]">
                    <div className="text-[11.5px] font-bold text-[var(--kn-text-secondary)]">
                      学年
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {gradeOptions.map((g) => {
                        const active = year === g;
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => onChangeYear(g)}
                            className={`px-3 py-1 rounded-full text-[11.5px] font-bold smooth-tap transition-colors ${
                              active
                                ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                                : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Notification & App Settings */}
                <div className="rounded-[20px] bg-[var(--kn-surface-subtle)] p-3.5 divide-y divide-[var(--kn-border-subtle)]">
                  <div className="pb-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                        1限リマインダー通知
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                        1限に授業がある日の朝にお知らせ
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={firstPeriodReminder}
                      aria-label="1限リマインダー通知"
                      onClick={() => onSetFirstPeriodReminder(!firstPeriodReminder)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        firstPeriodReminder ? 'bg-[#059669]' : 'bg-[var(--kn-border-strong)]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-[#FFFFFF] transition-transform ${
                          firstPeriodReminder ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                        大学公式・休講・遅延プッシュ
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                        休講・補講・教室変更・お気に入り路線の遅延
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={academicNoticePush}
                      aria-label="大学公式・休講・遅延プッシュ"
                      onClick={() => onSetAcademicNoticePush(!academicNoticePush)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        academicNoticePush ? 'bg-[#059669]' : 'bg-[var(--kn-border-strong)]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-[#FFFFFF] transition-transform ${
                          academicNoticePush ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {!isGuest ? (
                    <div className="pt-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                          キャンパスマップ位置共有
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                          同じキャンパスの友だちとエリアを共有
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={locationSharing}
                        aria-label="キャンパスマップ位置共有"
                        onClick={() => onSetLocationSharing(!locationSharing)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          locationSharing ? 'bg-[#059669]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[#FFFFFF] transition-transform ${
                            locationSharing ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  ) : (
                    <div className="pt-2.5 text-[11px] text-[var(--kn-text-muted)]">
                      ※ キャンパスマップ位置共有は `.ac.jp` 会員登録後に設定できます
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-5 pb-5 pt-3 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0">
            {step === 1 ? (
              <button
                type="button"
                onClick={() => setStep(2)}
                className="w-full py-3.5 rounded-2xl bg-[#059669] hover:bg-[#047857] text-[#FFFFFF] text-[14px] font-bold shadow-[0_6px_18px_rgba(5,150,105,0.24)] smooth-tap"
              >
                次へ（学部・通知設定）
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold shrink-0 smooth-tap"
                >
                  戻る
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    void handleFinish();
                  }}
                  className="flex-1 py-3.5 rounded-2xl bg-[#059669] hover:bg-[#047857] text-[#FFFFFF] text-[14px] font-bold shadow-[0_6px_18px_rgba(5,150,105,0.24)] disabled:opacity-50 smooth-tap"
                >
                  {saving ? '保存中...' : '初期設定を完了する'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <TransitFavoriteConfirmModal
        draft={pendingTransitAdd}
        onCancel={() => setPendingTransitAdd(null)}
        onConfirm={() => {
          if (!pendingTransitAdd) return;
          onAddCustomTransitFavorite(pendingTransitAdd.kind, pendingTransitAdd.value);
          onToast?.(`「${pendingTransitAdd.value}」をお気に入りに追加しました`);
          setCustomInput('');
          setPendingTransitAdd(null);
        }}
      />
    </ModalPortal>
  );
}
