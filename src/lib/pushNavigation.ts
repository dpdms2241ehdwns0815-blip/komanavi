export interface PushNavigatePayload {
  kind: string;
  type: string;
  targetTab?: number;
  roomId?: string;
  threadId?: string;
  groupId?: string;
  postId?: string;
  ticketId?: string;
  profileId?: string;
  courseKey?: string;
  taskId?: string;
  status?: string;
  sourceRef?: string;
  title?: string;
  body?: string;
}

function readOptionalString(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function clipText(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/** Formats concise, Instagram-like push notification title and body preview. */
export function formatCompactPushPreview(
  rawTitle?: string,
  rawBody?: string
): { title: string; body: string } {
  const cleanTitle = clipText(rawTitle ?? '', 56) || 'コマナビ';
  const cleanBody = clipText(rawBody ?? '', 120);
  return { title: cleanTitle, body: cleanBody };
}

/** Parses raw FCM/LocalNotification data payloads without dropping deep-link identifiers. */
export function parsePushNavigatePayload(
  rawInput: unknown,
  fallbackTitle?: string,
  fallbackBody?: string
): PushNavigatePayload {
  const raw =
    rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
  const kind =
    readOptionalString(raw, 'kind') ??
    readOptionalString(raw, 'type') ??
    'system';
  const type = readOptionalString(raw, 'type') ?? kind;

  let targetTab: number | undefined;
  const rawTab = raw.targetTab;
  if (typeof rawTab === 'number' && Number.isFinite(rawTab)) {
    targetTab = Math.max(0, Math.min(4, Math.round(rawTab)));
  } else if (typeof rawTab === 'string' && rawTab.trim() !== '') {
    const parsed = Number(rawTab);
    if (Number.isFinite(parsed)) {
      targetTab = Math.max(0, Math.min(4, Math.round(parsed)));
    }
  }

  const resolvedTitle = fallbackTitle || readOptionalString(raw, 'title');
  const resolvedBody = fallbackBody || readOptionalString(raw, 'body');

  return {
    kind,
    type,
    targetTab,
    roomId: readOptionalString(raw, 'roomId'),
    threadId: readOptionalString(raw, 'threadId'),
    groupId: readOptionalString(raw, 'groupId'),
    postId: readOptionalString(raw, 'postId'),
    ticketId: readOptionalString(raw, 'ticketId'),
    profileId: readOptionalString(raw, 'profileId'),
    courseKey: readOptionalString(raw, 'courseKey'),
    taskId: readOptionalString(raw, 'taskId'),
    status: readOptionalString(raw, 'status'),
    sourceRef: readOptionalString(raw, 'sourceRef'),
    title: resolvedTitle ? clipText(resolvedTitle, 56) : undefined,
    body: resolvedBody ? clipText(resolvedBody, 120) : undefined,
  };
}

/** Resolves the target chapter index (0..4) for any push event type cleanly. */
export function resolveTargetChapterForPush(payload: PushNavigatePayload): number | null {
  const eventKind = payload.type || payload.kind;
  if (eventKind === 'dm') return 2;
  if (
    eventKind === 'koma_dm' ||
    eventKind === 'group_chat' ||
    eventKind === 'group_join' ||
    eventKind === 'group_event' ||
    eventKind === 'feed_comment' ||
    eventKind === 'talk_request' ||
    eventKind === 'koma_match' ||
    eventKind === 'koma_id_result'
  ) {
    return 4;
  }
  if (
    eventKind === 'cancel_notice' ||
    eventKind === 'first_period' ||
    eventKind === 'attendance_warning' ||
    eventKind === 'task_reminder'
  ) {
    return 1;
  }
  if (
    eventKind === 'transit_notice' ||
    eventKind === 'academic_notice' ||
    eventKind === 'post_comment' ||
    eventKind === 'post_like' ||
    eventKind === 'support_reply'
  ) {
    return 0;
  }
  if (typeof payload.targetTab === 'number' && Number.isFinite(payload.targetTab)) {
    return Math.max(0, Math.min(4, Math.round(payload.targetTab)));
  }
  if (payload.roomId) return 2;
  if (payload.postId) return 0;
  if (payload.groupId || payload.threadId || payload.profileId) return 4;
  return null;
}

let pendingNavigation: PushNavigatePayload | null = null;
let activeForegroundChatRoomId: string | null = null;

/** Queues a push tap payload so cold-start or pre-hydration taps are never dropped. */
export function queuePendingPushNavigation(payload: PushNavigatePayload): void {
  pendingNavigation = payload;
}

/** Consumes and clears any queued push tap payload once the app UI router is ready. */
export function consumePendingPushNavigation(): PushNavigatePayload | null {
  const next = pendingNavigation;
  pendingNavigation = null;
  return next;
}

/** Tracks the currently visible DM room so active conversation pushes do not pop redundant banners. */
export function setActiveForegroundChatRoom(roomId: string | null): void {
  activeForegroundChatRoomId = roomId?.trim() || null;
}

export function shouldSuppressForegroundBanner(payload: PushNavigatePayload): boolean {
  if (!activeForegroundChatRoomId) return false;
  if (payload.type === 'dm' && payload.roomId && payload.roomId === activeForegroundChatRoomId) {
    return true;
  }
  return false;
}
