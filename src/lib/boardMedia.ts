/**
 * Board Media Attachment & External Media Link Embed Utilities
 *
 * - Enforces max 4 images per board post
 * - Blocks video/* and non-image files (PDF, documents, archives) with clear guidance
 * - Strictly sanitizes external URLs (https:// only; blocks javascript:, data:, http:, XSS)
 * - Parses YouTube (watch / Shorts / youtu.be), X/Twitter, Instagram, and generic https links
 *   for zero-cost client-side Facade rendering (zero server video downloading/proxying)
 */

import type { BoardPostImage } from '@/types/komanavi';

export const BOARD_MAX_IMAGES = 4;
export const BOARD_MAX_EMBED_URL_LEN = 2048;
export const BOARD_MAX_EMBED_LINKS = 2;

const VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv|avi|wmv|flv|3gp|ogv)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|jpe|jfif|pjpeg|pjp|png|webp|gif|heic|heif|hif|avif|bmp|ico|tiff?)$/i;
const SVG_EXT_RE = /\.svgz?$/i;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export interface BoardFileLike {
  name?: string;
  type?: string;
  size?: number;
}

export interface BoardImageValidationResult<T extends BoardFileLike = File> {
  accepted: T[];
  rejectedVideoCount: number;
  rejectedNonImageCount: number;
  truncatedByLimit: boolean;
  errorMessage: string | null;
}

export function isVideoLikeFile(file: BoardFileLike): boolean {
  const mime = (file.type ?? '').trim().toLowerCase();
  const name = (file.name ?? '').trim();
  return mime.startsWith('video/') || VIDEO_EXT_RE.test(name);
}

export function isSupportedImageLikeFile(file: BoardFileLike): boolean {
  if (isVideoLikeFile(file)) return false;
  const mime = (file.type ?? '').split(';', 1)[0].trim().toLowerCase();
  const name = (file.name ?? '').trim();
  if (mime === 'image/svg+xml' || SVG_EXT_RE.test(name)) {
    // Disallow SVG uploads on public board posts for XSS hygiene
    return false;
  }
  if (mime.startsWith('image/')) {
    return true;
  }
  if (
    (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream' || mime === 'application/image') &&
    IMAGE_EXT_RE.test(name)
  ) {
    return true;
  }
  return false;
}

export function validateBoardImageFiles<T extends BoardFileLike>(
  files: ReadonlyArray<T>,
  currentCount: number,
  maxImages = BOARD_MAX_IMAGES
): BoardImageValidationResult<T> {
  const remaining = Math.max(0, maxImages - Math.max(0, currentCount));
  const accepted: T[] = [];
  let rejectedVideoCount = 0;
  let rejectedNonImageCount = 0;
  let truncatedByLimit = false;

  for (const file of files) {
    if (isVideoLikeFile(file)) {
      rejectedVideoCount += 1;
      continue;
    }
    if (!isSupportedImageLikeFile(file)) {
      rejectedNonImageCount += 1;
      continue;
    }
    if (accepted.length >= remaining) {
      truncatedByLimit = true;
      continue;
    }
    accepted.push(file);
  }

  let errorMessage: string | null = null;
  if (rejectedVideoCount > 0) {
    errorMessage =
      '動画ファイルの直接アップロードには対応していません。YouTubeやX等の外部リンクを添付してください。';
  } else if (rejectedNonImageCount > 0) {
    errorMessage = '画像ファイル（JPG・PNG・WebP等）のみ添付できます。PDFやその他ファイルは添付できません。';
  } else if (truncatedByLimit || (files.length > 0 && remaining === 0)) {
    errorMessage = `画像は1投稿につき最大${maxImages}枚まで添付できます。`;
  }

  return {
    accepted,
    rejectedVideoCount,
    rejectedNonImageCount,
    truncatedByLimit: truncatedByLimit || (files.length > 0 && remaining === 0),
    errorMessage,
  };
}

export type ExternalEmbedProvider = 'youtube' | 'x' | 'instagram' | 'link';

export interface ExternalMediaEmbed {
  provider: ExternalEmbedProvider;
  url: string;
  host: string;
  displayPath: string;
  label: string;
  videoId?: string;
  thumbnailUrl?: string;
  embedIframeUrl?: string;
  isShorts?: boolean;
}

/**
 * Strictly validates an external URL for safe board embedding.
 * - Accepts ONLY `https://` URLs with a valid public-looking hostname
 * - Rejects `javascript:`, `data:`, `vbscript:`, `file:`, `http:`, credentials, and control chars
 */
export function sanitizeExternalMediaUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > BOARD_MAX_EMBED_URL_LEN) return null;
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.') || host === 'localhost' || host.endsWith('.local')) {
    return null;
  }
  if (
    host === '0.0.0.0' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '[::1]' ||
    host.startsWith('[fe80:') ||
    host.startsWith('[fc') ||
    host.startsWith('[fd')
  ) {
    return null;
  }

  return parsed.toString();
}

