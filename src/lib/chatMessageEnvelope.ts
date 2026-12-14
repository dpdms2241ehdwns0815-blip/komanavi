import type { ChatMessage, ChatSystemEventKind, CircleBadgeConfig, CircleBadgeTone } from '@/types/komanavi';

const ENVELOPE_PREFIX = '__KN_CHAT_V1__:';
const ALLOWED_TONES = new Set<CircleBadgeTone>(['blue', 'yellow', 'green', 'pink', 'purple', 'amber', 'neutral']);
const ALLOWED_SYS_KINDS = new Set<ChatSystemEventKind>([
  'join',
  'leave',
  'create',
  'invite',
  'rename',
  'role',
  'kick',
  'approve',
  'safety',
  'cover',
  'notice',
  'schedule',
  'poll',
]);

export function buildChatSystemEventText(
  kind: ChatSystemEventKind,
  actorName: string,
  detail?: string
): string {
  const actor = (actorName || 'キャンパスメンバー').trim();
  const extra = (detail || '').trim();
  switch (kind) {
    case 'join':
      return `${actor}さんがグループに参加しました。`;
    case 'leave':
      return extra === 'dm'
        ? `${actor}さんがトークから退出しました。`
        : `${actor}さんがグループから退出しました。`;
    case 'create':
      return extra
        ? `${actor}さんが「${extra}」を作成しました。`
        : `${actor}さんがトークを作成しました。`;
    case 'invite':
      return `${actor}さんがトークに参加しました。`;
    case 'rename':
      return extra
        ? `${actor}さんがトーク名を「${extra}」に変更しました。`
        : `${actor}さんがトーク名を変更しました。`;
    case 'role':
      return extra || `${actor}さんの権限が変更されました。`;
    case 'kick':
      return extra === 'dm'
        ? `${actor}さんがマネージャーにより退出しました。`
        : `${actor}さんがグループ管理により退出しました。`;
    case 'approve':
      return `${actor}さんの参加申請が承認されました！`;
    case 'safety':
      return `${actor}さんが無事合流チェックインを完了しました。`;
    case 'cover':
      return `${actor}さんがグループ代表画像を変更しました。`;
    case 'notice':
      return extra
        ? `${actor}さんがお知らせを更新しました：${extra}`
        : `${actor}さんがお知らせを更新しました。`;
    case 'schedule':
      return extra
        ? `${actor}さんが日程「${extra}」を作成しました。`
        : `${actor}さんが新しい日程を作成しました。`;
    case 'poll':
      return extra
        ? `${actor}さんが投票「${extra}」を作成しました。`
        : `${actor}さんが新しい投票を作成しました。`;
  }
}

