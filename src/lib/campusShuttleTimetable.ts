import { getUniversityMeta } from '@/data/universities';
import { EXTRA_40_UNIVERSITY_BUS_ROUTES } from '@/data/universityBusRoutes40';
import { UNI_SHUTTLE_ROUTES, parseMinutes } from '@/lib/campusShuttleData';
import type { ShuttleReturnTripSpec, ShuttleRouteSchedule, ShuttleScheduleAccuracy } from '@/lib/campusShuttleData';

export { buildIntervalTimes, mergeSortedTimes, shiftTimesByMinutes } from '@/lib/campusShuttleData';
export type { ShuttleReturnTripSpec, ShuttleRouteSchedule, ShuttleScheduleAccuracy } from '@/lib/campusShuttleData';

export type ShuttleDayType = 'weekday' | 'saturday' | 'holiday';
export type ShuttleDirection = 'outbound' | 'inbound';
export interface ShuttleDepartureItem {
  timeStr: string;
  arrivalTimeStr: string;
  waitMinutes: number;
  waitSeconds: number;
}

/**
 * Formats remaining wait seconds until departure for real-time countdown displays.
 * - `showSeconds: true` (hero card): ticks down every second (`あと12分34秒` -> `あと45秒` -> `まもなく`).
 * - `showSeconds: false` (compact cards): smooth minute-precision (`あと12分` -> `まもなく`).
 */
export function formatShuttleCountdown(
  waitSeconds: number,
  options?: { showSeconds?: boolean }
): string {
  const safeSec = Math.max(0, Math.floor(waitSeconds));
  const showSeconds = options?.showSeconds ?? false;
  if (showSeconds) {
    if (safeSec <= 15) return 'まもなく';
    if (safeSec < 60) return `あと${safeSec}秒`;
    if (safeSec < 3600) {
      const mins = Math.floor(safeSec / 60);
      const secs = safeSec % 60;
      return `あと${mins}分${String(secs).padStart(2, '0')}秒`;
    }
    const hours = Math.floor(safeSec / 3600);
    const mins = Math.floor((safeSec % 3600) / 60);
    return mins === 0 ? `あと${hours}時間` : `あと${hours}時間${mins}分`;
  }
  if (safeSec <= 59) return 'まもなく';
  const waitMins = Math.ceil(safeSec / 60);
  if (waitMins < 60) return `あと${waitMins}分`;
  const hours = Math.floor(waitMins / 60);
  const mins = waitMins % 60;
  return mins === 0 ? `${hours}時間後` : `${hours}時間${mins}分`;
}

export interface ShuttleRouteLiveState {
  route: ShuttleRouteSchedule;
  direction: ShuttleDirection;
  effectiveOrigin: string;
  effectiveDestination: string;
  effectiveServiceSummary?: string;
  effectiveNote: string;
  effectiveOfficialUrl?: string;
  effectiveWeekdayTimes: string[];
  effectiveSaturdayTimes: string[];
  effectiveHolidayTimes: string[];
  dayType: ShuttleDayType;
  scheduleLabel: string;
  nextDepartures: ShuttleDepartureItem[];
  isServiceEnded: boolean;
  remainingCount: number;
}

