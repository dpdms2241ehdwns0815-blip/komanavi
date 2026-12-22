'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { showAppToast } from '@/lib/appToast';
import { AppIcon } from '@/components/AppIcon';
import { getCampusConvenienceSource } from '@/data/campusConvenienceSources';
import { getUniversityMeta } from '@/data/universities';
import {
  fetchCafeteriaCrowdSummaries,
  submitCafeteriaCrowdReport,
} from '@/lib/cafeteriaCrowdService';
import {
  PRIMARY_ALLERGENS,
  filterCafeteriaMenuItems,
  findMatchingFavoriteDishes,
  matchCafeteriaCampusTab,
  normalizeCafeteriaKeyword,
  normalizeCafeteriaNoticePayload,
  resolveDefaultCafeteriaSelection,
  resolveHallCampusLabel,
  type CafeteriaCrowdLevel,
  type CafeteriaCrowdSummaryRow,
  type CafeteriaHallSnapshot,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';
import type { NoticeItem, UniversityName } from '@/types/komanavi';

interface CafeteriaNoticeInteractivePanelProps {
  uni: UniversityName;
  userId?: string | null;
  assignedCampus?: string;
  isGuest?: boolean;
  notice: NoticeItem;
  cafeteriaPrefs: CafeteriaUserPrefs;
  onChangeCafeteriaPrefs?: (next: CafeteriaUserPrefs) => void;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
  onToast?: (msg: string) => void;
}

const CROWD_OPTIONS: ReadonlyArray<{
  level: CafeteriaCrowdLevel;
  label: string;
  dotColor: string;
  textColor: string;
}> = [
  {
    level: 'quiet',
    label: '空いてる',
    dotColor: '#22C55E',
    textColor: 'text-[var(--kn-status-success)]',
  },
  {
    level: 'moderate',
    label: '普通',
    dotColor: '#F59E0B',
    textColor: 'text-[var(--kn-status-warning)]',
  },
  {
    level: 'crowded',
    label: '混雑',
    dotColor: '#FF5A65',
    textColor: 'text-[var(--kn-status-danger)]',
  },
];

const KCAL_LIMIT_OPTIONS: ReadonlyArray<{ label: string; shortLabel: string; value: number | null }> = [
  { label: 'すべて', shortLabel: 'すべて', value: null },
  { label: '〜500kcal', shortLabel: '〜500', value: 500 },
  { label: '〜700kcal', shortLabel: '〜700', value: 700 },
  { label: '〜900kcal', shortLabel: '〜900', value: 900 },
];

function formatCrowdMinutesAgo(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'たった今';
  const min = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  return min === 0 ? 'たった今' : `${min}分前`;
}

export function CafeteriaNoticeInteractivePanel({
  uni,
  userId,
  assignedCampus,
  isGuest,
  notice,
  cafeteriaPrefs,
  onChangeCafeteriaPrefs,
  onRequireAuthGate,
  onToast,
}: CafeteriaNoticeInteractivePanelProps) {
  const uniMeta = useMemo(() => getUniversityMeta(uni), [uni]);
  const convSource = useMemo(() => getCampusConvenienceSource(uni), [uni]);
  const parsedPayload = useMemo(
    () => normalizeCafeteriaNoticePayload(notice.metadata),
    [notice.metadata]
  );

  const halls: CafeteriaHallSnapshot[] = useMemo(() => {
    const campusNames = uniMeta.campuses.map((c) => c.name);
    if (parsedPayload && parsedPayload.halls.length > 0) {
      return parsedPayload.halls.map((h) => ({
        ...h,
        campus: h.campus || resolveHallCampusLabel(uniMeta.id, h.name, campusNames),
      }));
    }
    return [
      {
        hallId: 'main',
        name: convSource.cafeteriaLabel,
        sourceUrl: notice.sourceUrl || convSource.cafeteriaUrl,
        items: [],
      },
    ];
  }, [parsedPayload, uniMeta, convSource, notice.sourceUrl]);

  const rawCampusTabs = useMemo(
    () =>
      Array.from(
        new Set(halls.map((h) => h.campus).filter((c): c is string => Boolean(c)))
      ),
    [halls]
  );

  const matchedUserCampus = useMemo(
    () => matchCafeteriaCampusTab(assignedCampus, rawCampusTabs),
    [assignedCampus, rawCampusTabs]
  );

  const campusTabs = useMemo(() => {
    if (!matchedUserCampus) return rawCampusTabs;
    return [...rawCampusTabs].sort((a, b) =>
      a === matchedUserCampus ? -1 : b === matchedUserCampus ? 1 : 0
    );
  }, [rawCampusTabs, matchedUserCampus]);

  const defaultSelection = useMemo(
    () =>
      resolveDefaultCafeteriaSelection({
        halls,
        campusTabs,
        userCampus: assignedCampus,
        pinnedHallIds: cafeteriaPrefs.hallIds,
      }),
    [halls, campusTabs, assignedCampus, cafeteriaPrefs.hallIds]
  );

  const [selectedCampusFilter, setSelectedCampusFilter] = useState<string>(
    () => defaultSelection.defaultCampusFilter
  );
  const [activeHallId, setActiveHallId] = useState<string>(
    () => defaultSelection.defaultHallId
  );
  const autoSyncKey = `${notice.id}::${uniMeta.id}::${matchedUserCampus ?? ''}`;
  const lastAutoSyncKeyRef = useRef<string>(autoSyncKey);

  useEffect(() => {
    if (lastAutoSyncKeyRef.current === autoSyncKey) return;
    lastAutoSyncKeyRef.current = autoSyncKey;
    setSelectedCampusFilter(defaultSelection.defaultCampusFilter);
    setActiveHallId(defaultSelection.defaultHallId);
  }, [autoSyncKey, defaultSelection.defaultCampusFilter, defaultSelection.defaultHallId]);

  const [crowdMap, setCrowdMap] = useState<Record<string, CafeteriaCrowdSummaryRow>>({});
  const [crowdSubmitting, setCrowdSubmitting] = useState(false);
  const [showFilterPanel, setShowFilterPanel] = useState(
    () => cafeteriaPrefs.excludedAllergens.length > 0 || cafeteriaPrefs.maxKcal !== null
  );
  const [favInput, setFavInput] = useState('');

  const visibleHalls = useMemo(() => {
    if (selectedCampusFilter === 'ALL') return halls;
    const filtered = halls.filter((h) => h.campus === selectedCampusFilter);
    return filtered.length > 0 ? filtered : halls;
  }, [halls, selectedCampusFilter]);

  useEffect(() => {
    if (!visibleHalls.some((h) => h.hallId === activeHallId)) {
      const pinnedInVisible = cafeteriaPrefs.hallIds.find((id) =>
        visibleHalls.some((h) => h.hallId === id)
      );
      setActiveHallId(pinnedInVisible ?? visibleHalls[0]?.hallId ?? 'main');
    }
  }, [visibleHalls, activeHallId, cafeteriaPrefs.hallIds]);

  const loadCrowd = useCallback(async () => {
    const summary = await fetchCafeteriaCrowdSummaries(uniMeta.id);
    setCrowdMap(summary);
  }, [uniMeta.id]);

  useEffect(() => {
    void loadCrowd();
  }, [loadCrowd]);

  const activeHall =
    visibleHalls.find((h) => h.hallId === activeHallId) ??
    visibleHalls[0] ??
    halls[0];
  const isHallPinned = Boolean(activeHall && cafeteriaPrefs.hallIds.includes(activeHall.hallId));
  const activeCrowd = activeHall ? crowdMap[activeHall.hallId] : undefined;

  const availableAllergens = useMemo(() => {
    const present = new Set<string>();
    for (const h of halls) {
      for (const it of h.items) {
        for (const a of it.allergens ?? []) present.add(a);
      }
    }
    const ordered = PRIMARY_ALLERGENS.filter(
      (a) => present.size === 0 || present.has(a) || cafeteriaPrefs.excludedAllergens.includes(a)
    );
    for (const extra of present) {
      if (!ordered.includes(extra)) ordered.push(extra);
    }
    return ordered.length > 0 ? ordered : [...PRIMARY_ALLERGENS.slice(0, 8)];
  }, [halls, cafeteriaPrefs.excludedAllergens]);

  const hasStructuredMenus = useMemo(
    () => halls.some((h) => h.items.length > 0),
    [halls]
  );

  const favoriteMatchesToday = useMemo(
    () =>
      findMatchingFavoriteDishes(
        halls,
        cafeteriaPrefs.favoriteKeywords,
        cafeteriaPrefs.hallIds.length > 0
          ? cafeteriaPrefs.hallIds
          : selectedCampusFilter !== 'ALL'
            ? visibleHalls.map((h) => h.hallId)
            : undefined
      ),
    [
      halls,
      cafeteriaPrefs.favoriteKeywords,
      cafeteriaPrefs.hallIds,
      selectedCampusFilter,
      visibleHalls,
    ]
  );

  const filteredMenuResult = useMemo(
    () =>
      filterCafeteriaMenuItems(activeHall?.items ?? [], {
        maxKcal: cafeteriaPrefs.maxKcal,
        excludedAllergens: cafeteriaPrefs.excludedAllergens,
      }),
    [activeHall, cafeteriaPrefs.maxKcal, cafeteriaPrefs.excludedAllergens]
  );

  const updatePrefs = (patch: Partial<CafeteriaUserPrefs>) => {
    onChangeCafeteriaPrefs?.({
      ...cafeteriaPrefs,
      ...patch,
    });
  };

  const toggleHallPinned = (hallId: string) => {
    const exists = cafeteriaPrefs.hallIds.includes(hallId);
    const nextIds = exists
      ? cafeteriaPrefs.hallIds.filter((id) => id !== hallId)
      : [...cafeteriaPrefs.hallIds, hallId];
    updatePrefs({ hallIds: nextIds });
  };

  const toggleFavoriteDishKeyword = (rawKeyword: string) => {
    const clean = rawKeyword.trim().slice(0, 32);
    if (!clean) return;
    const normTarget = normalizeCafeteriaKeyword(clean);
    const exists = cafeteriaPrefs.favoriteKeywords.some(
      (k) => normalizeCafeteriaKeyword(k) === normTarget
    );
    const nextKeywords = exists
      ? cafeteriaPrefs.favoriteKeywords.filter(
          (k) => normalizeCafeteriaKeyword(k) !== normTarget
        )
      : [...cafeteriaPrefs.favoriteKeywords, clean];
    updatePrefs({ favoriteKeywords: nextKeywords });
  };

  const handleCrowdTap = async (level: CafeteriaCrowdLevel) => {
    if (!activeHall || crowdSubmitting) return;
    if (isGuest) {
      onRequireAuthGate?.(
        '混雑状況の投稿には在学生認証（.ac.jp）が必要です。',
        '在学生認証が必要です'
      );
      return;
    }
    setCrowdSubmitting(true);
    const res = await submitCafeteriaCrowdReport({
      uniOrId: uniMeta.id,
      userId,
      hallId: activeHall.hallId,
      hallName: activeHall.name,
      level,
    });
    setCrowdSubmitting(false);
    if (!res.ok) {
      if (res.code === 'AUTH_REQUIRED') {
        onRequireAuthGate?.(
          '混雑状況の投稿には在学生認証（.ac.jp）が必要です。',
          '在学生認証が必要です'
        );
        return;
      }
      (onToast ?? showAppToast)(res.error || '報告できませんでした');
      return;
    }
    const label = CROWD_OPTIONS.find((o) => o.level === level)?.label ?? '';
    (onToast ?? showAppToast)(`${activeHall.name}を「${label}」で報告しました`);
    await loadCrowd();
  };

  const activeCrowdMeta = activeCrowd
    ? CROWD_OPTIONS.find((o) => o.level === activeCrowd.latestLevel)
    : undefined;
  const activeFilterCount =
    (cafeteriaPrefs.maxKcal !== null ? 1 : 0) + (cafeteriaPrefs.excludedAllergens.length > 0 ? 1 : 0);

  return (
    <div className="space-y-5">
      {/* 1. Campus Underline Tabs + Minimal Hall Switcher + Editorial Hall Header */}
      <section aria-label="キャンパス・食堂" className="space-y-3.5">
        {campusTabs.length > 1 && (
          <div className="-mx-4 px-4 flex items-center gap-5 overflow-x-auto no-scrollbar border-b border-[var(--kn-border-subtle)]">
            {(['ALL', ...campusTabs] as const).map((campus) => {
              const active = selectedCampusFilter === campus;
              return (
                <button
                  key={campus}
                  type="button"
                  onClick={() => setSelectedCampusFilter(campus)}
                  className={`relative shrink-0 pb-2.5 text-[13px] whitespace-nowrap transition-colors kn-press ${
                    active
                      ? 'font-extrabold text-[var(--kn-text-primary)]'
                      : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-secondary)]'
                  }`}
                >
                  {campus === 'ALL' ? 'すべて' : campus}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--kn-text-primary)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {visibleHalls.length > 1 && (
          <div className="relative -mx-4">
            <div
              role="tablist"
              aria-label="食堂を選択"
              className="px-4 py-0.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
            >
              {visibleHalls.map((hall) => {
                const selected = activeHall?.hallId === hall.hallId;
                const pinned = cafeteriaPrefs.hallIds.includes(hall.hallId);
                return (
                  <button
                    key={hall.hallId}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={(e) => {
                      setActiveHallId(hall.hallId);
                      e.currentTarget.scrollIntoView?.({
                        behavior: 'smooth',
                        inline: 'center',
                        block: 'nearest',
                      });
                    }}
                    className={`h-8 px-3.5 rounded-full text-[12.5px] tracking-[-0.015em] shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors kn-press ${
                      selected
                        ? 'bg-[#191F28] text-white font-bold shadow-[0_2px_6px_rgba(25,31,40,0.14)]'
                        : 'bg-[#F2F4F6] text-[#4E5968] font-semibold hover:bg-[#E7EBEF] hover:text-[#191F28]'
                    }`}
                  >
                    <span className="truncate max-w-[168px] md:max-w-[260px]">{hall.name}</span>
                    {hall.campus && selectedCampusFilter === 'ALL' && (
                      <span className={`text-[11px] ${selected ? 'opacity-65' : 'text-[#8B95A1]'}`}>
                        {hall.campus}
                      </span>
                    )}
                    {pinned && (
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          selected ? 'bg-[#60A5FA]' : 'bg-[#3182F6]'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
              <span aria-hidden="true" className="w-4 shrink-0" />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--kn-surface)] to-transparent"
            />
          </div>
        )}

        {activeHall && (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[17px] font-extrabold text-[var(--kn-text-primary)] leading-snug tracking-[-0.02em] truncate">
                {activeHall.name}
              </h3>
              {activeHall.hours ? (
                <p className="font-num tabular-nums text-[12px] text-[var(--kn-text-muted)] mt-0.5 leading-snug">
                  {activeHall.hours}
                </p>
              ) : cafeteriaPrefs.hallIds.length > 0 ? (
                <p className="font-num tabular-nums text-[11.5px] text-[var(--kn-text-muted)] mt-0.5">
                  通知設定中 · {cafeteriaPrefs.hallIds.length}店舗
                </p>
              ) : null}
            </div>
            {onChangeCafeteriaPrefs && (
              <button
                type="button"
                onClick={() => toggleHallPinned(activeHall.hallId)}
                className={`h-8 px-2.5 rounded-lg text-[12px] font-bold shrink-0 inline-flex items-center gap-1 whitespace-nowrap transition-colors kn-press ${
                  isHallPinned
                    ? 'bg-[#E8F3FF] text-[#1B64DA]'
                    : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <AppIcon
                  name={isHallPinned ? 'bell' : 'bellOutline'}
                  className="w-3.5 h-3.5 shrink-0"
                />
                <span>{isHallPinned ? '通知中' : '通知'}</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. Toss Blue Congestion Card */}
      <section className="kn-toss-credit-card kn-tablet-aurora-sheen rounded-[22px] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] font-bold text-white">
            みんなの混雑状況
          </span>
          {activeCrowd && activeCrowdMeta ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/15 text-[12px] font-bold text-white shrink-0">
              <span
                className="w-2 h-2 rounded-full shrink-0 ring-1 ring-white/40"
                style={{ backgroundColor: activeCrowdMeta.dotColor }}
              />
              <span>{activeCrowdMeta.label}</span>
              <span className="font-num tabular-nums text-white/80 font-medium text-[11px]">
                {activeCrowd.totalCount}件 · {formatCrowdMinutesAgo(activeCrowd.latestReportedAt)}
              </span>
            </span>
          ) : (
            <span className="text-[11px] font-medium text-white/80">
              タップで報告
            </span>
          )}
        </div>

        <div className="p-1 rounded-[13px] bg-white/15 grid grid-cols-3 gap-1">
          {CROWD_OPTIONS.map((opt) => {
            const count = activeCrowd
              ? opt.level === 'quiet'
                ? activeCrowd.quietCount
                : opt.level === 'moderate'
                  ? activeCrowd.moderateCount
                  : activeCrowd.crowdedCount
              : 0;
            const isSelected = activeCrowd?.latestLevel === opt.level;
            return (
              <button
                key={opt.level}
                type="button"
                disabled={crowdSubmitting}
                onClick={() => void handleCrowdTap(opt.level)}
                className={`py-2.5 px-3 rounded-[12px] text-[13px] inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 transition-[transform,background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] kn-press ${
                  isSelected
                    ? 'bg-white text-[#191F28] font-bold shadow-[0_4px_12px_rgba(25,31,40,0.16)] scale-[1.02]'
                    : 'text-white/95 font-semibold hover:bg-white/15 hover:text-white'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? '' : 'ring-1 ring-white/40'}`}
                  style={{
                    backgroundColor: opt.dotColor,
                  }}
                />
                <span>{opt.label}</span>
                {count > 0 && (
                  <span
                    className={`font-num tabular-nums text-[11px] font-medium ${
                      isSelected ? 'text-[#6B7684]' : 'text-white/75'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

      </section>

      {/* 3. Today's Menu List + Collapsible Filter Drawer (Zero Pill Clutter) */}
      {activeHall && activeHall.items.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-extrabold text-[var(--kn-text-primary)] tracking-[-0.015em]">
                本日のメニュー
              </span>
              <span className="font-num tabular-nums text-[12px] font-medium text-[var(--kn-text-muted)]">
                {filteredMenuResult.visible.length}品
              </span>
            </div>
            <button
              type="button"
              aria-expanded={showFilterPanel}
              onClick={() => setShowFilterPanel((v) => !v)}
              className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors kn-press ${
                activeFilterCount > 0 || showFilterPanel
                  ? 'bg-[#E8F3FF] text-[#1B64DA] font-bold'
                  : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                className="w-3.5 h-3.5 shrink-0"
                aria-hidden="true"
              >
                <path d="M3 5.5h14M6 10h8M8.5 14.5h3" />
              </svg>
              <span>絞り込み</span>
              {activeFilterCount > 0 && (
                <span className="font-num tabular-nums text-[11px]">({activeFilterCount})</span>
              )}
            </button>
          </div>

          {!showFilterPanel && activeFilterCount > 0 && (
            <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--kn-text-secondary)]">
              <span className="truncate font-num tabular-nums">
                {[
                  cafeteriaPrefs.maxKcal !== null ? `〜${cafeteriaPrefs.maxKcal}kcal` : null,
                  cafeteriaPrefs.excludedAllergens.length > 0
                    ? `アレルゲン除外: ${cafeteriaPrefs.excludedAllergens.join('・')}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' / ')}
              </span>
              <button
                type="button"
                onClick={() => updatePrefs({ maxKcal: null, excludedAllergens: [] })}
                className="text-[11.5px] font-semibold text-[var(--kn-link)] shrink-0 kn-press"
              >
                解除
              </button>
            </div>
          )}

          {showFilterPanel && (
            <div className="rounded-[16px] bg-[#F2F4F6] p-3.5 space-y-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-bold text-[#4E5968]">カロリー上限</span>
                  {cafeteriaPrefs.maxKcal !== null && (
                    <span className="font-num tabular-nums text-[11px] font-semibold text-[#1B64DA]">
                      〜{cafeteriaPrefs.maxKcal}kcal
                    </span>
                  )}
                </div>
                <div className="p-0.5 rounded-[11px] bg-[#E8ECEF] grid grid-cols-4 gap-0.5">
                  {KCAL_LIMIT_OPTIONS.map((opt) => {
                    const active = cafeteriaPrefs.maxKcal === opt.value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => updatePrefs({ maxKcal: opt.value })}
                        className={`h-8 rounded-[9px] font-num tabular-nums text-[11.5px] whitespace-nowrap transition-colors kn-press ${
                          active
                            ? 'bg-white text-[#191F28] font-bold shadow-[0_1px_3px_rgba(25,31,40,0.08)]'
                            : 'text-[#6B7684] font-semibold hover:text-[#191F28]'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-bold text-[#4E5968]">
                    アレルゲン除外
                  </span>
                  {cafeteriaPrefs.excludedAllergens.length > 0 && (
                    <button
                      type="button"
                      onClick={() => updatePrefs({ excludedAllergens: [] })}
                      className="text-[11px] font-semibold text-[var(--kn-link)] kn-press shrink-0"
                    >
                      すべて解除
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {availableAllergens.map((allergen) => {
                    const excluded = cafeteriaPrefs.excludedAllergens.includes(allergen);
                    return (
                      <button
                        key={allergen}
                        type="button"
                        onClick={() => {
                          const next = excluded
                            ? cafeteriaPrefs.excludedAllergens.filter((a) => a !== allergen)
                            : [...cafeteriaPrefs.excludedAllergens, allergen];
                          updatePrefs({ excludedAllergens: next });
                        }}
                        className={`h-8 px-2 rounded-[10px] text-[12px] truncate transition-colors kn-press ${
                          excluded
                            ? 'bg-[#191F28] text-white font-bold'
                            : 'bg-white text-[#4E5968] font-semibold hover:text-[#191F28]'
                        }`}
                      >
                        {allergen}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10.5px] text-[#8B95A1]">
                  ※正確なアレルゲン表示は店舗でもご確認ください
                </p>
              </div>
            </div>
          )}

          {filteredMenuResult.hiddenForMissingAllergens > 0 && (
            <div className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
              アレルゲン情報未掲載の{filteredMenuResult.hiddenForMissingAllergens}品を非表示中
            </div>
          )}

          {filteredMenuResult.visible.length === 0 ? (
            <div className="py-8 text-center text-[12.5px] text-[var(--kn-text-muted)]">
              条件に一致するメニューがありません
            </div>
          ) : (
            <div className="divide-y divide-[var(--kn-border-subtle)] border-t border-b border-[var(--kn-border-subtle)] kn-tablet-panel-stagger">
              {filteredMenuResult.visible.map((item) => {
                const normName = normalizeCafeteriaKeyword(item.name);
                const isFav = cafeteriaPrefs.favoriteKeywords.some(
                  (kw) =>
                    normalizeCafeteriaKeyword(kw) === normName ||
                    normName.includes(normalizeCafeteriaKeyword(kw))
                );
                const subParts = [
                  typeof item.kcal === 'number' ? `${item.kcal}kcal` : null,
                  Array.isArray(item.allergens) && item.allergens.length > 0
                    ? `${item.allergens.slice(0, 4).join('・')}${
                        item.allergens.length > 4 ? ` 他${item.allergens.length - 4}` : ''
                      }`
                    : null,
                ].filter(Boolean);

                return (
                  <div
                    key={`${activeHall.hallId}_${item.id || item.name}`}
                    className="kn-tablet-row-hover -mx-2 px-2 py-3 rounded-[14px] flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug">
                        {item.name}
                      </div>
                      {subParts.length > 0 && (
                        <div className="mt-0.5 font-num tabular-nums text-[11.5px] text-[var(--kn-text-muted)] truncate">
                          {subParts.join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.price && (
                        <span className="font-num tabular-nums px-2.5 py-1 rounded-full bg-[#F4F6F9] text-[13px] font-extrabold text-[var(--kn-text-primary)] whitespace-nowrap">
                          {item.price}
                        </span>
                      )}
                      {onChangeCafeteriaPrefs && (
                        <button
                          type="button"
                          aria-label={`${item.name}をお気に入り通知に${isFav ? '解除' : '追加'}`}
                          onClick={() => toggleFavoriteDishKeyword(item.name)}
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors kn-press ${
                            isFav
                              ? 'bg-[#FFF0F1] text-[var(--kn-status-danger)] kn-tablet-heart-pop'
                              : 'text-[#C2C8D0] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-secondary)]'
                          }`}
                        >
                          <AppIcon
                            name={isFav ? 'heartFilled' : 'heart'}
                            active={isFav}
                            className="w-[17px] h-[17px]"
                          />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeHall && activeHall.items.length === 0 && (
        <section className="rounded-[var(--kn-radius-card)] bg-[var(--kn-surface-subtle)] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
              メニュー案内
            </span>
            {activeHall.campus && (
              <span className="text-[12px] font-semibold text-[var(--kn-text-muted)]">
                {activeHall.campus}
              </span>
            )}
          </div>
          <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6]">
            {hasStructuredMenus
              ? 'この店舗のメニュー一覧は現在未掲載です。他の食堂タブまたは公式ページをご確認ください。'
              : '日替わりメニューや最新の営業時間は公式ページで確認できます。'}
          </p>
          {(activeHall.sourceUrl || notice.sourceUrl) && (
            <a
              href={activeHall.sourceUrl || notice.sourceUrl || undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center h-10 px-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface)] text-[var(--kn-brand)] text-[13px] font-bold border border-[var(--kn-border-subtle)] kn-press"
            >
              公式ページでメニューを見る ↗
            </a>
          )}
        </section>
      )}

      {/* 4. Favorite Menu Notifications */}
      {onChangeCafeteriaPrefs && (
        <section className="pt-1 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-extrabold text-[var(--kn-text-primary)] tracking-[-0.015em]">
              お気に入りメニュー通知
            </span>
            {favoriteMatchesToday.length > 0 && (
              <span className="font-num tabular-nums text-[11.5px] font-bold text-[var(--kn-status-danger)]">
                本日 {favoriteMatchesToday.length}件提供中
              </span>
            )}
          </div>

          {cafeteriaPrefs.favoriteKeywords.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {cafeteriaPrefs.favoriteKeywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => toggleFavoriteDishKeyword(kw)}
                  className="h-7 px-2.5 rounded-lg bg-[#F2F4F6] hover:bg-[#E7EBEF] text-[#333D4B] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors kn-press"
                >
                  <span>{kw}</span>
                  <AppIcon name="close" className="w-3 h-3 text-[#8B95A1]" />
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={favInput}
              onChange={(e) => setFavInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const clean = favInput.trim();
                if (!clean) return;
                toggleFavoriteDishKeyword(clean);
                setFavInput('');
              }}
              placeholder="キーワード"
              className="min-h-[40px] flex-1 min-w-0 rounded-xl bg-[#F2F4F6] px-3.5 py-2 text-[13.5px] text-[var(--kn-text-primary)] placeholder:text-[#8B95A1] outline-none focus:ring-2 focus:ring-[#3182F6]/30"
            />
            <button
              type="button"
              onClick={() => {
                const clean = favInput.trim();
                if (!clean) return;
                toggleFavoriteDishKeyword(clean);
                setFavInput('');
              }}
              className="h-[40px] px-4 rounded-xl bg-[#191F28] hover:bg-[#333D4B] text-white text-[12.5px] font-bold shrink-0 transition-colors kn-press"
            >
              追加
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
