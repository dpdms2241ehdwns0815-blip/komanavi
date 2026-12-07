import { getCurrentSemester } from '@/config/appMode';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

export type AttendanceStatus = 'safe' | 'warning' | 'danger';
export type TaskType = '課題' | 'テスト' | '発表' | 'その他';
export type TaskReminderOption = '24h' | '3h' | 'none';

export interface CourseAttendanceRecord {
  courseKey: string;
  present: number;
  late: number;
  absent: number;
  maxAbsences: number;
  latePerAbsence: number; // 3 when "3遅刻 = 1欠席" enabled, 0 when disabled
  updatedAt: string;
}

export interface AttendanceEvaluation {
  effectiveAbsences: number;
  maxAbsences: number;
  remainingAbsences: number;
  status: AttendanceStatus;
  badgeText: string;
  progressRatio: number;
}

export interface CourseTaskItem {
  id: string;
  courseKey: string;
  courseName: string;
  title: string;
  type: TaskType;
  dueAt: string; // ISO-8601 timestamp
  reminder: TaskReminderOption;
  completed: boolean;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDDayInfo {
  label: string;
  diffDays: number;
  isOverdue: boolean;
  isDueToday: boolean;
  isWithin7Days: boolean;
}

export interface CourseRoutineStore {
  version: 1;
  attendanceByCourse: Record<string, CourseAttendanceRecord>;
  tasks: CourseTaskItem[];
}

export const ROUTINE_STORAGE_PREFIX = 'komanavi_course_routine_v1';
export const MIN_MAX_ABSENCES = 2;
export const MAX_MAX_ABSENCES = 6;
export const DEFAULT_MAX_ABSENCES = 4;
export const DEFAULT_LATE_PER_ABSENCE = 3;

export function createEmptyCourseRoutineStore(): CourseRoutineStore {
  return {
    version: 1,
    attendanceByCourse: {},
    tasks: [],
  };
}

export function clampMaxAbsences(value?: number | null): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_MAX_ABSENCES;
  return Math.max(MIN_MAX_ABSENCES, Math.min(MAX_MAX_ABSENCES, Math.round(num)));
}

/**
 * Generates a stable course key across OCR timetable replacements and re-imports.
 * Uses normalized `courseCode` when available; falls back to course title + slot.
 */
export function buildCourseRoutineKey(
  course: Pick<TimetableCourse, 'id' | 'name' | 'day' | 'period' | 'courseCode'>,
  universityName: string
): string {
  const uniPart = universityName.trim().toLowerCase().replace(/\s+/g, '_');
  const code = course.courseCode?.trim().toUpperCase();
  if (code) {
    return `${uniPart}::code::${code}`;
  }
  const cleanName = course.name.trim().replace(/\s+/g, ' ');
  if (cleanName) {
    return `${uniPart}::slot::${cleanName}::${course.day}_${course.period}`;
  }
  return `${uniPart}::id::${course.id}`;
}

export function collectRetainedCourseKeys(
  plans: Partial<Record<PlanCode, readonly TimetableCourse[]>>,
  universityName: string
): Set<string> {
  const keys = new Set<string>();
  for (const planCode of ['A', 'B', 'C'] as const) {
    const list = plans[planCode] ?? [];
    for (const course of list) {
      keys.add(buildCourseRoutineKey(course, universityName));
    }
  }
  return keys;
}

/** Calculates effective absences including late-to-absence conversion. */
export function computeEffectiveAbsences(absent: number, late: number, latePerAbsence = DEFAULT_LATE_PER_ABSENCE): number {
  const cleanAbsent = Math.max(0, Math.floor(Number.isFinite(absent) ? absent : 0));
  const cleanLate = Math.max(0, Math.floor(Number.isFinite(late) ? late : 0));
  const converted = latePerAbsence > 0 ? Math.floor(cleanLate / latePerAbsence) : 0;
  return cleanAbsent + converted;
}

/** Evaluates remaining allowed absences and safe/warning/danger status for a course. */
export function evaluateAttendanceState(
  record: Pick<CourseAttendanceRecord, 'absent' | 'late' | 'maxAbsences' | 'latePerAbsence'>
): AttendanceEvaluation {
  const maxAbsences = clampMaxAbsences(record.maxAbsences);
  const effectiveAbsences = computeEffectiveAbsences(record.absent, record.late, record.latePerAbsence);
  const remainingAbsences = maxAbsences - effectiveAbsences;
  const status: AttendanceStatus =
    remainingAbsences <= 0 ? 'danger' : remainingAbsences === 1 ? 'warning' : 'safe';
  const badgeText =
    status === 'danger' ? '落単注意' : status === 'warning' ? 'あと1回' : `残り${remainingAbsences}回`;
  const progressRatio = Math.min(1, Math.max(0, effectiveAbsences / Math.max(1, maxAbsences)));

  return {
    effectiveAbsences,
    maxAbsences,
    remainingAbsences,
    status,
    badgeText,
    progressRatio,
  };
}

