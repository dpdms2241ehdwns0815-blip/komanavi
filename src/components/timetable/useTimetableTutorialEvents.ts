'use client';

import { useEffect, useRef } from 'react';
import type React from 'react';
import { findCatalogEntryForCourse } from '@/data/courseCatalog';
import { pickDistinctDayColor } from '@/data/constants';
import type { TimetableChapterProps } from '@/components/TimetableChapter';
import type { TimetableCourse } from '@/types/komanavi';
import type { useCourseRoutine } from '@/hooks/useCourseRoutine';

type CourseDetailTab = 'manage' | 'ai' | 'reviews';

interface TimetableTutorialEventsOptions {
  propsRef: React.MutableRefObject<TimetableChapterProps>;
  detailCourseId: string | null;
  pendingTutorialTabRef: React.MutableRefObject<CourseDetailTab | null>;
  updateCourseAttendance: ReturnType<typeof useCourseRoutine>['updateCourseAttendance'];
  setToolsMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setImportOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setProfProfileName: React.Dispatch<React.SetStateAction<string | null>>;
  setDetailCourseId: React.Dispatch<React.SetStateAction<string | null>>;
  setDetailTab: React.Dispatch<React.SetStateAction<CourseDetailTab>>;
  setArchiveOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setShareOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGpaModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setAddSlot: React.Dispatch<React.SetStateAction<{ day: number; period: number } | null>>;
  setExamTipsShowAll: React.Dispatch<React.SetStateAction<boolean>>;
}

const EMPTY_TIMETABLE: readonly TimetableCourse[] = [];

