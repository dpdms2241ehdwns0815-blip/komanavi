/**
 * KomaNavi High-Precision Chat Engine Algorithms
 *
 * Pure, framework-agnostic algorithms powering DM, KomaTomo 1:1, and Campus Open Chat:
 * - Client UUID generation & optimistic message reconciliation (zero duplicate / zero flicker)
 * - Same-sender temporal message clustering (KakaoTalk/Telegram-grade bubble grouping)
 * - Unread boundary detection (`ここまで読んだ` / `ここから未読メッセージ`)
 * - In-chat search match indexing & snippet extraction
 * - Recent system event deduplication (join/leave/invite/role/kick/approve)
 */

import { getChatDateBucketKey } from '@/lib/chatTimestamp';
import { dedupeOneTimeSystemMessages, mergeChatMessagesById } from '@/lib/localChatMerge';
import { getChatMessageTimestampMs, sortMessagesChronologically } from '@/lib/threadSort';
import type { ChatDeliveryStatus, ChatMessage, ChatSystemEventKind, DmThread } from '@/types/komanavi';

export interface EngineChatMessageLike {
  id?: string;
  clientMessageId?: string;
  from: 'me' | 'them' | 'system';
  senderName?: string;
  text?: string;
  time?: string;
  createdAtIso?: string | null;
  deliveryStatus?: ChatDeliveryStatus;
  sysKind?: ChatSystemEventKind;
  actorName?: string;
  msgType?: string;
  mediaType?: string;
  mediaUrl?: string;
  mediaUrls?: string[];
  fileName?: string;
  locationLabel?: string;
  replyPreview?: string;
}

export interface MessageClusterFlags {
  isClusterStart: boolean;
  isClusterEnd: boolean;
  showSenderHeader: boolean;
  showTimestamp: boolean;
}

export const MESSAGE_CLUSTER_WINDOW_MS = 120_000;
const UUID_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Generates a valid RFC4122 v4 UUID when `crypto.randomUUID` is available, with deterministic fallback. */
export function generateClientMessageUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rnd = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  const part8 = `${rnd()}${rnd()}`;
  const part4b = ((Math.floor(Math.random() * 0x10000) & 0x0fff) | 0x4000).toString(16).padStart(4, '0');
  const part4c = ((Math.floor(Math.random() * 0x10000) & 0x3fff) | 0x8000).toString(16).padStart(4, '0');
  return `${part8}-${rnd()}-${part4b}-${part4c}-${rnd()}${rnd()}${rnd()}`;
}

export function createOptimisticDmMessage(
  text: string, extra: Partial<ChatMessage> | undefined, isRemote: boolean,
  createdAtIso = new Date().toISOString()
): ChatMessage & { id: string } {
  const suppliedId = extra?.clientMessageId ?? extra?.id;
  const clientMessageId = suppliedId && UUID_ID_RE.test(suppliedId) ? suppliedId : generateClientMessageUuid();
  return {
    ...extra,
    id: clientMessageId,
    ...(isRemote ? { clientMessageId } : {}),
    from: 'me',
    text,
    time: 'たった今',
    createdAtIso,
    deliveryStatus: isRemote ? 'sending' : 'sent',
  };
}

export function appendOptimisticDmMessage(thread: DmThread, message: ChatMessage): DmThread {
  return {
    ...thread,
    unread: false,
    time: message.time,
    lastMessageAt: message.createdAtIso,
    messages: [...thread.messages, message],
  };
}

/** Applies the same authoritative message fields for an INSERT, a send response, or a room delta. */
export function mergeDmMessageUpdates(thread: DmThread, incoming: readonly ChatMessage[]): DmThread {
  const messages = dedupeOneTimeSystemMessages(sortMessagesChronologically(
    mergeChatMessagesById(thread.messages, incoming)
  ));
  const latest = messages[messages.length - 1];
  return latest ? { ...thread, messages, time: latest.time, lastMessageAt: latest.createdAtIso ?? thread.lastMessageAt } : thread;
}

export function settleOptimisticDmMessage(
  thread: DmThread, optimisticId: string, result: { ok: boolean; message?: ChatMessage }
): DmThread {
  if (result.message) return mergeDmMessageUpdates(thread, [result.message]);
  return {
    ...thread,
    messages: thread.messages.map((message) =>
      message.id === optimisticId && message.deliveryStatus === 'sending'
        ? { ...message, deliveryStatus: result.ok ? 'sent' : 'failed' }
        : message
    ),
  };
}

