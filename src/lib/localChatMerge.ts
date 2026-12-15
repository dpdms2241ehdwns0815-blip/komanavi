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

/**
 * Keeps chronological order, deduplicates by `id` (and by composite fingerprint for
 * keyless legacy/seeded messages), and prefers authoritative incoming fields while
 * preserving local-only optimistic/failed messages.
 */
export function mergeCachedMessageList<
  T extends { id?: string; createdAtIso?: string | null; deliveryStatus?: string }
>(cached: readonly T[], incoming: readonly T[], maxMessages = 300): T[] {
  if (cached.length === 0 && incoming.length === 0) return [];
  const byId = new Map<string, T>();
  const keylessByKey = new Map<string, T>();
  for (const msg of cached) {
    if (!msg) continue;
    if (typeof msg.id === 'string' && msg.id) {
      byId.set(msg.id, msg);
    } else {
      const fp = keylessMessageFingerprint(msg as unknown as Record<string, unknown>);
      keylessByKey.set(fp, msg);
    }
  }
  for (const msg of incoming) {
    if (!msg) continue;
    if (typeof msg.id === 'string' && msg.id) {
      const prev = byId.get(msg.id);
      byId.set(msg.id, prev ? { ...prev, ...msg } : msg);
    } else {
      const fp = keylessMessageFingerprint(msg as unknown as Record<string, unknown>);
      const prev = keylessByKey.get(fp);
      keylessByKey.set(fp, prev ? { ...prev, ...msg } : msg);
    }
  }
  const sorted = sortByIsoPreservingOrder([
    ...Array.from(byId.values()),
    ...Array.from(keylessByKey.values()),
  ]);
  return sorted.length > maxMessages ? sorted.slice(-maxMessages) : sorted;
}

export function mergeCachedThreadCollections<
  M extends { id?: string; createdAtIso?: string | null; deliveryStatus?: string },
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