function extractYouTubeInfo(parsed: URL): { videoId: string; isShorts: boolean } | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  let videoId = '';
  let isShorts = false;

  if (host === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments[0] === 'watch') {
      videoId = parsed.searchParams.get('v') ?? '';
    } else if (segments[0] === 'shorts' && segments[1]) {
      videoId = segments[1];
      isShorts = true;
    } else if ((segments[0] === 'embed' || segments[0] === 'live') && segments[1]) {
      videoId = segments[1];
    }
  } else {
    return null;
  }

  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return null;
  return { videoId, isShorts };
}

export function parseExternalMediaEmbed(raw: string | null | undefined): ExternalMediaEmbed | null {
  const safeUrl = sanitizeExternalMediaUrl(raw);
  if (!safeUrl) return null;

  let parsed: URL;
  try {
    parsed = new URL(safeUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathPart = `${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
  const displayPath =
    pathPart && pathPart !== '/'
      ? pathPart.length > 44
        ? `${pathPart.slice(0, 44)}…`
        : pathPart
      : '';

  const yt = extractYouTubeInfo(parsed);
  if (yt) {
    return {
      provider: 'youtube',
      url: safeUrl,
      host: 'youtube.com',
      displayPath: yt.isShorts ? `/shorts/${yt.videoId}` : `/watch?v=${yt.videoId}`,
      label: yt.isShorts ? 'YouTube Shorts' : 'YouTube',
      videoId: yt.videoId,
      thumbnailUrl: `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg`,
      embedIframeUrl: `https://www.youtube-nocookie.com/embed/${yt.videoId}?autoplay=1&rel=0`,
      isShorts: yt.isShorts,
    };
  }

  if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com' || host === 'mobile.x.com') {
    return {
      provider: 'x',
      url: safeUrl,
      host: 'x.com',
      displayPath,
      label: 'X (Twitter)',
    };
  }

  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
    return {
      provider: 'instagram',
      url: safeUrl,
      host: 'instagram.com',
      displayPath,
      label: 'Instagram',
    };
  }

  return {
    provider: 'link',
    url: safeUrl,
    host,
    displayPath,
    label: host,
  };
}

export interface ExtractExternalMediaOptions {
  /** Skip an un-terminated URL sitting at the very end of the string (prevents mid-typing flicker). */
  onlyCompleted?: boolean;
  /** Maximum number of deduplicated URLs to return. Defaults to `BOARD_MAX_EMBED_LINKS`. */
  maxCount?: number;
  /** Prioritize supported media providers (YouTube / X / Instagram) before generic links. */
  prioritizeMedia?: boolean;
}

function getEmbedDedupeKey(embed: ExternalMediaEmbed): string {
  if (embed.provider === 'youtube' && embed.videoId) {
    return `yt:${embed.videoId}`;
  }
  return `url:${embed.url}`;
}

/**
 * Extracts valid, sanitized `https://` URLs from post text.
 * - Supports `onlyCompleted` boundary detection (whitespace / newline / closing delimiter)
 *   so incomplete URLs do not flicker while typing.
 * - Deduplicates identical URLs / YouTube video IDs and caps output to `maxCount`.
 */
