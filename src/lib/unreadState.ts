/**
 * Single Source of Truth for message & notification unread aggregation,
 * monotonic read watermarks, clock-skew tolerance, and REST/Realtime race reconciliation.
 */

import { isIncomingKomaRequestExpired } from '@/lib/komaRequestCooldown';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import type { AppNotificationItem, DmThread, FriendNote, KomaProfile, KomaThread } from '@/types/komanavi';

export interface RoomReadWatermark {
  /** Monotonically increasing epoch across read mutations to reject stale REST overrides */
  readSeq: number;
  /** Safe read timestamp in ms: always >= max(clientNowMs, latestServerMsgCreatedAtMs) */
  lastReadAtMs: number;
  /** Number of messages present when last marked read */
  readMsgCount: number;
  /** Signature of last known message when marked read */
  lastMsgKey: string;
}

export interface DmThreadPrefs {
  pinned: string[];
  muted: string[];
  deleted: string[];
  deletedAt?: Record<string, number>;
}

export interface ThreadLikeMessage {
  id?: string;
  from: 'me' | 'them' | 'system';
  text?: string;
  time?: string;
  createdAtIso?: string;
}

export interface ThreadLike {
  id: string;
  unread: boolean;
  historyClearedAtMs?: number;
  messages: ThreadLikeMessage[];
}

export interface IncomingRequestLike {
  id: string;
  profileId: string;
}

export interface PendingKomaRequestItem {
  id: string;
  icebreakerId?: string;
  profile: KomaProfile;
  purposeTag?: string;
  message: string;
  receivedAt: string;
  createdAtIso?: string;
}

export interface IncomingIcebreakerLike {
  id: string;
  senderId: string;
  senderName: string;
  senderFaculty?: string;
  senderGrade?: string;
  senderDoodleIdx?: number;
  senderAvatarUrl?: string | null;
  message: string;
  createdAtIso?: string;
}

/**
 * Single Source of Truth for pending KomaTomo incoming talk requests
 * used consistently by both the bottom nav unread badge and KomaTomo inbox UI.
 */
export function derivePendingKomaRequests(params: {
  profiles: KomaProfile[];
  threads: KomaThread[];
  incomingIcebreakers?: IncomingIcebreakerLike[];
  deletedThreadIds?: string[];
  blockedIds?: string[];
  respondedRequestIds?: Record<string, 'accepted' | 'declined'>;
  allowDemoFallback?: boolean;
}): PendingKomaRequestItem[] {
  const deletedSet = new Set(params.deletedThreadIds ?? []);
  const blockedSet = new Set(params.blockedIds ?? []);
  const responded = params.respondedRequestIds ?? {};
  const activeThreadProfiles = new Set(
    params.threads.filter((t) => !deletedSet.has(t.id)).map((t) => t.profileId)
  );
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));

  const fromIcebreakers: PendingKomaRequestItem[] = (params.incomingIcebreakers ?? [])
    .filter(
      (req) =>
        !blockedSet.has(req.senderId) &&
        !blockedSet.has(req.senderName) &&
        !responded[req.senderId] &&
        !responded[`ice_${req.id}`] &&
        !isIncomingKomaRequestExpired(req.createdAtIso)
    )
    .map((req) => {
      const existing = profileMap.get(req.senderId);
      const fallbackProfile: KomaProfile = existing ?? {
        id: req.senderId,
        name: req.senderName || '在学生',
        avatarUrl: req.senderAvatarUrl ?? null,
        sub: [req.senderFaculty, req.senderGrade].filter(Boolean).join(' · ') || '同じ大学',
        faculty: req.senderFaculty || '',
        ageOrYear: req.senderGrade || '在学生',
        gender: '非公開',
        konomiCards: [],
        freeMatch: [],
        doodleIdx: req.senderDoodleIdx ?? 0,
        photos: [],
        specs: {
          height: '',
          birthplace: '',
          bloodType: '',
          mbti: '',
          alcohol: '',
          smoking: '',
          holiday: '',
          replyPace: '',
          meetPref: '',
          bio: '',
        },
        qa: [],
        promotedToMap: false,
        liked: false,
      };
      return {
        id: `ice_${req.id}`,
        icebreakerId: req.id,
        profile: fallbackProfile,
        message: req.message.trim(),
        receivedAt: req.createdAtIso || '今日',
        createdAtIso: req.createdAtIso,
      };
    });

  const iceSenderSet = new Set(fromIcebreakers.map((item) => item.profile.id));

  const explicit = params.profiles
    .filter(
      (p) =>
        !iceSenderSet.has(p.id) &&
        (p.receivedLike === 'super' || Boolean(p.receivedMessage?.trim())) &&
        !blockedSet.has(p.id) &&
        !blockedSet.has(p.name) &&
        !responded[p.id] &&
        !activeThreadProfiles.has(p.id) &&
        !isIncomingKomaRequestExpired(p.superLikedAt)
    )
    .map((p) => ({
      id: `inreq_${p.id}`,
      profile: p,
      message: p.receivedMessage?.trim() || '',
      receivedAt: p.superLikedAt || '今日',
      createdAtIso: p.superLikedAt,
    }));

  const combined = [...fromIcebreakers, ...explicit];
  if (combined.length > 0 || !params.allowDemoFallback) return combined;

  return params.profiles
    .filter(
      (p) =>
        !blockedSet.has(p.id) &&
        !blockedSet.has(p.name) &&
        !responded[p.id] &&
        !activeThreadProfiles.has(p.id)
    )
    .slice(0, 2)
    .map((p, idx) => ({
      id: `inreq_${p.id}`,
      profile: p,
      message:
        idx === 0
          ? '空きコマの時間に近くのカフェか学食で雑談できる仲間を探しています！'
          : '同じキャンパスなので、定期試験や履修情報の交換ができたら嬉しいです。',
      receivedAt: idx === 0 ? '15分前' : '1時間前',
    }));
}

