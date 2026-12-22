'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { showAppToast } from '@/lib/appToast';
import { AppIcon } from '@/components/AppIcon';
import { BusTimeFollowModal, type BusTimeFollowDraft } from '@/components/BusTimeFollowModal';
import {
  formatArrivalClock,
  formatShuttleCountdown,
  getJstShuttleDayContext,
  getNextShuttleDeparturesForUniversity,
  getShuttleScheduleRevision,
  type ShuttleDirection,
} from '@/lib/campusShuttleTimetable';
import {
  buildDailyBusFollowKey,
  computeDailyBusTriggerClock,
  followDailyBusTime,
  getDailyBusFollows,
  reconcileBusDepartureTimers,
  unfollowDailyBusTime,
  type DailyBusFollow,
  type DailyBusLeadMinutes,
} from '@/lib/busDepartureReminders';
import { syncRemoteShuttleSchedules } from '@/lib/shuttleScheduleSync';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import type { UniversityName } from '@/types/komanavi';

interface ShuttleTimetablePanelProps {
  uni: UniversityName;
  campusName?: string;
}

function formatShuttleWait(waitSeconds: number, showSeconds = false): string {
  return formatShuttleCountdown(waitSeconds, { showSeconds });
}

function buildCompactRouteTabLabel(routeName: string): string {
  return routeName
    .replace(/（[^）]*）/g, '')
    .replace(/(?:シャトルバス|連絡バス|学内連絡バス|アクセスバス|循環バス|バス)$/g, '')
    .trim();
}

function splitRouteStopsLabel(routeName: string): { from: string; to: string } | null {
  const compact = buildCompactRouteTabLabel(routeName);
  const parts = compact.split(/\s*(?:⇔|⇄|↔|→)\s*/).filter(Boolean);
  if (parts.length === 2) {
    return { from: parts[0], to: parts[1] };
  }
  return null;
}

function parseHhmmToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

