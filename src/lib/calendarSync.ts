import { Capacitor, registerPlugin } from '@capacitor/core';
import { getClassHours } from '@/data/classHours';
import {
  syncTimetableToDeviceCalendarWithDeps,
  type CalendarSyncEventPayload,
  type CalendarSyncLastState,
  type CalendarSyncRequestInput,
  type CalendarSyncResult,
} from '@/lib/calendarSyncCore';
import { exportTimetableIcs } from '@/lib/native';
import type { TimetableCourse } from '@/types/komanavi';

export * from '@/lib/calendarSyncCore';

interface CalendarSyncNativePlugin {
  syncTimetable(options: {
    calendarName: string;
    uni: string;
    semester?: string;
    planName: string;
    events: CalendarSyncEventPayload[];
  }): Promise<{ syncedCount: number; calendarName?: string }>;
}

const CalendarSync = registerPlugin<CalendarSyncNativePlugin>('CalendarSync');
const CALENDAR_SYNC_STATE_STORAGE_KEY = 'komanavi_calendar_sync_state_v1';

/** Reads last synced calendar metadata for UI badge/subtitle display. */
export function readLastCalendarSyncState(): CalendarSyncLastState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CALENDAR_SYNC_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CalendarSyncLastState>;
    if (!parsed || typeof parsed.syncedAtIso !== 'string' || typeof parsed.syncedCount !== 'number') {
      return null;
    }
    return {
      syncedAtIso: parsed.syncedAtIso,
      syncedCount: parsed.syncedCount,
      planName: typeof parsed.planName === 'string' ? parsed.planName : 'A',
      semester: typeof parsed.semester === 'string' ? parsed.semester : undefined,
      calendarName:
        typeof parsed.calendarName === 'string' && parsed.calendarName.trim()
          ? parsed.calendarName
          : 'KomaNavi 時間割',
    };
  } catch {
    return null;
  }
}

function saveLastCalendarSyncState(state: CalendarSyncLastState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CALENDAR_SYNC_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore restricted WebView storage errors
  }
}

/**
 * Formats a concise Japanese label for the last calendar sync timestamp.
 */
export function formatCalendarSyncBadgeLabel(state: CalendarSyncLastState | null): string | null {
  if (!state) return null;
  const dt = new Date(state.syncedAtIso);
  if (Number.isNaN(dt.getTime())) return '同期済み';
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `同期済み · ${dt.getMonth() + 1}/${dt.getDate()} ${hh}:${mm}`;
}

/**
 * Synchronizes the currently selected timetable plan directly into Android Google Calendar
 * or iOS Apple Calendar via native CalendarSyncPlugin, with safe .ics fallback on web browsers.
 */
export async function syncTimetableToDeviceCalendar(
  input: CalendarSyncRequestInput
): Promise<CalendarSyncResult> {
  return syncTimetableToDeviceCalendarWithDeps(input, {
    isNativePlatform: () => Capacitor.isNativePlatform(),
    getPlatform: () => {
      const p = Capacitor.getPlatform();
      if (p === 'android' || p === 'ios') return p;
      return 'web';
    },
    resolveClassHours: (uni, faculty) => getClassHours(uni, faculty),
    syncNative: (payload) => CalendarSync.syncTimetable(payload),
    exportWebIcs: (uni, courses, hours) => exportTimetableIcs(uni, courses as TimetableCourse[], hours),
    saveLastSyncState: saveLastCalendarSyncState,
  });
}
