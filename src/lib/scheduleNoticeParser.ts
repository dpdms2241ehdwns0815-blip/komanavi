import { findMatchingEnrolledCourse } from '@/lib/noticeEngine';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

export type ScheduleNoticeAction = 'cancelled' | 'makeup' | 'room_change' | 'normal';

export interface ParsedScheduleNotice {
  action: ScheduleNoticeAction;
  suggestedCourseName: string;
  extractedRoom: string | null;
  day: number | null;
  period: number | null;
  rawTitle: string;
  sourceUrl: string | null;
}

export interface ScheduleNoticeMatch {
  planCode: PlanCode;
  course: TimetableCourse;
  matchReason: 'title' | 'slot';
}

const DAY_CHAR_TO_INDEX: Record<string, number> = {
  月: 0,
  火: 1,
  水: 2,
  木: 3,
  金: 4,
  土: 5,
};

const SYSTEM_INTRO_PREFIXES = ['【自動購読】', '【公式移行完了】'] as const;

/**
 * Returns true only when an incoming notice message represents an actionable class schedule notice
 * (cancellation, makeup class, or room change), excluding onboarding/system subscription banners.
 */
export function isActionableScheduleNoticeMessage(msg: {
  id?: string;
  from?: string;
  text: string;
}): boolean {
  if (msg.from === 'me' || msg.from === 'system') return false;
  if (msg.id?.startsWith('uni_notice_init_') || msg.id?.startsWith('uni_official_upgrade_')) {
    return false;
  }
  const text = (msg.text ?? '').trim();
  if (!text) return false;
  if (SYSTEM_INTRO_PREFIXES.some((prefix) => text.startsWith(prefix))) {
    return false;
  }
  return (
    text.includes('休講') ||
    text.includes('補講') ||
    text.includes('教室変更') ||
    text.includes('講義室変更') ||
    text.includes('時限変更')
  );
}

function cleanExtractedRoom(raw: string): string | null {
  const cleaned = raw
    .normalize('NFKC')
    .replace(/^[:：\s「『【(\[]+/, '')
    .replace(/[」』】)\]。、.,\s]+$/, '')
    .trim();
  if (!cleaned || /^https?:\/\//i.test(cleaned)) return null;
  if (cleaned.length < 2 || cleaned.length > 32) return null;
  if (/^(予定|未定|後日|確認|詳細|連絡|変更|休講|補講)$/.test(cleaned)) return null;
  return cleaned;
}

function extractRoomFromNoticeText(textWithoutUrls: string): string | null {
  const patterns: RegExp[] = [
    /(?:変更後(?:の)?(?:教室|講義室)|新(?:教室|講義室))\s*[:：]?\s*([^\s、。,.\n」』)】]+)/,
    /(?:→|->|⇒)\s*([^\s、。,.\n」』)】]+)/,
    /(?:教室変更|講義室変更)\s*[:：]\s*([^\s、。,.\n」』)】]+)/,
    /(?:教室|講義室)\s*[:：]\s*([^\s、。,.\n」』)】]+)/,
  ];
  for (const pat of patterns) {
    const m = textWithoutUrls.match(pat);
    if (m?.[1]) {
      const room = cleanExtractedRoom(m[1]);
      if (room) return room;
    }
  }
  return null;
}

function extractDayAndPeriod(normalizedText: string): { day: number | null; period: number | null } {
  const fullMatch = normalizedText.match(/([月火水木金土])(?:曜(?:日)?)?\s*([1-6])(?:限|時限)?/);
  if (fullMatch) {
    return {
      day: DAY_CHAR_TO_INDEX[fullMatch[1]] ?? null,
      period: Number(fullMatch[2]),
    };
  }
  const periodOnlyMatch = normalizedText.match(/([1-6])\s*(?:限|時限)/);
  return {
    day: null,
    period: periodOnlyMatch ? Number(periodOnlyMatch[1]) : null,
  };
}