export interface AttendanceRiskTransition {
  shouldAlert: boolean;
  severity: 'warning' | 'danger' | null;
  sourceRef: string;
}

function attendanceStatusRank(status: AttendanceStatus): number {
  if (status === 'danger') return 2;
  if (status === 'warning') return 1;
  return 0;
}

/**
 * Checks whether an attendance update entered or worsened a warning/danger threshold.
 * Fires once per threshold crossing or added absence in warning/danger state; ignores improvements.
 */
export function shouldTriggerAttendanceRiskAlert(
  courseKey: string,
  prevEval: AttendanceEvaluation,
  nextEval: AttendanceEvaluation
): AttendanceRiskTransition {
  if (nextEval.status === 'safe') {
    return { shouldAlert: false, severity: null, sourceRef: '' };
  }
  const worsened =
    attendanceStatusRank(nextEval.status) > attendanceStatusRank(prevEval.status) ||
    nextEval.effectiveAbsences > prevEval.effectiveAbsences;
  if (!worsened) {
    return { shouldAlert: false, severity: null, sourceRef: '' };
  }
  return {
    shouldAlert: true,
    severity: nextEval.status,
    sourceRef: `attendance_risk_${courseKey}_${nextEval.status}_${nextEval.effectiveAbsences}`,
  };
}

export function createDefaultAttendanceRecord(
  course: Pick<TimetableCourse, 'id' | 'name' | 'day' | 'period' | 'courseCode' | 'absences' | 'maxAbsences'>,
  universityName: string
): CourseAttendanceRecord {
  return {
    courseKey: buildCourseRoutineKey(course, universityName),
    present: 0,
    late: 0,
    absent: Math.max(0, Math.floor(Number(course.absences) || 0)),
    maxAbsences: clampMaxAbsences(course.maxAbsences),
    latePerAbsence: DEFAULT_LATE_PER_ABSENCE,
    updatedAt: new Date().toISOString(),
  };
}

