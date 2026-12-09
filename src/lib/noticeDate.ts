export interface FormatNoticeDateOptions {
  now?: Date | number;
  formatStyle?: 'jp_month_day' | 'slash';
}

const DATE_ONLY_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const RELATIVE_MIN_JA_RE = /^(\d+)\s*分前$/;
const RELATIVE_HR_JA_RE = /^(\d+)\s*時間前$/;

interface ParsedTimestamp {
  year: number;
  monthZero: number;
  day: number;
  epochMs: number | null;
}

function parseTimestampInput(input: string | Date | number | null | undefined): ParsedTimestamp | null {
  if (input === null || input === undefined) return null;
  if (input instanceof Date) {
    const ms = input.getTime();
    if (Number.isNaN(ms)) return null;
    return { year: input.getFullYear(), monthZero: input.getMonth(), day: input.getDate(), epochMs: ms };
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    const d = new Date(input);
    const ms = d.getTime();
    return Number.isNaN(ms)
      ? null
      : { year: d.getFullYear(), monthZero: d.getMonth(), day: d.getDate(), epochMs: ms };
  }

  const trimmed = String(input).trim();
  if (!trimmed) return null;

  const dateOnly = trimmed.match(DATE_ONLY_RE);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const monthZero = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    const probe = new Date(year, monthZero, day);
    if (
      probe.getFullYear() !== year ||
      probe.getMonth() !== monthZero ||
      probe.getDate() !== day
    ) {
      return null;
    }
    return { year, monthZero, day, epochMs: null };
  }

  // Only treat strings that look like full timestamps/ISO dates as Dates (avoid false matches like "08:25" or "2026").
  if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]/.test(trimmed) && !/\d{4}.*(?:GMT|Z|[+-]\d{2}:?\d{2})/.test(trimmed)) {
    return null;
  }

  const parsed = new Date(trimmed);
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) return null;
  return { year: parsed.getFullYear(), monthZero: parsed.getMonth(), day: parsed.getDate(), epochMs: ms };
}

function toUtcDayIndex(year: number, monthZero: number, day: number): number {
  return Math.floor(Date.UTC(year, monthZero, day) / 86_400_000);
}

/**
 * Formats a notice/notification/post/thread timestamp relative to `now`:
 * - `< 60s`: `たった今`
 * - `1m .. 59m`: `{N}分前`
 * - `1h .. 23h`: `{N}時間前`
 * - `>= 24h` (or date-only string): `今日` / `昨日` / `12月6日` (or `YYYY/MM/DD`)
 */
export function formatNoticeRelativeDate(
  input: string | Date | number | null | undefined,
  options?: FormatNoticeDateOptions
): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return 'たった今';
    if (trimmed === 'たった今' || trimmed === '今') return 'たった今';
    if (trimmed === '本日' || trimmed === '今日') return '今日';
    if (trimmed === '昨日') return '昨日';
    if (RELATIVE_MIN_JA_RE.test(trimmed) || RELATIVE_HR_JA_RE.test(trimmed)) return trimmed;
  }

  const parsed = parseTimestampInput(input);
  if (!parsed) {
    if (typeof input === 'string' && input.trim()) return input.trim();
    return 'たった今';
  }

  const nowDate =
    options?.now instanceof Date
      ? options.now
      : typeof options?.now === 'number'
        ? new Date(options.now)
        : new Date();
  const safeNow = Number.isNaN(nowDate.getTime()) ? new Date() : nowDate;

  if (parsed.epochMs !== null) {
    const diffSec = Math.max(0, Math.floor((safeNow.getTime() - parsed.epochMs) / 1000));
    if (diffSec < 60) return 'たった今';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}分前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}時間前`;
  }

  const targetDayIdx = toUtcDayIndex(parsed.year, parsed.monthZero, parsed.day);
  const nowDayIdx = toUtcDayIndex(safeNow.getFullYear(), safeNow.getMonth(), safeNow.getDate());
  const diffDays = nowDayIdx - targetDayIdx;

  if (diffDays <= 0) return '今日';
  if (diffDays === 1) return '昨日';

  const month = parsed.monthZero + 1;
  const day = parsed.day;
  const useSlash = options?.formatStyle === 'slash' || parsed.year !== safeNow.getFullYear();

  if (useSlash) {
    return `${parsed.year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
  }
  return `${month}月${day}日`;
}

export const formatRelativeTimeJa = formatNoticeRelativeDate;
