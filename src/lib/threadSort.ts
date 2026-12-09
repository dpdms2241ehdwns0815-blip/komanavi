/**
 * Pure thread timestamp parsing and pinned-first newest-first sorting helpers.
 */

export interface SortableThreadLike {
  id: string;
  time?: string;
  lastMessageAt?: number | string;
  messages: Array<{ time?: string; createdAtIso?: string }>;
}

/** Parses relative Japanese time labels (たった今, N分前, N時間前, HH:MM, M/D) or ISO dates to ms. */
export function parseRelativeOrClockTimestamp(label: string | undefined, refNowMs: number): number {
  const s = (label ?? '').trim();
  if (!s) return 0;
  if (s === 'たった今' || s === '今') return refNowMs;
  const minMatch = s.match(/^(\d+)\s*分前$/);
  if (minMatch) return refNowMs - Number(minMatch[1]) * 60_000;
  const hrMatch = s.match(/^(\d+)\s*時間前$/);
  if (hrMatch) return refNowMs - Number(hrMatch[1]) * 3_600_000;
  if (s === '昨日') return refNowMs - 86_400_000;
  const dayMatch = s.match(/^(\d+)\s*日前$/);
  if (dayMatch) return refNowMs - Number(dayMatch[1]) * 86_400_000;
  const hhmm = s.match(/^(\d{1,2}):(\d{2})$/);
  if (hhmm) {
    const d = new Date(refNowMs);
    d.setHours(Number(hhmm[1]), Number(hhmm[2]), 0, 0);
    if (d.getTime() > refNowMs + 60_000) d.setDate(d.getDate() - 1);
    return d.getTime();
  }
  const md = s.match(/^(\d{1,2})\/(\d{1,2})$/) || s.match(/^(\d{1,2})月(\d{1,2})日$/);
  if (md) {
    const d = new Date(refNowMs);
    d.setMonth(Number(md[1]) - 1, Number(md[2]));
    d.setHours(12, 0, 0, 0);
    if (d.getTime() > refNowMs + 86_400_000) d.setFullYear(d.getFullYear() - 1);
    return d.getTime();
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Returns epoch ms of a thread's latest message regardless of read/unread status. */
export function getThreadLastMessageTimestamp(th: SortableThreadLike, refNowMs = Date.now()): number {
  if (typeof th.lastMessageAt === 'number' && Number.isFinite(th.lastMessageAt)) return th.lastMessageAt;
  if (typeof th.lastMessageAt === 'string') {
    const p = Date.parse(th.lastMessageAt);
    if (Number.isFinite(p)) return p;
  }
  let latest = 0;
  for (const m of th.messages) {
    if (m.createdAtIso) {
      const ts = Date.parse(m.createdAtIso);
      if (Number.isFinite(ts) && ts > latest) latest = ts;
    }
  }
  if (latest > 0) return latest;
  const last = th.messages[th.messages.length - 1];
  return parseRelativeOrClockTimestamp(last?.time ?? th.time, refNowMs);
}

/** Sorts threads with pinned rooms first, then descending by latest message timestamp. */
export function sortThreadsPinnedFirstNewest<T extends SortableThreadLike>(
  threads: T[],
  pinnedIds: readonly string[],
  refNowMs = Date.now()
): T[] {
  const pinSet = new Set(pinnedIds);
  return [...threads].sort((a, b) => {
    const aPin = pinSet.has(a.id) ? 1 : 0;
    const bPin = pinSet.has(b.id) ? 1 : 0;
    if (bPin !== aPin) return bPin - aPin;
    return getThreadLastMessageTimestamp(b, refNowMs) - getThreadLastMessageTimestamp(a, refNowMs);
  });
}

export interface SortableMessageLike {
  id: string;
  time?: string;
  createdAtIso?: string | null;
}

export function getChatMessageTimestampMs(
  msg: SortableMessageLike,
  refNowMs = Date.now()
): number {
  if (msg.createdAtIso) {
    const ts = Date.parse(msg.createdAtIso);
    if (Number.isFinite(ts) && ts > 0) return ts;
  }
  return parseRelativeOrClockTimestamp(msg.time, refNowMs);
}

/** Sorts messages in real-time ascending chronological order (oldest -> newest) while preserving insertion ties. */
export function sortMessagesChronologically<T extends SortableMessageLike>(
  messages: readonly T[],
  refNowMs = Date.now()
): T[] {
  if (messages.length <= 1) return [...messages];
  return messages
    .map((m, idx) => ({
      m,
      idx,
      ts: getChatMessageTimestampMs(m, refNowMs),
    }))
    .sort((a, b) => {
      if (a.ts > 0 && b.ts > 0 && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((entry) => entry.m);
}
