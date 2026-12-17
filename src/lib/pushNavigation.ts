export type AdminPushTargetTab = 'members' | 'reports' | 'tickets' | 'overview' | 'moderation' | 'notices';

export interface PushNavigatePayload {
  kind: string;
  type: string;
  targetTab?: number;
  adminTab?: AdminPushTargetTab;
  verificationId?: string;
  reportId?: string;
  roomId?: string;
  threadId?: string;
  groupId?: string;
  postId?: string;
  ticketId?: string;
  profileId?: string;
  courseKey?: string;
  courseName?: string;
  taskId?: string;
  status?: string;
  sourceRef?: string;
  noticeKind?: string;
  lineName?: string;
  title?: string;
  body?: string;
}

const VALID_ADMIN_TABS = new Set<AdminPushTargetTab>([
  'members',
  'reports',
  'tickets',
  'overview',
  'moderation',
  'notices',
]);

/** Builds the canonical deployed Web `/admin` URL for external opening from mobile apps or push taps. */
export function buildAdminExternalUrl(adminTab?: string | null): string {
  const rawOrigin = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://komanavi.app').trim().replace(/\/+$/, '');
  const origin = /^https?:\/\//i.test(rawOrigin) ? rawOrigin : 'https://komanavi.app';
  const cleanTab = typeof adminTab === 'string' ? adminTab.trim().toLowerCase() : '';
  if (cleanTab && VALID_ADMIN_TABS.has(cleanTab as AdminPushTargetTab)) {
    return `${origin}/admin?tab=${encodeURIComponent(cleanTab)}`;
  }
  return `${origin}/admin`;
}