export interface UnreadAggregationInput {
  dmThreads: DmThread[];
  friendNotes: FriendNote[];
  readNoteIds: string[];
  dmPrefs: DmThreadPrefs;
  dmWatermarks: Record<string, RoomReadWatermark>;
  activeDmId: string | null;
  blockedPeerIds?: string[];
  blockedAuthorLabels?: string[];
  komaThreads: KomaThread[];
  komaWatermarks: Record<string, RoomReadWatermark>;
  komaPrefs?: DmThreadPrefs;
  activeKthId?: string | null;
  unseenKomaRequestIds?: string[];
  notifications?: AppNotificationItem[];
  readNotificationIds?: string[];
  deletedNotificationIds?: Iterable<string>;
  currentUserId?: string | null;
}

export interface UnreadAggregationSummary {
  reconciledDmThreads: DmThread[];
  unreadDmThreadCount: number;
  unreadFriendNoteCount: number;
  messageTabUnreadCount: number;
  hasUnreadMessages: boolean;
  reconciledKomaThreads: KomaThread[];
  unreadKomaThreadCount: number;
  unseenKomaRequestCount: number;
  komaTabUnreadCount: number;
  hasUnreadKoma: boolean;
  unreadAppNotificationCount: number;
}

/**
 * Computes a clock-skew-safe read timestamp (`>= latestMessageCreatedAtMs`).
 * Prevents milliseconds of server/client clock skew from leaving the newest incoming message unread.
 */
export function computeSafeReadTimestampMs(
  clientNowMs = Date.now(),
  latestMessageCreatedAtMs?: number | null
): number {
  const safeServer =
    typeof latestMessageCreatedAtMs === 'number' && Number.isFinite(latestMessageCreatedAtMs)
      ? latestMessageCreatedAtMs
      : 0;
  return Math.max(clientNowMs, safeServer);
}

/**
 * Extracts message timestamp in ms when available cleanly without throwing on display-only strings.
 */
