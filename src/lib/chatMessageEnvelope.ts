import type { ChatMessage, ChatSystemEventKind, CircleBadgeConfig, CircleBadgeTone } from '@/types/komanavi';

const ENVELOPE_PREFIX = '__KN_CHAT_V1__:';
const LEGACY_ENVELOPE_PREFIX = '__KNM__:';
export const MAX_CHAT_MULTI_PHOTOS = 6;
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

function extractCommonSlashPrefix(urls: readonly string[]): string {
  if (urls.length < 2) return '';
  let prefix = urls[0];
  for (let i = 1; i < urls.length; i++) {
    const cur = urls[i];
    let j = 0;
    const maxLen = Math.min(prefix.length, cur.length);
    while (j < maxLen && prefix.charCodeAt(j) === cur.charCodeAt(j)) j++;
    prefix = prefix.slice(0, j);
    if (!prefix) return '';
  }
  const lastSlash = prefix.lastIndexOf('/');
  return lastSlash >= 8 ? prefix.slice(0, lastSlash + 1) : '';
}

function extractCommonExtensionSuffix(parts: readonly string[]): string {
  if (parts.length < 2) return '';
  const firstDot = parts[0].lastIndexOf('.');
  if (firstDot <= 0) return '';
  const ext = parts[0].slice(firstDot);
  if (ext.length < 3 || ext.length > 8 || ext.includes('/')) return '';
  return parts.every((p) => p.length > ext.length && p.endsWith(ext)) ? ext : '';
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
  const cleanMultiUrls = Array.isArray(extra.mediaUrls)
    ? extra.mediaUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, MAX_CHAT_MULTI_PHOTOS)
    : [];
  const applyMultiUrls = (urls: string[]) => {
    delete meta.mp;
    delete meta.ms;
    delete meta.mu;
    if (urls.length >= 2) {
      const commonPrefix = extractCommonSlashPrefix(urls);
      let compactUrls = commonPrefix ? urls.map((u) => u.slice(commonPrefix.length)) : [...urls];
      const commonSuffix = extractCommonExtensionSuffix(compactUrls);
      if (commonSuffix) {
        compactUrls = compactUrls.map((u) => u.slice(0, -commonSuffix.length));
      }
      if (commonPrefix) meta.mp = commonPrefix;
      if (commonSuffix) meta.ms = commonSuffix;
      meta.mu = compactUrls;
      if (extra.mediaUrl && extra.mediaUrl !== urls[0]) {
        meta.mediaUrl = extra.mediaUrl;
      } else {
        delete meta.mediaUrl;
      }
    } else if (urls.length === 1) {
      meta.mediaUrl = urls[0];
    } else if (extra.mediaUrl) {
      meta.mediaUrl = extra.mediaUrl;
    }
  };
  applyMultiUrls(cleanMultiUrls);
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
  const build = (t: string, opts?: { omitEmptyText?: boolean; prefix?: string }) => {
    const prefix = opts?.prefix ?? ENVELOPE_PREFIX;
    const payload = opts?.omitEmptyText && t === '' ? { ...meta } : { t, ...meta };
    return `${prefix}${JSON.stringify(payload)}`;
  };
  let candidate = build(text);
  if (limit && candidate.length > limit && typeof meta.replyPreview === 'string') {
    meta.replyPreview = meta.replyPreview.slice(0, 24);
    candidate = build(text);
  }
  if (limit && candidate.length > limit && typeof meta.replyPreview === 'string') {
    delete meta.replyPreview;
    candidate = build(text);
  }
  if (limit && candidate.length > limit) {
    // Drop non-essential display metadata before ever sacrificing media URLs.
    for (const droppable of ['fileName', 'mimeType', 'fileSize', 'mw', 'mh', 'replyToId'] as const) {
      if (candidate.length <= limit) break;
      if (droppable in meta) {
        delete meta[droppable];
        candidate = build(text);
      }
    }
  }
  if (limit && candidate.length > limit && meta.mediaType === 'image') {
    delete meta.mediaType;
    meta.mt = 'i';
    candidate = build(text);
  }
  if (limit && candidate.length > limit) {
    const isDefaultPhotoPlaceholder = /^\[写真(?:\s+\d+枚)?\]$/.test(text.trim());
    let activePrefix = ENVELOPE_PREFIX;
    const fitTextWithPrefix = (prefix: string) => {
      const emptyCand = build('', { omitEmptyText: true, prefix });
      if (isDefaultPhotoPlaceholder || emptyCand.length > limit) {
        return emptyCand;
      }
      const withTextOverhead = build('', { omitEmptyText: false, prefix }).length;
      const maxTextLen = Math.max(0, limit - withTextOverhead);
      if (maxTextLen <= 0) return emptyCand;
      // Iteratively shrink because JSON escaping (quotes, surrogates) can grow length slightly
      let sliceLen = Math.min(text.length, maxTextLen);
      let fitted = build(text.slice(0, sliceLen), { omitEmptyText: false, prefix });
      while (fitted.length > limit && sliceLen > 0) {
        sliceLen = Math.max(0, sliceLen - Math.max(1, fitted.length - limit));
        fitted = build(text.slice(0, sliceLen), { omitEmptyText: false, prefix });
      }
      return fitted.length <= limit ? fitted : emptyCand;
    };

    candidate = fitTextWithPrefix(activePrefix);
    // If still slightly over limit (e.g. 6 full R2 keys under 490 chars), use compact `__KNM__:` prefix
    // (7 chars shorter, fully supported by decodeRemoteChatBody) before ever dropping media URLs.
    if (candidate.length > limit && (cleanMultiUrls.length > 0 || typeof meta.mediaUrl === 'string')) {
      activePrefix = LEGACY_ENVELOPE_PREFIX;
      candidate = fitTextWithPrefix(activePrefix);
    }
    // Last-resort media fit: trim trailing URLs only until at least 1 media URL fits,
    // never discarding the entire JSON envelope to plain text while any image URL can fit.
    if (candidate.length > limit && cleanMultiUrls.length > 1) {
      for (let count = cleanMultiUrls.length - 1; count >= 1; count--) {
        applyMultiUrls(cleanMultiUrls.slice(0, count));
        candidate = fitTextWithPrefix(activePrefix);
        if (candidate.length <= limit) break;
      }
    }
    if (candidate.length > limit) {
      return text.slice(0, limit);
    }
  }
  return candidate;
}

