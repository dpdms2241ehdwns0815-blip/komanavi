import type { ChatMessage, CircleBadgeConfig, CircleBadgeTone } from '@/types/komanavi';

const ENVELOPE_PREFIX = '__KN_CHAT_V1__:';
const ALLOWED_TONES = new Set<CircleBadgeTone>(['blue', 'yellow', 'green', 'pink', 'purple', 'amber', 'neutral']);

/** Encodes rich chat metadata alongside text body when non-plain fields exist. */
export function encodeRemoteChatBody(text: string, extra?: Partial<ChatMessage>): string {
  if (!extra) return text;
  const meta: Record<string, unknown> = {};
  if (extra.mediaType && extra.mediaType !== 'text') meta.mediaType = extra.mediaType;
  if (extra.mediaUrl) meta.mediaUrl = extra.mediaUrl;
  if (extra.scene) meta.scene = extra.scene;
  if (extra.fileName) meta.fileName = extra.fileName;
  if (typeof extra.fileSize === 'number') meta.fileSize = extra.fileSize;
  if (extra.mimeType) meta.mimeType = extra.mimeType;
  if (typeof extra.voiceDurationSec === 'number') meta.voiceDurationSec = extra.voiceDurationSec;
  if (extra.viewMode && extra.viewMode !== 'keep') meta.viewMode = extra.viewMode;
  if (extra.maxViews != null) meta.maxViews = extra.maxViews;
  if (extra.replyToId) meta.replyToId = extra.replyToId;
  if (extra.replyPreview) meta.replyPreview = extra.replyPreview;
  if (Object.keys(meta).length === 0) return text;
  return `${ENVELOPE_PREFIX}${JSON.stringify({ t: text, ...meta })}`;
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
    if (typeof parsed.mediaType === 'string') extra.mediaType = parsed.mediaType as ChatMessage['mediaType'];
    if (typeof parsed.mediaUrl === 'string') extra.mediaUrl = parsed.mediaUrl;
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
  if (!clean) return null;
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
