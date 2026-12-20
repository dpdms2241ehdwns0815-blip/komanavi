'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
    dotColor: 'var(--kn-status-success)',
    textColor: 'text-[var(--kn-status-success)]',
  },
  {
    level: 'moderate',
    label: '普通',
    dotColor: 'var(--kn-status-warning)',
    textColor: 'text-[var(--kn-status-warning)]',
  },
  {
    level: 'crowded',
    label: '混雑',
    dotColor: 'var(--kn-status-danger)',
    textColor: 'text-[var(--kn-status-danger)]',
  },
];

const KCAL_LIMIT_OPTIONS: ReadonlyArray<{ label: string; value: number | null }> = [
  { label: 'すべて', value: null },
  { label: '〜500kcal', value: 500 },
  { label: '〜700kcal', value: 700 },
  { label: '〜900kcal', value: 900 },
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
  const [crowdFeedback, setCrowdFeedback] = useState<string | null>(null);
  const [showAllergyFilter, setShowAllergyFilter] = useState(
    () => cafeteriaPrefs.excludedAllergens.length > 0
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
    setCrowdFeedback(null);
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
      setCrowdFeedback(res.error || '報告できませんでした');
      return;
    }
    const label = CROWD_OPTIONS.find((o) => o.level === level)?.label ?? '';
    setCrowdFeedback(`${label}で報告しました`);
    onToast?.(`${activeHall.name}を「${label}」で報告しました`);
    await loadCrowd();
  };

  const activeCrowdMeta = activeCrowd
    ? CROWD_OPTIONS.find((o) => o.level === activeCrowd.latestLevel)
    : undefined;

  return (
    <div className="divide-y divide-[var(--kn-border-subtle)]">
      {/* 1. Campus & Dining Hall Selector (for multi-hall co-op systems) */}
      {(halls.length > 1 || campusTabs.length > 0) && (
        <section className="pb-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
              キャンパス・食堂
            </span>
            {cafeteriaPrefs.hallIds.length > 0 && (
              <span className="font-num tabular-nums text-[11px] font-semibold text-[var(--kn-brand)]">
                通知ON · {cafeteriaPrefs.hallIds.length}店舗
              </span>
            )}
          </div>

          {campusTabs.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(['ALL', ...campusTabs] as const).map((campus) => {
                const active = selectedCampusFilter === campus;
                return (
                  <button
                    key={campus}
                    type="button"
                    onClick={() => setSelectedCampusFilter(campus)}
                    className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 transition-colors kn-press ${
                      active
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {campus === 'ALL' ? 'すべて' : campus}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {visibleHalls.map((hall) => {
              const selected = activeHall?.hallId === hall.hallId;
              const pinned = cafeteriaPrefs.hallIds.includes(hall.hallId);
              return (
                <button
                  key={hall.hallId}
                  type="button"
                  onClick={() => setActiveHallId(hall.hallId)}
                  className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 inline-flex items-center gap-1.5 transition-colors kn-press ${
                    selected
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {pinned && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        selected ? 'bg-[var(--kn-badge-blue-bg)]' : 'bg-[var(--kn-brand)]'
                      }`}
                    />
                  )}
                  <span className="truncate max-w-[175px]">{hall.name}</span>
                  {hall.campus && selectedCampusFilter === 'ALL' && (
                    <span
                      className={`text-[11px] ${
                        selected ? 'text-[var(--kn-surface)] opacity-75' : 'text-[var(--kn-text-muted)]'
                      }`}
                    >
                      {hall.campus}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeHall && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                  {activeHall.name}
                </div>
                {activeHall.hours && (
                  <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
                    {activeHall.hours}
                  </div>
                )}
              </div>
              {onChangeCafeteriaPrefs && (
                <button
                  type="button"
                  onClick={() => toggleHallPinned(activeHall.hallId)}
                  className={`min-h-[36px] px-3 py-1.5 kn-control text-[11px] font-bold shrink-0 inline-flex items-center gap-1 transition-colors kn-press ${
                    isHallPinned
                      ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  <AppIcon
                    name={isHallPinned ? 'bell' : 'bellOutline'}
                    className="w-3.5 h-3.5"
                  />
                  <span>{isHallPinned ? '通知中' : '通知する'}</span>
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* 2. Real-time Crowdsourced Congestion (Works across ALL universities) */}
      <section className={`${halls.length > 1 || campusTabs.length > 0 ? 'py-4' : 'pb-4'} space-y-2.5`}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-baseline gap-1.5">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)] shrink-0">
              みんなの混雑状況
            </span>
            {halls.length > 1 && activeHall && (
              <span className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                {activeHall.name}
              </span>
            )}
          </div>
          {activeCrowd && activeCrowdMeta ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold shrink-0">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: activeCrowdMeta.dotColor }}
              />
              <span className={activeCrowdMeta.textColor}>{activeCrowdMeta.label}</span>
              <span className="font-num tabular-nums text-[var(--kn-text-secondary)] font-normal">
                {activeCrowd.totalCount}件 · {formatCrowdMinutesAgo(activeCrowd.latestReportedAt)}
              </span>
            </span>
          ) : (
            <span className="text-[11px] text-[var(--kn-text-muted)] shrink-0">
              報告なし
            </span>
          )}
        </div>

        <div className="p-1 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] grid grid-cols-3 gap-1">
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
                className={`min-h-[40px] py-2 px-2 rounded-[10px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors kn-press ${
                  isSelected
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: opt.dotColor,
                    opacity: isSelected ? 1 : 0.45,
                  }}
                />
                <span>{opt.label}</span>
                {count > 0 && (
                  <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {crowdFeedback && (
          <div className="text-[11px] text-[var(--kn-text-secondary)]">{crowdFeedback}</div>
        )}
      </section>

      {/* 3. Calorie & Allergy Filter + Today's Menu List (where structured menus exist) */}
      {hasStructuredMenus && activeHall && (
        <section className="py-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                本日のメニュー
              </span>
              <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                {filteredMenuResult.visible.length}品
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAllergyFilter((v) => !v)}
              className={`min-h-[36px] px-3 py-1.5 kn-control text-[11px] font-semibold font-num tabular-nums transition-colors kn-press ${
                cafeteriaPrefs.excludedAllergens.length > 0
                  ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
              }`}
            >
              アレルゲン除外
              {cafeteriaPrefs.excludedAllergens.length > 0
                ? ` · ${cafeteriaPrefs.excludedAllergens.length}`
                : ''}
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {KCAL_LIMIT_OPTIONS.map((opt) => {
              const active = cafeteriaPrefs.maxKcal === opt.value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => updatePrefs({ maxKcal: opt.value })}
                  className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold font-num tabular-nums shrink-0 transition-colors kn-press ${
                    active
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {showAllergyFilter && (
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                  除外する食材を選択（店舗表示もご確認ください）
                </span>
                {cafeteriaPrefs.excludedAllergens.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updatePrefs({ excludedAllergens: [] })}
                    className="min-h-[36px] px-2 text-[12px] font-semibold text-[var(--kn-link)] kn-press shrink-0"
                  >
                    解除
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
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
                      className={`min-h-[36px] px-3 py-1.5 kn-control text-[11px] font-semibold transition-colors kn-press ${
                        excluded
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                      }`}
                    >
                      {excluded ? `${allergen} 除外` : allergen}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {filteredMenuResult.hiddenForMissingAllergens > 0 && (
            <div className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
              アレルゲン情報未掲載の{filteredMenuResult.hiddenForMissingAllergens}品を非表示中
            </div>
          )}

          {filteredMenuResult.visible.length === 0 ? (
            <div className="py-6 text-center text-[12px] text-[var(--kn-text-secondary)]">
              条件に一致するメニューがありません
            </div>
          ) : (
            <div className="divide-y divide-[var(--kn-border-subtle)]">
              {filteredMenuResult.visible.map((item) => {
                const normName = normalizeCafeteriaKeyword(item.name);
                const isFav = cafeteriaPrefs.favoriteKeywords.some(
                  (kw) =>
                    normalizeCafeteriaKeyword(kw) === normName ||
                    normName.includes(normalizeCafeteriaKeyword(kw))
                );
                return (
                  <div
                    key={`${activeHall.hallId}_${item.id || item.name}`}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-[var(--kn-text-primary)] leading-snug">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--kn-text-secondary)]">
                        {item.price && (
                          <span className="font-num tabular-nums font-semibold text-[var(--kn-text-primary)]">
                            {item.price}
                          </span>
                        )}
                        {typeof item.kcal === 'number' && (
                          <span className="font-num tabular-nums">{item.kcal}kcal</span>
                        )}
                        {Array.isArray(item.allergens) && item.allergens.length > 0 && (
                          <span className="truncate text-[var(--kn-text-muted)]">
                            {item.allergens.slice(0, 5).join('・')}
                            {item.allergens.length > 5 ? ` 他${item.allergens.length - 5}` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    {onChangeCafeteriaPrefs && (
                      <button
                        type="button"
                        aria-label={`${item.name}をお気に入り通知に${isFav ? '解除' : '追加'}`}
                        onClick={() => toggleFavoriteDishKeyword(item.name)}
                        className={`w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center shrink-0 transition-colors kn-press ${
                          isFav
                            ? 'text-[var(--kn-status-danger)]'
                            : 'text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        <AppIcon
                          name={isFav ? 'heartFilled' : 'heart'}
                          active={isFav}
                          className="w-[18px] h-[18px]"
                        />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 4. Favorite Menu Notifications */}
      {onChangeCafeteriaPrefs && (
        <section className="pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
              お気に入りメニュー通知
            </span>
            {favoriteMatchesToday.length > 0 && (
              <span className="font-num tabular-nums text-[11px] font-semibold text-[var(--kn-status-danger)]">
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
                  className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors kn-press"
                >
                  <span>{kw}</span>
                  <AppIcon name="close" className="w-3 h-3 text-[var(--kn-text-muted)]" />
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
              placeholder="キーワード（例: 唐揚げ・カレー）"
              className="kn-input min-h-[40px] flex-1 min-w-0 px-3.5 py-2 text-[14px]"
            />
            <button
              type="button"
              onClick={() => {
                const clean = favInput.trim();
                if (!clean) return;
                toggleFavoriteDishKeyword(clean);
                setFavInput('');
              }}
              className="min-h-[40px] px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold shrink-0 transition-colors kn-press"
            >
              追加
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
