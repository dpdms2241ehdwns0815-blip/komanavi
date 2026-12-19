/**
 * Lightweight tutorial step index metadata imported by `src/app/page.tsx`
 * so the heavy `TutorialOverlay` UI (1,500+ lines) can be loaded lazily via `next/dynamic`.
 * Keep in 1:1 sync with `INTERACTIVE_TUTORIAL_STEPS` in `src/components/tutorial/TutorialStepDefinitions.ts`.
 */

export interface TutorialStepMeta {
  id: string;
  chapterIdx: number;
  targetId: string;
  keepOverlayOnAdvance: boolean;
  needsRecovery: boolean;
}

export const INTERACTIVE_TUTORIAL_STEP_META: readonly TutorialStepMeta[] = [
  { id: 'course_search', chapterIdx: 1, targetId: 'tutorial-course-search-btn', keepOverlayOnAdvance: false, needsRecovery: false },
  { id: 'timetable_import', chapterIdx: 1, targetId: 'tutorial-timetable-import', keepOverlayOnAdvance: false, needsRecovery: false },
  { id: 'timetable_course', chapterIdx: 1, targetId: 'tutorial-timetable-course', keepOverlayOnAdvance: true, needsRecovery: true },
  { id: 'timetable_attendance', chapterIdx: 1, targetId: 'tutorial-attendance-plus', keepOverlayOnAdvance: true, needsRecovery: true },
  { id: 'past_exam_ai', chapterIdx: 1, targetId: 'tutorial-detail-tab-ai', keepOverlayOnAdvance: true, needsRecovery: true },
  { id: 'my_ai_tutor', chapterIdx: 1, targetId: 'tutorial-ai-tutor-sample', keepOverlayOnAdvance: true, needsRecovery: true },
  { id: 'professor_pentagon', chapterIdx: 1, targetId: 'tutorial-detail-tab-reviews', keepOverlayOnAdvance: false, needsRecovery: true },
  { id: 'messages_meetup_pin', chapterIdx: 2, targetId: 'tutorial-meetup-pin-btn', keepOverlayOnAdvance: false, needsRecovery: true },
  { id: 'home_board_sort', chapterIdx: 0, targetId: 'tutorial-board-sort', keepOverlayOnAdvance: false, needsRecovery: true },
  { id: 'koma_community_entry', chapterIdx: 0, targetId: 'tutorial-komatomo-entry', keepOverlayOnAdvance: false, needsRecovery: false },
] as const;

/** Streamlined 7-step guest guide excluding member-only locked targets (e.g. DM chat composer). */
export const GUEST_TUTORIAL_STEP_META: readonly TutorialStepMeta[] = INTERACTIVE_TUTORIAL_STEP_META.filter(
  (s) =>
    s.id === 'course_search' ||
    s.id === 'timetable_import' ||
    s.id === 'timetable_course' ||
    s.id === 'timetable_attendance' ||
    s.id === 'past_exam_ai' ||
    s.id === 'home_board_sort' ||
    s.id === 'koma_community_entry'
).map((s) =>
  s.id === 'past_exam_ai'
    ? { ...s, keepOverlayOnAdvance: false }
    : s
);
