export interface AcademicCalendarDdayAlert {
  eventDateIso: string;
  daysUntil: number;
  summaryLine: string;
  pushTitle: string;
  sourceRefKey: string;
}

const ACADEMIC_MILESTONE_RE =
  /(授業開始|授業終了|履修(?:登録|修正|変更|削除)?|科目登録|抽選(?:登録)?|締切|期限|定期試験|期末試験|中間試験|追試|再試験|休校|祝日授業|成績発表|集中講義)/;

const CAFETERIA_CLOSED_RE = /(本日休業|臨時休業|全店休業|休業中|営業休止|閉店中)/;

const CAFETERIA_LOW_VALUE_RE = /(?:の営業時間・メニューを確認できます|公式サイトにてご確認ください)$/;

const URGENT_SHUTTLE_RE =
  /(運休|運行見合わせ|臨時ダイヤ|減便|時刻変更|ダイヤ改正|特別ダイヤ|台風|警報)/;

const URGENT_CAMPUS_LIFE_RE =
  /(休館|臨時閉館|開館時間変更|時間変更|延長開館|短縮開館|健康診断|奨学金|申請期限|提出期限|台風|警報|停電|断水|システムメンテナンス)/;

function toJstDateParts(nowMs: number = Date.now()): {
  year: number;
  month: number;
  day: number;
  dow: number;
  midnightUtcMs: number;
} {
  const jst = new Date(nowMs + 9 * 3600_000);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const dow = jst.getUTCDay();
  const midnightUtcMs = Date.UTC(year, month - 1, day);
  return { year, month, day, dow, midnightUtcMs };
}

/** Approximation of Japanese national holidays + fixed/Happy-Monday holidays in JST. */
export function isJapaneseHolidayJst(nowMs: number = Date.now()): boolean {
  const { year, month, day, dow } = toJstDateParts(nowMs);
  if (dow === 0) return true;

  // Fixed national holidays + New Year break (12/29-1/3)
  if ((month === 12 && day >= 29) || (month === 1 && day <= 3)) return true;
  if (month === 2 && (day === 11 || day === 23)) return true;
  if (month === 4 && day === 29) return true;
  if (month === 5 && day >= 3 && day <= 6) return true;
  if (month === 8 && day === 11) return true;
  if (month === 11 && (day === 3 || day === 23)) return true;

  // Happy Monday holidays: Coming of Age (2nd Mon Jan), Marine (3rd Mon Jul), Respect for Aged (3rd Mon Sep), Sports (2nd Mon Oct)
  const nthMonday = dow === 1 ? Math.ceil(day / 7) : 0;
  if (month === 1 && nthMonday === 2) return true;
  if (month === 7 && nthMonday === 3) return true;
  if (month === 9 && nthMonday === 3) return true;
  if (month === 10 && nthMonday === 2) return true;

  // Equinox days (approx 20/21 Mar & 22/23 Sep)
  const vernal = Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  const autumnal = Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
  if (month === 3 && day === vernal) return true;
  if (month === 9 && day === autumnal) return true;

  return false;
}

/**
 * Extracts upcoming actionable D-0 / D-1 / D-3 / D-7 academic calendar milestones from
 * scraped calendar lines so pushes only fire near real deadlines/exams/semester starts.
 */
