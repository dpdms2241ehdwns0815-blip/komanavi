export const DEFAULT_UNDERLAY_COOLDOWN_MS = 90_000;
export const DEFAULT_UNDERLAY_DELAY_MS = 220;
export const DEFAULT_UNDERLAY_DEBOUNCE_MS = 500;
export const DEFAULT_UNDERLAY_AUTO_DISMISS_MS = 6_500;
export const DEFAULT_UNDERLAY_LIFT_HEIGHT_PX = 80;

export interface UnderlaySuggestion {
  /** Unique key used for cooldown and duplicate suppression. */
  id: string;
  /** Short Japanese contextual eyebrow (e.g. "講義を追加しました", "次のアクション"). */
  eyebrow?: string;
  /** Primary single-line Japanese action label. */
  label: string;
  /** Semantic action identifier dispatched when the user taps the suggestion. */
  actionId: string;
}

export interface UnderlayRevealState {
  active: UnderlaySuggestion | null;
  lastTriggeredAtById: Record<string, number>;
  lastActionId: string | null;
  dismissCount: number;
}

export type UnderlayRevealAction =
  | { type: 'SHOW'; suggestion: UnderlaySuggestion; nowMs?: number }
  | { type: 'DISMISS' }
  | { type: 'TRIGGER_ACTION'; actionId?: string };

export interface ShouldTriggerUnderlayParams {
  id: string;
  nowMs: number;
  state: UnderlayRevealState;
  tutorialActive?: boolean;
  hasActiveOverlay?: boolean;
  cooldownMs?: number;
  suppressSameSession?: boolean;
}

/** Creates an initial empty state for the underlay reveal controller. */
export function createUnderlayRevealState(): UnderlayRevealState {
  return {
    active: null,
    lastTriggeredAtById: {},
    lastActionId: null,
    dismissCount: 0,
  };
}

/**
 * Pure guard deciding whether an underlay suggestion may reveal right now.
 * Blocks reveal while a tutorial or blocking modal/overlay is open, or within the per-id cooldown window.
 */
export function shouldTriggerUnderlay(params: ShouldTriggerUnderlayParams): boolean {
  const cleanId = params.id.trim();
  if (!cleanId) return false;
  if (params.tutorialActive) return false;
  if (params.hasActiveOverlay) return false;

  const lastAt = params.state.lastTriggeredAtById[cleanId];
  if (typeof lastAt === 'number' && Number.isFinite(lastAt)) {
    if (params.suppressSameSession) return false;
    const cooldownMs =
      typeof params.cooldownMs === 'number' && Number.isFinite(params.cooldownMs)
        ? Math.max(0, params.cooldownMs)
        : DEFAULT_UNDERLAY_COOLDOWN_MS;
    if (params.nowMs - lastAt < cooldownMs) return false;
  }

  return true;
}

/** Pure state transition reducer for SHOW, DISMISS, and TRIGGER_ACTION events. */
export function reduceUnderlayState(
  state: UnderlayRevealState,
  action: UnderlayRevealAction
): UnderlayRevealState {
  switch (action.type) {
    case 'SHOW': {
      const nowMs =
        typeof action.nowMs === 'number' && Number.isFinite(action.nowMs)
          ? action.nowMs
          : Date.now();
      return {
        ...state,
        active: action.suggestion,
        lastActionId: null,
        lastTriggeredAtById: {
          ...state.lastTriggeredAtById,
          [action.suggestion.id]: nowMs,
        },
      };
    }
    case 'DISMISS': {
      if (!state.active) return state;
      return {
        ...state,
        active: null,
        dismissCount: state.dismissCount + 1,
      };
    }
    case 'TRIGGER_ACTION': {
      if (!state.active) return state;
      return {
        ...state,
        active: null,
        lastActionId: action.actionId ?? state.active.actionId,
      };
    }
    default:
      return state;
  }
}

/** Dead-end #1 suggestion shown right after adding a course to the timetable. */
export function buildCourseAddedUnderlaySuggestion(): UnderlaySuggestion {
  return {
    id: 'timetable_course_added_share',
    eyebrow: '講義を追加しました',
    label: '時間割を画像でシェア',
    actionId: 'open_timetable_share',
  };
}

