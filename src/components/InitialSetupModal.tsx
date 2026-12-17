'use client';

import React, { useRef, useEffect, useMemo, useState } from 'react';
import {
  getUniversityMeta,
} from '@/data/universities';
import { getGradeLabelsForUni } from '@/data/constants';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { TimedLocationShareModal } from '@/components/map/TimedLocationShareModal';
import { type TimedLocationDurationMinutes } from '@/lib/timedLocationShare';
import type { CampusMapData, UniversityName } from '@/types/komanavi';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';

// Preserve existing komanavi_initial_setup_done_v1_ records across auth restoration.
export { getInitialSetupDoneKey, isInitialSetupDone, markInitialSetupDone, clearInitialSetupDone } from '@/lib/initialSetupState';

export interface InitialSetupCompletionPayload {
  faculty: string;
  year: string;
  selectedCampus: string;
  favoriteStations: string[];
  favoriteLines: string[];
  firstPeriodReminder: boolean;
  academicNoticePush: boolean;
  locationSharing: boolean;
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
  onReplaceTransitFavorites?: (stations: string[], lines: string[]) => void;
  onSetFirstPeriodReminder: (enabled: boolean) => void;
  onSetAcademicNoticePush: (enabled: boolean) => void;
  onSetLocationSharing: (
    enabled: boolean,
    durationMinutes?: TimedLocationDurationMinutes
  ) => boolean | void | Promise<boolean | void>;
  onCompleteSetup: (payload?: InitialSetupCompletionPayload) => void | Promise<void>;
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
  onReplaceTransitFavorites,
  onSetFirstPeriodReminder,
  onSetAcademicNoticePush,
  onSetLocationSharing,
  onCompleteSetup,
  onToast,
}: InitialSetupModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [customInput, setCustomInput] = useState('');
  const [draftCampus, setDraftCampus] = useState('');
  const [draftStations, setDraftStations] = useState<string[]>([]);
  const [draftLines, setDraftLines] = useState<string[]>([]);
  const [draftFaculty, setDraftFaculty] = useState('');
  const [draftYear, setDraftYear] = useState('');
  const [draftFirstPeriodReminder, setDraftFirstPeriodReminder] = useState(true);
  const [draftLocationSharing, setDraftLocationSharing] = useState(locationSharing);
  const [locationDisclosureOpen, setLocationDisclosureOpen] = useState(false);
  const [locationDuration, setLocationDuration] = useState<TimedLocationDurationMinutes>(60);
  const [locationStarting, setLocationStarting] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [step2Error, setStep2Error] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const initialized = useRef(false);
  useEffect(() => {
    if (!open) {
      initialized.current = false;
      setLocationDisclosureOpen(false);
      return;
    }
    if (initialized.current) return;
    initialized.current = true;
    setStep(1);
    setCustomInput('');
    setDraftCampus('');
    setDraftStations([]);
    setDraftLines([]);
    setDraftFaculty('');
    setDraftYear('');
    setDraftFirstPeriodReminder(true);
    setDraftLocationSharing(locationSharing);
    setLocationDisclosureOpen(false);
    setLocationStarting(false);
    setStep1Error(null);
    setStep2Error(null);
    setSaving(false);
  }, [open, locationSharing]);

  const totalFavsCount = draftStations.length + draftLines.length;
  const addTransitFavorite = (kind: 'station' | 'line', value: string) => {
    if (kind === 'station') {
      setDraftStations((prev) => (prev.includes(value) ? prev : [...prev, value]));
    } else {
      setDraftLines((prev) => (prev.includes(value) ? prev : [...prev, value]));
    }
    if (!onReplaceTransitFavorites) onAddCustomTransitFavorite(kind, value);
    setCustomInput('');
  };
  useEffect(() => {
    if (totalFavsCount > 0) {
      setStep1Error(null);
    }
  }, [totalFavsCount]);

  useEffect(() => {
    if (draftFaculty && draftYear) {
      setStep2Error(null);
    }
  }, [draftFaculty, draftYear]);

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
    if (campusOptions.length > 1) {
      return draftCampus && campusOptions.some((c) => c.name === draftCampus) ? draftCampus : '';
    }
    if (selectedCampus && campusOptions.some((c) => c.name === selectedCampus)) {
      return selectedCampus;
    }
    if (assignedCampus && campusOptions.some((c) => c.name === assignedCampus)) {
      return assignedCampus;
    }
    return campusOptions[0]?.name ?? '';
  }, [campusOptions, draftCampus, selectedCampus, assignedCampus]);

  const activeCampusMeta = useMemo(
    () => (activeCampusName ? uniMeta.campuses.find((c) => c.name === activeCampusName) : undefined),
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
    () => draftStations.filter((st) => !presetStations.includes(st)),
    [draftStations, presetStations]
  );
  const customAddedLines = useMemo(
    () => draftLines.filter((ln) => !presetLines.includes(ln)),
    [draftLines, presetLines]
  );

  const facultyOptions = useMemo(() => getFacultiesForUniversity(uni), [uni]);
  const gradeOptions = useMemo(() => getGradeLabelsForUni(uni, draftFaculty), [uni, draftFaculty]);

  if (!open) return null;

  void favoriteStations;
  void favoriteLines;

  const totalFavs = draftStations.length + draftLines.length;

  const handleFinish = async () => {
    if (saving) return;
    if (!draftFaculty.trim() && !draftYear.trim()) {
      setStep2Error('所属学部と学年を選択してください');
      return;
    }
    if (!draftFaculty.trim()) {
      setStep2Error('所属学部を選択してください');
      return;
    }
    if (!draftYear.trim()) {
      setStep2Error('学年を選択してください');
      return;
    }
    setStep2Error(null);
    onChangeFaculty(draftFaculty);
    onChangeYear(draftYear);
    if (onReplaceTransitFavorites) {
      onReplaceTransitFavorites(draftStations, draftLines);
    }
    onSetFirstPeriodReminder(draftFirstPeriodReminder);
    if (activeCampusName) {
      onSelectCampus(activeCampusName);
    }
    setSaving(true);
    try {
      let effectiveLocationSharing = draftLocationSharing;
      if (!isGuest && FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation && draftLocationSharing !== locationSharing) {
        const result = await onSetLocationSharing(draftLocationSharing, locationDuration);
        if (draftLocationSharing && result === false) {
          effectiveLocationSharing = false;
          setDraftLocationSharing(false);
        }
      }
      await onCompleteSetup({
        faculty: draftFaculty,
        year: draftYear,
        selectedCampus: activeCampusName || selectedCampus || assignedCampus || '',
        favoriteStations: draftStations,
        favoriteLines: draftLines,
        firstPeriodReminder: draftFirstPeriodReminder,
        academicNoticePush,
        locationSharing: effectiveLocationSharing,
      });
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
        className="absolute inset-0 z-[70] flex items-center justify-center p-4 bg-black/45 anim-fade"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-[min(100%,352px)] max-h-[86dvh] rounded-[24px] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)] flex flex-col overflow-hidden anim-pop-burst"
        >
          {/* Header */}
          <div className="px-5 pt-5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="crayon-blue-badge px-2.5 py-0.5 kn-tag">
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
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto no-scrollbar px-5 py-4 space-y-4">
            {step === 1 ? (
              <>
                {/* Campus Selector */}
                {campusOptions.length > 1 ? (
                  <div className="space-y-2">
                    <div className="text-[12px] font-bold text-[var(--kn-text-secondary)]">
                      メインキャンパス
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {campusOptions.map((camp) => {
                        const selected = camp.name === activeCampusName;
                        return (
                          <button
                            key={camp.name}
                            type="button"
                            onClick={() => {
                              setDraftCampus(camp.name);
                              onSelectCampus(camp.name);
                              if (step1Error && totalFavs > 0) setStep1Error(null);
                            }}
                            className={`px-3 py-1.5 kn-control text-[12px] font-bold smooth-tap transition-colors ${
                              selected
                                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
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
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                      {activeCampusName}キャンパス
                    </span>
                  </div>
                ) : null}

                {/* Stations */}
                <div className="rounded-[18px] bg-[var(--kn-surface-subtle)] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                      お気に入り駅・路線
                    </span>
                    <span className="font-num px-2 py-0.5 kn-tag bg-[var(--kn-surface)] text-[var(--kn-text-primary)]">
                      ★ {totalFavs}件選択
                    </span>
                  </div>

                  {campusOptions.length > 1 && !activeCampusName ? (
                    <div className="rounded-[12px] bg-[var(--kn-surface)] px-3.5 py-3 text-[12px] text-[var(--kn-text-secondary)]">
                      メインキャンパスを選択してください
                    </div>
                  ) : null}

                  {presetStations.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                        <AppIcon name="pin" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                        <span>利用駅</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {presetStations.map((st) => {
                          const active = draftStations.includes(st);
                          return (
                            <button
                              key={`setup_st_${st}`}
                              type="button"
                              onClick={() => {
                                if (active) {
                                  setDraftStations((prev) => prev.filter((x) => x !== st));
                                } else {
                                  addTransitFavorite('station', st);
                                }
                              }}
                              className={`min-h-[36px] px-3 py-1 kn-control text-[12px] font-semibold smooth-tap inline-flex items-center gap-1 ${
                                active
                                  ? 'kn-transit-star'
                                  : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              <AppIcon
                                name="star"
                                className={`w-3 h-3 ${active ? '' : 'text-[var(--kn-text-muted)]'}`}
                              />
                              <span>{st}</span>
                            </button>
                          );
                        })}
                        {customAddedStations.map((st) => (
                          <button
                            key={`setup_cst_${st}`}
                            type="button"
                            onClick={() => setDraftStations((prev) => prev.filter((x) => x !== st))}
                            className="kn-transit-star min-h-[36px] px-3 py-1 kn-control text-[12px] font-semibold smooth-tap inline-flex items-center gap-1"
                          >
                            <AppIcon name="star" className="w-3 h-3" />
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
                      <div className="flex flex-wrap gap-2">
                        {presetLines.map((ln) => {
                          const active = draftLines.includes(ln);
                          return (
                            <button
                              key={`setup_ln_${ln}`}
                              type="button"
                              onClick={() => {
                                if (active) {
                                  setDraftLines((prev) => prev.filter((x) => x !== ln));
                                } else {
                                  addTransitFavorite('line', ln);
                                }
                              }}
                              className={`min-h-[36px] px-3 py-1 kn-control text-[12px] font-semibold smooth-tap inline-flex items-center gap-1 ${
                                active
                                  ? 'kn-transit-star'
                                  : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              <AppIcon
                                name="star"
                                className={`w-3 h-3 ${active ? '' : 'text-[var(--kn-text-muted)]'}`}
                              />
                              <span>{ln}</span>
                            </button>
                          );
                        })}
                        {customAddedLines.map((ln) => (
                          <button
                            key={`setup_cln_${ln}`}
                            type="button"
                            onClick={() => setDraftLines((prev) => prev.filter((x) => x !== ln))}
                            className="kn-transit-star min-h-[36px] px-3 py-1 kn-control text-[12px] font-semibold smooth-tap inline-flex items-center gap-1"
                          >
                            <AppIcon name="star" className="w-3 h-3" />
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
                        addTransitFavorite(clean.endsWith('駅') ? 'station' : 'line', clean);
                      }}
                      placeholder="他の駅・路線を追加"
                      className="flex-1 min-w-0 bg-[var(--kn-surface)] kn-control px-3 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customInput.trim();
                        if (!clean) return;
                        addTransitFavorite(clean.endsWith('駅') ? 'station' : 'line', clean);
                      }}
                      className="px-3.5 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 smooth-tap"
                    >
                      追加
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Faculty & Grade */}
                <div className="rounded-[18px] bg-[var(--kn-surface-subtle)] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="initial-setup-faculty"
                      className="block text-[12px] font-bold text-[var(--kn-text-secondary)]"
                    >
                      所属学部・学群
                    </label>
                    <div className="relative">
                      <select
                        id="initial-setup-faculty"
                        value={draftFaculty}
                        onChange={(e) => {
                          const nextFac = e.target.value;
                          setDraftFaculty(nextFac);
                          const nextOptions = getGradeLabelsForUni(uni, nextFac);
                          if (draftYear && !nextOptions.includes(draftYear)) {
                            setDraftYear('');
                          }
                          if (step2Error && nextFac && draftYear) setStep2Error(null);
                        }}
                        className={`appearance-none w-full py-2.5 pl-3.5 pr-9 rounded-[12px] bg-[var(--kn-surface)] text-[13px] font-semibold leading-snug focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)] ${
                          draftFaculty ? 'text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-muted)]'
                        }`}
                      >
                        <option value="">選択</option>
                        {facultyOptions.map((fac) => (
                          <option key={fac} value={fac}>
                            {fac}
                          </option>
                        ))}
                      </select>
                      <AppIcon
                        name="chevronDown"
                        className="w-4 h-4 text-[var(--kn-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                    <div className="text-[12px] font-bold text-[var(--kn-text-secondary)]">
                      学年
                    </div>
                    <div className={`grid gap-1.5 ${gradeOptions.length > 5 ? 'grid-cols-4' : 'grid-cols-5'}`}>
                      {gradeOptions.map((g) => {
                        const active = draftYear === g;
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => {
                              setDraftYear(active ? '' : g);
                              if (step2Error && draftFaculty && !active) setStep2Error(null);
                            }}
                            className={`py-1.5 kn-control text-[11px] font-bold text-center whitespace-nowrap smooth-tap transition-colors ${
                              active
                                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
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
                <div className="rounded-[18px] bg-[var(--kn-surface-subtle)] p-3.5 divide-y divide-[var(--kn-border-subtle)]">
                  <div className="pb-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                        1限リマインダー通知
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                        1限に授業がある日の朝にお知らせ
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draftFirstPeriodReminder}
                      aria-label="1限リマインダー通知"
                      onClick={() => {
                        const next = !draftFirstPeriodReminder;
                        setDraftFirstPeriodReminder(next);
                        onSetFirstPeriodReminder(next);
                      }}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        draftFirstPeriodReminder ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-[#FFFFFF] transition-transform ${
                          draftFirstPeriodReminder ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                        休講・補講・運行情報の通知
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={academicNoticePush}
                      aria-label="休講・運行情報の通知"
                      onClick={() => onSetAcademicNoticePush(!academicNoticePush)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                        academicNoticePush ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-[#FFFFFF] transition-transform ${
                          academicNoticePush ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation && (!isGuest ? (
                    <div className="pt-2.5 flex items-center justify-between gap-3 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] break-words">
                          近くの友だち表示・位置共有
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug break-words">
                          設定した時間中・アプリ使用中に同じキャンパスの友だちとエリアを共有
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftLocationSharing}
                        aria-label="近くの友だち表示・位置共有"
                        disabled={locationStarting}
                        onClick={() => {
                          if (!draftLocationSharing) {
                            setLocationDisclosureOpen(true);
                            return;
                          }
                          setDraftLocationSharing(false);
                        }}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          draftLocationSharing ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[#FFFFFF] transition-transform ${
                            draftLocationSharing ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  ) : (
                    <div className="pt-2.5 text-[11px] text-[var(--kn-text-muted)] break-words">
                      位置共有は.ac.jp認証後に使えます
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-5 pb-5 pt-3 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0">
            {step === 1 ? (
              <>
                {step1Error && (
                  <p role="alert" className="text-[12px] font-semibold text-[#D22030] mb-2 text-center">
                    {step1Error}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (campusOptions.length > 1 && !draftCampus.trim()) {
                      setStep1Error('メインキャンパスを選択してください');
                      return;
                    }
                    if (totalFavs === 0) {
                      setStep1Error('利用駅または対象路線を1つ以上選択してください');
                      return;
                    }
                    setStep1Error(null);
                    setStep(2);
                  }}
                  className="w-full h-12 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-sm)] smooth-tap kn-press"
                >
                  次へ（学部・通知設定）
                </button>
              </>
            ) : (
              <>
                {step2Error && (
                  <p role="alert" className="text-[12px] font-semibold text-[#D22030] mb-2 text-center">
                    {step2Error}
                  </p>
                )}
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
                  className="flex-1 py-3.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-sm)] disabled:opacity-50 smooth-tap"
                >
                  {saving ? '保存中...' : '初期設定を完了する'}
                </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <TimedLocationShareModal
        open={locationDisclosureOpen}
        campusLabel={activeCampusName || selectedCampus || assignedCampus || uni}
        radiusLabel="500m"
        selectedDuration={locationDuration}
        onSelectDuration={setLocationDuration}
        starting={locationStarting}
        onClose={() => {
          if (!locationStarting) setLocationDisclosureOpen(false);
        }}
        onConfirm={async (duration) => {
          setLocationStarting(true);
          try {
            const granted = await onSetLocationSharing(true, duration);
            if (granted !== false) {
              setDraftLocationSharing(true);
            } else {
              setDraftLocationSharing(false);
            }
          } finally {
            setLocationStarting(false);
            setLocationDisclosureOpen(false);
          }
        }}
      />

    </ModalPortal>
  );
}
