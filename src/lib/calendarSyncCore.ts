import type { TimetableCourse } from '@/types/komanavi';

export type CalendarClassHours = readonly (readonly [start: string, end: string])[];

export interface CalendarSyncCourseInput
  extends Pick<TimetableCourse, 'id' | 'day' | 'period' | 'name' | 'room' | 'prof' | 'credits'> {
  spanPeriods?: number;
  examInfo?: string;
  status?: TimetableCourse['status'];
}

export interface CalendarSyncEventPayload {
  id: string;
  title: string;
  location: string;
  description: string;
  day: number;
  byDay: 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA';
  startPeriod: number;
  endPeriod: number;
  startTime: string;
  endTime: string;
  startMs: number;
  endMs: number;
  rrule: string;
  recurrenceCount: number;
  timezone: 'Asia/Tokyo';
}

export interface CalendarSyncRequestInput {
  uni: string;
  faculty?: string;
  semester?: string;
  planName: string;
  courses: readonly CalendarSyncCourseInput[];
  classHours?: CalendarClassHours;
  referenceDate?: Date;
}

export interface CalendarSyncLastState {
  syncedAtIso: string;
  syncedCount: number;
  planName: string;
  semester?: string;
  calendarName: string;
}

export interface CalendarSyncResult {
  ok: boolean;
  reason?: 'empty' | 'permission_denied' | 'error';
  syncedCount: number;
  platform: 'android' | 'ios' | 'web';
  calendarName: string;
  fallbackIcs?: boolean;
  message: string;
  lastSync?: CalendarSyncLastState;
}

export const DEDICATED_TIMETABLE_CALENDAR_NAME = 'KomaNavi 時間割';
export const CALENDAR_WEEKLY_COUNT = 15;
export const CALENDAR_TIMEZONE = 'Asia/Tokyo' as const;

const DAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Standard 90-minute Japanese university class period schedule fallback. */
export const DEFAULT_TIMETABLE_CLASS_HOURS: CalendarClassHours = [
  ['09:00', '10:30'],
  ['10:40', '12:10'],
  ['13:00', '14:30'],
  ['14:40', '16:10'],
  ['16:20', '17:50'],
  ['18:00', '19:30'],
  ['19:40', '21:10'],
];

/** Converts weekday index (`0=月` .. `5=土`) to RFC 5545 BYDAY token. */
export function weekdayIndexToByDay(day: number): (typeof DAY_CODES)[number] | null {
  if (!Number.isInteger(day) || day < 0 || day > 5) return null;
  return DAY_CODES[day];
}

