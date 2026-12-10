import { FALLBACK_PERIOD_START_TIMES } from '@/data/constants';
import { getCourseSpanPeriods } from '@/lib/timetableSpan';
import type { TimetableCourse } from '@/types/komanavi';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_CHARS_JST = ['月', '火', '水', '木', '金', '土', '日'] as const;
const DEFAULT_PERIOD_DURATION_MIN = 90;

export interface JstClockSnapshot {
  /** 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun */
  dayIndex: number;
  dayChar: (typeof DAY_CHARS_JST)[number];
  hour: number;
  minute: number;
  minuteOfDay: number;
  timeLabel: string;
}

export interface PeriodTimeWindow {
  startMin: number;
  endMin: number;
  startLabel: string;
  endLabel: string;
}

export type LiveTimetableMode =
  | 'empty'
  | 'in_progress'
  | 'upcoming_today'
  | 'upcoming_week';

export interface LiveTimetableStatus {
  jst: JstClockSnapshot;
  mode: LiveTimetableMode;
  course: TimetableCourse | null;
  activePeriodNum: number | null;
  badgeText: string;
  countdownText: string | null;
  window: PeriodTimeWindow | null;
}

/** Converts UTC epoch ms into an exact Asia/Tokyo (UTC+9) weekday + minute-of-day snapshot. */
export function getJstClockSnapshot(nowMs: number = Date.now()): JstClockSnapshot {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const jst = new Date(safeMs + JST_OFFSET_MS);
  const jsDay = jst.getUTCDay(); // 0=Sun..6=Sat
  const dayIndex = (jsDay + 6) % 7; // 0=Mon..5=Sat, 6=Sun
  const hour = jst.getUTCHours();
  const minute = jst.getUTCMinutes();
  return {
    dayIndex,
    dayChar: DAY_CHARS_JST[dayIndex] ?? '月',
    hour,
    minute,
    minuteOfDay: hour * 60 + minute,
    timeLabel: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/** Parses "HH:MM" into minutes since 00:00, returning null on invalid input. */
export function parseHhMmMinutes(hhmm: string | undefined | null): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

function formatMinutesAsHhMm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.trunc(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Resolves start/end minute bounds for a course (supporting multi-period spanPeriods). */
export function resolveCoursePeriodTimeWindow(
  period: number,
  spanPeriods: number,
  classHours?: ReadonlyArray<readonly [string, string]> | null
): PeriodTimeWindow | null {
  const safePeriod = Math.max(1, Math.trunc(period || 1));
  const span = Math.max(1, Math.trunc(spanPeriods || 1));
  const endPeriod = safePeriod + span - 1;

  const rawStart = classHours?.[safePeriod - 1]?.[0] ?? FALLBACK_PERIOD_START_TIMES[safePeriod] ?? null;
  const startMin = parseHhMmMinutes(rawStart);
  if (startMin === null) return null;

  const rawEnd = classHours?.[endPeriod - 1]?.[1] ?? null;
  const parsedEnd = parseHhMmMinutes(rawEnd);
  const endMin =
    parsedEnd !== null && parsedEnd > startMin
      ? parsedEnd
      : startMin + DEFAULT_PERIOD_DURATION_MIN * span + Math.max(0, span - 1) * 10;

  return {
    startMin,
    endMin,
    startLabel: formatMinutesAsHhMm(startMin),
    endLabel: formatMinutesAsHhMm(endMin),
  };
}

/**
 * Resolves the active ("授業中") or next upcoming ("次の授業") class in real-time JST,
 * scanning today's remaining periods first and wrapping chronologically across the week.
 */
export function resolveLiveTimetableStatus(params: {
  courses: readonly TimetableCourse[];
  classHours?: ReadonlyArray<readonly [string, string]> | null;
  nowMs?: number;
  totalPeriods?: number;
}): LiveTimetableStatus {
  const jst = getJstClockSnapshot(params.nowMs);
  const maxPeriods = Math.max(6, Math.trunc(params.totalPeriods ?? 6));

  let activePeriodNum: number | null = null;
  if (jst.dayIndex <= 5) {
    for (let p = 1; p <= maxPeriods; p += 1) {
      const win = resolveCoursePeriodTimeWindow(p, 1, params.classHours);
      if (win && jst.minuteOfDay >= win.startMin && jst.minuteOfDay < win.endMin) {
        activePeriodNum = p;
        break;
      }
    }
  }

  const allCourses = params.courses;
  if (allCourses.length === 0) {
    return {
      jst,
      mode: 'empty',
      course: null,
      activePeriodNum,
      badgeText: '次の授業',
      countdownText: null,
      window: null,
    };
  }

  const nonCancelled = allCourses.filter((c) => c.status !== 'cancelled');
  const pool = (nonCancelled.length > 0 ? nonCancelled : allCourses)
    .slice()
    .sort((a, b) => a.day - b.day || a.period - b.period);

  if (jst.dayIndex <= 5) {
    const todayCourses = pool.filter((c) => c.day === jst.dayIndex);

    // 1. Check if any enrolled course today is currently in progress right now
    for (const c of todayCourses) {
      const win = resolveCoursePeriodTimeWindow(c.period, getCourseSpanPeriods(c), params.classHours);
      if (win && jst.minuteOfDay >= win.startMin && jst.minuteOfDay < win.endMin) {
        const remainMin = Math.max(1, win.endMin - jst.minuteOfDay);
        return {
          jst,
          mode: 'in_progress',
          course: c,
          activePeriodNum: activePeriodNum ?? c.period,
          badgeText: '授業中',
          countdownText: `残り${remainMin}分`,
          window: win,
        };
      }
    }

    // 2. Check for the next upcoming course later today
    for (const c of todayCourses) {
      const win = resolveCoursePeriodTimeWindow(c.period, getCourseSpanPeriods(c), params.classHours);
      if (win && win.startMin > jst.minuteOfDay) {
        const untilMin = win.startMin - jst.minuteOfDay;
        return {
          jst,
          mode: 'upcoming_today',
          course: c,
          activePeriodNum,
          badgeText: '次の授業',
          countdownText: untilMin <= 180 ? `あと${untilMin}分` : '今日',
          window: win,
        };
      }
    }
  }

  // 3. Scan forward day-by-day (tomorrow .. +7 days) for the chronologically next class
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidateDay = (jst.dayIndex + offset) % 7;
    if (candidateDay > 5) continue;
    const hit = pool.find((c) => c.day === candidateDay);
    if (hit) {
      const win = resolveCoursePeriodTimeWindow(hit.period, getCourseSpanPeriods(hit), params.classHours);
      const dayLabel = DAY_CHARS_JST[hit.day] ?? '月';
      return {
        jst,
        mode: 'upcoming_week',
        course: hit,
        activePeriodNum,
        badgeText: '次の授業',
        countdownText: offset === 1 ? '明日' : `${dayLabel}曜`,
        window: win,
      };
    }
  }

  const fallback = pool[0] ?? null;
  const fallbackWin = fallback
    ? resolveCoursePeriodTimeWindow(fallback.period, getCourseSpanPeriods(fallback), params.classHours)
    : null;
  return {
    jst,
    mode: fallback ? 'upcoming_week' : 'empty',
    course: fallback,
    activePeriodNum,
    badgeText: '次の授業',
    countdownText: fallback ? `${DAY_CHARS_JST[fallback.day] ?? '月'}曜` : null,
    window: fallbackWin,
  };
}
