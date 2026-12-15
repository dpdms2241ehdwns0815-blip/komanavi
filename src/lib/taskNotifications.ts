import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AttendanceEvaluation, CourseTaskItem, TaskReminderOption } from '@/lib/courseRoutine';

const TASK_NOTIF_ID_MIN = 100_000;
const TASK_NOTIF_ID_RANGE = 1_900_000_000;
const ATTENDANCE_NOTIF_ID_MIN = 50_000;
const ATTENDANCE_NOTIF_ID_RANGE = 49_000;
const NOTICE_NOTIF_ID_MIN = 20_000;
const NOTICE_NOTIF_ID_RANGE = 29_000;

/** Maps a string notice sourceRef to a stable notification ID outside 101, attendance, and task IDs. */
export function computeNoticeNotificationId(sourceRef: string): number {
  let hash = 2166136261;
  for (let i = 0; i < sourceRef.length; i += 1) {
    hash ^= sourceRef.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return NOTICE_NOTIF_ID_MIN + ((hash >>> 0) % NOTICE_NOTIF_ID_RANGE);
}

/** Requests notification permission when the user enables favorite transit alerts (native or Web). */
export async function requestTransitNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (isNativeNotificationAvailable()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display === 'granted') return true;
      if (status.display === 'prompt') {
        const res = await LocalNotifications.requestPermissions();
        return res.display === 'granted';
      }
      return false;
    } catch {
      return false;
    }
  }
  try {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      return perm === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

/** Dispatches a native OS notification (or Web Notification when granted) for incoming live alerts. */
export async function notifyAcademicOrCourseNotice(params: {
  sourceRef: string;
  title: string;
  body: string;
  kind:
    | 'academic_notice'
    | 'cancel_notice'
    | 'transit_notice'
    | 'cafeteria_notice'
    | 'calendar_notice'
    | 'shuttle_notice'
    | 'campus_life_notice';
  targetTab: number;
}): Promise<boolean> {
  if (isNativeNotificationAvailable()) {
    const notifId = computeNoticeNotificationId(params.sourceRef);
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display !== 'granted') return false;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title: params.title.slice(0, 120),
            body: params.body.slice(0, 240),
            channelId: 'komanavi_default',
            schedule: { at: new Date(Date.now() + 800), allowWhileIdle: true },
            extra: {
              type: params.kind,
              targetTab: String(params.targetTab),
            },
          },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined') return false;
  if (params.kind === 'transit_notice') {
    try {
      window.dispatchEvent(
        new CustomEvent('komanavi-foreground-push', {
          detail: {
            type: params.kind,
            targetTab: String(params.targetTab),
            title: params.title.slice(0, 120),
            body: params.body.slice(0, 240),
          },
        })
      );
    } catch {
      // Ignore foreground event errors
    }
  }
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(params.title.slice(0, 120), {
        body: params.body.slice(0, 240),
        tag: params.sourceRef,
      });
      return true;
    }
  } catch {
    // Ignore browser notification restrictions
  }
  return params.kind === 'transit_notice';
}