export function parseMessageCreatedAtMs(msg?: { createdAtIso?: string; time?: string } | null): number | null {
  if (!msg) return null;
  const iso = msg.createdAtIso;
  if (iso && /^\d{4}-\d{2}-\d{2}T/.test(iso)) {
    const t = Date.parse(iso);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

export function buildLastMsgSignature(messages: ThreadLikeMessage[]): {
  count: number;
  lastKey: string;
  lastFrom: 'me' | 'them' | 'system' | null;
  latestIncomingMs: number | null;
  latestAnyMs: number | null;
} {
  if (messages.length === 0) {
    return { count: 0, lastKey: '', lastFrom: null, latestIncomingMs: null, latestAnyMs: null };
  }
  const last = messages[messages.length - 1];
  const lastKey = last.id ? `id:${last.id}` : `${last.from}|${(last.text ?? '').slice(0, 64)}|${last.time ?? ''}`;
  let latestIncomingMs: number | null = null;
  let latestAnyMs: number | null = null;

  for (const m of messages) {
    const ms = parseMessageCreatedAtMs(m);
    if (ms !== null) {
      if (latestAnyMs === null || ms > latestAnyMs) latestAnyMs = ms;
      if (m.from === 'them' && (latestIncomingMs === null || ms > latestIncomingMs)) {
        latestIncomingMs = ms;
      }
    }
  }

  return {
    count: messages.length,
    lastKey,
    lastFrom: last.from,
    latestIncomingMs,
    latestAnyMs,
  };
}

/**
 * Evaluates a single message's unread state given sender ownership, server creation timestamp, and room read watermark.
 */
export function isMessageUnreadForUser(params: {
  from: 'me' | 'them' | 'system';
  senderId?: string | null;
  currentUserId?: string | null;
  createdAtMs: number;
  lastReadAtMs: number;
}): boolean {
  if (params.from === 'me' || params.from === 'system') return false;
  if (params.senderId && params.currentUserId && params.senderId === params.currentUserId) return false;
  return params.createdAtMs > params.lastReadAtMs;
}

/**
 * Advances or initializes a monotonic read watermark for a room when user enters, reads, sends, or exits.
 */
export function createReadWatermark(
  prevMap: Record<string, RoomReadWatermark>,
  thread: Pick<ThreadLike, 'id' | 'messages'>,
  clientNowMs = Date.now()
): Record<string, RoomReadWatermark> {
  const prev = prevMap[thread.id];
  const sig = buildLastMsgSignature(thread.messages);
  const safeMs = computeSafeReadTimestampMs(clientNowMs, sig.latestAnyMs);
  const nextMs = Math.max(prev?.lastReadAtMs ?? 0, safeMs);
  const nextSeq = (prev?.readSeq ?? 0) + 1;

  return {
    ...prevMap,
    [thread.id]: {
      readSeq: nextSeq,
      lastReadAtMs: nextMs,
      readMsgCount: Math.max(prev?.readMsgCount ?? 0, sig.count),
      lastMsgKey: sig.lastKey || prev?.lastMsgKey || '',
    },
  };
}

/**
 * Determines whether a locally deleted thread should stay hidden.
 * Following KakaoTalk 1:1 DM rules, a deleted room automatically resurfaces once
 * a newer incoming message arrives after local deletion or server `historyClearedAtMs`.
 */
export function shouldKeepDeletedThreadHidden(
  thread: Pick<ThreadLike, 'id' | 'historyClearedAtMs' | 'messages'>,
  params: {
    deletedSet: ReadonlySet<string>;
    deletedAtMap?: Readonly<Record<string, number>>;
    protectedSet?: ReadonlySet<string>;
  }
): boolean {
  if (params.protectedSet?.has(thread.id)) return false;
  if (!params.deletedSet.has(thread.id)) return false;

  const sig = buildLastMsgSignature(thread.messages);
  if (sig.latestIncomingMs !== null) {
    if (typeof thread.historyClearedAtMs === 'number' && thread.historyClearedAtMs > 0) {
      if (sig.latestIncomingMs > thread.historyClearedAtMs) return false;
    }
    const deletedAtMs = params.deletedAtMap?.[thread.id];
    if (typeof deletedAtMs === 'number' && Number.isFinite(deletedAtMs) && deletedAtMs > 0) {
      if (sig.latestIncomingMs > deletedAtMs) return false;
    }
  }
  return true;
}

export function addDeletedThreadPref(
  prefs: DmThreadPrefs,
  id: string,
  deletedAtMs = Date.now()
): DmThreadPrefs {
  const nextDeleted = prefs.deleted.includes(id) ? prefs.deleted : [...prefs.deleted, id];
  return {
    ...prefs,
    deleted: nextDeleted,
    deletedAt: { ...(prefs.deletedAt ?? {}), [id]: deletedAtMs },
  };
}

export function removeDeletedThreadPrefs(
  prefs: DmThreadPrefs,
  ids: Iterable<string>
): DmThreadPrefs {
  const removeSet = new Set(ids);
  if (removeSet.size === 0) return prefs;
  let changed = false;
  const nextDeleted = prefs.deleted.filter((id) => {
    if (removeSet.has(id)) {
      changed = true;
      return false;
    }
    return true;
  });
  let nextDeletedAt = prefs.deletedAt ? { ...prefs.deletedAt } : undefined;
  if (nextDeletedAt) {
    for (const id of removeSet) {
      if (id in nextDeletedAt) {
        delete nextDeletedAt[id];
        changed = true;
      }
    }
  }
  if (!changed) return prefs;
  return {
    ...prefs,
    deleted: nextDeleted,
    ...(nextDeletedAt ? { deletedAt: nextDeletedAt } : {}),
  };
}

/**
 * Merges incoming/persisted threads against deletion, block, mute, active-room focus,
 * ownership (own sent message never unread), and monotonic read watermarks.
 */
export function reconcileThreadReadState<T extends ThreadLike & { profileId?: string; name?: string }>(params: {
  threads: T[];
  watermarks: Record<string, RoomReadWatermark>;
  deletedIds?: string[];
  deletedAtMap?: Record<string, number>;
  mutedIds?: string[];
  blockedIds?: string[];
  activeThreadId?: string | null;
  /** Thread IDs whose deletion is forbidden (e.g. mandatory university academic notice thread) */
  protectedIds?: string[];
}): T[] {
  const deletedSet = new Set(params.deletedIds ?? []);
  const mutedSet = new Set(params.mutedIds ?? []);
  const blockedSet = new Set(params.blockedIds ?? []);
  const protectedSet = new Set(params.protectedIds ?? []);

  const result: T[] = [];

  for (const t of params.threads) {
    if (
      shouldKeepDeletedThreadHidden(t, {
        deletedSet,
        deletedAtMap: params.deletedAtMap,
        protectedSet,
      })
    ) {
      continue;
    }
    if (t.profileId && blockedSet.has(t.profileId)) continue;
    if (t.name && blockedSet.has(t.name)) continue;

    // Currently open thread or muted thread can never display unread badge
    if (t.id === params.activeThreadId || mutedSet.has(t.id)) {
      result.push(t.unread ? { ...t, unread: false } : t);
      continue;
    }

    const sig = buildLastMsgSignature(t.messages);
    // Latest message sent by self or system notice can NEVER resurrect an unread badge
    if (sig.lastFrom === 'me' || sig.lastFrom === 'system') {
      result.push(t.unread ? { ...t, unread: false } : t);
      continue;
    }

    const wm = params.watermarks[t.id];
    if (wm) {
      if (sig.latestIncomingMs !== null) {
        const shouldBeUnread = sig.latestIncomingMs > wm.lastReadAtMs;
        result.push(t.unread !== shouldBeUnread ? { ...t, unread: shouldBeUnread } : t);
        continue;
      }

      // Local/demo messages without ISO timestamp: only unread if strictly newer messages arrived after mark-read
      const sameLastMsg = Boolean(sig.lastKey && wm.lastMsgKey && sig.lastKey === wm.lastMsgKey);
      const countDidNotGrow = sig.count <= wm.readMsgCount;
      if (sameLastMsg || countDidNotGrow) {
        result.push(t.unread ? { ...t, unread: false } : t);
        continue;
      }
    }

    result.push(t);
  }

  return result;
}

/**
 * Pure monotonic read-sync guard preventing out-of-order DB updates or foreground REST responses
 * from reverting newer read state on rapid chat room enter/exit.
 */
export class MonotonicRoomReadGuard {
  private readonly seqByRoom = new Map<string, number>();

  beginRead(roomId: string): number {
    const next = (this.seqByRoom.get(roomId) ?? 0) + 1;
    this.seqByRoom.set(roomId, next);
    return next;
  }

  isLatest(roomId: string, seq: number): boolean {
    return (this.seqByRoom.get(roomId) ?? 0) === seq;
  }

  getSeq(roomId: string): number {
    return this.seqByRoom.get(roomId) ?? 0;
  }
}

export function loadDmThreadPrefs(userId?: string | null): DmThreadPrefs {
  if (typeof window === 'undefined') return { pinned: [], muted: [], deleted: [], deletedAt: {} };
  const scope = (userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const key = `komanavi_dm_prefs_v1_${scope}`;
  const parsed = readCachedJson<Partial<DmThreadPrefs>>(key, {});
  const rawDeletedAt = parsed?.deletedAt;
  const deletedAt: Record<string, number> = {};
  if (rawDeletedAt && typeof rawDeletedAt === 'object') {
    for (const [k, v] of Object.entries(rawDeletedAt)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) deletedAt[k] = v;
    }
  }
  return {
    pinned: Array.isArray(parsed?.pinned) ? parsed.pinned : [],
    muted: Array.isArray(parsed?.muted) ? parsed.muted : [],
    deleted: Array.isArray(parsed?.deleted) ? parsed.deleted : [],
    deletedAt,
  };
}

export function saveDmThreadPrefs(userId: string | null | undefined, prefs: DmThreadPrefs): void {
  if (typeof window === 'undefined') return;
  const scope = (userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const key = `komanavi_dm_prefs_v1_${scope}`;
  writeCachedJson(key, prefs);
  try {
    window.dispatchEvent(new CustomEvent('komanavi-dm-prefs-changed', { detail: { scope, prefs } }));
  } catch {
    // ignore event dispatch errors
  }
}

export function loadRoomReadWatermarks(storageKey: string): Record<string, RoomReadWatermark> {
  if (typeof window === 'undefined') return {};
  const parsed = readCachedJson<unknown>(storageKey, {});
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, RoomReadWatermark>) : {};
}

export function saveRoomReadWatermarks(storageKey: string, map: Record<string, RoomReadWatermark>): void {
  if (typeof window === 'undefined') return;
  writeCachedJson(storageKey, map, { debounceMs: 250 });
}

/**
 * Returns true when an app notification represents any chat/DM/group-chat/invitation event
 * rather than a Home board/academic/system alert for the Home notification box.
 */
export function isMessageNotificationItem(
  item: Pick<AppNotificationItem, 'kind' | 'sourceRef' | 'targetThreadId' | 'targetGroupId' | 'targetTab'>
): boolean {
  const kind = String(item.kind ?? '').trim().toLowerCase();
  const sourceRef = String(item.sourceRef ?? '').trim().toLowerCase();
  return (
    kind === 'koma_msg' ||
    kind === 'dm' ||
    kind === 'match' ||
    kind === 'chat' ||
    kind === 'message' ||
    kind === 'group_chat' ||
    kind === 'group_invite' ||
    kind === 'chat_invite' ||
    sourceRef.startsWith('dm:') ||
    sourceRef.startsWith('koma_dm:') ||
    sourceRef.startsWith('group:') ||
    sourceRef.startsWith('group_chat:') ||
    sourceRef.startsWith('chat:') ||
    sourceRef.startsWith('room:') ||
    sourceRef.startsWith('msg:') ||
    sourceRef.startsWith('message:') ||
    sourceRef.startsWith('talk_req:') ||
    sourceRef.startsWith('koma_match:') ||
    Boolean(item.targetThreadId) ||
    Boolean(item.targetGroupId) ||
    item.targetTab === 2
  );
}

/**
 * Excludes direct/talk message notifications and locally deleted notification IDs/refs
 * from the notification inbox list and unread badge counts.
 */
export function filterInboxNotifications(
  items: AppNotificationItem[],
  deletedKeys?: Iterable<string>
): AppNotificationItem[] {
  const deletedSet = deletedKeys ? new Set(deletedKeys) : null;
  return items.filter((n) => {
    if (isMessageNotificationItem(n)) return false;
    if (deletedSet && (deletedSet.has(n.id) || (n.sourceRef && deletedSet.has(n.sourceRef)))) {
      return false;
    }
    return true;
  });
}

/**
 * Single Source of Truth aggregator across DM threads, 60m status notes, KomaTomo threads,
 * incoming KomaTomo talk requests, and system/app notifications.
 */
export function aggregateUnreadState(input: UnreadAggregationInput): UnreadAggregationSummary {
  const blockedAll = [
    ...(input.blockedPeerIds ?? []),
    ...(input.blockedAuthorLabels ?? []),
  ];
  const blockedSet = new Set(blockedAll);

  const reconciledDmThreads = reconcileThreadReadState({
    threads: input.dmThreads,
    watermarks: input.dmWatermarks,
    deletedIds: input.dmPrefs.deleted,
    deletedAtMap: input.dmPrefs.deletedAt,
    mutedIds: input.dmPrefs.muted,
    blockedIds: blockedAll,
    activeThreadId: input.activeDmId,
    protectedIds: input.dmThreads.filter((t) => t.category === '公式・通知').map((t) => t.id),
  });

  const activeDmThreadIds = new Set(reconciledDmThreads.map((t) => t.id));
  const unreadDmThreadCount = reconciledDmThreads.filter((t) => t.unread).length;

  const readNoteSet = new Set(input.readNoteIds);
  const unreadFriendNoteCount = input.friendNotes.filter((n) => {
    if (n.friendsOnly === false) return false;
    if (n.remaining <= 0) return false;
    if (!n.unread || readNoteSet.has(n.id)) return false;
    if (blockedSet.has(n.name) || blockedSet.has(n.threadId)) return false;
    if (!activeDmThreadIds.has(n.threadId) && input.dmPrefs.deleted.includes(n.threadId)) return false;
    if (input.dmPrefs.muted.includes(n.threadId)) return false;
    // Ignore orphaned note if matching thread exists and was deleted
    const hadThread = input.dmThreads.some((t) => t.id === n.threadId);
    if (hadThread && !activeDmThreadIds.has(n.threadId)) return false;
    return true;
  }).length;

  const reconciledKomaThreads = reconcileThreadReadState({
    threads: input.komaThreads,
    watermarks: input.komaWatermarks,
    deletedIds: input.komaPrefs?.deleted ?? [],
    deletedAtMap: input.komaPrefs?.deletedAt,
    mutedIds: input.komaPrefs?.muted ?? [],
    blockedIds: blockedAll,
    activeThreadId: input.activeKthId ?? null,
  });

  const unreadKomaThreadCount = reconciledKomaThreads.filter((t) => t.unread).length;
  const unseenKomaRequestCount = (input.unseenKomaRequestIds ?? []).filter(
    (id) => !blockedSet.has(id)
  ).length;

  const readNotifSet = new Set(input.readNotificationIds ?? []);
  const visibleNotifs = filterInboxNotifications(input.notifications ?? [], input.deletedNotificationIds);
  const unreadAppNotificationCount = visibleNotifs.filter(
    (n) => !n.read && !readNotifSet.has(n.id)
  ).length;

  const messageTabUnreadCount = unreadDmThreadCount;
  const komaTabUnreadCount = unreadKomaThreadCount + unseenKomaRequestCount;

  return {
    reconciledDmThreads,
    unreadDmThreadCount,
    unreadFriendNoteCount,
    messageTabUnreadCount,
    hasUnreadMessages: messageTabUnreadCount > 0,
    reconciledKomaThreads,
    unreadKomaThreadCount,
    unseenKomaRequestCount,
    komaTabUnreadCount,
    hasUnreadKoma: komaTabUnreadCount > 0,
    unreadAppNotificationCount,
  };
}