export function extractExternalMediaUrls(
  rawText: string | null | undefined,
  options: ExtractExternalMediaOptions = {}
): string[] {
  if (typeof rawText !== 'string' || !rawText.includes('https://')) return [];
  const text = rawText.replace(/\[\[img:\d+\]\]/g, ' ');
  const onlyCompleted = options.onlyCompleted ?? false;
  const maxCount = Math.max(0, options.maxCount ?? BOARD_MAX_EMBED_LINKS);
  const prioritizeMedia = options.prioritizeMedia ?? true;
  if (maxCount === 0) return [];

  const urlRegex = /https:\/\/[^\s<>"'「」『』（）()【】、。]+/g;
  const mediaMatches: ExternalMediaEmbed[] = [];
  const linkMatches: ExternalMediaEmbed[] = [];
  const seen = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(text)) !== null) {
    const rawCandidate = match[0];
    const matchEnd = match.index + rawCandidate.length;
    // When onlyCompleted is active, ignore a token still touching the end of the text
    // (no trailing whitespace, newline, or delimiter yet).
    if (onlyCompleted && matchEnd >= text.length) {
      continue;
    }

    const cleaned = rawCandidate.replace(/[.,!?;:]+$/, '');
    const parsed = parseExternalMediaEmbed(cleaned);
    if (!parsed) continue;

    const key = getEmbedDedupeKey(parsed);
    if (seen.has(key)) continue;
    seen.add(key);

    if (prioritizeMedia && parsed.provider !== 'link') {
      mediaMatches.push(parsed);
    } else {
      linkMatches.push(parsed);
    }
  }

  const ordered = prioritizeMedia ? [...mediaMatches, ...linkMatches] : linkMatches;
  return ordered.slice(0, maxCount).map((item) => item.url);
}

/**
 * Extracts the primary valid https:// URL from post body text.
 */
export function extractFirstExternalMediaUrl(
  text: string | null | undefined,
  options: Omit<ExtractExternalMediaOptions, 'maxCount'> = {}
): string | null {
  return extractExternalMediaUrls(text, { ...options, maxCount: 1 })[0] ?? null;
}

/**
 * Resolves deduplicated, sanitized embed URLs from an explicit `embedUrl` plus `body` text,
 * capped to `maxCount` (default `BOARD_MAX_EMBED_LINKS`).
 */
export function resolveBoardPostEmbedUrls(
  embedUrl?: string | null,
  body?: string | null,
  maxCount = BOARD_MAX_EMBED_LINKS
): string[] {
  if (maxCount <= 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();

  const pushIfUnique = (candidate: string | null | undefined) => {
    if (out.length >= maxCount) return;
    const parsed = parseExternalMediaEmbed(candidate);
    if (!parsed) return;
    const key = getEmbedDedupeKey(parsed);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(parsed.url);
  };

  pushIfUnique(embedUrl);
  const bodyUrls = extractExternalMediaUrls(body, {
    onlyCompleted: false,
    maxCount: maxCount + 2,
    prioritizeMedia: true,
  });
  for (const url of bodyUrls) {
    pushIfUnique(url);
  }
  return out;
}

function isSafeBoardImageSrc(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2_000_000) return false;
  if (trimmed.startsWith('https://')) return true;
  if (trimmed.startsWith('data:image/webp;base64,') || trimmed.startsWith('data:image/jpeg;base64,') || trimmed.startsWith('data:image/png;base64,')) {
    return true;
  }
  return false;
}

export function normalizeBoardPostImages(raw: unknown): BoardPostImage[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardPostImage[] = [];
  for (const item of raw) {
    if (out.length >= BOARD_MAX_IMAGES) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const url = isSafeBoardImageSrc(rec.url) ? rec.url.trim() : '';
    const thumbUrl = isSafeBoardImageSrc(rec.thumbUrl) ? rec.thumbUrl.trim() : url;
    if (!url || !thumbUrl) continue;
    const width =
      typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
        ? Math.round(rec.width)
        : 1200;
    const height =
      typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
        ? Math.round(rec.height)
        : 900;
    out.push({
      ...(typeof rec.assetId === 'string' && rec.assetId.trim() ? { assetId: rec.assetId.trim() } : {}),
      url,
      thumbUrl,
      width,
      height,
      ...(rec.mode === 'hd' || rec.mode === 'standard' ? { mode: rec.mode } : {}),
      ...(typeof rec.objectKey === 'string' && rec.objectKey.trim() ? { objectKey: rec.objectKey.trim() } : {}),
      ...(typeof rec.thumbKey === 'string' && rec.thumbKey.trim() ? { thumbKey: rec.thumbKey.trim() } : {}),
    });
  }
  return out;
}
