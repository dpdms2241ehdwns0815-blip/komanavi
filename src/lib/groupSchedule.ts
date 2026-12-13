import { meetupDate } from './meetupDate';

export const weekdays = ['月', '火', '水', '木', '金', '土', '日'];
export const modes = { free: '随時', once: '日付指定', weekly: '毎週' };
export type Mode = keyof typeof modes;

// Store an unfinished selection in the private draft only. Rooms still use schedule_label.
export function parseDraft(value: string) {
  const [prefix, mode, selection = '', start = '', end = ''] = value.split('|');
  if (prefix === 'schedule' && (mode === 'weekly' || mode === 'once')) {
    return { mode, selection, start, end, legacy: '' } as const;
  }
  return { mode: 'free', selection: '', start: '', end: '', legacy: value } as const;
}

export function groupSchedule(value: string, today = meetupDate().iso) {
  const { mode, selection, start, end, legacy } = parseDraft(value);
  if (mode === 'free') return { label: legacy || '随時・空きコマ' };
  let label: string;
  if (mode === 'once') {
    const date = new Date(selection + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== selection || selection < today)
      return { error: '今日以降の日付を選んでください。' };
    label = selection.replaceAll('-', '/') + '（' + '日月火水木金土'[date.getUTCDay()] + '）';
  } else {
    const days = weekdays.filter(day => selection.includes(day));
    if (!days.length) return { error: '活動する曜日を選んでください。' };
    label = days.length === 7 ? '毎日' : '毎週 ' + days.join('・');
  }
  if (end && (!start || end <= start)) return { error: '終了時刻は開始時刻より後にしてください。' };
  return { label: label + (start ? ' ' + start + '〜' + end : '') };
}