export function useTimetableTutorialEvents({
  propsRef, detailCourseId, pendingTutorialTabRef, updateCourseAttendance, setToolsMenuOpen, setImportOpen,
  setProfProfileName, setDetailCourseId, setDetailTab, setArchiveOpen, setShareOpen,
  setGpaModalOpen, setAddSlot, setExamTipsShowAll,
}: TimetableTutorialEventsOptions) {
  const detailCourseIdRef = useRef<string | null>(null);
  detailCourseIdRef.current = detailCourseId;
  const updateAttendanceRef = useRef(updateCourseAttendance);
  updateAttendanceRef.current = updateCourseAttendance;
  const prevTutorialStepRef = useRef<string | null>(null);

  useEffect(() => {
    const onSubaction = (ev: Event) => {
      const current = propsRef.current;
      if (!current.tutorialActive) return;
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId ?? null;
      const enteredAttendance =
        stepId === 'timetable_attendance' && prevTutorialStepRef.current !== 'timetable_attendance';
      prevTutorialStepRef.current = stepId;
      if (enteredAttendance) {
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        const targetCourse =
          (detailCourseIdRef.current
            ? list.find((c) => c.id === detailCourseIdRef.current)
            : undefined) ??
          list.find((c) => Boolean(findCatalogEntryForCourse(current.courseCatalog, c, current.uni))) ??
          list[0];
        if (targetCourse) {
          updateAttendanceRef.current?.(targetCourse, (prev) => ({
            ...prev,
            present: 0,
            late: 0,
            absent: 0,
          }));
        }
      }
    };
    window.addEventListener('komanavi-tutorial-subaction', onSubaction);
    return () => window.removeEventListener('komanavi-tutorial-subaction', onSubaction);
  }, [propsRef]);

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const current = propsRef.current;
      const detail = (ev as CustomEvent<{ stepId?: string; targetId?: string }>).detail;
      const stepId = detail?.stepId;
      const targetId = detail?.targetId;
      if (stepId === '__tutorial_end__') {
        setToolsMenuOpen(false);
        setImportOpen(false);
        setProfProfileName(null);
        setDetailCourseId(null);
        pendingTutorialTabRef.current = null;
        setDetailTab('manage');
        setArchiveOpen(false);
        setShareOpen(false);
        setGpaModalOpen(false);
        setAddSlot(null);
        return;
      }
      if (!current.tutorialActive) return;
      if (stepId === 'timetable_import' || stepId === 'timetable_tools_import') {
        if (targetId === 'tutorial-import-sample-btn' || targetId === 'tutorial-import-sample-read' || targetId === 'tutorial-import-apply-btn') {
          setToolsMenuOpen(false);
          setImportOpen(true);
        } else {
          setImportOpen(false);
          setToolsMenuOpen(true);
        }
      } else if (stepId === 'timetable_course') {
        setToolsMenuOpen(false);
        setProfProfileName(null);
        setDetailCourseId(null);
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        if (list.length === 0) {
          const seed = current.courseCatalog[0];
          if (seed) {
            current.onAddCourse({
              day: seed.day,
              period: seed.period,
              name: seed.title,
              room: seed.room,
              prof: seed.professor,
              credits: seed.credits,
              colorIdx: pickDistinctDayColor(list, seed.day, [], { period: seed.period, seedKey: seed.title }),
              grade: 'A+',
              category: seed.category,
              courseCode: seed.courseCode,
              absences: 0,
              examInfo: seed.examInfo,
              reviews: seed.userReviews.map((r) => r.comment),
            });
          } else {
            current.onAddCourse({
              day: 0,
              period: 2,
              name: '情報科学入門（サンプル）',
              room: '1号館201',
              prof: '担当教員',
              credits: 2,
              colorIdx: 0,
              grade: 'A+',
              category: '教養',
              courseCode: 'TUT-DEMO-101',
              absences: 0,
              examInfo: '期末試験 60% / レポート 40%（ガイド体験用）',
              reviews: ['基礎から丁寧に学べる講義です。'],
            });
          }
        }
      } else if (
        stepId === 'timetable_attendance' ||
        stepId === 'past_exam_ai' ||
        stepId === 'my_ai_tutor' ||
        stepId === 'professor_pentagon'
      ) {
        setToolsMenuOpen(false);
        const targetTab: CourseDetailTab =
          targetId === 'tutorial-prof-profile-btn' || targetId === 'tutorial-prof-style-tag'
            ? 'reviews'
            : targetId === 'tutorial-past-exam-more' ||
                targetId === 'tutorial-ai-tutor-sample' ||
                targetId === 'tutorial-ai-tutor-run' ||
                stepId === 'my_ai_tutor' ||
                stepId === 'professor_pentagon'
              ? 'ai'
              : 'manage';
        if (targetId !== 'tutorial-prof-style-tag') {
          setProfProfileName(null);
        }
        pendingTutorialTabRef.current = targetTab;
        setDetailTab(targetTab);
        if (stepId === 'past_exam_ai') {
          setExamTipsShowAll(false);
        }
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        const alreadyOpen = detailCourseIdRef.current
          ? list.find((c) => c.id === detailCourseIdRef.current)
          : undefined;
        const resolvedCourse =
          alreadyOpen ??
          list.find((c) => {
            const cat = findCatalogEntryForCourse(current.courseCatalog, c, current.uni);
            return Boolean(cat && cat.aiStudyTips.length > 4);
          }) ??
          list.find((c) => Boolean(findCatalogEntryForCourse(current.courseCatalog, c, current.uni))) ??
          list[0];
        if (resolvedCourse) {
          setDetailCourseId(resolvedCourse.id);
          if (stepId === 'timetable_attendance') {
            updateAttendanceRef.current?.(resolvedCourse, (prev) => ({ ...prev, present: 0, late: 0, absent: 0 }));
          }
          if (targetId === 'tutorial-prof-style-tag' && resolvedCourse.prof) {
            setProfProfileName(resolvedCourse.prof);
          }
        } else {
          const seed = current.courseCatalog[0];
          const courseId = seed
            ? current.onAddCourse({
                day: seed.day,
                period: seed.period,
                name: seed.title,
                room: seed.room,
                prof: seed.professor,
                credits: seed.credits,
                colorIdx: pickDistinctDayColor(list, seed.day, [], { period: seed.period, seedKey: seed.title }),
                grade: 'A+',
                category: seed.category,
                courseCode: seed.courseCode,
                absences: 0,
                examInfo: seed.examInfo,
                reviews: seed.userReviews.map((r) => r.comment),
              })
            : current.onAddCourse({
                day: 0,
                period: 2,
                name: '情報科学入門（サンプル）',
                room: '1号館201',
                prof: '担当教員',
                credits: 2,
                colorIdx: 0,
                grade: 'A+',
                category: '教養',
                courseCode: 'TUT-DEMO-101',
                absences: 0,
                examInfo: '期末試験 60% / レポート 40%（ガイド体験用）',
                reviews: ['基礎から丁寧に学べる講義です。'],
              });
          setDetailCourseId(courseId);
          if (targetId === 'tutorial-prof-style-tag') {
            setProfProfileName(seed?.professor || '担当教員');
          }
        }
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, [
    pendingTutorialTabRef,
    propsRef,
    setAddSlot,
    setArchiveOpen,
    setDetailCourseId,
    setDetailTab,
    setExamTipsShowAll,
    setGpaModalOpen,
    setImportOpen,
    setProfProfileName,
    setShareOpen,
    setToolsMenuOpen,
  ]);


}
