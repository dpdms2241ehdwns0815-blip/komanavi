'use client';

import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { getCurrentSemester } from '@/config/appMode';
import {
  formatCommunityRankLabel,
  hasTimetableColorConflict,
  normalizeTimetableColorIdx,
  pickDistinctDayColor,
} from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { INITIAL_GRADUATION_SETTINGS } from '@/data/seedCore';
import { getSemesterCapForStudent } from '@/data/universities';
import type { ScheduleNoticeApplyPayload, ScheduleNoticeDraft } from '@/components/ScheduleNoticeApplyModal';
import {
  buildSemesterArchiveSnapshot,
  resolveAutoSemesterRollover,
  upsertSemesterArchive,
} from '@/lib/academicCredits';
import { saveCourseAiTipToLocalCache } from '@/lib/aiClient';
import {
  SCHEDULE_NOTICE_APPLIED_EVENT,
  type ScheduleNoticeAppliedEventDetail,
} from '@/lib/underlayReveal';
import {
  addRemoteTimetableCourse,
  deleteRemoteCourseReview,
  deleteRemoteTimetableCourse,
  deleteRemoteTimetableCourseSlots,
  ensureRemoteTimetablePlanId,
  replaceRemoteTimetablePlanAtomic,
  submitRemoteCourseReview,
  updateRemoteTimetableCourse,
} from '@/lib/komanaviService';
import { syncTimetableWidgetSnapshot } from '@/lib/native';
import { enqueueOfflineMutation } from '@/lib/offlineSyncQueue';
import { buildScheduleNoticeCoursePatch } from '@/lib/scheduleNoticeParser';
import { isSupabaseConfigured } from '@/lib/supabase';
import { atomicReplaceTimetablePlan } from '@/lib/timetableMatcher';
import { confirmTimetableMutation, createTimetableMutationQueue } from '@/lib/timetableMutationQueue';
import { courseSlotsOverlap, getCourseCoveredPeriods } from '@/lib/timetableSpan';
import type {
  GraduationSettings,
  PlanCode,
  SemesterArchiveRecord,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAVE_ERROR = '時間割を保存できませんでした。通信状況を確認し、もう一度操作してください。';

type CourseMutation =
  | { type: 'update'; id: string; patch: Partial<TimetableCourse> }
  | { type: 'delete'; id: string }
  | { type: 'swap'; id: string; patch: Partial<TimetableCourse>; otherId: string; otherPatch: Partial<TimetableCourse> };

function applyCourseMutation(courses: TimetableCourse[], mutation: CourseMutation) {
  if (!courses.some((course) => course.id === mutation.id)) return null;
  if (mutation.type === 'delete') return courses.filter((course) => course.id !== mutation.id);
  if (mutation.type === 'swap' && !courses.some((course) => course.id === mutation.otherId)) return null;
  return courses.map((course) => {
    if (course.id === mutation.id) return { ...course, ...mutation.patch };
    if (mutation.type === 'swap' && course.id === mutation.otherId) return { ...course, ...mutation.otherPatch };
    return course;
  });
}

function requiresSlotReplacement(mutation: CourseMutation) {
  if (mutation.type !== 'update') return mutation.type === 'swap';
  return mutation.patch.day !== undefined || mutation.patch.period !== undefined || mutation.patch.spanPeriods !== undefined;
}

function createCourseMutationScope(userId: string | null, uni: UniversityName) {
  return {
    userId,
    uni,
    enqueue: createTimetableMutationQueue<PlanCode>(),
    confirmed: new Map<PlanCode, { rendered: TimetableCourse[]; courses: TimetableCourse[] }>(),
    deletedTempIds: new Set<string>(),
  };
}

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseTimetableActionsParams {
  hydrated: boolean;
  authBootSettled: boolean;
  onboarded: boolean;
  tutorialLiveActive: boolean;
  showTutorial: boolean;
  sessionUserId: string | null;
  remoteSynced: boolean;
  uni: UniversityName;
  faculty: string;
  year: string;
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  remotePlanIds: Partial<Record<PlanCode, string>>;
  courseCatalog: CourseCatalogItem[];
  graduationSettings: GraduationSettings;
  semesterArchives: SemesterArchiveRecord[];
  exp: number;
  peerDriftPts: number;
  byokGeminiKey: string;
  offlineQueueScope: string;
  lastCapContextRef: React.MutableRefObject<string>;
  remotePlanIdsRef: React.MutableRefObject<Partial<Record<PlanCode, string>>>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  tourSnapshot: React.MutableRefObject<{ plans: Record<PlanCode, TimetableCourse[]>; activePlan: PlanCode } | null>;
  setActivePlan: StateSetter<PlanCode>;
  setPlans: StateSetter<Record<PlanCode, TimetableCourse[]>>;
  setRemotePlanIds: StateSetter<Partial<Record<PlanCode, string>>>;
  setCourseCatalog: StateSetter<CourseCatalogItem[]>;
  setGraduationSettings: StateSetter<GraduationSettings>;
  setSemesterArchives: StateSetter<SemesterArchiveRecord[]>;
  setScheduleNoticeDraft: React.Dispatch<React.SetStateAction<ScheduleNoticeDraft | null>>;
  setActiveDmId: StateSetter<string | null>;
  applySyncedPlanSlotIds: (course: TimetableCourse, idBySlot: Map<string, string>) => TimetableCourse;
  syncPlanCoursesToRemote: (planCode: PlanCode, list: TimetableCourse[]) => Promise<void>;
  switchChapter: (targetIdx: number, durationMs?: number) => void;
  showToast: (msg: string) => void;
}

export function useTimetableActions(params: UseTimetableActionsParams) {
  const {
    hydrated,
    authBootSettled,
    onboarded,
    tutorialLiveActive,
    sessionUserId,
    remoteSynced,
    uni,
    faculty,
    year,
    activePlan,
    plans,
    graduationSettings,
    semesterArchives,
    lastCapContextRef,
    setSemesterArchives,
    setGraduationSettings,
    showToast,
  } = params;

  const latestRef = useRef(params);
  latestRef.current = params;

  const mutationScopeRef = useRef<ReturnType<typeof createCourseMutationScope> | null>(null);
  if (mutationScopeRef.current?.userId !== sessionUserId || mutationScopeRef.current?.uni !== uni) {
    mutationScopeRef.current = createCourseMutationScope(sessionUserId, uni);
  }

  const importingPlanRef = useRef(false);
  const importContextRef = useRef({ uni, sessionUserId, activePlan });
  importContextRef.current = { uni, sessionUserId, activePlan };

  useEffect(() => {
    if (!hydrated) return;
    const ctxKey = `${uni}|${faculty}|${year}`;
    if (!lastCapContextRef.current) {
      lastCapContextRef.current = ctxKey;
      const capSpec = getSemesterCapForStudent(uni, faculty, year);
      setGraduationSettings((prev) =>
        prev.capLimit === INITIAL_GRADUATION_SETTINGS.capLimit && capSpec.capLimit !== prev.capLimit
          ? { ...prev, capLimit: capSpec.capLimit }
          : prev
      );
      return;
    }
    if (lastCapContextRef.current !== ctxKey) {
      lastCapContextRef.current = ctxKey;
      const capSpec = getSemesterCapForStudent(uni, faculty, year);
      setGraduationSettings((prev) => ({
        ...prev,
        capLimit: capSpec.capLimit,
      }));
    }
  }, [hydrated, uni, faculty, year, lastCapContextRef, setGraduationSettings]);

  // Automatic semester-end credit rollover: preserves timetable while snapshotting passed credits & real GPA
  useEffect(() => {
    if (!hydrated || !authBootSettled || !onboarded || tutorialLiveActive) return;
    if (sessionUserId && !remoteSynced) return;
    const rollover = resolveAutoSemesterRollover({
      lastActiveSemester: graduationSettings.lastActiveSemester,
      currentSemesterCode: getCurrentSemester(),
      activeCourses: plans[activePlan] ?? [],
      semesterArchives,
      gpaScale: graduationSettings.gpaScale,
    });
    if (rollover.nextArchives) {
      setSemesterArchives(rollover.nextArchives);
      if (rollover.rolledOverLabel) {
        showToast(`${rollover.rolledOverLabel}の取得単位を累計に自動反映しました`);
      }
    }
    if (rollover.shouldUpdateLastSemester) {
      setGraduationSettings((prev) =>
        prev.lastActiveSemester === rollover.nextLastSemester
          ? prev
          : { ...prev, lastActiveSemester: rollover.nextLastSemester }
      );
    }
  }, [
    hydrated,
    authBootSettled,
    onboarded,
    tutorialLiveActive,
    sessionUserId,
    remoteSynced,
    graduationSettings.lastActiveSemester,
    graduationSettings.gpaScale,
    plans,
    activePlan,
    semesterArchives,
    setSemesterArchives,
    setGraduationSettings,
    showToast,
  ]);

  useEffect(() => {
    if (!onboarded || tutorialLiveActive) return;
    syncTimetableWidgetSnapshot({
      universityName: uni,
      faculty,
      activePlan,
      courses: plans[activePlan] ?? [],
    });
  }, [onboarded, tutorialLiveActive, uni, faculty, activePlan, plans]);

  const handleAddSingleCourse = useCallback(
    (course: Omit<TimetableCourse, 'id'>, targetPlanParam?: PlanCode) => {
      const {
        activePlan: curActivePlan,
        plans: curPlans,
        remotePlanIds: curRemotePlanIds,
        tutorialLiveRef: curTutorialLiveRef,
        sessionUserId: curSessionUserId,
        uni: curUni,
        setPlans: curSetPlans,
        setRemotePlanIds: curSetRemotePlanIds,
      } = latestRef.current;
      const targetPlan = targetPlanParam ?? curActivePlan;
      const tempId = `tc_${crypto.randomUUID()}`;
      const existingList = curPlans[targetPlan] ?? [];
      const remainingOnDay = existingList.filter((x) => !courseSlotsOverlap(x, course));
      const candidateColor = normalizeTimetableColorIdx(course.colorIdx);
      const assignedColor =
        !course.colorLocked && hasTimetableColorConflict(remainingOnDay, { ...course, colorIdx: candidateColor })
          ? pickDistinctDayColor(remainingOnDay, course.day, [], {
              period: course.period,
              spanPeriods: course.spanPeriods,
              seedKey: course.name,
            })
          : candidateColor;
      const newCourse: TimetableCourse = { ...course, colorIdx: assignedColor, id: tempId };
      curSetPlans((prev) => ({
        ...prev,
        [targetPlan]: [...(prev[targetPlan] ?? []).filter((x) => !courseSlotsOverlap(x, course)), newCourse],
      }));
      const remotePlanId = curRemotePlanIds[targetPlan];
      const scope = mutationScopeRef.current;
      const syncCreatedCourse = (resolvedPlanId: string) => {
        void addRemoteTimetableCourse(resolvedPlanId, newCourse).then((created) => {
          if (!created) return;
          if (scope?.deletedTempIds.has(tempId)) {
            scope.deletedTempIds.delete(tempId);
            const createdIds = created.remoteSlotIds ?? [created.id];
            void deleteRemoteTimetableCourse(createdIds, {
              planId: resolvedPlanId,
              day: newCourse.day,
              periods: getCourseCoveredPeriods(newCourse),
            });
            return;
          }
          curSetPlans((prev) => ({
            ...prev,
            [targetPlan]: (prev[targetPlan] ?? []).map((c) =>
              c.id === tempId
                ? { ...c, id: created.id, ...(created.remoteSlotIds ? { remoteSlotIds: created.remoteSlotIds } : {}) }
                : c
            ),
          }));
        });
      };
      if (!curTutorialLiveRef.current && curSessionUserId && remotePlanId) {
        syncCreatedCourse(remotePlanId);
      } else if (!curTutorialLiveRef.current && curSessionUserId && isSupabaseConfigured && !remotePlanId) {
        void ensureRemoteTimetablePlanId({
          userId: curSessionUserId,
          uni: curUni,
          planCode: targetPlan,
        }).then((resolvedId) => {
          if (!resolvedId) return;
          curSetRemotePlanIds((prev) => (prev[targetPlan] === resolvedId ? prev : { ...prev, [targetPlan]: resolvedId }));
          syncCreatedCourse(resolvedId);
        });
      }
      return tempId;
    },
    []
  );

  const handleApplyScheduleNoticePayload = useCallback(
    (payload: ScheduleNoticeApplyPayload) => {
      const {
        activePlan: curActivePlan,
        plans: curPlans,
        remotePlanIds: curRemotePlanIds,
        sessionUserId: curSessionUserId,
        tutorialLiveRef: curTutorialLiveRef,
        setActivePlan: curSetActivePlan,
        setPlans: curSetPlans,
        setScheduleNoticeDraft: curSetScheduleNoticeDraft,
        setActiveDmId: curSetActiveDmId,
        switchChapter: curSwitchChapter,
        showToast: curShowToast,
      } = latestRef.current;
      const targetPlan = payload.planCode;
      if (targetPlan !== curActivePlan) {
        curSetActivePlan(targetPlan);
      }

      if (payload.mode === 'create_new' && payload.newCourse) {
        const nextStatus: TimetableCourse['status'] =
          payload.action === 'cancelled' || payload.action === 'makeup' ? payload.action : 'normal';
        const existingList = curPlans[targetPlan] ?? [];
        const newCourseInput: Omit<TimetableCourse, 'id'> = {
          day: payload.newCourse.day,
          period: payload.newCourse.period,
          name: payload.newCourse.name,
          room: payload.newCourse.room || '未定',
          prof: '担当教員',
          credits: 2,
          colorIdx: pickDistinctDayColor(existingList, payload.newCourse.day, [], {
            period: payload.newCourse.period,
            seedKey: payload.newCourse.name,
          }),
          grade: 'A+',
          absences: 0,
          examInfo: '期末試験・レポート',
          status: nextStatus,
          ...(payload.newCourse.sourceUrl ? { syllabusUrl: payload.newCourse.sourceUrl } : {}),
          reviews: [],
        };
        const createdCourseId = handleAddSingleCourse(newCourseInput, targetPlan);
        curSetScheduleNoticeDraft(null);
        if (payload.closeDmOnApply) curSetActiveDmId(null);
        curSwitchChapter(1);
        if (typeof window !== 'undefined') {
          const detail: ScheduleNoticeAppliedEventDetail = {
            appliedCount: 1,
            courseId: createdCourseId,
          };
          window.dispatchEvent(new CustomEvent(SCHEDULE_NOTICE_APPLIED_EVENT, { detail }));
        }
        return;
      }

      const currentCourses = curPlans[targetPlan] ?? [];
      const targetCourse = currentCourses.find((c) => c.id === payload.courseId);
      if (!targetCourse) {
        curShowToast('対象の講義がありません');
        return;
      }

      const patch = buildScheduleNoticeCoursePatch({
        course: targetCourse,
        action: payload.action,
        roomInput: payload.room,
      });
      const updatedCourse: TimetableCourse = { ...targetCourse, ...patch };

      curSetPlans((prev) => ({
        ...prev,
        [targetPlan]: (prev[targetPlan] ?? []).map((c) => (c.id === targetCourse.id ? updatedCourse : c)),
      }));

      if (!curTutorialLiveRef.current && curSessionUserId) {
        const targetIds = (targetCourse.remoteSlotIds ?? [targetCourse.id]).filter((id) => UUID_RE.test(id));
        if (targetIds.length > 0) {
          void updateRemoteTimetableCourse(targetIds, patch);
        } else {
          const remotePlanId = curRemotePlanIds[targetPlan];
          if (remotePlanId) {
            void addRemoteTimetableCourse(remotePlanId, updatedCourse).then((created) => {
              if (!created) return;
              curSetPlans((prev) => ({
                ...prev,
                [targetPlan]: (prev[targetPlan] ?? []).map((c) =>
                  c.id === targetCourse.id
                    ? {
                        ...c,
                        id: created.id,
                        ...(created.remoteSlotIds ? { remoteSlotIds: created.remoteSlotIds } : {}),
                      }
                    : c
                ),
              }));
            });
          }
        }
      }

      curSetScheduleNoticeDraft(null);
      if (payload.closeDmOnApply) curSetActiveDmId(null);
      curSwitchChapter(1);
      if (typeof window !== 'undefined') {
        const detail: ScheduleNoticeAppliedEventDetail = {
          appliedCount: 1,
          courseId: targetCourse.id,
        };
        window.dispatchEvent(new CustomEvent(SCHEDULE_NOTICE_APPLIED_EVENT, { detail }));
      }
    },
    [handleAddSingleCourse]
  );

  const handleReplaceActivePlanCourses = useCallback(
    async (
      imported: Omit<TimetableCourse, 'id'>[],
      matchedCatalogItems?: CourseCatalogItem[]
    ): Promise<boolean> => {
      if (importingPlanRef.current) return false;
      importingPlanRef.current = true;
      try {
        const {
          activePlan: targetPlan,
          plans: curPlans,
          uni: startUni,
          remotePlanIds: curRemotePlanIds,
          remotePlanIdsRef: curRemotePlanIdsRef,
          sessionUserId: startSessionUserId,
          showToast: curShowToast,
          showTutorial: curShowTutorial,
          tutorialLiveActive: curTutorialLiveActive,
          tourSnapshot: curTourSnapshot,
          applySyncedPlanSlotIds: curApplySyncedPlanSlotIds,
          setCourseCatalog: curSetCourseCatalog,
          setPlans: curSetPlans,
          setRemotePlanIds: curSetRemotePlanIds,
        } = latestRef.current;

        const stamped: TimetableCourse[] = imported.map((course) => ({ ...course, id: `imp_${crypto.randomUUID()}` }));
        const tour = curTourSnapshot.current;
        const localResult = await atomicReplaceTimetablePlan({ plans: curPlans, activePlan: targetPlan, nextCourses: stamped });
        if (curTourSnapshot.current !== tour) return false;
        if (!localResult.ok) {
          curShowToast(localResult.error ?? '時間割の内容を確認してください');
          return false;
        }

        if (curTutorialLiveActive) {
          curSetPlans((previous) => ({ ...previous, [targetPlan]: stamped }));
          return true;
        }

        let savedCourses = stamped;
        if (startSessionUserId && isSupabaseConfigured && !curShowTutorial) {
          const scope = mutationScopeRef.current;
          if (stamped.length === 0 && scope) {
            for (const c of curPlans[targetPlan] ?? []) {
              if (!UUID_RE.test(c.id)) scope.deletedTempIds.add(c.id);
            }
          }
          const runRemoteReplace = async (): Promise<boolean> => {
            const planId =
              curRemotePlanIdsRef.current[targetPlan] ??
              curRemotePlanIds[targetPlan] ??
              (await ensureRemoteTimetablePlanId({
                userId: startSessionUserId,
                uni: startUni,
                planCode: targetPlan,
              }));
            if (!planId) {
              curShowToast('時間割を同期できませんでした。もう一度試してください');
              return false;
            }
            if (planId !== curRemotePlanIdsRef.current[targetPlan]) {
              curSetRemotePlanIds((prev) => (prev[targetPlan] === planId ? prev : { ...prev, [targetPlan]: planId }));
            }
            const result = await replaceRemoteTimetablePlanAtomic({
              planId,
              nextCourses: stamped,
              userId: startSessionUserId,
              uni: startUni,
              planCode: targetPlan,
            });
            if (!result.ok) {
              curShowToast(result.error);
              return false;
            }
            if (result.resolvedPlanId && result.resolvedPlanId !== planId) {
              curSetRemotePlanIds((prev) => ({ ...prev, [targetPlan]: result.resolvedPlanId }));
            }
            savedCourses = stamped.map((course) => curApplySyncedPlanSlotIds(course, result.idBySlot));
            return true;
          };

          let remoteOk = false;
          if (scope) {
            await scope.enqueue(targetPlan, async () => {
              remoteOk = await runRemoteReplace();
            });
          } else {
            remoteOk = await runRemoteReplace();
          }
          if (!remoteOk) return false;
        }

        const current = importContextRef.current;
        if (current.uni !== startUni || current.sessionUserId !== startSessionUserId) return false;
        if (matchedCatalogItems && matchedCatalogItems.length > 0) {
          curSetCourseCatalog((previous) => {
            const existing = new Set(previous.map((course) => `${course.courseCode.trim().toUpperCase()}|${course.professor}`));
            const additions = matchedCatalogItems.filter((item) => {
              const key = `${item.courseCode.trim().toUpperCase()}|${item.professor}`;
              if (existing.has(key)) return false;
              existing.add(key);
              return true;
            });
            return additions.length ? [...previous, ...additions] : previous;
          });
        }
        curSetPlans((previous) => ({ ...previous, [targetPlan]: savedCourses }));
        if (current.activePlan === targetPlan) {
          syncTimetableWidgetSnapshot({ universityName: startUni, activePlan: targetPlan, courses: savedCourses });
        }
        return true;
      } finally {
        importingPlanRef.current = false;
      }
    },
    []
  );

  const handleAddCourseReview = useCallback(
    (
      courseCode: string,
      review: {
        overall: number;
        easiness: number;
        fulfillment: number;
        workload: number;
        attendance: string;
        examFormat: string;
        comment: string;
      },
      options?: { persistedRemotely?: boolean }
    ) => {
      const {
        exp: curExp,
        uni: curUni,
        peerDriftPts: curPeerDriftPts,
        sessionUserId: curSessionUserId,
        courseCatalog: curCourseCatalog,
        setCourseCatalog: curSetCourseCatalog,
        showToast: curShowToast,
      } = latestRef.current;

      const communityRank = formatCommunityRankLabel(curExp, curUni, curPeerDriftPts);
      curSetCourseCatalog((prev) =>
        prev.map((c) => {
          if (c.courseCode !== courseCode && c.title !== courseCode) return c;
          const nextReviews = [
            {
              id: `cr_${Date.now()}`,
              authorLabel: `匿名 · ${communityRank}`,
              authorUserId: curSessionUserId ?? undefined,
              isMine: true,
              overall: review.overall,
              easiness: review.easiness,
              fulfillment: review.fulfillment,
              workload: review.workload,
              attendance: review.attendance,
              examFormat: review.examFormat,
              comment: review.comment,
              createdAt: 'たった今',
            },
            ...c.userReviews,
          ];
          const avgOverall = nextReviews.reduce((s, r) => s + r.overall, 0) / nextReviews.length;
          const avgEasy = nextReviews.reduce((s, r) => s + r.easiness, 0) / nextReviews.length;
          const avgFulfillment = nextReviews.reduce((s, r) => s + (r.fulfillment ?? r.overall), 0) / nextReviews.length;
          const avgWorkload = nextReviews.reduce((s, r) => s + (r.workload ?? r.easiness), 0) / nextReviews.length;
          return {
            ...c,
            overallRating: Number(avgOverall.toFixed(1)),
            easinessRating: Number(avgEasy.toFixed(1)),
            fulfillmentRating: Number(avgFulfillment.toFixed(1)),
            workloadRating: Number(avgWorkload.toFixed(1)),
            userReviews: nextReviews,
          };
        })
      );
      if (curSessionUserId && !options?.persistedRemotely) {
        const matched = curCourseCatalog.find((c) => c.courseCode === courseCode || c.title === courseCode) as
          | (CourseCatalogItem & { id?: string })
          | undefined;
        void submitRemoteCourseReview({
          uni: curUni,
          courseId: matched?.id,
          userId: curSessionUserId,
          overall: review.overall,
          easiness: review.easiness,
          fulfillment: review.fulfillment,
          workload: review.workload,
          attendance: review.attendance,
          examFormat: review.examFormat,
          comment: review.comment,
        }).then((res) => {
          if (!res.ok) curShowToast(res.error || 'レビューを保存できませんでした');
        });
      }
    },
    []
  );

  const handleDeleteCourseReview = useCallback((courseCode: string, reviewId: string) => {
    const {
      sessionUserId: curSessionUserId,
      offlineQueueScope: curOfflineQueueScope,
      setCourseCatalog: curSetCourseCatalog,
    } = latestRef.current;

    curSetCourseCatalog((prev) =>
      prev.map((c) => {
        if (c.courseCode !== courseCode && c.title !== courseCode) return c;
        const nextReviews = c.userReviews.filter((r) => r.id !== reviewId);
        if (nextReviews.length === c.userReviews.length) return c;
        if (nextReviews.length === 0) {
          return { ...c, userReviews: [] };
        }
        const avgOverall = nextReviews.reduce((s, r) => s + r.overall, 0) / nextReviews.length;
        const avgEasy = nextReviews.reduce((s, r) => s + r.easiness, 0) / nextReviews.length;
        const avgFulfillment = nextReviews.reduce((s, r) => s + (r.fulfillment ?? r.overall), 0) / nextReviews.length;
        const avgWorkload = nextReviews.reduce((s, r) => s + (r.workload ?? r.easiness), 0) / nextReviews.length;
        return {
          ...c,
          overallRating: Number(avgOverall.toFixed(1)),
          easinessRating: Number(avgEasy.toFixed(1)),
          fulfillmentRating: Number(avgFulfillment.toFixed(1)),
          workloadRating: Number(avgWorkload.toFixed(1)),
          userReviews: nextReviews,
        };
      })
    );
    if (curSessionUserId && UUID_RE.test(reviewId)) {
      void deleteRemoteCourseReview(reviewId, curSessionUserId).then((ok) => {
        if (!ok) enqueueOfflineMutation(curOfflineQueueScope, 'delete_course_review', { reviewId });
      });
    }
  }, []);

  const handleUpdateCourseTips = useCallback(
    (
      courseCode: string,
      aiStudyTips: string[],
      attribution?: string,
      extra?: {
        summaryJp?: string;
        tags?: string[];
        sampleReview?: string;
        modelName?: string;
        qualityTier?: 'standard' | 'high';
        billingSource?: 'cache' | 'server' | 'byok';
      }
    ) => {
      const {
        courseCatalog: curCourseCatalog,
        uni: curUni,
        byokGeminiKey: curByokGeminiKey,
        setCourseCatalog: curSetCourseCatalog,
      } = latestRef.current;

      const existing = curCourseCatalog.find((c) => c.courseCode === courseCode || c.title === courseCode);
      curSetCourseCatalog((prev) =>
        prev.map((c) =>
          c.courseCode === courseCode || c.title === courseCode
            ? {
                ...c,
                aiStudyTips,
                ...(extra?.summaryJp ? { summary: { ...c.summary, jp: extra.summaryJp } } : {}),
                ...(extra?.tags && extra.tags.length > 0 ? { tags: extra.tags } : {}),
                ...(extra?.sampleReview ? { sampleReview: extra.sampleReview } : {}),
                ...(extra?.modelName ? { aiModelUsed: extra.modelName } : {}),
                ...(extra?.qualityTier ? { aiQualityTier: extra.qualityTier } : {}),
                ...(attribution
                  ? { copyrightSafeNotice: attribution, lastAiSyncedAt: 'たった今 公開更新済' }
                  : {}),
              }
            : c
        )
      );
      if (aiStudyTips.length >= 8) {
        const resolvedSource: 'user-byok' | 'app-gemini' =
          extra?.billingSource === 'byok' || (extra?.billingSource !== 'server' && curByokGeminiKey.trim())
            ? 'user-byok'
            : 'app-gemini';
        saveCourseAiTipToLocalCache(
          existing?.universityName || curUni,
          existing?.courseCode || courseCode,
          {
            summaryJp: extra?.summaryJp || existing?.summary.jp || '',
            tags: extra?.tags && extra.tags.length > 0 ? extra.tags : existing?.tags || [],
            aiStudyTips,
            ...(extra?.sampleReview || existing?.sampleReview
              ? { sampleReview: extra?.sampleReview || existing?.sampleReview }
              : {}),
            modelName: extra?.modelName ?? existing?.aiModelUsed,
            qualityTier: extra?.qualityTier ?? existing?.aiQualityTier,
            attribution:
              attribution ||
              (resolvedSource === 'user-byok'
                ? '自分のGeminiキーで生成・保存済'
                : 'KomaNavi AI解析'),
            source: resolvedSource,
            updatedAt: new Date().toISOString(),
          }
        );
      }
    },
    []
  );

  const handleSaveSemesterArchive = useCallback((semesterLabel?: string) => {
    const {
      plans: curPlans,
      activePlan: curActivePlan,
      graduationSettings: curGraduationSettings,
      setSemesterArchives: curSetSemesterArchives,
      setGraduationSettings: curSetGraduationSettings,
      showToast: curShowToast,
    } = latestRef.current;

    const currentCourses = curPlans[curActivePlan] ?? [];
    if (currentCourses.length === 0) return;
    const semCode = getCurrentSemester();
    const rec = buildSemesterArchiveSnapshot({
      semesterCode: semCode,
      semesterLabel,
      courses: currentCourses,
      gpaScale: curGraduationSettings.gpaScale,
    });
    curSetSemesterArchives((prev) => upsertSemesterArchive(prev, rec));
    curSetGraduationSettings((prev) =>
      prev.lastActiveSemester === semCode ? prev : { ...prev, lastActiveSemester: semCode }
    );
    curShowToast(`${rec.semesterLabel}（${rec.earnedCredits}単位）を累計に反映しました`);
  }, []);

  const handleDeleteSemesterArchive = useCallback((archiveId: string) => {
    latestRef.current.setSemesterArchives((prev) => prev.filter((item) => item.id !== archiveId));
  }, []);

  const handleSelectPlan = useCallback((plan: PlanCode) => {
    latestRef.current.setActivePlan(plan);
  }, []);

  const handleSwapCourses = useCallback(
    (firstId: string, firstPatch: Partial<TimetableCourse>, secondId: string, secondPatch: Partial<TimetableCourse>) => {
      const {
        activePlan: targetPlan,
        plans: curPlans,
        tutorialLiveRef: curTutorialLiveRef,
        sessionUserId: curSessionUserId,
        setPlans: curSetPlans,
        syncPlanCoursesToRemote: curSyncPlanCoursesToRemote,
      } = latestRef.current;

      const nextList = (curPlans[targetPlan] ?? []).map((c) => {
        if (c.id === firstId) return { ...c, ...firstPatch };
        if (c.id === secondId) return { ...c, ...secondPatch };
        return c;
      });
      curSetPlans((prev) => ({
        ...prev,
        [targetPlan]: prev[targetPlan].map((c) => {
          if (c.id === firstId) return { ...c, ...firstPatch };
          if (c.id === secondId) return { ...c, ...secondPatch };
          return c;
        }),
      }));
      if (!curTutorialLiveRef.current && curSessionUserId && isSupabaseConfigured) {
        void curSyncPlanCoursesToRemote(targetPlan, nextList);
      }
    },
    []
  );

  const handleUpdateCourse = useCallback((courseId: string, patch: Partial<TimetableCourse>) => {
    const {
      plans: curPlans,
      activePlan: curActivePlan,
      uni: curUni,
      remotePlanIds: curRemotePlanIds,
      remotePlanIdsRef: curRemotePlanIdsRef,
      tutorialLiveRef: curTutorialLiveRef,
      sessionUserId: curSessionUserId,
      setPlans: curSetPlans,
      setRemotePlanIds: curSetRemotePlanIds,
      applySyncedPlanSlotIds: curApplySyncedPlanSlotIds,
      showToast: curShowToast,
    } = latestRef.current;

    const currentCourse = (curPlans[curActivePlan] ?? []).find((c) => c.id === courseId);
    const nextList = (curPlans[curActivePlan] ?? []).map((c) =>
      c.id === courseId ? { ...c, ...patch } : c
    );
    curSetPlans((prev) => ({
      ...prev,
      [curActivePlan]: prev[curActivePlan].map((c) => (c.id === courseId ? { ...c, ...patch } : c)),
    }));
    const slotChanged =
      patch.day !== undefined || patch.period !== undefined || patch.spanPeriods !== undefined;
    const ids = (currentCourse?.remoteSlotIds ?? [courseId]).filter((id) => UUID_RE.test(id));
    if (!curTutorialLiveRef.current && curSessionUserId && isSupabaseConfigured && slotChanged) {
      const targetPlan = curActivePlan;
      const planId = curRemotePlanIdsRef.current[targetPlan] ?? curRemotePlanIds[targetPlan];
      if (planId) {
        void replaceRemoteTimetablePlanAtomic({
          planId,
          nextCourses: nextList,
          userId: curSessionUserId,
          uni: curUni,
          planCode: targetPlan,
        }).then((result) => {
          if (!result.ok) {
            curShowToast(result.error);
            return;
          }
          if (result.resolvedPlanId && result.resolvedPlanId !== curRemotePlanIdsRef.current[targetPlan]) {
            curSetRemotePlanIds((prev) => ({ ...prev, [targetPlan]: result.resolvedPlanId }));
          }
          curSetPlans((prev) => ({
            ...prev,
            [targetPlan]: prev[targetPlan].map((course) =>
              curApplySyncedPlanSlotIds(course, result.idBySlot)
            ),
          }));
        });
      }
    } else if (!curTutorialLiveRef.current && curSessionUserId && UUID_RE.test(courseId)) {
      void updateRemoteTimetableCourse(ids.length > 1 ? ids : courseId, patch);
    }
  }, []);

  const handleAddTimetableReview = useCallback((courseId: string, text: string) => {
    const { activePlan: curActivePlan, setPlans: curSetPlans } = latestRef.current;
    curSetPlans((prev) => ({
      ...prev,
      [curActivePlan]: prev[curActivePlan].map((c) =>
        c.id === courseId ? { ...c, reviews: [...c.reviews, text] } : c
      ),
    }));
  }, []);

  const handleDeleteCourse = useCallback((courseId: string) => {
    const {
      plans: curPlans,
      activePlan: curActivePlan,
      uni: curUni,
      remotePlanIds: curRemotePlanIds,
      remotePlanIdsRef: curRemotePlanIdsRef,
      tutorialLiveRef: curTutorialLiveRef,
      sessionUserId: curSessionUserId,
      setPlans: curSetPlans,
      setRemotePlanIds: curSetRemotePlanIds,
      showToast: curShowToast,
    } = latestRef.current;

    const targetPlan = curActivePlan;
    const scope = mutationScopeRef.current;
    const targetCourse = (curPlans[targetPlan] ?? []).find((c) => c.id === courseId);
    const ids = (targetCourse?.remoteSlotIds ?? [courseId]).filter((id) => UUID_RE.test(id));
    if (!UUID_RE.test(courseId) && scope) {
      scope.deletedTempIds.add(courseId);
    }

    curSetPlans((prev) => ({
      ...prev,
      [targetPlan]: (prev[targetPlan] ?? []).filter((c) => c.id !== courseId),
    }));

    if (!curTutorialLiveRef.current && curSessionUserId && isSupabaseConfigured) {
      const runDelete = async () => {
        const planId =
          curRemotePlanIdsRef.current[targetPlan] ??
          curRemotePlanIds[targetPlan] ??
          (await ensureRemoteTimetablePlanId({
            userId: curSessionUserId,
            uni: curUni,
            planCode: targetPlan,
          }));
        if (planId && planId !== curRemotePlanIdsRef.current[targetPlan]) {
          curSetRemotePlanIds((prev) => (prev[targetPlan] === planId ? prev : { ...prev, [targetPlan]: planId }));
        }
        const slotFallback =
          targetCourse && planId
            ? {
                planId,
                day: targetCourse.day,
                periods: getCourseCoveredPeriods(targetCourse),
              }
            : undefined;

        let ok = true;
        if (ids.length > 0) {
          ok = await deleteRemoteTimetableCourse(ids, slotFallback);
        } else if (slotFallback) {
          ok = await deleteRemoteTimetableCourseSlots(slotFallback);
        }

        if (!ok && targetCourse) {
          curSetPlans((prev) => {
            const list = prev[targetPlan] ?? [];
            if (list.some((c) => c.id === targetCourse.id || courseSlotsOverlap(c, targetCourse))) {
              return prev;
            }
            return { ...prev, [targetPlan]: [...list, targetCourse] };
          });
          curShowToast('講義を削除できませんでした。通信状況を確認し、もう一度お試しください。');
        }
      };

      if (scope) {
        void scope.enqueue(targetPlan, runDelete);
      } else {
        void runDelete();
      }
    }
  }, []);

  const handleUpdateGraduationSettings = useCallback((patch: Partial<GraduationSettings>) => {
    latestRef.current.setGraduationSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  return {
    handleAddSingleCourse,
    handleApplyScheduleNoticePayload,
    handleReplaceActivePlanCourses,
    handleAddCourseReview,
    handleDeleteCourseReview,
    handleUpdateCourseTips,
    handleSaveSemesterArchive,
    handleDeleteSemesterArchive,
    handleSelectPlan,
    handleSwapCourses,
    handleUpdateCourse,
    handleAddTimetableReview,
    handleDeleteCourse,
    handleUpdateGraduationSettings,
  };
}