function getLocalCalendarDayEpoch(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

/** Computes D-Day badge label and calendar-day urgency relative to `now`. */
export function computeTaskDDay(dueAt: string, now: Date = new Date()): TaskDDayInfo {
  const dueDate = new Date(dueAt);
  if (Number.isNaN(dueDate.getTime())) {
    return {
      label: '期限未定',
      diffDays: 999,
      isOverdue: false,
      isDueToday: false,
      isWithin7Days: false,
    };
  }

  const diffDays = getLocalCalendarDayEpoch(dueDate) - getLocalCalendarDayEpoch(now);
  const isOverdue = dueDate.getTime() < now.getTime();
  if (isOverdue) {
    return {
      label: '期限切れ',
      diffDays,
      isOverdue: true,
      isDueToday: diffDays === 0,
      isWithin7Days: false,
    };
  }
  if (diffDays === 0) {
    return {
      label: '今日締切',
      diffDays: 0,
      isOverdue: false,
      isDueToday: true,
      isWithin7Days: true,
    };
  }
  if (diffDays === 1) {
    return {
      label: 'あと1日',
      diffDays: 1,
      isOverdue: false,
      isDueToday: false,
      isWithin7Days: true,
    };
  }
  return {
    label: `あと${diffDays}日`,
    diffDays,
    isOverdue: false,
    isDueToday: false,
    isWithin7Days: diffDays <= 7,
  };
}

/** Sorts incomplete tasks first by nearest due date, followed by completed tasks. */
export function sortCourseTasks(tasks: readonly CourseTaskItem[]): CourseTaskItem[] {
  return [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const aTime = new Date(a.dueAt).getTime();
    const bTime = new Date(b.dueAt).getTime();
    const aValid = Number.isFinite(aTime);
    const bValid = Number.isFinite(bTime);
    if (aValid && bValid && aTime !== bTime) return aTime - bTime;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/** Counts incomplete tasks due within 7 days (0..7 calendar days) for timetable grid badges. */
export function countUpcomingTasksWithin7Days(
  tasks: readonly CourseTaskItem[],
  courseKey: string,
  now: Date = new Date()
): number {
  let count = 0;
  for (const task of tasks) {
    if (task.courseKey !== courseKey || task.completed) continue;
    const dday = computeTaskDDay(task.dueAt, now);
    if (dday.isWithin7Days) count += 1;
  }
  return count;
}

/** Removes attendance and task records whose courseKey is no longer present in any active plan. */
export function pruneOrphanRoutineEntries(
  store: CourseRoutineStore,
  retainedCourseKeys: ReadonlySet<string>
): { store: CourseRoutineStore; removedTaskIds: string[]; changed: boolean } {
  let changed = false;
  const nextAttendance: Record<string, CourseAttendanceRecord> = {};
  for (const [key, rec] of Object.entries(store.attendanceByCourse)) {
    if (retainedCourseKeys.has(key)) {
      nextAttendance[key] = rec;
    } else {
      changed = true;
    }
  }

  const nextTasks: CourseTaskItem[] = [];
  const removedTaskIds: string[] = [];
  for (const task of store.tasks) {
    if (retainedCourseKeys.has(task.courseKey)) {
      nextTasks.push(task);
    } else {
      removedTaskIds.push(task.id);
      changed = true;
    }
  }

  return {
    store: changed
      ? {
          version: 1,
          attendanceByCourse: nextAttendance,
          tasks: nextTasks,
        }
      : store,
    removedTaskIds,
    changed,
  };
}

export function buildCourseRoutineStorageKey(userId?: string | null, semester = getCurrentSemester()): string {
  const cleanUser = (userId || 'local').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'local';
  const cleanSemester = semester.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'current';
  return `${ROUTINE_STORAGE_PREFIX}_${cleanUser}_${cleanSemester}`;
}

export function serializeCourseRoutineStore(store: CourseRoutineStore): string {
  return JSON.stringify(store);
}

export function parseCourseRoutineStore(raw: string | null | undefined): CourseRoutineStore {
  if (!raw) return createEmptyCourseRoutineStore();
  try {
    const parsed = JSON.parse(raw) as Partial<CourseRoutineStore>;
    if (!parsed || typeof parsed !== 'object') return createEmptyCourseRoutineStore();
    const attendanceByCourse: Record<string, CourseAttendanceRecord> = {};
    if (parsed.attendanceByCourse && typeof parsed.attendanceByCourse === 'object') {
      for (const [k, rec] of Object.entries(parsed.attendanceByCourse)) {
        if (!rec || typeof rec !== 'object') continue;
        attendanceByCourse[k] = {
          courseKey: typeof rec.courseKey === 'string' && rec.courseKey ? rec.courseKey : k,
          present: Math.max(0, Math.floor(Number(rec.present) || 0)),
          late: Math.max(0, Math.floor(Number(rec.late) || 0)),
          absent: Math.max(0, Math.floor(Number(rec.absent) || 0)),
          maxAbsences: clampMaxAbsences(rec.maxAbsences),
          latePerAbsence: rec.latePerAbsence === 0 ? 0 : DEFAULT_LATE_PER_ABSENCE,
          updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        };
      }
    }
    const tasks: CourseTaskItem[] = Array.isArray(parsed.tasks)
      ? parsed.tasks
          .filter(
            (t): t is CourseTaskItem =>
              Boolean(t && typeof t === 'object' && typeof t.id === 'string' && typeof t.courseKey === 'string' && typeof t.title === 'string')
          )
          .map((t) => ({
            id: t.id,
            courseKey: t.courseKey,
            courseName: typeof t.courseName === 'string' ? t.courseName : '',
            title: t.title,
            type: t.type === 'テスト' || t.type === '発表' || t.type === 'その他' ? t.type : '課題',
            dueAt: typeof t.dueAt === 'string' ? t.dueAt : new Date().toISOString(),
            reminder: t.reminder === '24h' || t.reminder === '3h' ? t.reminder : 'none',
            completed: Boolean(t.completed),
            completedAt: typeof t.completedAt === 'string' ? t.completedAt : null,
            createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
            updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : new Date().toISOString(),
          }))
      : [];

    return {
      version: 1,
      attendanceByCourse,
      tasks,
    };
  } catch {
    return createEmptyCourseRoutineStore();
  }
}

export function loadCourseRoutineStore(userId?: string | null, semester = getCurrentSemester()): CourseRoutineStore {
  if (typeof window === 'undefined') return createEmptyCourseRoutineStore();
  try {
    const key = buildCourseRoutineStorageKey(userId, semester);
    const cached = readCachedJson<CourseRoutineStore | null>(key, null);
    if (!cached) return createEmptyCourseRoutineStore();
    return parseCourseRoutineStore(JSON.stringify(cached));
  } catch {
    return createEmptyCourseRoutineStore();
  }
}

export function saveCourseRoutineStore(
  store: CourseRoutineStore,
  userId?: string | null,
  semester = getCurrentSemester()
): void {
  if (typeof window === 'undefined') return;
  const key = buildCourseRoutineStorageKey(userId, semester);
  writeCachedJson(key, store, { debounceMs: 250 });
}