export function extractAcademicCalendarDdayAlert(
  lines: readonly string[],
  nowMs: number = Date.now()
): AcademicCalendarDdayAlert | null {
  const { year: curYear, month: curMonth, midnightUtcMs } = toJstDateParts(nowMs);
  const TARGET_OFFSETS = new Set([0, 1, 3, 7]);
  let best: AcademicCalendarDdayAlert | null = null;

  for (const rawLine of lines) {
    const line = (rawLine ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!line || !ACADEMIC_MILESTONE_RE.test(line)) continue;

    const fullDateMatch = line.match(/(\d{4})\s*[年\/\-]\s*(\d{1,2})\s*[月\/\-]\s*(\d{1,2})日?/);
    const shortDateMatch = !fullDateMatch
      ? line.match(/(\d{1,2})\s*[月\/]\s*(\d{1,2})日?/)
      : null;

    let targetYear = curYear;
    let targetMonth = 0;
    let targetDay = 0;

    if (fullDateMatch) {
      targetYear = Number(fullDateMatch[1]);
      targetMonth = Number(fullDateMatch[2]);
      targetDay = Number(fullDateMatch[3]);
    } else if (shortDateMatch) {
      targetMonth = Number(shortDateMatch[1]);
      targetDay = Number(shortDateMatch[2]);
      // Wrap year boundary (e.g., checking Dec for Jan-Mar dates)
      if (curMonth >= 11 && targetMonth <= 3) {
        targetYear = curYear + 1;
      } else if (curMonth <= 2 && targetMonth >= 11) {
        targetYear = curYear - 1;
      }
    } else {
      continue;
    }

    if (
      !Number.isFinite(targetYear) ||
      targetMonth < 1 ||
      targetMonth > 12 ||
      targetDay < 1 ||
      targetDay > 31
    ) {
      continue;
    }

    const targetUtcMs = Date.UTC(targetYear, targetMonth - 1, targetDay);
    const daysUntil = Math.round((targetUtcMs - midnightUtcMs) / 86_400_000);
    if (!TARGET_OFFSETS.has(daysUntil)) continue;

    const isoDate = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
    const prefix =
      daysUntil === 0
        ? '📅 本日の学事予定'
        : daysUntil === 1
          ? '📅 明日の学事予定'
          : `📅 あと${daysUntil}日の学事予定`;
    const candidate: AcademicCalendarDdayAlert = {
      eventDateIso: isoDate,
      daysUntil,
      summaryLine: line.slice(0, 84),
      pushTitle: `${prefix} · ${line.slice(0, 26)}`,
      sourceRefKey: `dday_${isoDate}_d${daysUntil}`,
    };

    if (!best || candidate.daysUntil < best.daysUntil) {
      best = candidate;
    }
  }

  return best;
}

/**
 * Decides whether a campus convenience item should dispatch a mobile push notification
 * (while always persisting the notice into `university_notices` for in-app viewing).
 */
export function shouldDispatchConveniencePush(params: {
  prefixKey: '【学食】' | '【学年暦】' | '【シャトルバス】' | '【図書館】' | '【学生生活】';
  title: string;
  body: string;
  isImportant: boolean;
  hasDdayCalendarAlert?: boolean;
  nowMs?: number;
}): { shouldPush: boolean; skipReason?: string } {
  const nowMs = params.nowMs ?? Date.now();
  const { dow } = toJstDateParts(nowMs);
  const isHoliday = isJapaneseHolidayJst(nowMs);
  const isWeekend = dow === 0 || dow === 6;
  const cleanTitle = (params.title ?? '').normalize('NFKC').trim();
  const cleanBody = (params.body ?? '').normalize('NFKC').trim();
  const combined = `${cleanTitle} ${cleanBody}`;

  if (params.prefixKey === '【学食】') {
    if (isHoliday || isWeekend) {
      return { shouldPush: false, skipReason: 'weekend_or_holiday' };
    }
    if (!params.isImportant && CAFETERIA_CLOSED_RE.test(combined)) {
      return { shouldPush: false, skipReason: 'cafeteria_closed' };
    }
    if (!params.isImportant && (!cleanBody || CAFETERIA_LOW_VALUE_RE.test(cleanBody))) {
      return { shouldPush: false, skipReason: 'empty_or_generic_cafeteria' };
    }
    return { shouldPush: true };
  }

  if (params.prefixKey === '【シャトルバス】') {
    if (params.isImportant || URGENT_SHUTTLE_RE.test(combined)) {
      return { shouldPush: true };
    }
    return { shouldPush: false, skipReason: 'routine_shuttle_schedule' };
  }

  if (params.prefixKey === '【学年暦】') {
    if (params.isImportant || params.hasDdayCalendarAlert) {
      return { shouldPush: true };
    }
    return { shouldPush: false, skipReason: 'no_upcoming_dday_milestone' };
  }

  if (params.prefixKey === '【図書館】' || params.prefixKey === '【学生生活】') {
    if (params.isImportant || URGENT_CAMPUS_LIFE_RE.test(combined)) {
      return { shouldPush: true };
    }
    return { shouldPush: false, skipReason: 'routine_campus_life_links' };
  }

  return { shouldPush: false, skipReason: 'unknown_kind' };
}
