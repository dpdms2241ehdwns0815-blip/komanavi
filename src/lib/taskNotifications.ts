import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { CourseTaskItem, TaskReminderOption } from '@/lib/courseRoutine';

const TASK_NOTIF_ID_MIN = 100_000;
const TASK_NOTIF_ID_RANGE = 1_900_000_000;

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
          title: `【${task.type} · ${offsetLabel}】${task.courseName || '講義タスク'}`,
          body: `${task.title} の締切が近づいています`,
          schedule: { at: triggerAt, allowWhileIdle: true },
          extra: {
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