export function formatArrivalClock(departureHhmm: string, rideMinutes: number): string {
  const depMins = parseMinutes(departureHhmm);
  if (depMins < 0 || !Number.isFinite(rideMinutes) || rideMinutes <= 0) return departureHhmm;
  const arr = (depMins + Math.round(rideMinutes)) % 1440;
  const hh = String(Math.floor(arr / 60)).padStart(2, '0');
  const mm = String(arr % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function resolveRouteViewForDirection(
  route: ShuttleRouteSchedule,
  direction: ShuttleDirection
) {
  if (direction === 'outbound') {
    return {
      origin: route.origin,
      destination: route.destination,
      serviceSummary: route.serviceSummary,
      note: route.note,
      officialUrl: route.officialUrl,
      weekdayTimes: route.weekdayTimes,
      saturdayTimes: route.saturdayTimes,
      holidayTimes: route.holidayTimes ?? [],
    };
  }
  const ret = route.returnTrip;
  const retWeek = ret?.weekdayTimes ?? [];
  const retSat = ret?.saturdayTimes ?? [];
  const retHol = ret?.holidayTimes ?? [];
  const hasExplicitReturnTimes = retWeek.length > 0 || retSat.length > 0 || retHol.length > 0;
  return {
    origin: ret?.origin ?? route.destination,
    destination: ret?.destination ?? route.origin,
    serviceSummary:
      ret?.serviceSummary ??
      (hasExplicitReturnTimes
        ? route.serviceSummary
        : '大学発（復路）の時刻表はバス停または公式運行情報からご確認ください'),
    note: ret?.note ?? route.note,
    officialUrl: ret?.officialUrl ?? route.officialUrl,
    weekdayTimes: retWeek,
    saturdayTimes: retSat,
    holidayTimes: retHol,
  };
}

export function getJstShuttleDayContext(nowMs: number = Date.now()): {
  dayType: ShuttleDayType;
  minutesNow: number;
  secondsNow: number;
  scheduleLabel: string;
} {
  const jst = new Date(nowMs + 9 * 3600_000);
  const dow = jst.getUTCDay();
  const minutesNow = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  const secondsNow = minutesNow * 60 + jst.getUTCSeconds();
  if (dow === 0) {
    return { dayType: 'holiday', minutesNow, secondsNow, scheduleLabel: '日曜・祝日ダイヤ目安' };
  }
  if (dow === 6) {
    return { dayType: 'saturday', minutesNow, secondsNow, scheduleLabel: '土曜ダイヤ目安' };
  }
  return { dayType: 'weekday', minutesNow, secondsNow, scheduleLabel: '平日ダイヤ目安' };
}

export interface ShuttleRemoteCatalogRoutePatch {
  scheduleAccuracy?: ShuttleScheduleAccuracy;
  rideMinutes?: number;
  serviceSummary?: string;
  note?: string;
  officialUrl?: string;
  weekdayTimes?: string[];
  saturdayTimes?: string[];
  holidayTimes?: string[];
  returnTrip?: ShuttleReturnTripSpec;
}

export interface ShuttleRemoteCatalogV1 {
  schemaVersion: 1;
  updatedAt: string;
  routes: Record<string, ShuttleRemoteCatalogRoutePatch>;
}

let remoteRouteOverrides: Record<string, ShuttleRemoteCatalogRoutePatch> = {};
let remoteOverrideRevision = 0;

function sanitizeTimeList(list: unknown): string[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const cleaned = list
    .filter((v): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v.trim()))
    .map((v) => v.trim());
  return cleaned;
}

/** Applies monthly/remote bus schedule overrides in memory without modifying bundled baselines. */
export function applyRemoteShuttleOverrides(catalog: unknown): number {
  if (!catalog || typeof catalog !== 'object') return 0;
  const obj = catalog as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || !obj.routes || typeof obj.routes !== 'object') return 0;
  const next: Record<string, ShuttleRemoteCatalogRoutePatch> = {};
  for (const [routeId, rawPatch] of Object.entries(obj.routes as Record<string, unknown>)) {
    if (!routeId || !rawPatch || typeof rawPatch !== 'object') continue;
    const p = rawPatch as Record<string, unknown>;
    const patch: ShuttleRemoteCatalogRoutePatch = {};
    if (p.scheduleAccuracy === 'official' || p.scheduleAccuracy === 'estimated') {
      patch.scheduleAccuracy = p.scheduleAccuracy;
    }
    if (typeof p.rideMinutes === 'number' && Number.isFinite(p.rideMinutes) && p.rideMinutes > 0) {
      patch.rideMinutes = Math.round(p.rideMinutes);
    }
    if (typeof p.serviceSummary === 'string' && p.serviceSummary.trim()) {
      patch.serviceSummary = p.serviceSummary.trim();
    }
    if (typeof p.note === 'string' && p.note.trim()) {
      patch.note = p.note.trim();
    }
    if (typeof p.officialUrl === 'string' && /^https?:\/\//i.test(p.officialUrl.trim())) {
      patch.officialUrl = p.officialUrl.trim();
    }
    const wd = sanitizeTimeList(p.weekdayTimes);
    const sat = sanitizeTimeList(p.saturdayTimes);
    const hol = sanitizeTimeList(p.holidayTimes);
    if (wd) patch.weekdayTimes = wd;
    if (sat) patch.saturdayTimes = sat;
    if (hol) patch.holidayTimes = hol;
    if (p.returnTrip && typeof p.returnTrip === 'object') {
      const rt = p.returnTrip as Record<string, unknown>;
      const retPatch: ShuttleReturnTripSpec = {};
      if (typeof rt.origin === 'string' && rt.origin.trim()) retPatch.origin = rt.origin.trim();
      if (typeof rt.destination === 'string' && rt.destination.trim()) {
        retPatch.destination = rt.destination.trim();
      }
      if (typeof rt.serviceSummary === 'string' && rt.serviceSummary.trim()) {
        retPatch.serviceSummary = rt.serviceSummary.trim();
      }
      if (typeof rt.note === 'string' && rt.note.trim()) retPatch.note = rt.note.trim();
      if (typeof rt.officialUrl === 'string' && /^https?:\/\//i.test(rt.officialUrl.trim())) {
        retPatch.officialUrl = rt.officialUrl.trim();
      }
      const rwd = sanitizeTimeList(rt.weekdayTimes);
      const rsat = sanitizeTimeList(rt.saturdayTimes);
      const rhol = sanitizeTimeList(rt.holidayTimes);
      if (rwd) retPatch.weekdayTimes = rwd;
      if (rsat) retPatch.saturdayTimes = rsat;
      if (rhol) retPatch.holidayTimes = rhol;
      patch.returnTrip = retPatch;
    }
    if (Object.keys(patch).length > 0) {
      next[routeId] = patch;
    }
  }
  remoteRouteOverrides = next;
  remoteOverrideRevision += 1;
  return Object.keys(next).length;
}

export function clearRemoteShuttleOverrides(): void {
  remoteRouteOverrides = {};
  remoteOverrideRevision += 1;
}