function readOptionalString(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

const PHOTO_PLACEHOLDER_BODY_RE = /^\[写真(?:\s+\d+枚)?\](?:\s+.*)?$/;
const GROUP_PHOTO_PLACEHOLDER_BODY_RE = /^(.+?):\s*\[写真(?:\s+\d+枚)?\](?:\s+.*)?$/;

function unwrapPushEnvelopeText(raw: string): string {
  const trimmed = raw.trim();
  const prefix = trimmed.startsWith('__KN_CHAT_V1__:')
    ? '__KN_CHAT_V1__:'
    : trimmed.startsWith('__KNM__:')
      ? '__KNM__:'
      : null;
  if (!prefix) return raw;
  try {
    const parsed = JSON.parse(trimmed.slice(prefix.length)) as Record<string, unknown>;
    if (typeof parsed.t === 'string') return parsed.t;
  } catch {
    // Fall back to raw text
  }
  return raw;
}

function clipText(raw: string, maxLen: number): string {
  const clean = unwrapPushEnvelopeText(raw).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function normalizePhotoPushBody(raw: string): string {
  const clean = clipText(raw, 120);
  if (!clean) return '';
  if (
    PHOTO_PLACEHOLDER_BODY_RE.test(clean) ||
    clean === '写真を送信しました' ||
    clean === '1回表示の写真を送信しました'
  ) {
    return '写真';
  }
  const groupMatch = clean.match(GROUP_PHOTO_PLACEHOLDER_BODY_RE);
  if (groupMatch?.[1]) {
    return `${groupMatch[1].trim()}: 写真`;
  }
  if (clean.endsWith(': 写真を送信しました')) {
    return `${clean.slice(0, -'写真を送信しました'.length).trim()} 写真`;
  }
  return clean;
}

/** Formats concise outgoing chat push preview text without exposing filenames for photos. */
export function formatSocialChatPushPreview(params: {
  text?: string;
  mediaType?: string;
  msgType?: string;
  fileName?: string;
  fallback?: string;
}): string {
  const clean = (params.text ?? '').replace(/\s+/g, ' ').trim();
  const isPhotoPlaceholder =
    PHOTO_PLACEHOLDER_BODY_RE.test(clean) ||
    clean === '写真を送信しました' ||
    clean === 'メディアを送信しました' ||
    clean === '1回表示の写真を送信しました';

  if (
    params.msgType === 'onetime' ||
    params.mediaType === 'image' ||
    PHOTO_PLACEHOLDER_BODY_RE.test(clean)
  ) {
    return clean && !isPhotoPlaceholder ? clean : '写真';
  }
  if (clean) return clean;
  if (params.mediaType === 'video') return '動画を送信しました';
  if (params.mediaType === 'voice' || params.mediaType === 'audio') {
    return 'ボイスメッセージを送信しました';
  }
  if (params.mediaType === 'file') {
    return `ファイル(${params.fileName || '添付'})を送信しました`;
  }
  return params.fallback ?? 'メッセージ';
}

/** Formats concise, Instagram-like push notification title and body preview. */
export function formatCompactPushPreview(
  rawTitle?: string,
  rawBody?: string
): { title: string; body: string } {
  const cleanTitle = clipText(rawTitle ?? '', 56) || 'コマナビ';
  const cleanBody = normalizePhotoPushBody(rawBody ?? '');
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

  const rawAdminTab = readOptionalString(raw, 'adminTab')?.toLowerCase();
  const adminTab =
    rawAdminTab && VALID_ADMIN_TABS.has(rawAdminTab as AdminPushTargetTab)
      ? (rawAdminTab as AdminPushTargetTab)
      : undefined;

  return {
    kind,
    type,
    targetTab,
    adminTab,
    verificationId: readOptionalString(raw, 'verificationId'),
    reportId: readOptionalString(raw, 'reportId'),
    roomId: readOptionalString(raw, 'roomId'),
    threadId: readOptionalString(raw, 'threadId'),
    groupId: readOptionalString(raw, 'groupId'),
    postId: readOptionalString(raw, 'postId'),
    ticketId: readOptionalString(raw, 'ticketId'),
    profileId: readOptionalString(raw, 'profileId'),
    courseKey: readOptionalString(raw, 'courseKey'),
    courseName: readOptionalString(raw, 'courseName'),
    taskId: readOptionalString(raw, 'taskId'),
    status: readOptionalString(raw, 'status'),
    sourceRef: readOptionalString(raw, 'sourceRef'),
    noticeKind: readOptionalString(raw, 'noticeKind'),
    lineName: readOptionalString(raw, 'lineName'),
    title: resolvedTitle ? clipText(resolvedTitle, 56) : undefined,
    body: resolvedBody ? clipText(resolvedBody, 120) : undefined,
  };
}

export interface HomeNoticeDeepLinkTarget {
  noticeKind?: 'cafeteria' | 'academic_calendar' | 'shuttle' | 'campus_life' | 'transit' | 'university';
  category?: 'university' | 'transit' | 'course';
  title?: string;
  body?: string;
  lineName?: string;
}

/** Extracts a direct notice-modal deep link target for convenience/transit/academic pushes & inbox items. */
export function resolveHomeNoticeDeepLinkForPush(
  payload: Partial<Pick<PushNavigatePayload, 'kind' | 'type' | 'noticeKind' | 'lineName' | 'title' | 'body' | 'sourceRef'>>
): HomeNoticeDeepLinkTarget | null {
  const eventKind = payload.type || payload.kind;
  if (eventKind === 'cafeteria_notice' || payload.noticeKind === 'cafeteria' || payload.sourceRef?.startsWith('conv_caf_')) {
    return { noticeKind: 'cafeteria', category: 'university', title: payload.title, body: payload.body };
  }
  if (eventKind === 'calendar_notice' || payload.noticeKind === 'academic_calendar' || payload.sourceRef?.startsWith('conv_cal_')) {
    return { noticeKind: 'academic_calendar', category: 'university', title: payload.title, body: payload.body };
  }
  if (eventKind === 'shuttle_notice' || payload.noticeKind === 'shuttle' || payload.sourceRef?.startsWith('conv_shu_')) {
    return { noticeKind: 'shuttle', category: 'university', title: payload.title, body: payload.body };
  }
  if (eventKind === 'campus_life_notice' || payload.noticeKind === 'campus_life' || payload.sourceRef?.startsWith('conv_life_')) {
    return { noticeKind: 'campus_life', category: 'university', title: payload.title, body: payload.body };
  }
  if (eventKind === 'transit_notice' || payload.noticeKind === 'transit' || payload.sourceRef?.startsWith('transit_notice_')) {
    return {
      noticeKind: 'transit',
      category: 'transit',
      lineName: payload.lineName,
      title: payload.title,
      body: payload.body,
    };
  }
  if (eventKind === 'academic_notice' || payload.noticeKind === 'university' || payload.sourceRef?.startsWith('academic_')) {
    return { noticeKind: 'university', category: 'university', title: payload.title, body: payload.body };
  }
  return null;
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
    eventKind === 'koma_match'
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
    eventKind === 'cafeteria_notice' ||
    eventKind === 'calendar_notice' ||
    eventKind === 'shuttle_notice' ||
    eventKind === 'campus_life_notice' ||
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
let activeForegroundKomaThreadId: string | null = null;
let activeForegroundGroupRoomId: string | null = null;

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

/** Tracks the currently visible KomaTomo DM thread to suppress redundant foreground banners. */
export function setActiveForegroundKomaThread(threadId: string | null): void {
  activeForegroundKomaThreadId = threadId?.trim() || null;
}

/** Tracks the currently visible campus group open chat room to suppress redundant foreground banners. */
export function setActiveForegroundGroupRoom(groupId: string | null): void {
  activeForegroundGroupRoomId = groupId?.trim() || null;
}

export function shouldSuppressForegroundBanner(payload: PushNavigatePayload): boolean {
  const eventType = payload.type || payload.kind;
  if (
    eventType === 'dm' &&
    activeForegroundChatRoomId &&
    payload.roomId &&
    payload.roomId === activeForegroundChatRoomId
  ) {
    return true;
  }
  if (
    eventType === 'koma_dm' &&
    activeForegroundKomaThreadId &&
    payload.threadId &&
    payload.threadId === activeForegroundKomaThreadId
  ) {
    return true;
  }
  if (
    eventType === 'group_chat' &&
    activeForegroundGroupRoomId &&
    payload.groupId &&
    payload.groupId === activeForegroundGroupRoomId
  ) {
    return true;
  }
  return false;
}