/**
 * Splits a multi-photo message across the minimum number of envelopes so that
 * every uploaded `mediaUrl` (up to MAX_CHAT_MULTI_PHOTOS) and user caption is
 * preserved intact within `maxEnvelopeLength` (e.g. campus_group_messages 500-char DB check).
 */
export function partitionMediaUrlsForEnvelopeLimit(
  text: string,
  extra: Partial<ChatMessage> | undefined,
  maxEnvelopeLength: number
): Array<{ text: string; extra: Partial<ChatMessage> | undefined; encoded: string }> {
  const cleanMultiUrls = Array.isArray(extra?.mediaUrls)
    ? extra.mediaUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, MAX_CHAT_MULTI_PHOTOS)
    : [];

  if (cleanMultiUrls.length < 2) {
    return [
      {
        text,
        extra,
        encoded: encodeRemoteChatBody(text, extra, { maxEnvelopeLength }),
      },
    ];
  }

  const trimmedText = text.trim();
  const isDefaultPhotoPlaceholder = !trimmedText || /^\[写真(?:\s+\d+枚)?\]$/.test(trimmedText);

  const tryEncodeChunk = (chunkUrls: string[], chunkText: string) => {
    const chunkExtra: Partial<ChatMessage> = {
      ...extra,
      mediaType: extra?.mediaType ?? 'image',
      mediaUrl: chunkUrls[0],
      mediaUrls: chunkUrls.length >= 2 ? chunkUrls : undefined,
    };
    const encoded = encodeRemoteChatBody(chunkText, chunkExtra, { maxEnvelopeLength });
    const decoded = decodeRemoteChatBody(encoded);
    const decodedUrls =
      decoded.extra.mediaUrls && decoded.extra.mediaUrls.length > 0
        ? decoded.extra.mediaUrls
        : decoded.extra.mediaUrl
          ? [decoded.extra.mediaUrl]
          : [];
    const allUrlsPreserved =
      decodedUrls.length === chunkUrls.length &&
      chunkUrls.every((u, idx) => decodedUrls[idx] === u);
    const captionPreserved =
      isDefaultPhotoPlaceholder || !chunkText || decoded.text === chunkText;
    return { chunkExtra, encoded, allUrlsPreserved, captionPreserved };
  };

  // Fast path: all URLs (and user caption if present) fit in a single envelope without loss
  const whole = tryEncodeChunk(cleanMultiUrls, trimmedText);
  if (whole.encoded.length <= maxEnvelopeLength && whole.allUrlsPreserved && whole.captionPreserved) {
    return [{ text: trimmedText, extra: whole.chunkExtra, encoded: whole.encoded }];
  }

  // Partition greedily so zero uploaded images are ever dropped
  const chunks: Array<{ text: string; extra: Partial<ChatMessage> | undefined; encoded: string }> = [];
  let cursor = 0;
  let remainingCaption = isDefaultPhotoPlaceholder ? '' : trimmedText;

  while (cursor < cleanMultiUrls.length) {
    let bestEnd = cursor + 1;
    let bestAttempt = tryEncodeChunk(
      cleanMultiUrls.slice(cursor, cursor + 1),
      remainingCaption || `[写真]`
    );

    for (let end = cleanMultiUrls.length; end > cursor; end--) {
      const slice = cleanMultiUrls.slice(cursor, end);
      const chunkText = remainingCaption || (slice.length >= 2 ? `[写真 ${slice.length}枚]` : '[写真]');
      const attempt = tryEncodeChunk(slice, chunkText);
      if (
        attempt.encoded.length <= maxEnvelopeLength &&
        attempt.allUrlsPreserved &&
        attempt.captionPreserved
      ) {
        bestEnd = end;
        bestAttempt = attempt;
        break;
      }
    }

    const slice = cleanMultiUrls.slice(cursor, bestEnd);
    const chunkText = remainingCaption || (slice.length >= 2 ? `[写真 ${slice.length}枚]` : '[写真]');
    chunks.push({
      text: chunkText,
      extra: bestAttempt.chunkExtra,
      encoded: bestAttempt.encoded,
    });
    remainingCaption = '';
    cursor = bestEnd;
  }

  return chunks;
}