export function getShuttleScheduleRevision(): number {
  return remoteOverrideRevision;
}

function mergeRouteWithOverride(route: ShuttleRouteSchedule): ShuttleRouteSchedule {
  const patch = remoteRouteOverrides[route.id];
  if (!patch) return route;
  return {
    ...route,
    scheduleAccuracy: patch.scheduleAccuracy ?? route.scheduleAccuracy,
    rideMinutes: patch.rideMinutes ?? route.rideMinutes,
    serviceSummary: patch.serviceSummary ?? route.serviceSummary,
    note: patch.note ?? route.note,
    officialUrl: patch.officialUrl ?? route.officialUrl,
    weekdayTimes: patch.weekdayTimes ?? route.weekdayTimes,
    saturdayTimes: patch.saturdayTimes ?? route.saturdayTimes,
    holidayTimes: patch.holidayTimes ?? route.holidayTimes,
    returnTrip: patch.returnTrip
      ? {
          ...(route.returnTrip ?? {}),
          ...patch.returnTrip,
        }
      : route.returnTrip,
  };
}

export function getShuttleRoutesForUniversity(uniOrId: string, campusName?: string): ShuttleRouteSchedule[] {
  const meta = getUniversityMeta(uniOrId);
  const uniId = meta.id;
  const baseRaw = UNI_SHUTTLE_ROUTES[uniId] ?? EXTRA_40_UNIVERSITY_BUS_ROUTES[uniId] ?? [];
  const raw = baseRaw.map(mergeRouteWithOverride);
  if (raw.length === 0) {
    const focusCampus =
      (campusName ? meta.campuses.find((c) => c.name === campusName) : undefined) ?? meta.campuses[0];
    const station =
      focusCampus?.station || focusCampus?.nearbyStations?.[0] || `${meta.shortName}最寄り駅`;
    const campusLabel = focusCampus?.name || meta.shortName;
    return [
      {
        id: `${uniId}_access_default`,
        campusTags: [campusLabel],
        routeKind: 'public_bus',
        routeName: `${station} ⇔ ${campusLabel}（アクセス案内）`,
        origin: station,
        destination: `${meta.shortName} ${campusLabel}`,
        rideMinutes: 12,
        fareLabel: '路線運賃・ICカード対応',
        serviceSummary: '最寄り駅・周辺路線バス・大学公式アクセスページで確認できます',
        note: '時刻表・運行状況は各バス会社または大学公式アクセスページをご確認ください。',
        weekdayTimes: [],
        saturdayTimes: [],
      },
    ];
  }

  if (!campusName) return raw;
  return [...raw].sort((a, b) => {
    const aMatch = a.campusTags.some((t) => campusName.includes(t) || t.includes(campusName)) ? 0 : 1;
    const bMatch = b.campusTags.some((t) => campusName.includes(t) || t.includes(campusName)) ? 0 : 1;
    return aMatch - bMatch;
  });
}

export function getNextShuttleDeparturesForUniversity(params: {
  uniOrId: string;
  campusName?: string;
  direction?: ShuttleDirection;
  nowMs?: number;
  limit?: number;
}): ShuttleRouteLiveState[] {
  const nowMs = params.nowMs ?? Date.now();
  const limit = params.limit ?? 3;
  const direction: ShuttleDirection = params.direction ?? 'outbound';
  const ctx = getJstShuttleDayContext(nowMs);
  const routes = getShuttleRoutesForUniversity(params.uniOrId, params.campusName);

  return routes.map((route) => {
    const view = resolveRouteViewForDirection(route, direction);
    const pool =
      ctx.dayType === 'weekday'
        ? view.weekdayTimes
        : ctx.dayType === 'saturday'
          ? view.saturdayTimes
          : view.holidayTimes;
    const upcoming = pool
      .map((timeStr) => ({ timeStr, mins: parseMinutes(timeStr) }))
      .filter((item) => item.mins >= 0 && item.mins * 60 >= ctx.secondsNow)
      .sort((a, b) => a.mins - b.mins);

    return {
      route,
      direction,
      effectiveOrigin: view.origin,
      effectiveDestination: view.destination,
      effectiveServiceSummary: view.serviceSummary,
      effectiveNote: view.note,
      effectiveOfficialUrl: view.officialUrl,
      effectiveWeekdayTimes: view.weekdayTimes,
      effectiveSaturdayTimes: view.saturdayTimes,
      effectiveHolidayTimes: view.holidayTimes,
      dayType: ctx.dayType,
      scheduleLabel: ctx.scheduleLabel,
      nextDepartures: upcoming.slice(0, limit).map((u) => {
        const waitSeconds = Math.max(0, u.mins * 60 - ctx.secondsNow);
        return {
          timeStr: u.timeStr,
          arrivalTimeStr: formatArrivalClock(u.timeStr, route.rideMinutes),
          waitMinutes: Math.max(0, Math.ceil(waitSeconds / 60)),
          waitSeconds,
        };
      }),
      isServiceEnded: pool.length === 0 || upcoming.length === 0,
      remainingCount: upcoming.length,
    };
  });
}