export function promoteDmThread(threads: DmThread[], tempId: string, roomId: string): DmThread[] {
  const local = threads.find((thread) => thread.id === tempId);
  if (!local || tempId === roomId) return threads;
  const remote = threads.find((thread) => thread.id === roomId);
  const promoted = remote
    ? mergeDmMessageUpdates({ ...local, ...remote, messages: local.messages }, remote.messages)
    : local;
  return threads.flatMap((thread) => {
    if (thread.id === tempId) return [{ ...promoted, id: roomId, clientTempId: local.clientTempId ?? tempId }];
    return thread.id === roomId ? [] : [thread];
  });
}

function isSpecialNonTextMessage(m: EngineChatMessageLike): boolean {
  if (m.from === 'system') return true;
  if (
    m.msgType &&
    m.msgType !== 'text'
  ) {
    return true;
  }
  return false;
}

function sameSenderIdentity(a: EngineChatMessageLike, b: EngineChatMessageLike): boolean {
  if (a.from !== b.from) return false;
  if (a.senderName || b.senderName) {
    return (a.senderName ?? '').trim() === (b.senderName ?? '').trim();
  }
  return true;
}

/**
 * Computes per-message visual clustering flags (consecutive same-sender bubbles within 2 minutes).
 * Suppresses redundant avatars/headers on mid-cluster turns and shows timestamps on cluster ends.
 */
export function computeMessageClusters<T extends EngineChatMessageLike>(
  messages: readonly T[],
  options?: { refNowMs?: number; clusterWindowMs?: number }
): MessageClusterFlags[] {
  const refNowMs = options?.refNowMs ?? Date.now();
  const windowMs = options?.clusterWindowMs ?? MESSAGE_CLUSTER_WINDOW_MS;
  const n = messages.length;
  const out: MessageClusterFlags[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const cur = messages[i];
    if (isSpecialNonTextMessage(cur)) {
      out[i] = {
        isClusterStart: true,
        isClusterEnd: true,
        showSenderHeader: false,
        showTimestamp: cur.from !== 'system',
      };
      continue;
    }

    const prev = i > 0 ? messages[i - 1] : undefined;
    const next = i + 1 < n ? messages[i + 1] : undefined;
    const curBucket = getChatDateBucketKey(cur.createdAtIso, cur.time, { now: refNowMs });
    const curTs = getChatMessageTimestampMs(cur, refNowMs);

    const joinsPrev =
      Boolean(prev) &&
      !isSpecialNonTextMessage(prev!) &&
      sameSenderIdentity(cur, prev!) &&
      getChatDateBucketKey(prev!.createdAtIso, prev!.time, { now: refNowMs }) === curBucket &&
      (() => {
        const prevTs = getChatMessageTimestampMs(prev!, refNowMs);
        if (curTs <= 0 || prevTs <= 0) return false;
        return Math.abs(curTs - prevTs) <= windowMs;
      })();

    const joinsNext =
      Boolean(next) &&
      !isSpecialNonTextMessage(next!) &&
      sameSenderIdentity(cur, next!) &&
      getChatDateBucketKey(next!.createdAtIso, next!.time, { now: refNowMs }) === curBucket &&
      (() => {
        const nextTs = getChatMessageTimestampMs(next!, refNowMs);
        if (curTs <= 0 || nextTs <= 0) return false;
        return Math.abs(nextTs - curTs) <= windowMs;
      })();

    const isClusterStart = !joinsPrev;
    const isClusterEnd = !joinsNext || cur.deliveryStatus === 'sending' || cur.deliveryStatus === 'failed';

    out[i] = {
      isClusterStart,
      isClusterEnd,
      showSenderHeader: isClusterStart && cur.from !== 'me',
      showTimestamp: isClusterEnd,
    };
  }

  return out;
}

/**
 * Reconciles authoritative server/remote messages with local optimistic (`sending`/`failed`)
 * and pending local system notices without duplicates or timestamp flickering.
 */