export function ShuttleTimetablePanel({ uni, campusName }: ShuttleTimetablePanelProps) {
  // 1-second live tick (auto-pauses when hidden) so departure countdown ticks smoothly in real time
  const nowMs = useChatClockTick(1_000);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [direction, setDirection] = useState<ShuttleDirection>('outbound');
  const [expandedAllHours, setExpandedAllHours] = useState(false);
  const [scheduleRevision, setScheduleRevision] = useState(() => getShuttleScheduleRevision());
  const [dailyFollows, setDailyFollows] = useState<DailyBusFollow[]>(() =>
    getDailyBusFollows()
  );
  const [followDraft, setFollowDraft] = useState<BusTimeFollowDraft | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [followModalError, setFollowModalError] = useState<string | null>(null);

  useEffect(() => {
    reconcileBusDepartureTimers();
    let cancelled = false;
    void syncRemoteShuttleSchedules().then(() => {
      if (!cancelled) {
        setScheduleRevision(getShuttleScheduleRevision());
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setSelectedRouteId('');
    setDirection('outbound');
    setExpandedAllHours(false);
    setFollowDraft(null);
    setFollowModalError(null);
  }, [uni, campusName]);

  useEffect(() => {
    setDailyFollows(getDailyBusFollows());
  }, [nowMs]);

  const states = useMemo(() => {
    if (scheduleRevision < 0) return [];
    return getNextShuttleDeparturesForUniversity({
      uniOrId: uni,
      campusName,
      direction,
      nowMs,
      limit: 4,
    });
  }, [uni, campusName, direction, nowMs, scheduleRevision]);

  const activeState = useMemo(
    () => states.find((s) => s.route.id === selectedRouteId) ?? states[0] ?? null,
    [states, selectedRouteId]
  );

  // Group departures by hour in classic Japanese timetable style (falls back to weekday on non-operating holidays).
  const timetableMeta = useMemo(() => {
    if (!activeState) {
      return {
        usingWeekdayFallback: false,
        hours: [] as number[],
        byHour: new Map<number, string[]>(),
      };
    }
    const todayTimes =
      activeState.dayType === 'weekday'
        ? activeState.effectiveWeekdayTimes
        : activeState.dayType === 'saturday'
          ? activeState.effectiveSaturdayTimes
          : activeState.effectiveHolidayTimes;
    const usingWeekdayFallback =
      todayTimes.length === 0 && activeState.effectiveWeekdayTimes.length > 0;
    const times = usingWeekdayFallback ? activeState.effectiveWeekdayTimes : todayTimes;
    const byHour = new Map<number, string[]>();
    for (const t of times) {
      const hr = Number(t.slice(0, 2));
      if (!Number.isFinite(hr)) continue;
      const list = byHour.get(hr);
      if (list) list.push(t);
      else byHour.set(hr, [t]);
    }
    const hours = Array.from(byHour.keys()).sort((a, b) => a - b);
    return { usingWeekdayFallback, hours, byHour };
  }, [activeState]);

  if (!activeState) return null;

  const {
    route,
    effectiveOrigin,
    effectiveDestination,
    effectiveServiceSummary,
    effectiveNote,
    effectiveOfficialUrl,
    effectiveWeekdayTimes,
    effectiveSaturdayTimes,
    effectiveHolidayTimes,
    dayType,
    nextDepartures,
    isServiceEnded,
  } = activeState;

  const firstDep = nextDepartures[0] ?? null;
  const followDeps = nextDepartures.slice(1, 4);
  const jstCtx = getJstShuttleDayContext(nowMs);
  const jstNowMinutes = jstCtx.minutesNow;
  const jstNowSeconds = jstCtx.secondsNow;
  const currentHour = Math.floor(jstNowMinutes / 60);

  const routeDailyFollows = dailyFollows
    .filter((f) => f.routeId === route.id && f.direction === direction)
    .sort((a, b) => a.depTimeStr.localeCompare(b.depTimeStr));
  const routeDailyFollowMap = new Map(routeDailyFollows.map((f) => [f.depTimeStr, f]));

  // Show 3 hours by default so the sheet stays calm and scannable; expand all on tap.
  const visibleHours = (() => {
    if (expandedAllHours || timetableMeta.hours.length <= 3) {
      return timetableMeta.hours;
    }
    if (isServiceEnded || !firstDep) {
      return timetableMeta.hours.slice(0, 3);
    }
    const startHr = Number(firstDep.timeStr.slice(0, 2));
    const idx = timetableMeta.hours.findIndex((h) => h >= startHr);
    if (idx < 0) return timetableMeta.hours.slice(-3);
    const sliced = timetableMeta.hours.slice(idx, idx + 3);
    return sliced.length >= 3 ? sliced : timetableMeta.hours.slice(Math.max(0, timetableMeta.hours.length - 3));
  })();
  const hasHiddenHours = !expandedAllHours && visibleHours.length < timetableMeta.hours.length;

  const openBusTimeFollowPopup = (depTimeStr: string, explicitArrival?: string) => {
    const arrivalTimeStr = explicitArrival ?? formatArrivalClock(depTimeStr, route.rideMinutes);
    setFollowModalError(null);
    setFollowDraft({
      routeId: route.id,
      routeName: route.routeName,
      direction,
      origin: effectiveOrigin,
      destination: effectiveDestination,
      depTimeStr,
      arrivalTimeStr,
      scheduleAccuracy: route.scheduleAccuracy === 'official' ? 'official' : 'estimated',
    });
  };

  const activeFollowForDraft = followDraft
    ? dailyFollows.find(
        (f) => f.id === buildDailyBusFollowKey(followDraft.routeId, followDraft.direction, followDraft.depTimeStr)
      ) ?? null
    : null;

  const handleConfirmDailyFollow = async (leadMinutes: DailyBusLeadMinutes) => {
    if (!followDraft || followBusy) return;
    setFollowBusy(true);
    setFollowModalError(null);
    try {
      const res = await followDailyBusTime({
        routeId: followDraft.routeId,
        routeName: followDraft.routeName,
        direction: followDraft.direction,
        origin: followDraft.origin,
        destination: followDraft.destination,
        depTimeStr: followDraft.depTimeStr,
        arrivalTimeStr: followDraft.arrivalTimeStr,
        leadMinutes,
        scheduleAccuracy: followDraft.scheduleAccuracy,
      });
      setDailyFollows(getDailyBusFollows());
      if (res.ok && res.follow) {
        const clock = computeDailyBusTriggerClock(res.follow.depTimeStr, res.follow.leadMinutes);
        const triggerStr = 'error' in clock ? res.follow.depTimeStr : clock.triggerTimeStr;
        showAppToast(`毎日 ${triggerStr} の通知を設定しました（${res.follow.depTimeStr}発）`);
        setFollowDraft(null);
      } else if (res.reason === 'permission_denied') {
        setFollowModalError('端末の設定で通知を許可してください');
      } else {
        setFollowModalError('通知を設定できませんでした');
      }
    } finally {
      setFollowBusy(false);
    }
  };

  const handleUnfollowDaily = async () => {
    if (!activeFollowForDraft || followBusy) return;
    setFollowBusy(true);
    setFollowModalError(null);
    try {
      const depTimeStr = activeFollowForDraft.depTimeStr;
      await unfollowDailyBusTime(activeFollowForDraft.id);
      setDailyFollows(getDailyBusFollows());
      showAppToast(`${depTimeStr}発の通知を解除しました`);
      setFollowDraft(null);
    } finally {
      setFollowBusy(false);
    }
  };

  const dayLabel =
    dayType === 'weekday' ? '平日' : dayType === 'saturday' ? '土曜' : '休日';
  const isEstimatedSchedule = route.scheduleAccuracy !== 'official';
  const hasTimetableData =
    effectiveWeekdayTimes.length > 0 ||
    effectiveSaturdayTimes.length > 0 ||
    effectiveHolidayTimes.length > 0;
  const isStationWalk = route.routeKind === 'station_walk';
  const compactFare = route.fareLabel.split('（')[0];

  const followedRouteIds = new Set(dailyFollows.map((f) => f.routeId));

  return (
    <div className="space-y-5">
      {/* Clean Minimal Pill Route & Bus Stop Selector */}
      {states.length > 1 && (
        <div className="relative -mx-4">
          <div
            role="tablist"
            aria-label="路線・乗り場を選択"
            className="px-4 py-0.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
          >
            {states.map((st) => {
              const active = st.route.id === activeState.route.id;
              const hasFollow = followedRouteIds.has(st.route.id);
              const stops = splitRouteStopsLabel(st.route.routeName);
              const compactLabel = buildCompactRouteTabLabel(st.route.routeName);

              return (
                <button
                  key={st.route.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={(e) => {
                    setSelectedRouteId(st.route.id);
                    setExpandedAllHours(false);
                    e.currentTarget.scrollIntoView?.({
                      behavior: 'smooth',
                      inline: 'center',
                      block: 'nearest',
                    });
                  }}
                  className={`shrink-0 h-9 px-3.5 rounded-full text-[13px] tracking-[-0.015em] whitespace-nowrap inline-flex items-center gap-1.5 transition-colors kn-press ${
                    active
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)] font-bold shadow-[var(--kn-shadow-xs)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] font-semibold hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {stops ? (
                    <span className="inline-flex items-center gap-1">
                      <span>{stops.from}</span>
                      <span
                        aria-hidden="true"
                        className={`text-[11px] font-normal ${active ? 'opacity-60' : 'text-[var(--kn-text-muted)]'}`}
                      >
                        ⇔
                      </span>
                      <span>{stops.to}</span>
                    </span>
                  ) : (
                    <span>{compactLabel}</span>
                  )}
                  {hasFollow && (
                    <span
                      aria-label="毎日通知設定中"
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        active ? 'bg-[var(--kn-brand-ink)]' : 'bg-[var(--kn-brand)]'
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

      {/* Clean Route Header + Compact Segmented Direction Switch */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h3 className="text-[16px] font-extrabold text-[var(--kn-text-primary)] leading-snug tracking-[-0.02em]">
            <span>{effectiveOrigin}</span>
            <span aria-hidden="true" className="mx-1.5 text-[var(--kn-text-muted)] font-semibold">
              →
            </span>
            <span>{effectiveDestination}</span>
          </h3>
          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold leading-none ${
                isEstimatedSchedule
                  ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                  : 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
              }`}
            >
              {isEstimatedSchedule ? '目安ダイヤ' : '公式時刻表'}
            </span>
            <span className="font-num tabular-nums text-[12px] text-[var(--kn-text-muted)] truncate">
              {dayLabel} · 約{route.rideMinutes}分 · {compactFare}
            </span>
          </div>
        </div>
        {!isStationWalk && (
          <div
            role="group"
            aria-label="運行方向"
            className="shrink-0 p-0.5 rounded-full bg-[var(--kn-surface-subtle)] inline-flex items-center"
          >
            <button
              type="button"
              aria-pressed={direction === 'outbound'}
              onClick={() => {
                if (direction === 'outbound') return;
                setDirection('outbound');
                setExpandedAllHours(false);
              }}
              className={`h-7 px-2.5 rounded-full text-[12px] whitespace-nowrap transition-colors kn-press ${
                direction === 'outbound'
                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                  : 'text-[var(--kn-text-muted)] font-semibold hover:text-[var(--kn-text-secondary)]'
              }`}
            >
              往路
            </button>
            <button
              type="button"
              aria-pressed={direction === 'inbound'}
              onClick={() => {
                if (direction === 'inbound') return;
                setDirection('inbound');
                setExpandedAllHours(false);
              }}
              className={`h-7 px-2.5 rounded-full text-[12px] whitespace-nowrap transition-colors kn-press ${
                direction === 'inbound'
                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                  : 'text-[var(--kn-text-muted)] font-semibold hover:text-[var(--kn-text-secondary)]'
              }`}
            >
              復路
            </button>
          </div>
        )}
      </div>

      {/* Single Calm Hero Card (Next Bus + Inline Upcoming Row) */}
      {!hasTimetableData ? (
        <div className="kn-transit-blue-card rounded-[20px] px-5 py-4 space-y-1">
          <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
            {direction === 'inbound' ? '復路案内' : '運行案内'}
          </div>
          {effectiveServiceSummary && (
            <div className="text-[13px] font-bold text-[var(--kn-text-primary)] leading-snug">
              {effectiveServiceSummary}
            </div>
          )}
        </div>
      ) : isServiceEnded || !firstDep ? (
        <div className="kn-transit-blue-card rounded-[20px] px-5 py-4 flex items-center justify-between gap-3">
          <span className="text-[13px] font-semibold text-[var(--kn-text-secondary)]">
            {timetableMeta.usingWeekdayFallback
              ? '本日は運休ダイヤです'
              : '本日の運行は終了しました'}
          </span>
          <span className="text-[11px] font-medium text-[var(--kn-text-muted)] shrink-0 whitespace-nowrap">
            下の時刻表から通知設定
          </span>
        </div>
      ) : (
        (() => {
          const firstFollowed = routeDailyFollowMap.get(firstDep.timeStr) ?? null;
          const approachWindowSec = 1800;
          const showApproachBar = firstDep.waitSeconds <= approachWindowSec;
          const approachPct = showApproachBar
            ? Math.min(100, Math.max(4, Math.round(((approachWindowSec - firstDep.waitSeconds) / approachWindowSec) * 100)))
            : 0;
          const isImminent = firstDep.waitSeconds <= 180;
          return (
            <div className="kn-transit-blue-card rounded-[20px] px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 animate-pulse ${
                      isImminent ? 'bg-[var(--kn-status-danger)]' : 'bg-[var(--kn-brand)]'
                    }`}
                  />
                  <span>次の発車</span>
                </span>
                <span
                  aria-live="off"
                  className={`font-num tabular-nums text-[15px] font-extrabold whitespace-nowrap ${
                    isImminent ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-brand)]'
                  }`}
                >
                  {formatShuttleWait(firstDep.waitSeconds, true)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 mt-1.5">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-num tabular-nums text-[34px] font-extrabold text-[var(--kn-text-primary)] leading-none tracking-tight">
                    {firstDep.timeStr}
                  </span>
                  <span className="font-num tabular-nums text-[12px] font-medium text-[var(--kn-text-muted)] whitespace-nowrap">
                    {firstDep.arrivalTimeStr}着
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openBusTimeFollowPopup(firstDep.timeStr, firstDep.arrivalTimeStr)}
                  aria-label={`${firstDep.timeStr}発の毎日通知を設定`}
                  className={`shrink-0 h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[12px] font-bold whitespace-nowrap transition-colors kn-press ${
                    firstFollowed
                      ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  <AppIcon name="bell" className="w-3.5 h-3.5 shrink-0" />
                  <span>{firstFollowed ? '通知中' : '通知'}</span>
                </button>
              </div>

              {showApproachBar && (
                <div
                  aria-hidden="true"
                  className="mt-3 h-1 w-full rounded-full bg-[var(--kn-border-subtle)] overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-700 ease-out ${
                      isImminent ? 'bg-[var(--kn-status-danger)]' : 'bg-[var(--kn-brand)]'
                    }`}
                    style={{ width: `${approachPct}%` }}
                  />
                </div>
              )}

              {followDeps.length > 0 && (
                <div className="grid grid-cols-3 divide-x divide-[var(--kn-border-subtle)] border-t border-[var(--kn-border-subtle)] mt-3.5 pt-3 -mx-1">
                  {followDeps.map((dep) => {
                    const isFollowed = routeDailyFollowMap.has(dep.timeStr);
                    return (
                      <button
                        key={dep.timeStr}
                        type="button"
                        onClick={() => openBusTimeFollowPopup(dep.timeStr, dep.arrivalTimeStr)}
                        aria-label={`${dep.timeStr}発の毎日通知を設定`}
                        className="px-1 py-0.5 text-center rounded-lg hover:bg-[var(--kn-surface)] transition-colors kn-press"
                      >
                        <div className="inline-flex items-center justify-center gap-1 font-num tabular-nums text-[14px] font-bold text-[var(--kn-text-primary)] leading-tight">
                          <span>{dep.timeStr}</span>
                          {isFollowed && (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] shrink-0"
                            />
                          )}
                        </div>
                        <div className="font-num tabular-nums text-[11px] font-medium text-[var(--kn-text-muted)] mt-0.5 whitespace-nowrap">
                          {formatShuttleWait(dep.waitSeconds, false)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* Active Alarms (Compact inline strip only when 1+ alarms exist) */}
      {routeDailyFollows.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--kn-brand)] shrink-0">
            <AppIcon name="bell" className="w-3.5 h-3.5" />
            <span>通知中</span>
          </span>
          {routeDailyFollows.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => openBusTimeFollowPopup(f.depTimeStr, f.arrivalTimeStr)}
              className="font-num tabular-nums inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--kn-badge-blue-bg)] text-[12px] font-bold text-[var(--kn-badge-blue-ink)] whitespace-nowrap kn-press"
            >
              <span>{f.depTimeStr}</span>
              <span className="text-[11px] font-medium opacity-75">
                {f.leadMinutes === 0 ? '定刻' : `${f.leadMinutes}分前`}
              </span>
            </button>
          ))}
        </div>
      )}


      {/* Clean Classic Japanese Timetable (Hour rows on pure white, zero gray-box clutter) */}
      {timetableMeta.hours.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[14px] font-extrabold text-[var(--kn-text-primary)]">
                時刻表
              </span>
              {timetableMeta.usingWeekdayFallback && (
                <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
                  平日ダイヤ
                </span>
              )}
            </div>
            <span className="text-[11px] text-[var(--kn-text-muted)] whitespace-nowrap">
              タップで毎日通知
            </span>
          </div>

          <div className="divide-y divide-[var(--kn-border-subtle)] border-t border-b border-[var(--kn-border-subtle)]">
            {visibleHours.map((hr) => {
              const list = timetableMeta.byHour.get(hr) ?? [];
              const isCurrentHr = !timetableMeta.usingWeekdayFallback && hr === currentHour;
              return (
                <div key={hr} className="py-2.5 flex items-start gap-3">
                  <div
                    className={`w-9 shrink-0 pt-1 font-num tabular-nums text-[13px] leading-none ${
                      isCurrentHr
                        ? 'font-extrabold text-[var(--kn-text-primary)]'
                        : 'font-semibold text-[var(--kn-text-muted)]'
                    }`}
                  >
                    {hr}時
                  </div>
                  <div className="flex-1 min-w-0 flex flex-wrap gap-1">
                    {list.map((t) => {
                      const minuteStr = t.slice(3, 5);
                      const depMins = parseHhmmToMinutes(t);
                      const isPast =
                        !timetableMeta.usingWeekdayFallback &&
                        depMins >= 0 &&
                        depMins * 60 < jstNowSeconds;
                      const isNext = firstDep?.timeStr === t;
                      const isFollowed = routeDailyFollowMap.has(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => openBusTimeFollowPopup(t)}
                          aria-label={`${t}発の毎日通知を設定`}
                          className={`min-w-[36px] h-8 px-2 rounded-lg font-num tabular-nums text-[14px] inline-flex items-center justify-center gap-0.5 transition-colors kn-press ${
                            isFollowed
                              ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold'
                              : isNext
                                ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-brand)] font-extrabold'
                                : isPast
                                  ? 'text-[var(--kn-text-muted)] opacity-50 font-medium hover:bg-[var(--kn-surface-subtle)]'
                                  : 'text-[var(--kn-text-primary)] font-semibold hover:bg-[var(--kn-surface-subtle)]'
                          }`}
                        >
                          <span>{minuteStr}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {timetableMeta.hours.length > 3 && (
            <button
              type="button"
              onClick={() => setExpandedAllHours((prev) => !prev)}
              className="w-full py-2 text-center text-[12px] font-semibold text-[var(--kn-link)] hover:opacity-80 kn-press"
            >
              {hasHiddenHours
                ? `全時間帯を見る（${timetableMeta.hours[0]}時〜${timetableMeta.hours[timetableMeta.hours.length - 1]}時）`
                : '現在の時間帯に戻す'}
            </button>
          )}
        </div>
      )}

      <BusTimeFollowModal
        draft={followDraft}
        existingFollow={activeFollowForDraft}
        busy={followBusy}
        errorMessage={followModalError}
        onCancel={() => {
          if (!followBusy) {
            setFollowDraft(null);
            setFollowModalError(null);
          }
        }}
        onConfirmFollow={handleConfirmDailyFollow}
        onUnfollow={handleUnfollowDaily}
      />

      <div className="space-y-1.5 pt-1">
        <p className="text-[11px] text-[var(--kn-text-muted)] leading-relaxed">
          {effectiveNote}
        </p>
        {effectiveOfficialUrl && (
          <a
            href={effectiveOfficialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--kn-link)] hover:opacity-80 kn-press"
          >
            <span>公式時刻表を見る ↗</span>
          </a>
        )}
      </div>
    </div>
  );
}