export function createSystemChatEvent(params: {
  id?: string;
  kind: ChatSystemEventKind;
  actorName: string;
  detail?: string;
  text?: string;
  nowMs?: number;
}): {
  id: string;
  from: 'system';
  text: string;
  time: string;
  createdAtIso: string;
  sysKind: ChatSystemEventKind;
  actorName: string;
} {
  const nowMs = params.nowMs ?? Date.now();
  const actor = (params.actorName || 'キャンパスメンバー').trim();
  const text = (params.text ?? buildChatSystemEventText(params.kind, actor, params.detail)).trim();
  return {
    id: params.id || `sys_${params.kind}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    from: 'system',
    text,
    time: 'たった今',
    createdAtIso: new Date(nowMs).toISOString(),
    sysKind: params.kind,
    actorName: actor,
  };
}

/** Encodes rich chat metadata or structured system event alongside text body when non-plain fields exist. */
export function encodeRemoteChatBody(
  text: string,
  extra?: Partial<ChatMessage>,
  options?: { maxEnvelopeLength?: number }
): string {
  if (!extra) return text;
  const meta: Record<string, unknown> = {};
  if (extra.from === 'system') meta.sys = 1;
  if (extra.sysKind && ALLOWED_SYS_KINDS.has(extra.sysKind)) meta.sk = extra.sysKind;
  if (extra.actorName?.trim()) meta.act = extra.actorName.trim().slice(0, 32);
  if (extra.mediaType && extra.mediaType !== 'text') meta.mediaType = extra.mediaType;
  if (extra.mediaUrl) meta.mediaUrl = extra.mediaUrl;
  if (Array.isArray(extra.mediaUrls)) {
    const cleanUrls = extra.mediaUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 6);
    if (cleanUrls.length >= 2) meta.mu = cleanUrls;
  }
  if (typeof extra.mediaWidth === 'number' && Number.isFinite(extra.mediaWidth) && extra.mediaWidth > 0) {
    meta.mw = Math.round(extra.mediaWidth);
  }
  if (typeof extra.mediaHeight === 'number' && Number.isFinite(extra.mediaHeight) && extra.mediaHeight > 0) {
    meta.mh = Math.round(extra.mediaHeight);
  }
  if (extra.scene) meta.scene = extra.scene;
  if (extra.fileName) meta.fileName = extra.fileName.slice(0, 80);
  if (typeof extra.fileSize === 'number') meta.fileSize = extra.fileSize;
  if (extra.mimeType) meta.mimeType = extra.mimeType;
  if (typeof extra.voiceDurationSec === 'number') meta.voiceDurationSec = extra.voiceDurationSec;
  if (extra.viewMode && extra.viewMode !== 'keep') meta.viewMode = extra.viewMode;
  if (extra.maxViews != null) meta.maxViews = extra.maxViews;
  if (extra.replyToId) meta.replyToId = extra.replyToId;
  if (extra.replyPreview) meta.replyPreview = extra.replyPreview.slice(0, 64);
  if (Object.keys(meta).length === 0) return text;

  const limit = options?.maxEnvelopeLength;
  let candidate = `${ENVELOPE_PREFIX}${JSON.stringify({ t: text, ...meta })}`;
  if (limit && candidate.length > limit && typeof meta.replyPreview === 'string') {
    meta.replyPreview = meta.replyPreview.slice(0, 24);
    candidate = `${ENVELOPE_PREFIX}${JSON.stringify({ t: text, ...meta })}`;
  }
  if (limit && candidate.length > limit && typeof meta.replyPreview === 'string') {
    delete meta.replyPreview;
    candidate = `${ENVELOPE_PREFIX}${JSON.stringify({ t: text, ...meta })}`;
  }
  if (limit && candidate.length > limit) {
    const slimText = text.slice(0, Math.max(20, text.length - (candidate.length - limit) - 4));
    candidate = `${ENVELOPE_PREFIX}${JSON.stringify({ t: slimText, ...meta })}`;
    if (candidate.length > limit) {
      return text.slice(0, limit);
    }
  }
  return candidate;
}

/** Decodes a remote message body string into plain text plus optional rich chat metadata. */
export function decodeRemoteChatBody(rawBody: string | null | undefined): {
  text: string;
  extra: Partial<ChatMessage>;
} {
  const raw = rawBody ?? '';
  if (!raw.startsWith(ENVELOPE_PREFIX)) {
    return { text: raw, extra: {} };
  }
  try {
    const parsed = JSON.parse(raw.slice(ENVELOPE_PREFIX.length)) as Record<string, unknown>;
    const text = typeof parsed.t === 'string' ? parsed.t : '';
    const extra: Partial<ChatMessage> = {};
    if (parsed.sys === 1 || parsed.sys === true) extra.from = 'system';
    if (typeof parsed.sk === 'string' && ALLOWED_SYS_KINDS.has(parsed.sk as ChatSystemEventKind)) {
      extra.sysKind = parsed.sk as ChatSystemEventKind;
    }
    if (typeof parsed.act === 'string' && parsed.act.trim()) {
      extra.actorName = parsed.act.trim();
    }
    if (typeof parsed.mediaType === 'string') extra.mediaType = parsed.mediaType as ChatMessage['mediaType'];
    if (typeof parsed.mediaUrl === 'string') extra.mediaUrl = parsed.mediaUrl;
    if (Array.isArray(parsed.mu)) {
      const cleanUrls = parsed.mu.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 6);
      if (cleanUrls.length >= 2) extra.mediaUrls = cleanUrls;
    }
    if (typeof parsed.mw === 'number' && Number.isFinite(parsed.mw) && parsed.mw > 0) extra.mediaWidth = parsed.mw;
    if (typeof parsed.mh === 'number' && Number.isFinite(parsed.mh) && parsed.mh > 0) extra.mediaHeight = parsed.mh;
    if (typeof parsed.scene === 'string') extra.scene = parsed.scene as ChatMessage['scene'];
    if (typeof parsed.fileName === 'string') extra.fileName = parsed.fileName;
    if (typeof parsed.fileSize === 'number') extra.fileSize = parsed.fileSize;
    if (typeof parsed.mimeType === 'string') extra.mimeType = parsed.mimeType;
    if (typeof parsed.voiceDurationSec === 'number') extra.voiceDurationSec = parsed.voiceDurationSec;
    if (typeof parsed.viewMode === 'string') extra.viewMode = parsed.viewMode as ChatMessage['viewMode'];
    if (typeof parsed.maxViews === 'number' || parsed.maxViews === null) extra.maxViews = parsed.maxViews as number | null;
    if (typeof parsed.replyToId === 'string') extra.replyToId = parsed.replyToId;
    if (typeof parsed.replyPreview === 'string') extra.replyPreview = parsed.replyPreview;
    return { text, extra };
  } catch {
    return { text: raw, extra: {} };
  }
}

export function encodeRemoteCircleBadge(badge?: CircleBadgeConfig | null): string | null {
  const cleanLabel = badge?.label?.trim().slice(0, 14) ?? '';
  if (!cleanLabel) return null;
  const tone = badge?.tone && ALLOWED_TONES.has(badge.tone) ? badge.tone : 'neutral';
  return `${tone}|${cleanLabel}`;
}

export function decodeRemoteCircleBadge(raw: string | null | undefined): CircleBadgeConfig | null {
  const clean = (raw ?? '').trim();
  if (!clean || clean === 'none' || clean === 'null') return null;
  if (clean === 'official') return { label: '大学公認', tone: 'blue' };
  const sepIdx = clean.indexOf('|');
  if (sepIdx > 0) {
    const toneRaw = clean.slice(0, sepIdx) as CircleBadgeTone;
    const label = clean.slice(sepIdx + 1).trim();
    if (label && ALLOWED_TONES.has(toneRaw)) {
      return { label, tone: toneRaw };
    }
  }
  return { label: clean.slice(0, 14), tone: 'neutral' };
}