export type TimetableAddSource = 'manual_or_syllabus' | 'ocr_import';

export interface ResolveTimetableAddUnderlayParams {
  isGuest: boolean;
  source: TimetableAddSource;
  alreadySuggestedGuestSave: boolean;
}

export const SCHEDULE_NOTICE_APPLIED_EVENT = 'komanavi-schedule-notice-applied';
export const TIMETABLE_OCR_IMPORTED_EVENT = 'komanavi-timetable-ocr-imported';

export interface ScheduleNoticeAppliedEventDetail {
  appliedCount: number;
  courseId?: string | null;
}

/**
 * Resolves the priority underlay suggestion after adding or importing timetable courses:
 * - First timetable registration by an unauthenticated guest -> cloud save via university email auth.
 * - Authenticated users, provisional freshmen, or subsequent guest registrations -> timetable share card.
 */
export function resolveTimetableAddUnderlay(
  params: ResolveTimetableAddUnderlayParams
): UnderlaySuggestion {
  if (params.isGuest && !params.alreadySuggestedGuestSave) {
    return {
      id: 'timetable-guest-save',
      eyebrow: '時間割をクラウドに保存',
      label: '大学メール認証で時間割を保存',
      actionId: 'open-auth-gate',
    };
  }

  if (params.source === 'ocr_import') {
    return {
      id: 'timetable-ocr-share',
      eyebrow: '時間割を取り込みました',
      label: '時間割を画像でシェア',
      actionId: 'open-share',
    };
  }

  return {
    id: 'timetable_course_added_share',
    eyebrow: '講義を追加しました',
    label: '時間割を画像でシェア',
    actionId: 'open-share',
  };
}

/**
 * Dead-end #5 suggestion when staying on Home or Messages after applying a cancel/makeup notice.
 */
export function buildCancelNoticeAppliedUnderlay(appliedCount: number): UnderlaySuggestion {
  const count = Math.max(1, Math.floor(Number.isFinite(appliedCount) ? appliedCount : 1));
  return {
    id: 'cancel-notice-applied',
    eyebrow: count > 1 ? `${count}件を時間割に反映しました` : '時間割に反映しました',
    label: '反映した時間割を確認する',
    actionId: 'go-to-timetable',
  };
}

/**
 * Lightweight post-navigation confirmation underlay on the Timetable screen when
 * ScheduleNoticeApplyModal has already switched to the Timetable chapter.
 */
export function buildCancelNoticeTimetableConfirmUnderlay(
  appliedCount: number,
  courseId?: string | null
): UnderlaySuggestion {
  const count = Math.max(1, Math.floor(Number.isFinite(appliedCount) ? appliedCount : 1));
  const hasCourse = Boolean(courseId && courseId.trim());
  return {
    id: 'cancel-notice-confirmed-on-timetable',
    eyebrow: count > 1 ? `${count}件を時間割に反映しました` : '時間割に反映しました',
    label: hasCourse ? '反映した講義の詳細を確認する' : '時間割を画像でシェア',
    actionId: hasCourse ? 'open-applied-course' : 'open-share',
  };
}

/** Dead-end #2 suggestion shown right after completing a task or recording attendance. */
export function buildRoutineCompletedUnderlaySuggestion(params: {
  kind: 'task_completed' | 'attendance_recorded';
  remainingIncompleteCount: number;
}): UnderlaySuggestion {
  const remaining = Math.max(0, Math.floor(params.remainingIncompleteCount));
  const eyebrow =
    params.kind === 'task_completed' ? '課題を完了しました' : '出欠を記録しました';

  if (remaining > 0) {
    return {
      id:
        params.kind === 'task_completed'
          ? 'routine_task_completed_remaining'
          : 'routine_attendance_recorded_remaining',
      eyebrow,
      label: `未完了の課題（あと${remaining}件）を見る`,
      actionId: 'open_task_overview',
    };
  }

  return {
    id:
      params.kind === 'task_completed'
        ? 'routine_task_completed_all_done'
        : 'routine_attendance_recorded_all_done',
    eyebrow,
    label: 'すべての課題が完了しました・時間割へ',
    actionId: 'return_to_timetable',
  };
}
