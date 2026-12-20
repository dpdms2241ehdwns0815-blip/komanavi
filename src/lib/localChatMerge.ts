/**
 * Pure Local Chat Merge Helpers (zero external imports for Node 26 unit tests + Next.js)
 */

function parseIsoMs(iso?: string | null): number {
  if (!iso) return Number.NaN;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function keylessMessageFingerprint(msg: Record<string, unknown>): string {
  return [
    String(msg.from ?? ''),
    String(msg.senderName ?? ''),
    String(msg.time ?? ''),
    String(msg.createdAtIso ?? ''),
    String(msg.text ?? ''),
    String(msg.mediaUrl ?? ''),
    String(msg.fileName ?? ''),
  ].join('\u241f');
}

function sortByIsoPreservingOrder<T extends { createdAtIso?: string | null }>(list: readonly T[]): T[] {
  return list
    .map((item, idx) => ({ item, idx, ms: parseIsoMs(item.createdAtIso) }))
    .sort((a, b) => {
      const aHas = !Number.isNaN(a.ms);
      const bHas = !Number.isNaN(b.ms);
      if (aHas && bHas && a.ms !== b.ms) return a.ms - b.ms;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

const UUID_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Classifies one-time room lifecycle system notices (`create`, `room_created`, `join`, `invite`)
 * so optimistic banners and DB rows never appear twice at the top of a chat room.
 */
export function getOneTimeSystemBannerKey(msg: {
  id?: string;
  from?: string;
  msgType?: string;
  sysKind?: string;
  systemKind?: string;
  text?: string;
}): string | null {
  const isSystem = msg.from === 'system' || msg.msgType === 'system';
  if (!isSystem) return null;
  const cleanText = String(msg.text ?? '').trim();
  const kind = msg.sysKind || msg.systemKind || '';

  if (
    kind === 'room_created' ||
    kind === 'create' ||
    /^フリマ「.*」についてトークを開始しました[。.]?$/.test(cleanText) ||
    /(?:「.*」|グループ|トーク|ルーム)を作成しました[。.]?$/.test(cleanText) ||
    /ルームが作成されました[。.]?$/.test(cleanText)
  ) {
    return 'one_time_room_created';
  }
  if (kind === 'join' || kind === 'invite' || /とのトークに参加しました|さんがグループに参加しました/.test(cleanText)) {
    return cleanText ? `one_time_join:${cleanText}` : null;
  }
  return null;
}

/**
 * Removes duplicate one-time creation / join system banners while preferring authoritative
 * server UUID messages over temporary optimistic client IDs (`flea_sys_*`, `sys_*`).
 */
export function dedupeOneTimeSystemMessages<
  T extends {
    id?: string;
    from?: string;
    msgType?: string;
    sysKind?: string;
    systemKind?: string;
    text?: string;
  }
>(messages: readonly T[]): T[] {
  const chosenIndexByKey = new Map<string, number>();
  const dropIndices = new Set<number>();

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m) continue;
    const key = getOneTimeSystemBannerKey(m);
    if (!key) continue;

    const prevIdx = chosenIndexByKey.get(key);
    if (prevIdx === undefined) {
      chosenIndexByKey.set(key, i);
      continue;
    }

    const prevMsg = messages[prevIdx];
    const prevIsUuid = typeof prevMsg?.id === 'string' && UUID_ID_RE.test(prevMsg.id);
    const curIsUuid = typeof m.id === 'string' && UUID_ID_RE.test(m.id);
    if (!prevIsUuid && curIsUuid) {
      dropIndices.add(prevIdx);
      chosenIndexByKey.set(key, i);
    } else {
      dropIndices.add(i);
    }
  }

  if (dropIndices.size === 0) return [...messages];
  return messages.filter((_, idx) => !dropIndices.has(idx));
}

/**
 * Merges message updates by database ID or by the ID assigned before dispatch.
 */
export function mergeChatMessagesById<T extends { id?: string; clientMessageId?: string; deliveryStatus?: string }>(
  previous: readonly T[], incoming: readonly T[]
): T[] {
  const messages: Array<T | undefined> = [];
  const byId = new Map<string, number>();
  const byClientId = new Map<string, number>();
  const put = (message: T) => {
    const idIndex = message.id ? byId.get(message.id) : undefined;
    const clientIndex = message.clientMessageId ? byClientId.get(message.clientMessageId) : undefined;
    const index = clientIndex ?? idIndex ?? messages.length;
    const existing = messages[index];
    if (clientIndex !== undefined && existing?.deliveryStatus === 'sent' &&
      (message.deliveryStatus === 'sending' || message.deliveryStatus === 'failed')) return;
    const sameId = idIndex === undefined ? undefined : messages[idIndex];
    if (idIndex !== undefined && idIndex !== index) messages[idIndex] = undefined;
    if (existing?.id && existing.id !== message.id) byId.delete(existing.id);
    const merged = existing || sameId ? { ...existing, ...sameId, ...message } : message;
    messages[index] = merged;
    if (merged.id) byId.set(merged.id, index);
    if (merged.clientMessageId) byClientId.set(merged.clientMessageId, index);
  };
  for (const message of previous) put(message);
  for (const message of incoming) put(message);
  return messages.filter((message): message is T => Boolean(message));
}

/**
 * Keeps chronological order, deduplicates by `id` (and by composite fingerprint for
 * keyless legacy/seeded messages), and prefers authoritative incoming fields while
 * preserving local-only optimistic/failed messages.
 */
export function mergeCachedMessageList<
  T extends { id?: string; clientMessageId?: string; createdAtIso?: string | null; deliveryStatus?: string }
>(cached: readonly T[], incoming: readonly T[], maxMessages = 300): T[] {
  if (cached.length === 0 && incoming.length === 0) return [];
  const keylessByKey = new Map<string, T>();
  const hasId = (msg: T) => Boolean(msg?.id || msg?.clientMessageId);
  for (const msg of [...cached, ...incoming]) {
    if (msg && !hasId(msg)) {
      const fp = keylessMessageFingerprint(msg as unknown as Record<string, unknown>);
      const prev = keylessByKey.get(fp);
      keylessByKey.set(fp, prev ? { ...prev, ...msg } : msg);
    }
  }
  const sorted = dedupeOneTimeSystemMessages(
    sortByIsoPreservingOrder([
      ...mergeChatMessagesById(cached.filter(hasId), incoming.filter(hasId)),
      ...Array.from(keylessByKey.values()),
    ]) as Array<T & { from?: string; msgType?: string; sysKind?: string; systemKind?: string; text?: string }>
  ) as T[];
  return sorted.length > maxMessages ? sorted.slice(-maxMessages) : sorted;
}

export function mergeCachedThreadCollections<
  M extends { id?: string; clientMessageId?: string; createdAtIso?: string | null; deliveryStatus?: string },
  T extends { id: string; messages: M[] }
>(cached: readonly T[], incoming: readonly T[], maxMessagesPerThread = 300): T[] {
  const byId = new Map<string, T>();
  for (const thread of cached) {
    if (thread && typeof thread.id === 'string') byId.set(thread.id, thread);
  }
  const result: T[] = [];
  const seen = new Set<string>();
  for (const thread of incoming) {
    if (!thread || typeof thread.id !== 'string') continue;
    seen.add(thread.id);
    const prev = byId.get(thread.id);
    if (!prev) {
      result.push({
        ...thread,
        messages:
          thread.messages.length > maxMessagesPerThread
            ? thread.messages.slice(-maxMessagesPerThread)
            : thread.messages,
      });
      continue;
    }
    const mergedMessages = mergeCachedMessageList(prev.messages, thread.messages, maxMessagesPerThread);
    result.push({
      ...prev,
      ...thread,
      messages: mergedMessages,
    });
  }
  if (incoming.length === 0) {
    for (const thread of cached) {
      if (!seen.has(thread.id)) result.push(thread);
    }
  }
  return result;
}
