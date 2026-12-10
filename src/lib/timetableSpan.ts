import type { TimetableCourse } from '@/types/komanavi';

export const DEFAULT_TIMETABLE_VISIBLE_PERIODS = 6;
export const MAX_TIMETABLE_PERIOD = 14;
export const MAX_COURSE_SPAN_PERIODS = 4;

export interface SlotOccupantMatch<T> {
  course: T;
  isAnchor: boolean;
  spanPeriods: number;
}

/**
 * Returns the clamped consecutive period count (`1..4`) for a single timetable course.
 */
export function getCourseSpanPeriods(course: { period: number; spanPeriods?: number }): number {
  const raw = typeof course.spanPeriods === 'number' && Number.isFinite(course.spanPeriods)
    ? Math.trunc(course.spanPeriods)
    : 1;
  return Math.max(1, Math.min(MAX_COURSE_SPAN_PERIODS, raw));
}

/**
 * Lists every period number covered by a single course (`[period .. period + span - 1]`).
 */
export function getCourseCoveredPeriods(course: { period: number; spanPeriods?: number }): number[] {
  const start = Math.max(1, Math.trunc(course.period || 1));
  const span = getCourseSpanPeriods(course);
  const periods: number[] = [];
  for (let offset = 0; offset < span; offset++) {
    const p = start + offset;
    if (p <= MAX_TIMETABLE_PERIOD) {
      periods.push(p);
    }
  }
  return periods;
}

/**
 * Computes how many period rows should be shown in the timetable grid:
 * always at least 1~6限, expanding automatically if any course covers 7限 or later.
 */
export function computeVisiblePeriodCount(
  courses: readonly { period: number; spanPeriods?: number }[]
): number {
  let maxPeriod = DEFAULT_TIMETABLE_VISIBLE_PERIODS;
  for (const c of courses) {
    if (!Number.isFinite(c.period)) continue;
    const endPeriod = Math.trunc(c.period) + getCourseSpanPeriods(c) - 1;
    if (endPeriod > maxPeriod) {
      maxPeriod = endPeriod;
    }
  }
  return Math.min(MAX_TIMETABLE_PERIOD, maxPeriod);
}

/**
 * Finds the single course covering `(day, period)`, either as its anchor start slot
 * or as a continuation slot of a multi-period course (`spanPeriods > 1`).
 */
export function findCourseCoveringSlot<T extends { day: number; period: number; spanPeriods?: number }>(
  courses: readonly T[],
  day: number,
  period: number
): SlotOccupantMatch<T> | null {
  for (const course of courses) {
    if (course.day !== day) continue;
    const span = getCourseSpanPeriods(course);
    if (period >= course.period && period < course.period + span) {
      return {
        course,
        isAnchor: period === course.period,
        spanPeriods: span,
      };
    }
  }
  return null;
}

/**
 * Checks whether two courses occupy any overlapping `(day, period)` slot.
 */
export function courseSlotsOverlap(
  a: { day: number; period: number; spanPeriods?: number },
  b: { day: number; period: number; spanPeriods?: number }
): boolean {
  if (a.day !== b.day) return false;
  const aStart = a.period;
  const aEnd = a.period + getCourseSpanPeriods(a) - 1;
  const bStart = b.period;
  const bEnd = b.period + getCourseSpanPeriods(b) - 1;
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Formats a concise Japanese period range label (e.g. `1限` or `1〜2限`).
 */
export function formatCoursePeriodLabel(course: { period: number; spanPeriods?: number }): string {
  const span = getCourseSpanPeriods(course);
  if (span <= 1) return `${course.period}限`;
  return `${course.period}〜${course.period + span - 1}限`;
}

/**
 * Collapses consecutive identical timetable slot rows (e.g. loaded from flat DB `timetable_items`)
 * back into one single logical `TimetableCourse` with `spanPeriods` and `remoteSlotIds`.
 */
export function collapseConsecutiveTimetableCourses(courses: readonly TimetableCourse[]): TimetableCourse[] {
  const sorted = [...courses].sort((a, b) => a.day - b.day || a.period - b.period);
  const collapsed: TimetableCourse[] = [];

  for (const c of sorted) {
    const span = getCourseSpanPeriods(c);
    const prev = collapsed[collapsed.length - 1];
    const prevSpan = prev ? getCourseSpanPeriods(prev) : 0;
    const isConsecutiveDuplicate =
      prev &&
      prev.day === c.day &&
      c.period === prev.period + prevSpan &&
      prev.name.trim() === c.name.trim() &&
      prev.prof.trim() === c.prof.trim() &&
      prev.room.trim() === c.room.trim() &&
      prev.colorIdx === c.colorIdx &&
      (prev.status ?? 'normal') === (c.status ?? 'normal');

    if (isConsecutiveDuplicate) {
      const nextSpan = Math.min(MAX_COURSE_SPAN_PERIODS, prevSpan + span);
      const prevIds = prev.remoteSlotIds ?? [prev.id];
      const nextIds = c.remoteSlotIds ?? [c.id];
      prev.spanPeriods = nextSpan;
      prev.remoteSlotIds = [...prevIds, ...nextIds];
    } else {
      collapsed.push({
        ...c,
        ...(span > 1 ? { spanPeriods: span } : {}),
      });
    }
  }

  return collapsed;
}