export function reconcileOptimisticChatMessages<T extends EngineChatMessageLike>(
  remoteMessages: readonly T[],
  localMessages: readonly T[],
  options?: { refNowMs?: number; pendingGraceMs?: number }
): T[] {
  const refNowMs = options?.refNowMs ?? Date.now();
  const pendingGraceMs = options?.pendingGraceMs ?? 45_000;
  const byId = new Map<string, T>();
  const clientIds = new Set<string>();
  const ordered: T[] = [];

  for (const r of remoteMessages) {
    const normalized =
      r.from === 'me' && !r.deliveryStatus ? { ...r, deliveryStatus: 'sent' as const } : r;
    if (r.id) {
      if (byId.has(r.id)) continue;
      byId.set(r.id, normalized);
    }
    if (r.clientMessageId) {
      if (clientIds.has(r.clientMessageId)) continue;
      clientIds.add(r.clientMessageId);
    }
    ordered.push(normalized);
  }

  for (const local of localMessages) {
    if (local.id && byId.has(local.id)) continue;
    if (local.clientMessageId && clientIds.has(local.clientMessageId)) continue;

    const isPendingOrFailed = local.deliveryStatus === 'sending' || local.deliveryStatus === 'failed';
    const localTs = getChatMessageTimestampMs(local, refNowMs);
    const isVeryRecent = localTs > 0 && refNowMs - localTs <= pendingGraceMs;

    if (!isPendingOrFailed && !((local.from === 'system' || (local.from === 'me' && local.deliveryStatus === 'sent' && local.createdAtIso)) && isVeryRecent)) {
      continue;
    }

    const localIsUuid = typeof local.id === 'string' && UUID_ID_RE.test(local.id);
    const duplicateInRemote = !local.clientMessageId && ordered.some((r) => {
      if (r.from !== local.from) return false;
      // Distinct RFC4122 UUIDs on non-system messages represent independent sends
      // (never drop consecutive identical messages such as "ok" or emojis).
      if (
        local.from !== 'system' &&
        localIsUuid &&
        typeof r.id === 'string' &&
        UUID_ID_RE.test(r.id)
      ) {
        return false;
      }
      if ((r.text || '').trim() !== (local.text || '').trim()) return false;
      const rKey = (r.mediaUrls && r.mediaUrls.length >= 2 ? r.mediaUrls.join('|') : r.mediaUrl || '');
      const lKey = (local.mediaUrls && local.mediaUrls.length >= 2 ? local.mediaUrls.join('|') : local.mediaUrl || '');
      if (rKey !== lKey) return false;
      const rTs = getChatMessageTimestampMs(r, refNowMs);
      if (rTs > 0 && localTs > 0) {
        return Math.abs(rTs - localTs) <= 30_000;
      }
      return true;
    });
    if (duplicateInRemote) continue;

    if (local.id) byId.set(local.id, local);
    if (local.clientMessageId) clientIds.add(local.clientMessageId);
    ordered.push(local);
  }

  return dedupeOneTimeSystemMessages(sortMessagesChronologically(ordered, refNowMs));
}

/**
 * Detects whether an identical system notice already exists near the tail of a thread,
 * preventing duplicate `"〇〇さんが参加しました"` lines on double-taps or remote+local sync overlap.
 */
export function hasRecentSystemNotice(
  messages: readonly EngineChatMessageLike[],
  text: string,
  options?: { windowCount?: number; withinMs?: number; refNowMs?: number }
): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const count = options?.windowCount ?? 8;
  const withinMs = options?.withinMs ?? 120_000;
  const refNowMs = options?.refNowMs ?? Date.now();
  const tail = messages.slice(-count);

  return tail.some((m) => {
    const isSys = m.from === 'system' || m.msgType === 'system';
    if (!isSys || (m.text ?? '').trim() !== clean) return false;
    const ts = getChatMessageTimestampMs(m, refNowMs);
    if (ts > 0 && refNowMs - ts > withinMs) return false;
    return true;
  });
}

/**
 * Reconciles incoming thread snapshots against existing local threads so
 * recently sent optimistic messages (`'sending'` / recent `'sent'`) are never
 * wiped out when a realtime refetch resolves before server catch-up.
 */
export function mergeThreadsWithOptimisticMessages<
  T extends { id: string; messages: readonly M[] },
  M extends EngineChatMessageLike,