function parseClockMinutes(clock: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function computeJstWeekdayTimestampMs(
  referenceDate: Date,
  dayIndex: number,
  clock: string
): number | null {
  const parsed = parseClockMinutes(clock);
  if (!parsed) return null;

  const jstRef = new Date(referenceDate.getTime() + JST_OFFSET_MS);
  const jstYear = jstRef.getUTCFullYear();
  const jstMonth = jstRef.getUTCMonth();
  const jstDayOfMonth = jstRef.getUTCDate();
  const jstSunZeroDay = jstRef.getUTCDay();
  const daysSinceMonday = (jstSunZeroDay + 6) % 7;

  return (
    Date.UTC(
      jstYear,
      jstMonth,
      jstDayOfMonth - daysSinceMonday + dayIndex,
      parsed.hour,
      parsed.minute,
      0,
      0
    ) - JST_OFFSET_MS
  );
}

interface NormalizedBlock {
  id: string;
  day: number;
  startPeriod: number;
  endPeriod: number;
  name: string;
  room: string;
  prof: string;
  credits: number;
  examInfo: string;
}

/**
 * Merges multi-period spans (`spanPeriods`) and consecutive identical-course slots on the same weekday
 * so 2-period seminars/labs register as a single continuous calendar block.
 */
export function mergeConsecutiveCalendarCourses(
  courses: readonly CalendarSyncCourseInput[],
  maxPeriods = 7
): NormalizedBlock[] {
  const valid: NormalizedBlock[] = [];
  for (const c of courses) {
    const cleanName = (c.name ?? '').trim();
    const byDay = weekdayIndexToByDay(c.day);
    if (!cleanName || !byDay || !Number.isInteger(c.period) || c.period < 1) {
      continue;
    }
    const rawSpan = typeof c.spanPeriods === 'number' && Number.isFinite(c.spanPeriods) ? Math.floor(c.spanPeriods) : 1;
    const span = Math.max(1, rawSpan);
    const startPeriod = Math.min(maxPeriods, c.period);
    const endPeriod = Math.min(maxPeriods, startPeriod + span - 1);
    valid.push({
      id: c.id,
      day: c.day,
      startPeriod,
      endPeriod,
      name: cleanName,
      room: (c.room ?? '').trim(),
      prof: (c.prof ?? '').trim(),
      credits: typeof c.credits === 'number' && Number.isFinite(c.credits) ? c.credits : 0,
      examInfo: (c.examInfo ?? '').trim(),
    });
  }

  valid.sort((a, b) => a.day - b.day || a.startPeriod - b.startPeriod || a.name.localeCompare(b.name));

  const merged: NormalizedBlock[] = [];
  for (const block of valid) {
    const prev = merged[merged.length - 1];
    const canMerge =
      prev &&
      prev.day === block.day &&
      prev.name === block.name &&
      prev.room === block.room &&
      prev.prof === block.prof &&
      block.startPeriod <= prev.endPeriod + 1;

    if (canMerge) {
      prev.endPeriod = Math.max(prev.endPeriod, block.endPeriod);
      prev.credits = Math.max(prev.credits, block.credits);
    } else {
      merged.push({ ...block });
    }
  }
  return merged;
}

/**
 * Converts active timetable courses into native-ready weekly recurring calendar events
 * using university-specific class period hours.
 */
export function buildCalendarSyncEvents(input: CalendarSyncRequestInput): CalendarSyncEventPayload[] {
  const hours = input.classHours && input.classHours.length > 0 ? input.classHours : DEFAULT_TIMETABLE_CLASS_HOURS;
  const blocks = mergeConsecutiveCalendarCourses(input.courses, hours.length);
  if (blocks.length === 0) return [];

  const refDate = input.referenceDate ?? new Date();
  const events: CalendarSyncEventPayload[] = [];

  for (const block of blocks) {
    const byDay = weekdayIndexToByDay(block.day);
    const startSlot = hours[block.startPeriod - 1];
    const endSlot = hours[block.endPeriod - 1];
    if (!byDay || !startSlot || !endSlot) continue;

    const startTime = startSlot[0];
    const endTime = endSlot[1];
    const startMs = computeJstWeekdayTimestampMs(refDate, block.day, startTime);
    const endMs = computeJstWeekdayTimestampMs(refDate, block.day, endTime);
    if (startMs === null || endMs === null || endMs <= startMs) continue;

    const descParts = [
      block.prof ? `担当教員: ${block.prof}` : '',
      block.credits > 0 ? `単位数: ${block.credits}単位` : '',
      `${input.uni}${input.semester ? ` · ${input.semester}` : ''} · Plan ${input.planName}`,
      block.examInfo ? `試験・評価: ${block.examInfo}` : '',
    ].filter(Boolean);

    events.push({
      id: block.id,
      title: block.name,
      location: block.room,
      description: descParts.join('\n'),
      day: block.day,
      byDay,
      startPeriod: block.startPeriod,
      endPeriod: block.endPeriod,
      startTime,
      endTime,
      startMs,
      endMs,
      rrule: `FREQ=WEEKLY;BYDAY=${byDay};COUNT=${CALENDAR_WEEKLY_COUNT}`,
      recurrenceCount: CALENDAR_WEEKLY_COUNT,
      timezone: CALENDAR_TIMEZONE,
    });
  }

  return events;
}

export interface CalendarSyncRuntimeDeps {
  isNativePlatform: () => boolean;
  getPlatform: () => 'android' | 'ios' | 'web';
  resolveClassHours: (uni: string, faculty?: string) => CalendarClassHours | undefined;
  syncNative: (payload: {
    calendarName: string;
    uni: string;
    semester?: string;
    planName: string;
    events: CalendarSyncEventPayload[];
  }) => Promise<{ syncedCount: number; calendarName?: string }>;
  exportWebIcs: (uni: string, courses: readonly CalendarSyncCourseInput[], hours: CalendarClassHours) => void;
  saveLastSyncState?: (state: CalendarSyncLastState) => void;
  now?: () => Date;
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  return (
    code === 'PERMISSION_DENIED' ||
    /permission\s*denied|not\s*authorized|denied/i.test(message)
  );
}

/**
 * Shared orchestration for one-tap timetable sync (empty guard, native CalendarSync plugin,
 * and safe .ics web fallback).
 */
export async function syncTimetableToDeviceCalendarWithDeps(
  input: CalendarSyncRequestInput,
  deps: CalendarSyncRuntimeDeps
): Promise<CalendarSyncResult> {
  const platform = deps.getPlatform();
  const hours = input.classHours ?? deps.resolveClassHours(input.uni, input.faculty) ?? DEFAULT_TIMETABLE_CLASS_HOURS;
  const referenceDate = input.referenceDate ?? deps.now?.() ?? new Date();
  const events = buildCalendarSyncEvents({
    ...input,
    classHours: hours,
    referenceDate,
  });

  if (events.length === 0) {
    return {
      ok: false,
      reason: 'empty',
      syncedCount: 0,
      platform,
      calendarName: DEDICATED_TIMETABLE_CALENDAR_NAME,
      message: '同期する授業がありません',
    };
  }

  if (!deps.isNativePlatform()) {
    deps.exportWebIcs(input.uni, input.courses, hours);
    const lastSync: CalendarSyncLastState = {
      syncedAtIso: referenceDate.toISOString(),
      syncedCount: events.length,
      planName: input.planName,
      semester: input.semester,
      calendarName: DEDICATED_TIMETABLE_CALENDAR_NAME,
    };
    deps.saveLastSyncState?.(lastSync);
    return {
      ok: true,
      syncedCount: events.length,
      platform: 'web',
      calendarName: DEDICATED_TIMETABLE_CALENDAR_NAME,
      fallbackIcs: true,
      message: `${events.length}件の時間割 .ics ファイルをダウンロードしました`,
      lastSync,
    };
  }

  try {
    const res = await deps.syncNative({
      calendarName: DEDICATED_TIMETABLE_CALENDAR_NAME,
      uni: input.uni,
      semester: input.semester,
      planName: input.planName,
      events,
    });
    const syncedCount = typeof res?.syncedCount === 'number' && res.syncedCount > 0 ? res.syncedCount : events.length;
    const calendarName = res?.calendarName?.trim() || DEDICATED_TIMETABLE_CALENDAR_NAME;
    const lastSync: CalendarSyncLastState = {
      syncedAtIso: referenceDate.toISOString(),
      syncedCount,
      planName: input.planName,
      semester: input.semester,
      calendarName,
    };
    deps.saveLastSyncState?.(lastSync);
    return {
      ok: true,
      syncedCount,
      platform,
      calendarName,
      message: `${syncedCount}件の授業をカレンダーに自動同期しました`,
      lastSync,
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return {
        ok: false,
        reason: 'permission_denied',
        syncedCount: 0,
        platform,
        calendarName: DEDICATED_TIMETABLE_CALENDAR_NAME,
        message: '端末のカレンダーアクセス権限を許可してください',
      };
    }
    return {
      ok: false,
      reason: 'error',
      syncedCount: 0,
      platform,
      calendarName: DEDICATED_TIMETABLE_CALENDAR_NAME,
      message: 'カレンダー同期に失敗しました。時間をおいて再度お試しください',
    };
  }
}
