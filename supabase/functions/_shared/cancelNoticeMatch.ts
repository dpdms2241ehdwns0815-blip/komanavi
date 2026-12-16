export function normalizeCourseCore(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/g, '')
    .replace(/[\s　・:：\-_/()（）【】「」『』\[\]]/g, '')
    .replace(/[0-9A-Za-z]+$/g, '')
    .toLowerCase();
}

const WEEKDAY_MAP: Record<string, number> = {
  月: 0,
  火: 1,
  水: 2,
  木: 3,
  金: 4,
  土: 5,
};

export interface NoticeScheduleHints {
  dayOfWeek: number | null;
  period: number | null;
}

/**
 * Extracts explicit weekday (`day_of_week`: 0..5 for Mon..Sat) and period (`1..14`)
 * mentioned in a university cancel/makeup/room-change notice title or body.
 */
export function extractNoticeScheduleHints(text: string): NoticeScheduleHints {
  const norm = (text ?? '').normalize('NFKC');
  let dayOfWeek: number | null = null;
  let period: number | null = null;

  const dayPatterns = [
    /([月火水木金土])(?:曜日|曜)/,
    /[（(\[【]([月火水木金土])[）)\]】]/,
    /([月火水木金土])[\s・]*([1-9]|1[0-4])(?:時?限|講時)?(?:\b|[^\d])/,
  ];
  for (const re of dayPatterns) {
    const m = norm.match(re);
    if (m && m[1] && m[1] in WEEKDAY_MAP) {
      dayOfWeek = WEEKDAY_MAP[m[1]];
      if (m[2] && period === null) {
        const p = Number.parseInt(m[2], 10);
        if (Number.isInteger(p) && p >= 1 && p <= 14) period = p;
      }
      break;
    }
  }

  if (period === null) {
    const periodMatch = norm.match(/第?\s*([1-9]|1[0-4])\s*(?:時限目?|限目?|講時)/);
    if (periodMatch && periodMatch[1]) {
      const p = Number.parseInt(periodMatch[1], 10);
      if (Number.isInteger(p) && p >= 1 && p <= 14) period = p;
    }
  }

  return { dayOfWeek, period };
}

export interface EnrolledCourseCandidate {
  userId: string;
  courseName: string;
  dayOfWeek?: number | null;
  period?: number | null;
  instructor?: string | null;
}

function splitInstructorTokens(rawInstructor?: string | null): string[] {
  const cleaned = (rawInstructor ?? '')
    .normalize('NFKC')
    .replace(/(?:先生|教授|准教授|講師|助教|非常勤|担当教員|担当)/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/[/／・、,\s　&＆()（）]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^(?:未定|TBA|教員|他)$/i.test(t));
}

function hasDelimitedShortTitleMatch(noticeNorm: string, courseNorm: string): boolean {
  if (!courseNorm) return false;
  const escaped = courseNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Avoid matching e.g. "法学" inside "法学部" or "憲法学" when no schedule hints exist
  const re = new RegExp(`(?:^|[^\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}A-Za-z0-9])${escaped}(?:$|[^\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}A-Za-z0-9])`, 'u');
  return re.test(noticeNorm);
}

/**
 * Matches a cancel/makeup/room-change notice against an enrolled timetable row while
 * avoiding false positives on short ambiguous names (e.g. "法学" vs "法学部") and
 * respecting explicit weekday/period constraints when present.
 */
export function doesCancelNoticeMatchCourse(
  noticeTitle: string,
  noticeDetail: string,
  course: EnrolledCourseCandidate
): boolean {
  const combinedText = `${noticeTitle ?? ''} ${noticeDetail ?? ''}`.normalize('NFKC');
  const titleNorm = (noticeTitle ?? '').normalize('NFKC');
  const courseRaw = (course.courseName ?? '').normalize('NFKC').trim();
  if (!courseRaw || !titleNorm) return false;

  const normNotice = normalizeCourseCore(titleNorm);
  const core = normalizeCourseCore(courseRaw);
  const rawIncludes = titleNorm.includes(courseRaw);
  const coreIncludes = core.length >= 2 && normNotice.includes(core);
  if (!rawIncludes && !coreIncludes) return false;

  const hints = extractNoticeScheduleHints(combinedText);
  if (
    hints.dayOfWeek !== null &&
    typeof course.dayOfWeek === 'number' &&
    hints.dayOfWeek !== course.dayOfWeek
  ) {
    return false;
  }
  if (
    hints.period !== null &&
    typeof course.period === 'number' &&
    hints.period !== course.period
  ) {
    return false;
  }

  const instructorTokens = splitInstructorTokens(course.instructor);
  const instructorMatched =
    instructorTokens.length > 0 && instructorTokens.some((tok) => combinedText.includes(tok));
  const scheduleConfirmed =
    (hints.dayOfWeek !== null && hints.dayOfWeek === course.dayOfWeek) ||
    (hints.period !== null && hints.period === course.period) ||
    instructorMatched;

  // Short course cores (<= 3 chars like "法学", "経済", "英語") require either a clean delimited
  // title token boundary OR corroborating weekday/period/instructor confirmation.
  if (core.length <= 3) {
    if (scheduleConfirmed) return true;
    return rawIncludes && hasDelimitedShortTitleMatch(titleNorm, courseRaw);
  }

  return true;
}

export function buildCancelNoticeSourceRef(params: {
  universityId: string;
  targetDate: string;
  link?: string;
  feedUrl?: string;
  fallbackUrl?: string;
  title: string;
  fallbackId?: string;
}): string {
  const cleanLink = (params.link ?? '').trim();
  const hasUniqueArticleUrl =
    cleanLink.length > 0 &&
    cleanLink !== (params.feedUrl ?? '').trim() &&
    cleanLink !== (params.fallbackUrl ?? '').trim();
  const key = hasUniqueArticleUrl
    ? `${params.universityId}|${params.targetDate}|${cleanLink}`
    : params.fallbackId
      ? `id|${params.fallbackId}`
      : `${params.universityId}|${params.targetDate}|${normalizeCourseCore(params.title) || params.title}`;

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const ch = key.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `cancel_${params.targetDate}_${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}
