'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  getNextShuttleDeparturesForUniversity,
  getShuttleScheduleRevision,
  type ShuttleDirection,
} from '@/lib/campusShuttleTimetable';
import {
  buildBusReminderKey,
  cancelBusDepartureReminder,
  computeBusDepartureTimingJst,
  getScheduledBusReminders,
  reconcileBusDepartureTimers,
  scheduleBusDepartureReminder,
  type BusReminderLeadMinutes,
  type ScheduledBusReminder,
} from '@/lib/busDepartureReminders';
import { syncRemoteShuttleSchedules } from '@/lib/shuttleScheduleSync';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import type { UniversityName } from '@/types/komanavi';

const REMINDER_LEAD_OPTIONS: readonly BusReminderLeadMinutes[] = [5, 10, 15];

interface ShuttleTimetablePanelProps {
  uni: UniversityName;
  campusName?: string;
}

function formatShuttleWait(waitMinutes: number): string {
  if (waitMinutes <= 1) return 'まもなく';
  if (waitMinutes < 60) return `あと${waitMinutes}分`;
  const hours = Math.floor(waitMinutes / 60);
  const mins = waitMinutes % 60;
  return mins === 0 ? `${hours}時間後` : `${hours}時間${mins}分後`;
}

function buildCompactRouteTabLabel(routeName: string): string {
  return routeName
    .replace(/（[^）]*）/g, '')
    .replace(/(?:シャトルバス|連絡バス|学内連絡バス|アクセスバス|循環バス|バス)$/g, '')
    .trim();
}

