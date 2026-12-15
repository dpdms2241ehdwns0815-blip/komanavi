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

export interface SortableMessageLike {
  id?: string;
  from?: string;
  sysKind?: string;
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

/** Returns the chronologically newest message in a thread regardless of array ordering. */
export function getLatestThreadMessage<T extends Pick<SortableMessageLike, 'time' | 'createdAtIso'>>(
  messages: readonly T[],
  refNowMs = Date.now()
): T | undefined {
  if (messages.length === 0) return undefined;
  if (messages.length === 1) return messages[0];
  let latestMsg = messages[messages.length - 1];
  let latestTs = getChatMessageTimestampMs(latestMsg, refNowMs);
  for (let i = messages.length - 2; i >= 0; i--) {
    const candidate = messages[i];
    const ts = getChatMessageTimestampMs(candidate, refNowMs);
    if (ts > latestTs) {
      latestTs = ts;
      latestMsg = candidate;
    }
  }
  return latestMsg;
}

/** Returns epoch ms of a thread's latest message regardless of read/unread status. */
export function getThreadLastMessageTimestamp(th: SortableThreadLike, refNowMs = Date.now()): number {
  let explicitTs = 0;
  if (typeof th.lastMessageAt === 'number' && Number.isFinite(th.lastMessageAt)) {
    explicitTs = th.lastMessageAt;
  } else if (typeof th.lastMessageAt === 'string') {
    const p = Date.parse(th.lastMessageAt);
    if (Number.isFinite(p)) explicitTs = p;
  }
  const latestMsg = getLatestThreadMessage(th.messages, refNowMs);
  const latestMsgTs = latestMsg ? getChatMessageTimestampMs(latestMsg, refNowMs) : 0;
  if (explicitTs > 0 || latestMsgTs > 0) {
    return Math.max(explicitTs, latestMsgTs);
  }
  return parseRelativeOrClockTimestamp(th.time, refNowMs);
}

/** Sorts threads with pinned rooms first, then descending by latest message timestamp (deterministic tie-break). */
export function sortThreadsPinnedFirstNewest<T extends SortableThreadLike>(
  threads: T[],
  pinnedIds: readonly string[],
  refNowMs = Date.now()
): T[] {
  const pinSet = new Set(pinnedIds);
  return threads
    .map((thread, idx) => ({
      thread,
      idx,
      pin: pinSet.has(thread.id) ? 1 : 0,
      ts: getThreadLastMessageTimestamp(thread, refNowMs),
    }))
    .sort((a, b) => {
      if (b.pin !== a.pin) return b.pin - a.pin;
      if (b.ts !== a.ts) return b.ts - a.ts;
      return a.idx - b.idx;
    })
    .map((entry) => entry.thread);
}

function getTieBreakSystemRank(m: SortableMessageLike): number {
  if (m.from !== 'system') return 1;
  if (m.sysKind === 'create' || m.sysKind === 'invite' || m.sysKind === 'join') return 0;
  return 1;
}

/** Sorts messages in real-time ascending chronological order (oldest -> newest) while preserving stable ties. */
export function sortMessagesChronologically<T extends SortableMessageLike>(
  messages: readonly T[],
  refNowMs = Date.now()
): T[] {
  if (messages.length <= 1) return [...messages];
  return messages
    .map((m, idx) => ({
      m,
      idx,
      hasIso: Boolean(m.createdAtIso && Number.isFinite(Date.parse(m.createdAtIso))),
      ts: getChatMessageTimestampMs(m, refNowMs),
      sysRank: getTieBreakSystemRank(m),
    }))
    .sort((a, b) => {
      if (a.ts > 0 && b.ts > 0 && a.ts !== b.ts) return a.ts - b.ts;
      if (a.hasIso !== b.hasIso) return a.hasIso ? -1 : 1;
      if (a.sysRank !== b.sysRank) return a.sysRank - b.sysRank;
      return a.idx - b.idx;
    })
    .map((entry) => entry.m);
}