>(incomingThreads: readonly T[], previousThreads: readonly T[]): T[] {
  if (previousThreads.length === 0) return incomingThreads as T[];
  const prevById = new Map(previousThreads.map((t) => [t.id, t]));
  return incomingThreads.map((incoming) => {
    const existing = prevById.get(incoming.id);
    if (!existing || existing.messages.length === 0) return incoming;
    const mergedMessages = reconcileOptimisticChatMessages(incoming.messages, existing.messages);
    return {
      ...incoming,
      messages: mergedMessages,
    };
  });
}

/**
 * Finds the message ID where unread incoming messages begin (`ここまで読んだ` divider target)
 * given the room's read watermark snapshot captured before entering the room.
 */
export function findFirstUnreadMessageId<T extends EngineChatMessageLike & { id: string }>(
  messages: readonly T[],
  watermark?: { lastReadAtMs?: number; readMsgCount?: number } | null
): string | null {
  if (!watermark || messages.length === 0) return null;
  const lastReadAtMs = watermark.lastReadAtMs ?? 0;

  if (lastReadAtMs > 0) {
    for (const m of messages) {
      if (m.from !== 'them') continue;
      if (m.createdAtIso) {
        const ts = Date.parse(m.createdAtIso);
        if (Number.isFinite(ts) && ts > lastReadAtMs) {
          return m.id;
        }
      }
    }
  }

  if (typeof watermark.readMsgCount === 'number' && watermark.readMsgCount >= 0 && watermark.readMsgCount < messages.length) {
    for (let i = watermark.readMsgCount; i < messages.length; i++) {
      if (messages[i].from === 'them') {
        return messages[i].id;
      }
    }
  }

  return null;
}

/** Normalizes Japanese/width/case text for reliable message search across full/half-width inputs. */
export function normalizeChatSearchText(raw: string): string {
  return raw.trim().normalize('NFKC').toLowerCase();
}

/**
 * Indexes matching message IDs in chronological order for context-preserving in-chat search.
 */
export function findChatSearchMatchIds<T extends EngineChatMessageLike & { id: string }>(
  messages: readonly T[],
  query: string
): string[] {
  const q = normalizeChatSearchText(query);
  if (!q) return [];
  const matches: string[] = [];
  for (const m of messages) {
    const hay = normalizeChatSearchText(
      `${m.text ?? ''} ${m.fileName ?? ''} ${m.senderName ?? ''} ${m.locationLabel ?? ''} ${m.replyPreview ?? ''}`
    );
    if (hay.includes(q)) {
      matches.push(m.id);
    }
  }
  return matches;
}

export interface GlobalChatMessageHit<TThread> {
  thread: TThread;
  messageId: string;
  senderName?: string;
  text: string;
  createdAtIso?: string | null;
  time?: string;
  timestampMs: number;
}

/**
 * Searches across all non-deleted threads and returns matching messages ordered newest-first.
 */
export function findGlobalMessageSearchHits<
  TThread extends { id: string; messages: readonly EngineChatMessageLike[] }
>(
  threads: readonly TThread[],
  query: string,
  options?: { refNowMs?: number; limit?: number }
): GlobalChatMessageHit<TThread>[] {
  const q = normalizeChatSearchText(query);
  if (!q) return [];
  const refNowMs = options?.refNowMs ?? Date.now();
  const limit = options?.limit ?? 60;
  const hits: GlobalChatMessageHit<TThread>[] = [];

  for (const thread of threads) {
    const msgs = thread.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      const m = msgs[i];
      if (!m || !m.id || m.from === 'system') continue;
      const snippet = (m.text || m.fileName || m.locationLabel || '').trim();
      if (!snippet) continue;
      const hay = normalizeChatSearchText(
        `${m.text ?? ''} ${m.fileName ?? ''} ${m.senderName ?? ''} ${m.locationLabel ?? ''}`
      );
      if (!hay.includes(q)) continue;
      hits.push({
        thread,
        messageId: m.id,
        senderName: m.actorName || m.senderName,
        text: snippet,
        createdAtIso: m.createdAtIso,
        time: m.time,
        timestampMs: getChatMessageTimestampMs(m, refNowMs),
      });
    }
  }

  hits.sort((a, b) => b.timestampMs - a.timestampMs);
  return hits.slice(0, limit);
}