export function ShuttleTimetablePanel({ uni, campusName }: ShuttleTimetablePanelProps) {
  const nowMs = useChatClockTick(30_000);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [direction, setDirection] = useState<ShuttleDirection>('outbound');
  const [showFullSchedule, setShowFullSchedule] = useState(false);
  const [scheduleRevision, setScheduleRevision] = useState(() => getShuttleScheduleRevision());
  const [armedReminders, setArmedReminders] = useState<ScheduledBusReminder[]>(() =>
    getScheduledBusReminders()
  );
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<string | null>(null);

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
    setShowFullSchedule(false);
    setReminderFeedback(null);
  }, [uni, campusName]);

  useEffect(() => {
    setArmedReminders(getScheduledBusReminders(nowMs));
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
    remainingCount,
  } = activeState;
  const dayTimes =
    dayType === 'weekday'
      ? effectiveWeekdayTimes
      : dayType === 'saturday'
        ? effectiveSaturdayTimes
        : effectiveHolidayTimes;

  const firstDep = nextDepartures[0] ?? null;
  const followDeps = nextDepartures.slice(1, 4);
  const canArmFirstWithMinLead = Boolean(
    firstDep &&
      !('error' in computeBusDepartureTimingJst({ depTimeStr: firstDep.timeStr, leadMinutes: 5, nowMs }))
  );
  const reminderTargetDep =
    !firstDep
      ? null
      : canArmFirstWithMinLead
        ? firstDep
        : followDeps[0] ?? firstDep;
  const activeReminderKey = reminderTargetDep
    ? buildBusReminderKey(route.id, direction, reminderTargetDep.timeStr)
    : '';
  const activeReminder = armedReminders.find((item) => item.id === activeReminderKey) ?? null;

  const handleToggleBusReminder = async (leadMinutes: BusReminderLeadMinutes) => {
    if (!reminderTargetDep || reminderBusy) return;
    setReminderBusy(true);
    setReminderFeedback(null);
    try {
      if (activeReminder && activeReminder.leadMinutes === leadMinutes) {
        await cancelBusDepartureReminder(activeReminder.id);
        setArmedReminders(getScheduledBusReminders());
        setReminderFeedback('発車前通知を解除しました');
        return;
      }
      const res = await scheduleBusDepartureReminder({
        routeId: route.id,
        routeName: route.routeName,
        direction,
        origin: effectiveOrigin,
        destination: effectiveDestination,
        depTimeStr: reminderTargetDep.timeStr,
        arrivalTimeStr: reminderTargetDep.arrivalTimeStr,
        leadMinutes,
        scheduleAccuracy: route.scheduleAccuracy === 'official' ? 'official' : 'estimated',
      });
      setArmedReminders(getScheduledBusReminders());
      if (res.ok && res.reminder) {
        const triggerClock = new Date(res.reminder.triggerAtMs + 9 * 3600_000)
          .toISOString()
          .slice(11, 16);
        setReminderFeedback(`${triggerClock} に通知します（${reminderTargetDep.timeStr}発）`);
      } else if (res.reason === 'permission_denied') {
        setReminderFeedback('端末の設定で通知を許可してください');
      } else if (res.reason === 'too_soon' || res.reason === 'passed') {
        setReminderFeedback(`発車まで${leadMinutes}分未満のため設定できません`);
      } else {
        setReminderFeedback('この環境では通知を予約できませんでした');
      }
    } finally {
      setReminderBusy(false);
    }
  };

  const dayLabel = dayType === 'weekday' ? '平日ダイヤ' : dayType === 'saturday' ? '土曜ダイヤ' : '休日ダイヤ';
  const isEstimatedSchedule = route.scheduleAccuracy !== 'official';
  const hasTimetableData =
    effectiveWeekdayTimes.length > 0 ||
    effectiveSaturdayTimes.length > 0 ||
    effectiveHolidayTimes.length > 0;
  const isStationWalk = route.routeKind === 'station_walk';
  const routeKindLabel =
    route.routeKind === 'station_walk'
      ? '駅アクセス'
      : route.routeKind === 'public_bus'
        ? '路線バス'
        : '学内シャトル';

  return (
    <div className="pt-4 mt-1 border-t border-[var(--kn-border-subtle)] space-y-3.5">
      {states.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {states.map((st) => {
            const active = st.route.id === activeState.route.id;
            return (
              <button
                key={st.route.id}
                type="button"
                onClick={() => {
                  setSelectedRouteId(st.route.id);
                  setShowFullSchedule(false);
                  setReminderFeedback(null);
                }}
                className={`shrink-0 min-h-[36px] h-9 px-3.5 rounded-full text-[12px] font-semibold whitespace-nowrap transition-colors kn-press ${
                  active
                    ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                }`}
              >
                {buildCompactRouteTabLabel(st.route.routeName)}
              </button>
            );
          })}
        </div>
      )}

      {!isStationWalk && (
        <div className="grid grid-cols-2 gap-1 p-1 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
          <button
            type="button"
            onClick={() => {
              setDirection('outbound');
              setShowFullSchedule(false);
              setReminderFeedback(null);
            }}
            className={`min-h-[36px] h-9 rounded-lg text-[12px] font-bold transition-colors kn-press ${
              direction === 'outbound'
                ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                : 'text-[var(--kn-text-secondary)]'
            }`}
          >
            往路（大学行き）
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection('inbound');
              setShowFullSchedule(false);
              setReminderFeedback(null);
            }}
            className={`min-h-[36px] h-9 rounded-lg text-[12px] font-bold transition-colors kn-press ${
              direction === 'inbound'
                ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                : 'text-[var(--kn-text-secondary)]'
            }`}
          >
            復路（大学発）
          </button>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-secondary)]">
                {routeKindLabel}
              </span>
            </div>
            <div className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug mt-1">
              {route.routeName}
            </div>
            <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
              {effectiveOrigin} → {effectiveDestination}
            </div>
          </div>
          {hasTimetableData && (
            <span className="shrink-0 text-[11px] font-medium text-[var(--kn-text-muted)] pt-0.5">
              {isEstimatedSchedule ? `${dayLabel}（目安）` : dayLabel}
            </span>
          )}
        </div>

        {!hasTimetableData ? (
          <div className="rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] px-4 py-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
                {direction === 'inbound' ? '復路案内' : '運行案内'}
              </span>
              <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                約{route.rideMinutes}分 · {route.fareLabel}
              </span>
            </div>
            {effectiveServiceSummary && (
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] leading-snug">
                {effectiveServiceSummary}
              </div>
            )}
          </div>
        ) : isServiceEnded || !firstDep ? (
          <div className="rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] px-3.5 py-3 text-[12px] text-[var(--kn-text-secondary)] font-medium">
            {dayTimes.length === 0
              ? isEstimatedSchedule
                ? '本日は土曜・休日運休ダイヤ目安です。'
                : '本日は土曜・休日運休ダイヤです。'
              : isEstimatedSchedule
                ? '本日の運行目安は終了しました。'
                : '本日の運行は終了しました。'}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
                  {isEstimatedSchedule ? '次の発車予定（目安）' : '次の発車予定'}
                </div>
                <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                  <span className="font-num text-[28px] font-extrabold text-[var(--kn-text-primary)] leading-none tracking-tight">
                    {firstDep.timeStr}
                  </span>
                  <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                    → {firstDep.arrivalTimeStr}頃着
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-num text-[15px] font-bold text-[var(--kn-link)]">
                  {formatShuttleWait(firstDep.waitMinutes)}
                </div>
                <div className="font-num text-[11px] text-[var(--kn-text-muted)] mt-1">
                  約{route.rideMinutes}分 · {route.fareLabel}
                </div>
              </div>
            </div>

            {followDeps.length > 0 && (
              <div className="grid grid-cols-3 divide-x divide-[var(--kn-border-subtle)] rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] py-2">
                {followDeps.map((dep) => (
                  <div key={dep.timeStr} className="px-2 text-center">
                    <div className="font-num text-[14px] font-bold text-[var(--kn-text-primary)]">
                      {dep.timeStr}
                    </div>
                    <div className="font-num text-[11px] text-[var(--kn-text-muted)] mt-0.5">
                      {dep.arrivalTimeStr}着 · {formatShuttleWait(dep.waitMinutes)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {reminderTargetDep && (
              <div className="rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                      {firstDep && reminderTargetDep.timeStr !== firstDep.timeStr
                        ? `次便 ${reminderTargetDep.timeStr} の発車前通知`
                        : 'この便の発車前通知'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {REMINDER_LEAD_OPTIONS.map((lead) => {
                      const timing = computeBusDepartureTimingJst({
                        depTimeStr: reminderTargetDep.timeStr,
                        leadMinutes: lead,
                        nowMs,
                      });
                      const disabled = 'error' in timing || reminderBusy;
                      const isArmed = activeReminder?.leadMinutes === lead;
                      return (
                        <button
                          key={lead}
                          type="button"
                          disabled={disabled}
                          onClick={() => void handleToggleBusReminder(lead)}
                          className={`font-num min-h-[36px] min-w-[36px] px-2.5 inline-flex items-center justify-center rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                            isArmed
                              ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] kn-press'
                              : disabled
                                ? 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)] opacity-50 cursor-not-allowed'
                                : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] kn-press'
                          }`}
                        >
                          {lead}分前
                        </button>
                      );
                    })}
                  </div>
                </div>
                {(activeReminder || reminderFeedback) && (
                  <div className="font-num text-[11px] font-medium text-[var(--kn-link)]">
                    {reminderFeedback
                      ? reminderFeedback
                      : activeReminder
                        ? `${activeReminder.depTimeStr}発の${activeReminder.leadMinutes}分前に通知予定（再タップで解除）`
                        : null}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {hasTimetableData && (
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-num text-[var(--kn-text-muted)]">
              {remainingCount > 0 ? `本日の残り ${remainingCount}便` : '翌平日に運行再開'}
            </span>
            {dayTimes.length > 0 && (
              <button
                type="button"
                onClick={() => setShowFullSchedule((prev) => !prev)}
                className="min-h-[36px] px-1 -mr-1 inline-flex items-center font-semibold text-[var(--kn-brand)] shrink-0 whitespace-nowrap kn-press"
              >
                {showFullSchedule ? '時刻表を閉じる' : '全時刻表を見る ›'}
              </button>
            )}
          </div>
        )}

        {showFullSchedule && dayTimes.length > 0 && (
          <div className="pt-2.5 border-t border-[var(--kn-border-subtle)]">
            <div className="grid grid-cols-5 gap-1.5 font-num text-[11px] text-[var(--kn-text-primary)]">
              {dayTimes.map((t) => {
                const isNext = firstDep?.timeStr === t;
                return (
                  <span
                    key={t}
                    className={`text-center py-1.5 rounded-lg ${
                      isNext
                        ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {t}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <p className="text-[11px] text-[var(--kn-text-muted)] leading-relaxed">
          {effectiveNote}
        </p>

        {effectiveOfficialUrl && (
          <a
            href={effectiveOfficialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] inline-flex items-center gap-1 text-[12px] font-bold text-[var(--kn-link)] hover:opacity-80 kn-press"
          >
            <span>時刻表・接近情報を見る ↗</span>
          </a>
        )}
      </div>
    </div>
  );
}