function extractSuggestedCourseName(textWithoutUrls: string): string {
  const quotedMatch = textWithoutUrls.match(/[「『]([^」』]{2,40})[」』]/);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim();
  }

  const firstLine = (textWithoutUrls.split(/\r?\n/)[0] ?? '').trim();
  const cleaned = firstLine
    .replace(/^【[^】]{1,24}】\s*/, '')
    .replace(/\([^)]*[月火水木金土][^)1-6]*[1-6]限?[^)]*\)/g, ' ')
    .replace(/（[^）]*[月火水木金土][^）]*[1-6]限?[^）]*）/g, ' ')
    .replace(/\d{1,2}[\/月]\d{1,2}日?/g, ' ')
    .replace(/[月火水木金土](?:曜(?:日)?)?\s*[1-6](?:限|時限)?/g, ' ')
    .replace(/(?:→|->|⇒)\s*[^\s、。]+/g, ' ')
    .replace(/(?:は|の)?(?:休講連絡|補講連絡|教室変更|講義室変更|休講予定|補講予定|休講|補講)(?:です|になりました|のお知らせ|について|連絡)?/g, ' ')
    .replace(/[()（）【】「」『』\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 2) {
    return cleaned.slice(0, 48);
  }
  return firstLine.replace(/^【[^】]{1,24}】\s*/, '').slice(0, 48).trim();
}

/**
 * Parses a Japanese university schedule notice into action type, target day/period,
 * classroom update, suggested course title, and optional source URL.
 */
export function parseScheduleNotice(noticeText: string): ParsedScheduleNotice {
  const raw = (noticeText ?? '').trim();
  const urlMatch = raw.match(/https?:\/\/[^\s]+/i);
  const sourceUrl = urlMatch ? urlMatch[0] : null;
  const textWithoutUrls = raw.replace(/https?:\/\/[^\s]+/gi, ' ').trim();
  const normalized = textWithoutUrls.normalize('NFKC');

  let action: ScheduleNoticeAction = 'cancelled';
  if (normalized.includes('休講解除') || normalized.includes('通常通り') || normalized.includes('通常授業')) {
    action = 'normal';
  } else if (normalized.includes('休講')) {
    action = 'cancelled';
  } else if (normalized.includes('補講')) {
    action = 'makeup';
  } else if (normalized.includes('教室変更') || normalized.includes('講義室変更') || normalized.includes('教室:')) {
    action = 'room_change';
  }

  const { day, period } = extractDayAndPeriod(normalized);
  const extractedRoom = extractRoomFromNoticeText(normalized);
  const suggestedCourseName = extractSuggestedCourseName(normalized);
  const rawTitle = (textWithoutUrls.split(/\r?\n/)[0] ?? textWithoutUrls).trim();

  return {
    action,
    suggestedCourseName,
    extractedRoom,
    day,
    period,
    rawTitle,
    sourceUrl,
  };
}

/**
 * Finds the best matching enrolled course across Plans A/B/C (prioritizing `activePlan`),
 * matching first by course title/code and second by day+period slot when present.
 */
export function findScheduleNoticeMatchAcrossPlans(
  plans: Record<PlanCode, TimetableCourse[]>,
  activePlan: PlanCode,
  noticeText: string
): ScheduleNoticeMatch | null {
  const parsed = parseScheduleNotice(noticeText);
  const planOrder: PlanCode[] = [
    activePlan,
    ...(['A', 'B', 'C'] as const).filter((p) => p !== activePlan),
  ];

  for (const planCode of planOrder) {
    const list = plans[planCode] ?? [];
    const byTitle = findMatchingEnrolledCourse(
      list,
      parsed.suggestedCourseName || parsed.rawTitle,
      noticeText
    );
    if (byTitle) {
      return { planCode, course: byTitle, matchReason: 'title' };
    }
  }

  if (parsed.day !== null && parsed.period !== null) {
    for (const planCode of planOrder) {
      const list = plans[planCode] ?? [];
      const bySlot = list.find((c) => c.day === parsed.day && c.period === parsed.period);
      if (bySlot) {
        return { planCode, course: bySlot, matchReason: 'slot' };
      }
    }
  }

  return null;
}

/**
 * Builds the `TimetableCourse` patch corresponding to a schedule notice action and optional room.
 */
export function buildScheduleNoticeCoursePatch(params: {
  course: TimetableCourse;
  action: ScheduleNoticeAction;
  roomInput?: string;
}): Partial<TimetableCourse> {
  const { course, action, roomInput } = params;
  const trimmedRoom = (roomInput ?? '').trim();

  if (action === 'cancelled') {
    return { status: 'cancelled' };
  }
  if (action === 'makeup') {
    return {
      status: 'makeup',
      ...(trimmedRoom && trimmedRoom !== course.room ? { room: trimmedRoom } : {}),
    };
  }
  if (action === 'room_change') {
    return {
      ...(trimmedRoom ? { room: trimmedRoom } : {}),
      ...(course.status === 'cancelled' ? { status: 'normal' } : {}),
    };
  }
  return {
    status: 'normal',
    ...(trimmedRoom && trimmedRoom !== course.room ? { room: trimmedRoom } : {}),
  };
}
