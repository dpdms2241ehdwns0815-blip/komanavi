export interface ChatTimestampOptions {
  now?: Date | number;
}

const DATE_ONLY_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const CLOCK_ONLY_RE = /^(\d{1,2}):(\d{2})$/;
const RELATIVE_MIN_JA_RE = /^(\d+)\s*分前$/;
const RELATIVE_HR_JA_RE = /^(\d+)\s*時間前$/;

function resolveNowMs(now?: Date | number): number {
  if (now instanceof Date) {
    const t = now.getTime();
    return Number.isFinite(t) ? t : Date.now();
  }
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  return Date.now();
}

function parseChatTimestampDate(input?: string | Date | number | null): Date | null {
  if (input === null || input === undefined) return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const trimmed = String(input).trim();
  if (!trimmed) return null;

  const dateOnly = trimmed.match(DATE_ONLY_RE);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const monthZero = Number(dateOnly[2]) - 1;
    const day = Number(dateOnly[3]);
    const localDate = new Date(year, monthZero, day, 0, 0, 0, 0);
    if (
      localDate.getFullYear() !== year ||
      localDate.getMonth() !== monthZero ||
      localDate.getDate() !== day
    ) {
      return null;
    }
    return localDate;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toLocalMidnightUtcIdx(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatClock24(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * Formats chat bubble timestamp beside a message:
 * - < 60s: `たった今`
 * - 1m..59m: `{N}分前`
 * - 1h..23h: `{N}時間前`
 * - >= 24h: standalone 24-hour `HH:mm` (e.g. `14:05`, `09:30` under date divider)
 */
export function formatChatBubbleTime(
  createdAtIso?: string | null,
  fallbackTime?: string | null,
  options?: ChatTimestampOptions
): string {
  const nowMs = resolveNowMs(options?.now);
  const msgDate = parseChatTimestampDate(createdAtIso);

  if (msgDate) {
    const diffSec = Math.max(0, Math.floor((nowMs - msgDate.getTime()) / 1000));
    if (diffSec < 60) {
      return 'たった今';
    }
    if (diffSec < 3600) {
      const diffMin = Math.max(1, Math.floor(diffSec / 60));
      return `${diffMin}分前`;
    }
    if (diffSec < 86_400) {
      const diffHr = Math.max(1, Math.floor(diffSec / 3600));
      return `${diffHr}時間前`;
    }
    return formatClock24(msgDate);
  }

  const rawFallback = (fallbackTime ?? '').trim();
  if (!rawFallback || rawFallback === 'たった今' || rawFallback === '今') {
    return 'たった今';
  }
  const minJa = rawFallback.match(RELATIVE_MIN_JA_RE);
  if (minJa) {
    return `${minJa[1]}分前`;
  }
  const hrJa = rawFallback.match(RELATIVE_HR_JA_RE);
  if (hrJa) {
    return `${hrJa[1]}時間前`;
  }
  const clockMatch = rawFallback.match(CLOCK_ONLY_RE);
  if (clockMatch) {
    return `${pad2(Number(clockMatch[1]))}:${clockMatch[2]}`;
  }
  const embeddedClock = rawFallback.match(/\b(\d{1,2}):(\d{2})\b/);
  if (embeddedClock) {
    return `${pad2(Number(embeddedClock[1]))}:${embeddedClock[2]}`;
  }
  return rawFallback;
}

/**
 * Returns a local calendar bucket key (`YYYY-MM-DD`) for grouping consecutive messages by day.
 */
export function getChatDateBucketKey(
  createdAtIso?: string | null,
  fallbackTime?: string | null,
  options?: ChatTimestampOptions
): string {
  const nowDate = new Date(resolveNowMs(options?.now));
  const msgDate = parseChatTimestampDate(createdAtIso);
  if (msgDate) {
    return `${msgDate.getFullYear()}-${pad2(msgDate.getMonth() + 1)}-${pad2(msgDate.getDate())}`;
  }
  const fb = (fallbackTime ?? '').trim();
  if (fb.includes('昨日')) {
    const yesterday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 1);
    return `${yesterday.getFullYear()}-${pad2(yesterday.getMonth() + 1)}-${pad2(yesterday.getDate())}`;
  }
  return `${nowDate.getFullYear()}-${pad2(nowDate.getMonth() + 1)}-${pad2(nowDate.getDate())}`;
}

/**
 * Formats an inline chat date divider & LINE-style floating date pill relative to local midnight:
 * - Today (0 days): `今日`
 * - Yesterday (1 day): `昨日`
 * - 3rd day onward (>= 2 days): `12月6日` (or `2025/12/06` across years)
 */
export function formatChatDateDividerLabel(
  createdAtIso?: string | null,
  fallbackTime?: string | null,
  options?: ChatTimestampOptions
): string {
  const nowDate = new Date(resolveNowMs(options?.now));
  const msgDate = parseChatTimestampDate(createdAtIso);

  if (!msgDate) {
    const fb = (fallbackTime ?? '').trim();
    return fb.includes('昨日') ? '昨日' : '今日';
  }

  const diffDays = toLocalMidnightUtcIdx(nowDate) - toLocalMidnightUtcIdx(msgDate);
  if (diffDays === 0) return '今日';
  if (diffDays === 1) return '昨日';

  const year = msgDate.getFullYear();
  const month = msgDate.getMonth() + 1;
  const day = msgDate.getDate();

  if (year !== nowDate.getFullYear()) {
    return `${year}/${pad2(month)}/${pad2(day)}`;
  }
  return `${month}月${day}日`;
}