/** Decodes a remote message body string into plain text plus optional rich chat metadata. */
export function decodeRemoteChatBody(rawBody: string | null | undefined): {
  text: string;
  extra: Partial<ChatMessage>;
} {
  const raw = rawBody ?? '';
  const activePrefix = raw.startsWith(ENVELOPE_PREFIX)
    ? ENVELOPE_PREFIX
    : raw.startsWith(LEGACY_ENVELOPE_PREFIX)
      ? LEGACY_ENVELOPE_PREFIX
      : null;
  if (!activePrefix) {
    return { text: raw, extra: {} };
  }
  try {
    const parsed = JSON.parse(raw.slice(activePrefix.length)) as Record<string, unknown>;
    const text = typeof parsed.t === 'string' ? parsed.t : '';
    const extra: Partial<ChatMessage> = {};
    if (
      parsed.sys === 1 ||
      parsed.sys === true ||
      (typeof parsed.sys === 'string' && parsed.sys.trim().length > 0)
    ) {
      extra.from = 'system';
      if (typeof parsed.sys === 'string') {
        const sysStr = parsed.sys.trim();
        if (sysStr === 'room_created') {
          extra.sysKind = 'create';
        } else if (ALLOWED_SYS_KINDS.has(sysStr as ChatSystemEventKind)) {
          extra.sysKind = sysStr as ChatSystemEventKind;
        }
      }
    }
    if (typeof parsed.sk === 'string' && ALLOWED_SYS_KINDS.has(parsed.sk as ChatSystemEventKind)) {
      extra.sysKind = parsed.sk as ChatSystemEventKind;
    }
    if (typeof parsed.act === 'string' && parsed.act.trim()) {
      extra.actorName = parsed.act.trim();
    }
    if (typeof parsed.mediaType === 'string') {
      extra.mediaType = parsed.mediaType as ChatMessage['mediaType'];
    } else if (parsed.mt === 'i') {
      extra.mediaType = 'image';
    }
    if (typeof parsed.mediaUrl === 'string') extra.mediaUrl = parsed.mediaUrl;
    if (Array.isArray(parsed.mu)) {
      const prefix = typeof parsed.mp === 'string' ? parsed.mp : '';
      const suffix = typeof parsed.ms === 'string' ? parsed.ms : '';
      const cleanUrls = parsed.mu
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => {
          const isFull = u.startsWith('r2chat:') || u.startsWith('http') || u.startsWith('blob:') || u.startsWith('data:');
          const withPrefix = prefix && !isFull ? `${prefix}${u}` : u;
          return suffix && !isFull && !withPrefix.endsWith(suffix) ? `${withPrefix}${suffix}` : withPrefix;
        })
        .slice(0, 6);
      if (cleanUrls.length >= 2) {
        extra.mediaUrls = cleanUrls;
        if (!extra.mediaUrl) extra.mediaUrl = cleanUrls[0];
      }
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

/** Normalizes any already-stored/cached message whose text still contains a raw chat envelope prefix. */
export function normalizeStoredChatMessage<T extends { text: string; from?: 'me' | 'them' | 'system' }>(msg: T): T {
  const raw = msg.text;
  if (!raw || (!raw.startsWith(ENVELOPE_PREFIX) && !raw.startsWith(LEGACY_ENVELOPE_PREFIX))) {
    return msg;
  }
  const decoded = decodeRemoteChatBody(raw);
  if (decoded.text === raw && Object.keys(decoded.extra).length === 0) {
    return msg;
  }
  return {
    ...msg,
    ...decoded.extra,
    text: decoded.text,
  };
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
