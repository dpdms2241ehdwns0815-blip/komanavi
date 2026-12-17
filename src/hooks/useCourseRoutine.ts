'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCourseRoutineKey,
  clampMaxAbsences,
  collectRetainedCourseKeys,
  createDefaultAttendanceRecord,
  createEmptyCourseRoutineStore,
  evaluateAttendanceState,
  loadCourseRoutineStore,
  pruneOrphanRoutineEntries,
  saveCourseRoutineStore,
  shouldTriggerAttendanceRiskAlert,
  sortCourseTasks,
  type CourseAttendanceRecord,
  type CourseRoutineStore,
  type CourseTaskItem,
  type TaskReminderOption,
  type TaskType,
} from '@/lib/courseRoutine';
import {
  buildAttendanceRiskMessage,
  cancelTaskReminderNotification,
  cancelTaskReminderNotifications,
  notifyAttendanceRiskWarning,
  syncTaskReminderNotification,
} from '@/lib/taskNotifications';
import type { PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

export interface NewTaskDraft {
  title: string;
  type: TaskType;
  dueAt: string;
  reminder: TaskReminderOption;
}

interface UseCourseRoutineOptions {
  userScope: string;
  uni: UniversityName;
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  tutorialActive?: boolean;
  /** Gates orphan routine pruning until remote timetable plans have synced after login. */
  remoteSynced?: boolean;
  onSyncCourseAbsence?: (courseId: string, patch: Partial<TimetableCourse>) => void;
}

export function cloneCourseRoutineStore(source: CourseRoutineStore): CourseRoutineStore {
  const attendanceByCourse: Record<string, CourseAttendanceRecord> = {};
  for (const [key, rec] of Object.entries(source.attendanceByCourse)) {
    attendanceByCourse[key] = { ...rec };
  }
  return {
    version: source.version,
    attendanceByCourse,
    tasks: source.tasks.map((t) => ({ ...t })),
  };
}

/** Manages per-user/semester attendance & task routines, orphan cleanup, and native reminder sync. */
export function useCourseRoutine({
  userScope,
  uni,
  plans,
  activePlan,
  tutorialActive = false,
  remoteSynced = true,
  onSyncCourseAbsence,
}: UseCourseRoutineOptions) {
  const [store, setStore] = useState<CourseRoutineStore>(createEmptyCourseRoutineStore);
  const [practiceStore, setPracticeStore] = useState<CourseRoutineStore | null>(null);
  const [hydratedScope, setHydratedScope] = useState<string | null>(null);
  const scopeKey = `${userScope}::${uni}`;
  const tutorialRef = useRef(tutorialActive);
  tutorialRef.current = tutorialActive;
  const storeRef = useRef(store);
  storeRef.current = store;
  const practiceStoreRef = useRef(practiceStore);
  practiceStoreRef.current = practiceStore;

  useEffect(() => {
    const loaded = loadCourseRoutineStore(userScope);
    setStore(loaded);
    setHydratedScope(scopeKey);
  }, [userScope, scopeKey]);

  // Isolate all tutorial Step 4 practice mutations in an ephemeral clone so real attendance/tasks
  // are never overwritten or lost regardless of how the tutorial ends or is skipped.
  useEffect(() => {
    if (tutorialActive) {
      setPracticeStore((prev) => prev ?? cloneCourseRoutineStore(storeRef.current));
    } else {
      setPracticeStore(null);
    }
  }, [tutorialActive]);

  const effectiveStore = tutorialActive ? (practiceStore ?? store) : store;

  // Persist real user changes only when hydrated and outside tutorial practice mode
  useEffect(() => {
    if (hydratedScope !== scopeKey || tutorialActive) return;
    saveCourseRoutineStore(store, userScope);
  }, [store, userScope, hydratedScope, scopeKey, tutorialActive]);

  // Prune orphan routine entries whenever courses across Plans A/B/C are removed or replaced
  // Wait for `remoteSynced` so post-login empty initial plans never wipe saved attendance/tasks.
  useEffect(() => {
    if (hydratedScope !== scopeKey || tutorialActive || !remoteSynced) return;
    const retainedKeys = collectRetainedCourseKeys(plans, uni);
    setStore((prev) => {
      const pruned = pruneOrphanRoutineEntries(prev, retainedKeys);
      if (!pruned.changed) return prev;
      if (pruned.removedTaskIds.length > 0) {
        void cancelTaskReminderNotifications(pruned.removedTaskIds);
      }
      return pruned.store;
    });
  }, [plans, uni, hydratedScope, scopeKey, tutorialActive, remoteSynced]);

  const getAttendanceRecord = useCallback(
    (course: TimetableCourse): CourseAttendanceRecord => {
      const courseKey = buildCourseRoutineKey(course, uni);
      const existing = effectiveStore.attendanceByCourse[courseKey];
      if (existing) return existing;
      return createDefaultAttendanceRecord(course, uni);
    },
    [effectiveStore.attendanceByCourse, uni]
  );

  const updateCourseAttendance = useCallback(
    (
      course: TimetableCourse,
      updater: (prev: CourseAttendanceRecord) => CourseAttendanceRecord
    ) => {
      const courseKey = buildCourseRoutineKey(course, uni);
      const currentBase = tutorialRef.current
        ? (practiceStoreRef.current ?? storeRef.current)
        : storeRef.current;
      const currentRec = currentBase.attendanceByCourse[courseKey] ?? createDefaultAttendanceRecord(course, uni);
      const prevEval = evaluateAttendanceState(currentRec);
      const nextRaw = updater(currentRec);
      const nextRec: CourseAttendanceRecord = {
        ...nextRaw,
        courseKey,
        present: Math.max(0, Math.floor(nextRaw.present)),
        late: Math.max(0, Math.floor(nextRaw.late)),
        absent: Math.max(0, Math.floor(nextRaw.absent)),
        maxAbsences: clampMaxAbsences(nextRaw.maxAbsences),
        latePerAbsence: nextRaw.latePerAbsence > 0 ? 3 : 0,
        updatedAt: new Date().toISOString(),
      };
      if (tutorialRef.current) {
        setPracticeStore((prev) => {
          const base = prev ?? cloneCourseRoutineStore(storeRef.current);
          return {
            ...base,
            attendanceByCourse: {
              ...base.attendanceByCourse,
              [courseKey]: nextRec,
            },
          };
        });
      } else {
        setStore((prev) => ({
          ...prev,
          attendanceByCourse: {
            ...prev.attendanceByCourse,
            [courseKey]: nextRec,
          },
        }));
      }
      const evalNext = evaluateAttendanceState(nextRec);
      onSyncCourseAbsence?.(course.id, {
        absences: evalNext.effectiveAbsences,
        maxAbsences: evalNext.maxAbsences,
      });
      if (!tutorialRef.current) {
        const risk = shouldTriggerAttendanceRiskAlert(courseKey, prevEval, evalNext);
        if (risk.shouldAlert) {
          void notifyAttendanceRiskWarning({
            courseKey,
            courseName: course.name,
            evaluation: evalNext,
          });
          if (typeof window !== 'undefined') {
            const { title, body } = buildAttendanceRiskMessage(course.name, evalNext);
            window.dispatchEvent(
              new CustomEvent('komanavi-attendance-risk', {
                detail: {
                  sourceRef: risk.sourceRef,
                  title,
                  body,
                  courseKey,
                  status: evalNext.status,
                },
              })
            );
          }
        }
      }
      return evalNext;
    },
    [uni, onSyncCourseAbsence]
  );

  const addTask = useCallback(
    (course: TimetableCourse, draft: NewTaskDraft): CourseTaskItem | null => {
      const cleanTitle = draft.title.trim();
      if (!cleanTitle) return null;
      const nowIso = new Date().toISOString();
      const courseKey = buildCourseRoutineKey(course, uni);
      const item: CourseTaskItem = {
        id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        courseKey,
        courseName: course.name,
        title: cleanTitle,
        type: draft.type,
        dueAt: draft.dueAt,
        reminder: draft.reminder,
        completed: false,
        completedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      if (tutorialRef.current) {
        setPracticeStore((prev) => {
          const base = prev ?? cloneCourseRoutineStore(storeRef.current);
          return {
            ...base,
            tasks: [item, ...base.tasks],
          };
        });
      } else {
        setStore((prev) => ({
          ...prev,
          tasks: [item, ...prev.tasks],
        }));
        void syncTaskReminderNotification(item);
      }
      return item;
    },
    [uni]
  );

  const toggleTaskCompleted = useCallback(
    (taskId: string) => {
      const currentBase = tutorialRef.current
        ? (practiceStoreRef.current ?? storeRef.current)
        : storeRef.current;
      const target = currentBase.tasks.find((t) => t.id === taskId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const nextCompleted = !target.completed;
      const updated: CourseTaskItem = {
        ...target,
        completed: nextCompleted,
        completedAt: nextCompleted ? nowIso : null,
        updatedAt: nowIso,
      };
      if (tutorialRef.current) {
        setPracticeStore((prev) => {
          const base = prev ?? cloneCourseRoutineStore(storeRef.current);
          return {
            ...base,
            tasks: base.tasks.map((t) => (t.id === taskId ? updated : t)),
          };
        });
      } else {
        setStore((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
        }));
        void syncTaskReminderNotification(updated);
      }
    },
    []
  );

  const deleteTask = useCallback((taskId: string) => {
    if (tutorialRef.current) {
      setPracticeStore((prev) => {
        const base = prev ?? cloneCourseRoutineStore(storeRef.current);
        return {
          ...base,
          tasks: base.tasks.filter((t) => t.id !== taskId),
        };
      });
      return;
    }
    setStore((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
    void cancelTaskReminderNotification(taskId);
  }, []);

  const activeCourses = useMemo(() => plans[activePlan] ?? [], [plans, activePlan]);
  const activeCourseByKey = useMemo(() => {
    const map = new Map<string, TimetableCourse>();
    for (const c of activeCourses) {
      map.set(buildCourseRoutineKey(c, uni), c);
    }
    return map;
  }, [activeCourses, uni]);

  const activePlanTasks = useMemo(() => {
    const filtered = effectiveStore.tasks.filter((t) => activeCourseByKey.has(t.courseKey));
    return sortCourseTasks(filtered);
  }, [effectiveStore.tasks, activeCourseByKey]);

  const incompleteTaskCount = useMemo(
    () => activePlanTasks.filter((t) => !t.completed).length,
    [activePlanTasks]
  );

  return {
    routineStore: effectiveStore,
    activePlanTasks,
    activeCourseByKey,
    incompleteTaskCount,
    getAttendanceRecord,
    updateCourseAttendance,
    addTask,
    toggleTaskCompleted,
    deleteTask,
  };
}