/** Maps a string course key to a stable notification ID isolated from ID 101 and task IDs. */
export function computeAttendanceAlertNotificationId(courseKey: string): number {
  let hash = 2166136261;
  for (let i = 0; i < courseKey.length; i += 1) {
    hash ^= courseKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ATTENDANCE_NOTIF_ID_MIN + ((hash >>> 0) % ATTENDANCE_NOTIF_ID_RANGE);
}

/** Formats concise Japanese alert title and body for absence warning/danger states. */
export function buildAttendanceRiskMessage(
  courseName: string,
  evaluation: Pick<AttendanceEvaluation, 'status' | 'effectiveAbsences' | 'maxAbsences' | 'remainingAbsences'>
): { title: string; body: string } {
  const cleanName = courseName.trim() || '履修講義';
  if (evaluation.status === 'danger') {
    return {
      title: `落単危険 · ${cleanName}`,
      body: `欠席換算 ${evaluation.effectiveAbsences}/${evaluation.maxAbsences}回（上限到達）`,
    };
  }
  return {
    title: `欠席警戒 · ${cleanName}`,
    body: `欠席換算 ${evaluation.effectiveAbsences}/${evaluation.maxAbsences}回（あと1回で上限）`,
  };
}

/** Fires an immediate native local notification when a course enters warning or danger absence state. */
export async function notifyAttendanceRiskWarning(params: {
  courseKey: string;
  courseName: string;
  evaluation: AttendanceEvaluation;
}): Promise<boolean> {
  if (params.evaluation.status === 'safe' || !isNativeNotificationAvailable()) return false;
  const notifId = computeAttendanceAlertNotificationId(params.courseKey);
  try {
    await LocalNotifications.cancel({ notifications: [{ id: notifId }] }).catch(() => {});
    const status = await LocalNotifications.checkPermissions();
    let granted = status.display === 'granted';
    if (!granted && status.display === 'prompt') {
      const requested = await LocalNotifications.requestPermissions();
      granted = requested.display === 'granted';
    }
    if (!granted) return false;

    const { title, body } = buildAttendanceRiskMessage(params.courseName, params.evaluation);
    await LocalNotifications.schedule({
      notifications: [
        {
          id: notifId,
          title,
          body,
          channelId: 'komanavi_default',
          schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true },
          extra: {
            type: 'attendance_warning',
            targetTab: '1',
            courseKey: params.courseKey,
          },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/** Maps a string task ID to a stable positive 32-bit notification ID well above reserved ID 101. */
export function computeTaskNotificationId(taskId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < taskId.length; i += 1) {
    hash ^= taskId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return TASK_NOTIF_ID_MIN + ((hash >>> 0) % TASK_NOTIF_ID_RANGE);
}

/** Computes the exact trigger timestamp (24h or 3h before `dueAt`), or null when invalid/past/disabled. */
export function computeTaskReminderTriggerAt(
  dueAt: string,
  reminder: TaskReminderOption,
  now: Date = new Date()
): Date | null {
  if (reminder === 'none') return null;
  const dueMs = new Date(dueAt).getTime();
  if (!Number.isFinite(dueMs)) return null;
  const offsetMs = reminder === '24h' ? 24 * 60 * 60 * 1000 : 3 * 60 * 60 * 1000;
  const triggerMs = dueMs - offsetMs;
  if (triggerMs <= now.getTime()) return null;
  return new Date(triggerMs);
}

function isNativeNotificationAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');
  } catch {
    return false;
  }
}

/** Schedules or updates a native local notification for a course task. Quietly no-ops on web or denied permission. */
export async function syncTaskReminderNotification(task: CourseTaskItem): Promise<boolean> {
  if (!isNativeNotificationAvailable()) return false;
  const notifId = computeTaskNotificationId(task.id);

  try {
    await LocalNotifications.cancel({ notifications: [{ id: notifId }] }).catch(() => {});
    if (task.completed) return false;

    const triggerAt = computeTaskReminderTriggerAt(task.dueAt, task.reminder);
    if (!triggerAt) return false;

    const status = await LocalNotifications.checkPermissions();
    let granted = status.display === 'granted';
    if (!granted && status.display === 'prompt') {
      const requested = await LocalNotifications.requestPermissions();
      granted = requested.display === 'granted';
    }
    if (!granted) return false;

    const offsetLabel = task.reminder === '24h' ? '24時間前' : '3時間前';
    await LocalNotifications.schedule({
      notifications: [
        {
          id: notifId,
          title: `${task.courseName || task.type}（あと${offsetLabel}）`,
          body: `${task.title} の締切が近づいています`,
          channelId: 'komanavi_default',
          schedule: { at: triggerAt, allowWhileIdle: true },
          extra: {
            type: 'task_reminder',
            targetTab: '1',
            taskId: task.id,
            courseKey: task.courseKey,
          },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/** Cancels a single scheduled task reminder notification safely on native runtimes. */
export async function cancelTaskReminderNotification(taskId: string): Promise<void> {
  if (!isNativeNotificationAvailable()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: computeTaskNotificationId(taskId) }] });
  } catch {
    // Ignore native cancellation failures
  }
}

/** Cancels multiple scheduled task reminder notifications safely on native runtimes. */
export async function cancelTaskReminderNotifications(taskIds: readonly string[]): Promise<void> {
  if (!isNativeNotificationAvailable() || taskIds.length === 0) return;
  try {
    await LocalNotifications.cancel({
      notifications: taskIds.map((id) => ({ id: computeTaskNotificationId(id) })),
    });
  } catch {
    // Ignore native cancellation failures
  }
}

export async function cancelAllTaskReminderNotifications(): Promise<void> {
  if (!isNativeNotificationAvailable()) return;
  try {
    const pending = await LocalNotifications.getPending();
    const ids = pending.notifications
      .filter((notification) => notification.extra?.type === 'task_reminder')
      .map((notification) => notification.id);
    if (ids.length) await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
  } catch {
    // Account cleanup should continue if the OS notification service is unavailable.
  }
}
