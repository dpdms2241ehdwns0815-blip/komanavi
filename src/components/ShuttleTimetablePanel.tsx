'use client';

import React, { useMemo, useState } from 'react';
import { getNextShuttleDeparturesForUniversity } from '@/lib/campusShuttleTimetable';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import type { UniversityName } from '@/types/komanavi';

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
  const [showFullSchedule, setShowFullSchedule] = useState(false);

  const states = useMemo(
    () =>
      getNextShuttleDeparturesForUniversity({
        uniOrId: uni,
        campusName,
        nowMs,
        limit: 4,
      }),
    [uni, campusName, nowMs]
  );

  const activeState = useMemo(
    () => states.find((s) => s.route.id === selectedRouteId) ?? states[0] ?? null,
    [states, selectedRouteId]
  );

  if (!activeState) return null;

  const { route, dayType, nextDepartures, isServiceEnded, remainingCount } = activeState;
  const dayTimes =
    dayType === 'weekday'
      ? route.weekdayTimes
      : dayType === 'saturday'
        ? route.saturdayTimes
        : route.holidayTimes ?? [];

  const firstDep = nextDepartures[0] ?? null;
  const followDeps = nextDepartures.slice(1, 4);
  const dayLabel = dayType === 'weekday' ? '平日ダイヤ' : dayType === 'saturday' ? '土曜ダイヤ' : '休日ダイヤ';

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
                onClick={() => setSelectedRouteId(st.route.id)}
                className={`shrink-0 h-8 px-3 rounded-full text-[12px] font-semibold ${
                  active
                    ? 'bg-[var(--kn-text-primary)] text-white'
                    : 'bg-[var(--kn-bg)] text-[var(--kn-text-secondary)]'
                }`}
              >
                {buildCompactRouteTabLabel(st.route.routeName)}
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug">
              {route.routeName}
            </div>
            <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
              {route.origin} → {route.destination}
            </div>
          </div>
          <span className="shrink-0 text-[11px] font-medium text-[var(--kn-text-muted)] pt-0.5">
            {dayLabel}
          </span>
        </div>

        {isServiceEnded || !firstDep ? (
          <div className="rounded-xl bg-[var(--kn-bg)] px-3.5 py-3 text-[12px] text-[var(--kn-text-secondary)] font-medium">
            {dayTimes.length === 0
              ? '本日は土曜・休日運休ダイヤ目安です。'
              : '本日の運行目安は終了しました。'}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="rounded-xl bg-[var(--kn-bg)] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
                  次の発車予定
                </div>
                <div className="font-num text-[28px] font-extrabold text-[var(--kn-text-primary)] leading-none tracking-tight mt-1">
                  {firstDep.timeStr}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-num text-[15px] font-bold text-[#2563EB]">
                  {formatShuttleWait(firstDep.waitMinutes)}
                </div>
                <div className="text-[11px] text-[var(--kn-text-muted)] mt-1">
                  約{route.rideMinutes}分 · {route.fareLabel}
                </div>
              </div>
            </div>

            {followDeps.length > 0 && (
              <div className="grid grid-cols-3 divide-x divide-[var(--kn-border-subtle)] rounded-xl bg-[var(--kn-bg)] py-2">
                {followDeps.map((dep) => (
                  <div key={dep.timeStr} className="px-2.5 text-center">
                    <div className="font-num text-[14px] font-bold text-[var(--kn-text-primary)]">
                      {dep.timeStr}
                    </div>
                    <div className="font-num text-[10px] text-[var(--kn-text-muted)] mt-0.5">
                      {formatShuttleWait(dep.waitMinutes)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-[var(--kn-text-muted)]">
            {remainingCount > 0 ? `本日の残り ${remainingCount}便` : '翌平日に運行再開'}
          </span>
          {dayTimes.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFullSchedule((prev) => !prev)}
              className="font-semibold text-[var(--kn-brand)] shrink-0"
            >
              {showFullSchedule ? '時刻表を閉じる' : '全時刻表を見る ›'}
            </button>
          )}
        </div>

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
                        ? 'bg-[#2563EB] text-white font-bold'
                        : 'bg-[var(--kn-bg)] text-[var(--kn-text-primary)]'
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
          {route.note}
        </p>
      </div>
    </div>
  );
}
